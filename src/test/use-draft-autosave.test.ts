import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDraftAutosave, type DraftBuildContext } from '../state/useDraftAutosave';
import {
  deleteDraft,
  deleteDraftsForSession,
  getDraft,
  QUICK_DRAFT_ID,
  resetDraftStoreForTests,
  saveDraft,
  subscribeDraftChanges,
  type DraftRecord,
} from '../utils/drafts';

function buildQuickDraft({
  text,
  sessionId,
  draftId,
  createdAt,
  updatedAt,
}: DraftBuildContext): Omit<DraftRecord, 'storageKey'> {
  return {
    id: draftId,
    sessionId,
    surface: 'quick',
    text,
    spoilerText: '',
    showCW: false,
    visibility: 'public',
    quotePolicy: 'public',
    language: 'en',
    sensitiveMedia: false,
    media: [],
    poll: null,
    scheduleOpen: false,
    scheduledAt: '',
    replyTo: null,
    quoteStatus: null,
    directTo: null,
    createdAt,
    updatedAt,
  };
}

describe('useDraftAutosave', () => {
  const sessionA = 'session:a';
  const sessionB = 'session:b';

  beforeEach(() => {
    resetDraftStoreForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetDraftStoreForTests();
  });

  it('hydrates an existing draft without triggering an immediate auto-save', async () => {
    const existing = await saveDraft(
      buildQuickDraft({
        text: 'Restored quick post',
        sessionId: sessionA,
        draftId: QUICK_DRAFT_ID,
        createdAt: 1000,
        updatedAt: 1500,
      }),
    );

    const onHydrate = vi.fn();
    let saveEvents = 0;
    const unsub = subscribeDraftChanges((ev) => {
      if (ev.type === 'save') saveEvents += 1;
    });

    try {
      const { result } = renderHook(() =>
        useDraftAutosave({
          enabled: true,
          sessionId: sessionA,
          draftId: QUICK_DRAFT_ID,
          origin: 'right-rail',
          clearTextOnContextChange: true,
          buildDraft: buildQuickDraft,
          onHydrate,
        }),
      );

      await waitFor(() => {
        expect(result.current.text).toBe('Restored quick post');
      });
      expect(onHydrate).toHaveBeenCalledTimes(1);
      expect(onHydrate.mock.calls[0][0].createdAt).toBe(existing.createdAt);

      // Wait past 300ms debounce to confirm hydration did not schedule a write-back
      await new Promise((r) => setTimeout(r, 400));
      expect(saveEvents).toBe(0);
    } finally {
      unsub();
    }
  });

  it('debounces user edits by 300ms, preserves createdAt across edits, and deletes when cleared', async () => {
    vi.useFakeTimers();

    const { result } = renderHook(() =>
      useDraftAutosave({
        enabled: true,
        sessionId: sessionA,
        draftId: QUICK_DRAFT_ID,
        origin: 'right-rail',
        clearTextOnContextChange: true,
        buildDraft: buildQuickDraft,
      }),
    );

    // Flush initial getDraft hydration promise
    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      result.current.handleUserChange('First draft');
    });

    // Not saved yet before 300ms
    await act(async () => {
      vi.advanceTimersByTime(200);
      await Promise.resolve();
    });
    expect(await getDraft(sessionA, QUICK_DRAFT_ID)).toBeNull();

    // Saved after 300ms
    await act(async () => {
      vi.advanceTimersByTime(150);
      await Promise.resolve();
    });
    const firstSaved = await getDraft(sessionA, QUICK_DRAFT_ID);
    expect(firstSaved?.text).toBe('First draft');

    // Subsequent edit preserves createdAt
    act(() => {
      result.current.handleUserChange('First draft updated');
    });
    await act(async () => {
      vi.advanceTimersByTime(350);
      await Promise.resolve();
    });
    const secondSaved = await getDraft(sessionA, QUICK_DRAFT_ID);
    expect(secondSaved?.text).toBe('First draft updated');
    expect(secondSaved?.createdAt).toBe(firstSaved?.createdAt);

    // Clearing to whitespace deletes the draft after 300ms
    act(() => {
      result.current.handleUserChange('   ');
    });
    await act(async () => {
      vi.advanceTimersByTime(350);
      await Promise.resolve();
    });
    expect(await getDraft(sessionA, QUICK_DRAFT_ID)).toBeNull();
  });

  it('supports shouldHydrate and isMeaningful predicates and ignores programmatic prefills', async () => {
    vi.useFakeTimers();
    const prefix = '@alice ';

    const { result } = renderHook(() =>
      useDraftAutosave({
        enabled: true,
        sessionId: sessionA,
        draftId: 'inline-reply:42',
        origin: 'contextual-inspector',
        shouldHydrate: (draft, currentText) => {
          const currentTrim = currentText.trim();
          return Boolean(draft.text.trim()) && (!currentTrim || currentTrim === prefix.trim());
        },
        isMeaningful: (value) => {
          const trimmed = value.trim();
          return trimmed.length > 0 && trimmed !== prefix.trim();
        },
        buildDraft: buildQuickDraft,
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    // Programmatic mention prefill does not mark dirty or save
    act(() => {
      result.current.setTextProgrammatically(prefix);
    });
    await act(async () => {
      vi.advanceTimersByTime(400);
      await Promise.resolve();
    });
    expect(result.current.text).toBe(prefix);
    expect(await getDraft(sessionA, 'inline-reply:42')).toBeNull();

    // Typing only the mention prefix as user edit still counts as non-meaningful
    act(() => {
      result.current.handleUserChange('@alice  ');
    });
    await act(async () => {
      vi.advanceTimersByTime(400);
      await Promise.resolve();
    });
    expect(await getDraft(sessionA, 'inline-reply:42')).toBeNull();

    // Typing meaningful text saves
    act(() => {
      result.current.handleUserChange('@alice Hello there!');
    });
    await act(async () => {
      vi.advanceTimersByTime(400);
      await Promise.resolve();
    });
    expect((await getDraft(sessionA, 'inline-reply:42'))?.text).toBe('@alice Hello there!');
  });

  it('handles external delete, clear-session, and external save events without write-back loops', async () => {
    const onExternalReset = vi.fn();
    const onExternalSave = vi.fn();

    await saveDraft(
      buildQuickDraft({
        text: 'Initial',
        sessionId: sessionA,
        draftId: QUICK_DRAFT_ID,
        createdAt: 1000,
        updatedAt: 1000,
      }),
    );

    const { result } = renderHook(() =>
      useDraftAutosave({
        enabled: true,
        sessionId: sessionA,
        draftId: QUICK_DRAFT_ID,
        origin: 'right-rail',
        clearTextOnContextChange: true,
        buildDraft: buildQuickDraft,
        onExternalReset,
        onExternalSave,
      }),
    );

    await waitFor(() => {
      expect(result.current.text).toBe('Initial');
    });

    let saveCount = 0;
    const unsub = subscribeDraftChanges((ev) => {
      if (ev.type === 'save' && ev.draftId === QUICK_DRAFT_ID) saveCount += 1;
    });

    try {
      // External save with different origin updates text without triggering auto-save loop
      await act(async () => {
        await saveDraft(
          buildQuickDraft({
            text: 'Updated externally',
            sessionId: sessionA,
            draftId: QUICK_DRAFT_ID,
            createdAt: 1000,
            updatedAt: 2000,
          }),
          { origin: 'composer-modal' },
        );
      });

      expect(result.current.text).toBe('Updated externally');
      expect(onExternalSave).toHaveBeenCalledTimes(1);
      const savesAfterExternal = saveCount;
      await new Promise((r) => setTimeout(r, 400));
      expect(saveCount).toBe(savesAfterExternal);

      // External delete clears text and calls onExternalReset
      await act(async () => {
        await deleteDraft(sessionA, QUICK_DRAFT_ID);
      });
      expect(result.current.text).toBe('');
      expect(onExternalReset).toHaveBeenCalledTimes(1);

      // Session clear also resets text and invokes onExternalReset
      act(() => {
        result.current.handleUserChange('Before session clear');
      });
      await act(async () => {
        await deleteDraftsForSession(sessionA);
      });
      expect(result.current.text).toBe('');
      expect(onExternalReset).toHaveBeenCalledTimes(2);
    } finally {
      unsub();
    }
  });

  it('isolates sessions on switch, cancels pending timers on clearDraft, and commits immediately on flushDraft', async () => {
    vi.useFakeTimers();

    await saveDraft(
      buildQuickDraft({
        text: 'Session B draft',
        sessionId: sessionB,
        draftId: QUICK_DRAFT_ID,
        createdAt: 2000,
        updatedAt: 2000,
      }),
    );

    const { result, rerender } = renderHook(
      ({ sessionId }: { sessionId: string | null }) =>
        useDraftAutosave({
          enabled: Boolean(sessionId),
          sessionId,
          draftId: QUICK_DRAFT_ID,
          origin: 'right-rail',
          clearTextOnContextChange: true,
          buildDraft: buildQuickDraft,
        }),
      { initialProps: { sessionId: sessionA as string | null } },
    );

    await act(async () => {
      await Promise.resolve();
    });

    // Type in session A and flush immediately before debounce fires
    act(() => {
      result.current.handleUserChange('Flushed draft');
    });
    await act(async () => {
      await result.current.flushDraft();
    });
    expect((await getDraft(sessionA, QUICK_DRAFT_ID))?.text).toBe('Flushed draft');

    // Type again and call clearDraft -> cancels pending save and deletes draft
    act(() => {
      result.current.handleUserChange('Will be cleared');
    });
    await act(async () => {
      await result.current.clearDraft();
    });
    expect(result.current.text).toBe('');
    expect(await getDraft(sessionA, QUICK_DRAFT_ID)).toBeNull();

    // Advance timers to verify no stale save resurrects the cleared draft
    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
    });
    expect(await getDraft(sessionA, QUICK_DRAFT_ID)).toBeNull();

    // Switch to session B -> hydrates session B's draft
    rerender({ sessionId: sessionB });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.text).toBe('Session B draft');
  });
});
