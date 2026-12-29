import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import {
  deleteDraft,
  getDraft,
  saveDraft,
  subscribeDraftChanges,
  type DraftRecord,
} from '../utils/drafts';

export interface DraftBuildContext {
  text: string;
  sessionId: string;
  draftId: string;
  createdAt: number;
  updatedAt: number;
}

export interface UseDraftAutosaveOptions {
  enabled: boolean;
  sessionId: string | null;
  draftId: string | null;
  /** Optional origin tag passed to `saveDraft` so self-emitted save events are ignored. */
  origin?: string;
  /** Debounce delay in milliseconds before auto-saving. Defaults to 300ms. */
  debounceMs?: number;
  /** When true, resets text to `''` whenever disabled or before hydrating a new context. */
  clearTextOnContextChange?: boolean;
  /** Optional predicate controlling whether a hydrated draft should populate the composer. */
  shouldHydrate?: (draft: DraftRecord, currentText: string) => boolean;
  /** Optional predicate determining whether text should be saved or deleted. Defaults to `text.trim().length > 0`. */
  isMeaningful?: (text: string) => boolean;
  /** Builds the draft payload to persist when text is meaningful. Returning null skips saving. */
  buildDraft: (ctx: DraftBuildContext) => Omit<DraftRecord, 'storageKey'> | null;
  /** Extra metadata dependencies that should reschedule debounced saves when the user has edited text. */
  saveDeps?: React.DependencyList;
  /** Invoked when a draft is hydrated from storage. */
  onHydrate?: (draft: DraftRecord) => void;
  /** Invoked when an external save event updates this draft. */
  onExternalSave?: (draft: DraftRecord) => void;
  /** Invoked when a `clear-session` or matching `delete` event resets this draft. */
  onExternalReset?: () => void;
}

export interface UseDraftAutosaveResult {
  text: string;
  handleUserChange: (value: string) => void;
  setTextProgrammatically: React.Dispatch<React.SetStateAction<string>>;
  markUserEdited: () => void;
  clearDraft: () => Promise<void>;
  flushDraft: () => Promise<void>;
}

const DEFAULT_DEBOUNCE_MS = 300;
const defaultShouldHydrate = (draft: DraftRecord): boolean => Boolean(draft.text);
const defaultIsMeaningful = (value: string): boolean => value.trim().length > 0;

export function useDraftAutosave({
  enabled,
  sessionId,
  draftId,
  origin,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  clearTextOnContextChange = false,
  shouldHydrate = defaultShouldHydrate,
  isMeaningful = defaultIsMeaningful,
  buildDraft,
  saveDeps = [],
  onHydrate,
  onExternalSave,
  onExternalReset,
}: UseDraftAutosaveOptions): UseDraftAutosaveResult {
  const [text, setText] = useState('');

  const debounceRef = useRef<number | null>(null);
  const hydratedKeyRef = useRef<string | null>(null);
  const userEditedRef = useRef(false);
  const draftCreatedAtRef = useRef<number | null>(null);

  const textRef = useRef(text);
  textRef.current = text;
  const sessionIdRef = useRef(sessionId);
  sessionIdRef.current = sessionId;
  const draftIdRef = useRef(draftId);
  draftIdRef.current = draftId;
  const originRef = useRef(origin);
  originRef.current = origin;
  const shouldHydrateRef = useRef(shouldHydrate);
  shouldHydrateRef.current = shouldHydrate;
  const isMeaningfulRef = useRef(isMeaningful);
  isMeaningfulRef.current = isMeaningful;
  const buildDraftRef = useRef(buildDraft);
  buildDraftRef.current = buildDraft;
  const onHydrateRef = useRef(onHydrate);
  onHydrateRef.current = onHydrate;
  const onExternalSaveRef = useRef(onExternalSave);
  onExternalSaveRef.current = onExternalSave;
  const onExternalResetRef = useRef(onExternalReset);
  onExternalResetRef.current = onExternalReset;

  const cancelDebounce = useCallback(() => {
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  const persistOrDelete = useCallback(
    async (activeSessionId: string, activeDraftId: string, textToSave: string) => {
      if (isMeaningfulRef.current(textToSave)) {
        const now = Date.now();
        if (!draftCreatedAtRef.current) draftCreatedAtRef.current = now;
        const payload = buildDraftRef.current({
          text: textToSave,
          sessionId: activeSessionId,
          draftId: activeDraftId,
          createdAt: draftCreatedAtRef.current,
          updatedAt: now,
        });
        if (!payload) return;
        const activeOrigin = originRef.current;
        await saveDraft(payload, activeOrigin ? { origin: activeOrigin } : undefined);
      } else {
        draftCreatedAtRef.current = null;
        await deleteDraft(activeSessionId, activeDraftId);
      }
    },
    [],
  );

  // Hydrate draft for the active session + draftId and subscribe to external changes
  useEffect(() => {
    cancelDebounce();
    hydratedKeyRef.current = null;
    draftCreatedAtRef.current = null;
    userEditedRef.current = false;

    if (!enabled || !sessionId || !draftId) {
      if (clearTextOnContextChange) {
        textRef.current = '';
        setText('');
      }
      return;
    }

    let cancelled = false;
    const key = `${sessionId}::${draftId}`;
    if (clearTextOnContextChange) {
      textRef.current = '';
      setText('');
    }

    void getDraft(sessionId, draftId).then((draft) => {
      if (cancelled) return;
      if (draft && shouldHydrateRef.current(draft, textRef.current)) {
        userEditedRef.current = false;
        draftCreatedAtRef.current = draft.createdAt;
        textRef.current = draft.text;
        setText(draft.text);
        onHydrateRef.current?.(draft);
      }
      hydratedKeyRef.current = key;
    });

    const unsubscribe = subscribeDraftChanges((ev) => {
      if (ev.sessionId !== sessionId) return;
      if (
        ev.type === 'clear-session' ||
        (ev.type === 'delete' && ev.draftId === draftId)
      ) {
        cancelDebounce();
        draftCreatedAtRef.current = null;
        userEditedRef.current = false;
        textRef.current = '';
        setText('');
        onExternalResetRef.current?.();
      } else if (ev.type === 'save' && ev.draftId === draftId) {
        if (origin && ev.origin === origin) return;
        cancelDebounce();
        userEditedRef.current = false;
        if (ev.draft) {
          draftCreatedAtRef.current = ev.draft.createdAt;
          textRef.current = ev.draft.text;
          setText(ev.draft.text);
          onExternalSaveRef.current?.(ev.draft);
        } else {
          void getDraft(sessionId, draftId).then((draft) => {
            if (cancelled || !draft) return;
            draftCreatedAtRef.current = draft.createdAt;
            userEditedRef.current = false;
            textRef.current = draft.text;
            setText(draft.text);
            onExternalSaveRef.current?.(draft);
          });
        }
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
      cancelDebounce();
    };
  }, [enabled, sessionId, draftId, clearTextOnContextChange, origin, cancelDebounce]);

  // Debounced auto-save gated on hydration completion and user edit state
  useEffect(() => {
    if (!enabled || !sessionId || !draftId) {
      return;
    }
    const key = `${sessionId}::${draftId}`;
    if (hydratedKeyRef.current !== key) {
      return;
    }
    if (!userEditedRef.current) {
      return;
    }
    cancelDebounce();
    const textToSave = text;
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      void persistOrDelete(sessionId, draftId, textToSave);
    }, debounceMs);

    return () => {
      cancelDebounce();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, enabled, sessionId, draftId, debounceMs, cancelDebounce, persistOrDelete, ...saveDeps]);

  const handleUserChange = useCallback((value: string) => {
    userEditedRef.current = true;
    textRef.current = value;
    setText(value);
  }, []);

  const setTextProgrammatically: React.Dispatch<React.SetStateAction<string>> = useCallback(
    (next) => {
      if (typeof next === 'function') {
        setText((prev) => {
          const resolved = next(prev);
          if (resolved !== prev) {
            userEditedRef.current = false;
          }
          textRef.current = resolved;
          return resolved;
        });
      } else {
        userEditedRef.current = false;
        textRef.current = next;
        setText(next);
      }
    },
    [],
  );

  const markUserEdited = useCallback(() => {
    userEditedRef.current = true;
  }, []);

  const clearDraft = useCallback(async () => {
    cancelDebounce();
    draftCreatedAtRef.current = null;
    userEditedRef.current = false;
    textRef.current = '';
    setText('');
    const activeSessionId = sessionIdRef.current;
    const activeDraftId = draftIdRef.current;
    if (activeSessionId && activeDraftId) {
      await deleteDraft(activeSessionId, activeDraftId);
    }
  }, [cancelDebounce]);

  const flushDraft = useCallback(async () => {
    const activeSessionId = sessionIdRef.current;
    const activeDraftId = draftIdRef.current;
    if (!debounceRef.current || !activeSessionId || !activeDraftId) {
      return;
    }
    cancelDebounce();
    if (!userEditedRef.current) {
      return;
    }
    await persistOrDelete(activeSessionId, activeDraftId, textRef.current);
  }, [cancelDebounce, persistOrDelete]);

  return {
    text,
    handleUserChange,
    setTextProgrammatically,
    markUserEdited,
    clearDraft,
    flushDraft,
  };
}
