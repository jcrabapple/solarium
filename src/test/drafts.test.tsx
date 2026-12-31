import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { AppProvider, useApp } from '../state/AppContext';
import { ComposerModal } from '../components/ComposerModal';
import { DraftsModal } from '../components/DraftsModal';
import {
  countDrafts,
  deleteDraft,
  deleteDraftsForSession,
  getDraft,
  inlineReplyDraftId,
  isDraftMediaPotentiallyExpired,
  isExpiredMediaError,
  listDrafts,
  MEDIA_EXPIRY_WARNING_MS,
  QUICK_DRAFT_ID,
  resetDraftStoreForTests,
  saveDraft,
  subscribeDraftChanges,
  toDraftDirectMeta,
  toDraftTargetMeta,
  type DraftRecord,
} from '../utils/drafts';
import type { Account, Status } from '../api/types';

/**
 * Lightweight in-memory IDBFactory mock for testing real IndexedDB code paths in jsdom.
 */
function createMockIndexedDB(): {
  factory: IDBFactory;
  stores: Map<string, Map<string, Record<string, unknown>>>;
} {
  const stores = new Map<string, Map<string, Record<string, unknown>>>();

  const makeRequest = <T,>(executor: () => T): IDBRequest<T> => {
    const req: Record<string, unknown> = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
    };
    queueMicrotask(() => {
      try {
        req.result = executor();
        if (typeof req.onsuccess === 'function') {
          (req.onsuccess as (ev: Event) => void)(new Event('success'));
        }
      } catch (err) {
        req.error = err;
        if (typeof req.onerror === 'function') {
          (req.onerror as (ev: Event) => void)(new Event('error'));
        }
      }
    });
    return req as unknown as IDBRequest<T>;
  };

  const factory = {
    open: (dbName: string) => {
      const openReq: Record<string, unknown> = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };

      const isNew = !stores.has(dbName);
      if (isNew) {
        stores.set(dbName, new Map());
      }
      const dataMap = stores.get(dbName)!;
      const storeNames = new Set<string>();
      if (!isNew) storeNames.add('drafts');

      const db = {
        objectStoreNames: {
          contains: (name: string) => storeNames.has(name),
        },
        createObjectStore: (name: string) => {
          storeNames.add(name);
          return {
            createIndex: () => ({}),
          };
        },
        close: () => {},
        onversionchange: null,
        transaction: (_storeName: string, _mode: IDBTransactionMode) => {
          const tx: Record<string, unknown> = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            error: null,
          };
          let pending = 0;
          const track = <T,>(fn: () => T): IDBRequest<T> => {
            pending += 1;
            const req: Record<string, unknown> = {
              result: undefined,
              error: null,
              onsuccess: null,
              onerror: null,
            };
            queueMicrotask(() => {
              try {
                req.result = fn();
                if (typeof req.onsuccess === 'function') {
                  (req.onsuccess as (ev: Event) => void)(new Event('success'));
                }
              } catch (err) {
                req.error = err;
                tx.error = err;
                if (typeof req.onerror === 'function') {
                  (req.onerror as (ev: Event) => void)(new Event('error'));
                }
              } finally {
                pending -= 1;
                if (pending === 0) {
                  queueMicrotask(() => {
                    if (tx.error && typeof tx.onerror === 'function') {
                      (tx.onerror as (ev: Event) => void)(new Event('error'));
                    } else if (typeof tx.oncomplete === 'function') {
                      (tx.oncomplete as (ev: Event) => void)(new Event('complete'));
                    }
                  });
                }
              }
            });
            return req as unknown as IDBRequest<T>;
          };

          const objectStore = {
            put: (value: Record<string, unknown>) =>
              track(() => {
                dataMap.set(String(value.storageKey), structuredClone(value));
                return value.storageKey;
              }),
            get: (key: string) =>
              track(() => {
                const found = dataMap.get(String(key));
                return found ? structuredClone(found) : undefined;
              }),
            delete: (key: string) =>
              track(() => {
                dataMap.delete(String(key));
                return undefined;
              }),
            index: (_indexName: string) => ({
              getAll: (sessionId: string) =>
                track(() =>
                  Array.from(dataMap.values())
                    .filter((item) => item.sessionId === sessionId)
                    .map((item) => structuredClone(item)),
                ),
              count: (sessionId: string) =>
                track(
                  () =>
                    Array.from(dataMap.values()).filter((item) => item.sessionId === sessionId)
                      .length,
                ),
              getAllKeys: (sessionId: string) =>
                track(() =>
                  Array.from(dataMap.values())
                    .filter((item) => item.sessionId === sessionId)
                    .map((item) => item.storageKey),
                ),
            }),
          };

          tx.objectStore = () => objectStore;
          return tx;
        },
      };

      queueMicrotask(() => {
        openReq.result = db;
        if (isNew && typeof openReq.onupgradeneeded === 'function') {
          (openReq.onupgradeneeded as (ev: Event) => void)(new Event('upgradeneeded'));
        }
        if (typeof openReq.onsuccess === 'function') {
          (openReq.onsuccess as (ev: Event) => void)(new Event('success'));
        }
      });

      return openReq as unknown as IDBOpenDBRequest;
    },
    deleteDatabase: () => makeRequest(() => undefined),
  } as unknown as IDBFactory;

  return { factory, stores };
}

function makeDraftInput(
  overrides: Partial<Omit<DraftRecord, 'storageKey'>> = {},
): Omit<DraftRecord, 'storageKey'> {
  const now = Date.now();
  return {
    id: 'composer:draft-1',
    sessionId: 'oauth:mastodon.social:100',
    surface: 'composer',
    text: 'Hello drafts!',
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
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('Per-account IndexedDB draft store (unit tests)', () => {
  const originalIndexedDB = globalThis.indexedDB;

  beforeEach(() => {
    resetDraftStoreForTests();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDB,
      configurable: true,
      writable: true,
    });
    resetDraftStoreForTests();
  });

  it('supports IndexedDB write, read, update, sorted list, count, delete, and per-account isolation', async () => {
    const { factory } = createMockIndexedDB();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: factory,
      configurable: true,
      writable: true,
    });

    const sessionA = 'oauth:mastodon.social:alice';
    const sessionB = 'oauth:fosstodon.org:bob';

    await saveDraft(
      makeDraftInput({
        id: 'composer:old',
        sessionId: sessionA,
        text: 'Older draft A',
        updatedAt: 1000,
      }),
    );
    await saveDraft(
      makeDraftInput({
        id: 'composer:new',
        sessionId: sessionA,
        text: 'Newer draft A',
        updatedAt: 2000,
      }),
    );
    await saveDraft(
      makeDraftInput({
        id: 'composer:b1',
        sessionId: sessionB,
        text: 'Private draft B',
        updatedAt: 3000,
      }),
    );

    expect(await countDrafts(sessionA)).toBe(2);
    expect(await countDrafts(sessionB)).toBe(1);

    const listA = await listDrafts(sessionA);
    expect(listA.map((d) => d.id)).toEqual(['composer:new', 'composer:old']);
    expect(listA.every((d) => d.sessionId === sessionA)).toBe(true);

    const listB = await listDrafts(sessionB);
    expect(listB.map((d) => d.id)).toEqual(['composer:b1']);

    // Update existing draft
    await saveDraft(
      makeDraftInput({
        id: 'composer:old',
        sessionId: sessionA,
        text: 'Updated draft A',
        updatedAt: 4000,
      }),
    );
    const fetched = await getDraft(sessionA, 'composer:old');
    expect(fetched?.text).toBe('Updated draft A');

    // Delete single draft
    await deleteDraft(sessionA, 'composer:new');
    expect(await countDrafts(sessionA)).toBe(1);

    // Delete all drafts for sessionA without affecting sessionB
    await deleteDraftsForSession(sessionA);
    expect(await countDrafts(sessionA)).toBe(0);
    expect(await countDrafts(sessionB)).toBe(1);
    expect((await getDraft(sessionB, 'composer:b1'))?.text).toBe('Private draft B');
  });

  it('falls back cleanly to in-memory storage when IndexedDB is unavailable or blocked', async () => {
    // Case 1: indexedDB is undefined
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    resetDraftStoreForTests();

    const session = 'demo:solarium.demo';
    await saveDraft(makeDraftInput({ id: QUICK_DRAFT_ID, sessionId: session, surface: 'quick', text: 'Fallback draft' }));
    expect((await getDraft(session, QUICK_DRAFT_ID))?.text).toBe('Fallback draft');
    expect(await countDrafts(session)).toBe(1);
    await deleteDraft(session, QUICK_DRAFT_ID);
    expect(await countDrafts(session)).toBe(0);

    // Case 2: indexedDB.open throws SecurityError (e.g. strict private browsing)
    Object.defineProperty(globalThis, 'indexedDB', {
      value: {
        open: () => {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      },
      configurable: true,
      writable: true,
    });
    resetDraftStoreForTests();

    await saveDraft(makeDraftInput({ id: 'composer:priv', sessionId: session, text: 'Private browsing draft' }));
    expect((await getDraft(session, 'composer:priv'))?.text).toBe('Private browsing draft');
    await deleteDraftsForSession(session);
    expect(await listDrafts(session)).toEqual([]);
  });

  it('stores only minimal target metadata and detects expired media', () => {
    const account: Account = {
      id: 'acc-9',
      username: 'elena',
      acct: 'elena@solarium.demo',
      display_name: 'Elena Rostova',
      locked: false,
      bot: false,
      created_at: '2025-01-01T00:00:00Z',
      note: 'Bio that should not be stored',
      url: 'https://solarium.demo/@elena',
      avatar: 'https://solarium.demo/a.png',
      avatar_static: 'https://solarium.demo/a.png',
      header: '',
      header_static: '',
      followers_count: 100,
      following_count: 50,
      statuses_count: 20,
      emojis: [],
      fields: [],
    };
    const status: Status = {
      id: 'st-42',
      created_at: '2026-01-01T00:00:00Z',
      in_reply_to_id: null,
      in_reply_to_account_id: null,
      sensitive: false,
      spoiler_text: '',
      visibility: 'public',
      language: 'en',
      uri: 'https://solarium.demo/statuses/st-42',
      url: 'https://solarium.demo/@elena/st-42',
      replies_count: 2,
      reblogs_count: 3,
      favourites_count: 4,
      edited_at: null,
      content: '<p>Hello <strong>fediverse</strong>!</p>',
      reblog: null,
      account,
      media_attachments: [],
      mentions: [],
      tags: [],
      emojis: [],
      card: null,
      poll: null,
    };

    const meta = toDraftTargetMeta(status);
    expect(meta).toEqual({
      id: 'st-42',
      acct: 'elena@solarium.demo',
      username: 'elena',
      displayName: 'Elena Rostova',
      snippet: 'Hello fediverse!',
    });
    expect(Object.keys(meta).sort()).toEqual(['acct', 'displayName', 'id', 'snippet', 'username']);

    const directMeta = toDraftDirectMeta(account);
    expect(directMeta).toEqual({
      id: 'acc-9',
      acct: 'elena@solarium.demo',
      username: 'elena',
      displayName: 'Elena Rostova',
    });

    const now = 1_700_000_000_000;
    expect(isDraftMediaPotentiallyExpired({ uploadedAt: now - MEDIA_EXPIRY_WARNING_MS - 1000 }, now)).toBe(true);
    expect(isDraftMediaPotentiallyExpired({ uploadedAt: now - 60_000 }, now)).toBe(false);
    expect(isExpiredMediaError(new Error('422 Unprocessable Entity: Media attachment not found'))).toBe(true);
    expect(isExpiredMediaError(new Error('Network timeout'))).toBe(false);
  });
});

describe('Per-account drafts UI flows (ComposerModal, DraftsModal, Quick Compose, Inline Reply, Sessions)', () => {
  const originalIndexedDB = globalThis.indexedDB;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetDraftStoreForTests();
    const { factory } = createMockIndexedDB();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: factory,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDB,
      configurable: true,
      writable: true,
    });
    resetDraftStoreForTests();
  });

  it('saves, restores (with CW, poll, visibility, quote context), and deletes drafts in ComposerModal and DraftsModal', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Open composer from left rail
    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const dialog = await screen.findByRole('dialog', { name: /New Post/i });

    // Fill text, CW, visibility, and poll
    await user.click(within(dialog).getByRole('button', { name: /^Content warning$/i }));
    await user.type(within(dialog).getByLabelText(/Content warning/i), 'Draft spoiler');
    await user.type(within(dialog).getByPlaceholderText(/What’s on your mind/i), 'My saved draft body');
    await user.selectOptions(within(dialog).getByLabelText(/Post visibility/i), 'unlisted');
    await user.click(within(dialog).getByRole('button', { name: /^Poll$/i }));
    await user.type(within(dialog).getByPlaceholderText('Option 1'), 'Coffee');
    await user.type(within(dialog).getByPlaceholderText('Option 2'), 'Tea');

    // Attempt to close dirty composer -> shows 3-option confirmation (not window.confirm)
    const confirmSpy = vi.spyOn(window, 'confirm');
    await user.click(within(dialog).getByRole('button', { name: /Close composer/i }));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/Save this draft before closing/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Keep editing/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^Discard$/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Save draft/i })).toBeInTheDocument();
    confirmSpy.mockRestore();

    // Save draft and close
    await user.click(within(dialog).getByRole('button', { name: /Save draft/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    // Reopen composer -> Drafts button shows badge count 1
    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const dialog2 = await screen.findByRole('dialog', { name: /New Post/i });
    const draftsBtn = await within(dialog2).findByRole('button', { name: /Drafts \(1\)/i });
    await user.click(draftsBtn);

    // DraftsModal opens and lists the saved draft
    const draftsDialog = await screen.findByRole('dialog', { name: /Drafts \(1\)/i });
    expect(within(draftsDialog).getByText(/My saved draft body/i)).toBeInTheDocument();
    expect(within(draftsDialog).getByText(/Content warning: Draft spoiler/i)).toBeInTheDocument();
    expect(within(draftsDialog).getByText(/^Quiet public$/i)).toBeInTheDocument();

    // Restore the draft
    await user.click(within(draftsDialog).getByRole('button', { name: /Restore/i }));
    const restoredDialog = await screen.findByRole('dialog', { name: /New Post/i });
    expect((within(restoredDialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement).value).toBe(
      'My saved draft body',
    );
    expect((within(restoredDialog).getByLabelText(/Content warning/i) as HTMLInputElement).value).toBe('Draft spoiler');
    expect((within(restoredDialog).getByLabelText(/Post visibility/i) as HTMLSelectElement).value).toBe('unlisted');
    expect((within(restoredDialog).getByPlaceholderText('Option 1') as HTMLInputElement).value).toBe('Coffee');
    expect((within(restoredDialog).getByPlaceholderText('Option 2') as HTMLInputElement).value).toBe('Tea');

    // Publish the restored draft -> removes it from IndexedDB and clears count
    await user.click(within(restoredDialog).getByRole('button', { name: /^Publish$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });
    expect(await countDrafts('demo:solarium.demo')).toBe(0);
  }, 15_000);

  it('persists Quick Compose across reload, clears on publish, and transfers without duplicate on Full editor', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const quickInput = screen.getByLabelText(/Write a quick post/i) as HTMLTextAreaElement;
    await user.type(quickInput, 'Persisted quick compose text');

    // Wait for debounced auto-save
    await waitFor(
      async () => {
        const saved = await getDraft('demo:solarium.demo', QUICK_DRAFT_ID);
        expect(saved?.text).toBe('Persisted quick compose text');
      },
      { timeout: 2000 },
    );

    // Simulate full page reload by unmounting and remounting <App />
    unmount();
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const reloadedQuickInput = screen.getByLabelText(/Write a quick post/i) as HTMLTextAreaElement;
    await waitFor(() => {
      expect(reloadedQuickInput.value).toBe('Persisted quick compose text');
    });

    // Click "Full editor" -> transfers text without clearing Quick Compose or creating a duplicate
    const quickSection = reloadedQuickInput.closest('section')!;
    await user.click(within(quickSection).getByRole('button', { name: /Full editor/i }));

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    expect((within(dialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement).value).toBe(
      'Persisted quick compose text',
    );
    expect(reloadedQuickInput.value).toBe('Persisted quick compose text');

    await waitFor(async () => {
      const quickDraft = await getDraft('demo:solarium.demo', QUICK_DRAFT_ID);
      expect(quickDraft?.text).toBe('Persisted quick compose text');
      // Only the single shared draft exists (no duplicate created)
      expect(await countDrafts('demo:solarium.demo')).toBe(1);
    });

    // Closing the full editor without publishing preserves the Quick Compose draft
    await user.click(within(dialog).getByRole('button', { name: /Close composer/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });
    expect(reloadedQuickInput.value).toBe('Persisted quick compose text');
    expect((await getDraft('demo:solarium.demo', QUICK_DRAFT_ID))?.text).toBe(
      'Persisted quick compose text',
    );

    // Reopening Full editor and publishing clears the source Quick Compose draft
    await user.click(within(quickSection).getByRole('button', { name: /Full editor/i }));
    const dialog2 = await screen.findByRole('dialog', { name: /New Post/i });
    await user.click(within(dialog2).getByRole('button', { name: /^Publish$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });
    await waitFor(async () => {
      expect(reloadedQuickInput.value).toBe('');
      expect(await getDraft('demo:solarium.demo', QUICK_DRAFT_ID)).toBeNull();
      expect(await countDrafts('demo:solarium.demo')).toBe(0);
    });
  }, 15_000);

  it('persists inline thread reply keyed by target status ID and clears on publish', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const feed = screen.getByRole('region', { name: 'Home' });
    const firstCard = within(feed).getAllByRole('article')[0];
    await user.click(within(firstCard).getByRole('button', { name: /^Reply \d+$/i }));

    const threadRegion = await screen.findByRole('region', { name: /Thread Inspector/i });
    const inlineReply = await within(threadRegion).findByRole('region', { name: /Reply to thread/i });
    const replyBox = within(inlineReply).getByRole('combobox', { name: /Reply/i }) as HTMLTextAreaElement;

    await waitFor(() => {
      expect(replyBox.value).toMatch(/^@[\w.@+-]+\s$/);
    });
    await user.type(replyBox, 'Draft inline reply surviving reload');

    // Wait for debounced auto-save
    await waitFor(
      async () => {
        const all = await listDrafts('demo:solarium.demo');
        expect(all.some((d) => d.surface === 'inline-reply' && d.text.includes('Draft inline reply surviving reload'))).toBe(true);
      },
      { timeout: 2000 },
    );

    const savedInline = (await listDrafts('demo:solarium.demo')).find((d) => d.surface === 'inline-reply')!;
    const targetId = savedInline.replyTo!.id;
    expect(savedInline.id).toBe(inlineReplyDraftId(targetId));

    // Unmount and remount, reopen same thread -> inline reply draft is restored
    unmount();
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });
    const feed2 = await screen.findByRole('region', { name: 'Home' });
    await waitFor(() => {
      expect(within(feed2).getAllByRole('article').length).toBeGreaterThan(0);
    });
    await user.click(within(within(feed2).getAllByRole('article')[0]).getByRole('button', { name: /^Reply \d+$/i }));
    const threadRegion2 = await screen.findByRole('region', { name: /Thread Inspector/i });
    const inlineReply2 = await within(threadRegion2).findByRole('region', { name: /Reply to thread/i });
    const replyBox2 = within(inlineReply2).getByRole('combobox', { name: /Reply/i }) as HTMLTextAreaElement;

    await waitFor(() => {
      expect(replyBox2.value).toContain('Draft inline reply surviving reload');
    });

    // Publish inline reply -> deletes the draft
    await user.click(within(inlineReply2).getByRole('button', { name: /^Reply$/i }));
    await waitFor(async () => {
      expect(await getDraft('demo:solarium.demo', inlineReplyDraftId(targetId))).toBeNull();
    });
  }, 15_000);

  it('warns on expired media in restored drafts, excludes post editing from drafts, isolates accounts on switchSession, and cleans up on removeSession', async () => {
    const user = userEvent.setup();

    const sessionA = 'demo:solarium.demo';
    const sessionB = 'oauth:other.example:202';

    // Seed two sessions in localStorage so switchSession and removeSession can be exercised
    localStorage.setItem(
      'solarium:sessions:v1',
      JSON.stringify([
        {
          id: sessionA,
          instance: 'solarium.demo',
          accessToken: 'demo-token',
          mode: 'demo',
        },
        {
          id: sessionB,
          instance: 'other.example',
          accessToken: 'tok-b',
          mode: 'oauth',
        },
      ]),
    );
    localStorage.setItem('solarium:active-session:v1', sessionA);

    // Pre-populate drafts for Account A (with an expired media item) and Account B
    const oldMediaDraft = await saveDraft(
      makeDraftInput({
        id: 'composer:expired-media',
        sessionId: sessionA,
        text: 'Post with old image',
        media: [
          {
            id: 'media-old-1',
            type: 'image',
            previewUrl: 'https://example.invalid/old.png',
            description: 'Old photo',
            focus: null,
            uploadedAt: Date.now() - MEDIA_EXPIRY_WARNING_MS - 3600_000,
          },
        ],
      }),
    );
    await saveDraft(
      makeDraftInput({
        id: 'composer:account-b-only',
        sessionId: sessionB,
        text: 'Secret draft for Account B',
      }),
    );

    let ctxRef: ReturnType<typeof useApp> | null = null;
    const Harness: React.FC = () => {
      const app = useApp();
      ctxRef = app;
      return (
        <>
          <ComposerModal />
          <DraftsModal />
        </>
      );
    };

    render(
      <AppProvider>
        <Harness />
      </AppProvider>,
    );

    // Wait for demo client to initialize and draftCount to reflect Account A only (1, not 2)
    await waitFor(() => {
      expect(ctxRef?.client?.isAuthenticated).toBe(true);
      expect(ctxRef?.draftCount).toBe(1);
    });

    // Open DraftsModal -> shows only Account A's draft, never Account B's
    act(() => {
      ctxRef!.setDraftsModalOpen(true);
    });
    const draftsDialog = await screen.findByRole('dialog', { name: /Drafts \(1\)/i });
    expect(within(draftsDialog).getByText(/Post with old image/i)).toBeInTheDocument();
    expect(within(draftsDialog).queryByText(/Secret draft for Account B/i)).not.toBeInTheDocument();

    // Restore expired-media draft -> displays expired media warning and allows removing expired attachments
    await user.click(within(draftsDialog).getByRole('button', { name: /Restore/i }));
    const composerDialog = await screen.findByRole('dialog', { name: /New Post/i });
    expect(within(composerDialog).getByText(/may have expired on the server/i)).toBeInTheDocument();
    await user.click(within(composerDialog).getByRole('button', { name: /Remove expired attachments/i }));
    expect(within(composerDialog).queryByText(/may have expired on the server/i)).not.toBeInTheDocument();

    // Close composer cleanly (save updated draft)
    await user.click(within(composerDialog).getByRole('button', { name: /Close composer/i }));
    await user.click(within(composerDialog).getByRole('button', { name: /Save draft/i }));

    // Verify editStatus is excluded from standalone draft creation
    const editStatus: Status = {
      id: 'edit-99',
      created_at: '2026-01-01T00:00:00Z',
      in_reply_to_id: null,
      in_reply_to_account_id: null,
      sensitive: false,
      spoiler_text: '',
      visibility: 'public',
      language: 'en',
      uri: 'https://solarium.demo/statuses/edit-99',
      url: 'https://solarium.demo/@elena/edit-99',
      replies_count: 0,
      reblogs_count: 0,
      favourites_count: 0,
      edited_at: null,
      content: '<p>Original published post</p>',
      reblog: null,
      account: {
        id: 'me',
        username: 'me',
        acct: 'me',
        display_name: 'Me',
        locked: false,
        bot: false,
        created_at: '2025-01-01T00:00:00Z',
        note: '',
        url: 'https://solarium.demo/@me',
        avatar: '',
        avatar_static: '',
        header: '',
        header_static: '',
        followers_count: 0,
        following_count: 0,
        statuses_count: 1,
        emojis: [],
        fields: [],
      },
      media_attachments: [],
      mentions: [],
      tags: [],
      emojis: [],
      card: null,
      poll: null,
    };

    act(() => {
      ctxRef!.openComposer({ editStatus });
    });
    const editDialog = await screen.findByRole('dialog', { name: /Edit Post/i });
    const editBox = within(editDialog).getByPlaceholderText(/What’s on your mind/i);
    fireEvent.change(editBox, { target: { value: 'Edited published post text' } });
    // Wait past debounce interval -> still only 1 draft (oldMediaDraft), no new draft created
    await new Promise((r) => setTimeout(r, 400));
    const draftsAfterEdit = await listDrafts(sessionA);
    expect(draftsAfterEdit).toHaveLength(1);
    expect(draftsAfterEdit[0].id).toBe(oldMediaDraft.id);

    act(() => {
      ctxRef!.closeComposer();
    });

    // Switch to Account B -> draftCount reflects Account B (1) and isolated from A
    act(() => {
      ctxRef!.switchSession(sessionB);
    });
    await waitFor(() => {
      expect(ctxRef?.activeSession?.id).toBe(sessionB);
      expect(ctxRef?.draftCount).toBe(1);
    });

    // Remove Account A via removeSession -> deletes all drafts for Account A, leaves Account B intact
    act(() => {
      ctxRef!.removeSession(sessionA);
    });
    await waitFor(async () => {
      expect(await countDrafts(sessionA)).toBe(0);
      expect(await countDrafts(sessionB)).toBe(1);
    });
  }, 15_000);

  it('shows the 3-option close confirmation banner when only a scheduled publish time is set and preserves it on restore', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const dialog = await screen.findByRole('dialog', { name: /New Post/i });

    // Toggle schedule open and set ONLY a scheduled publish time (no body text, CW, media, or poll)
    await user.click(within(dialog).getByRole('button', { name: /^Schedule$/i }));
    const scheduleInput = (await within(dialog).findByLabelText(/Publish at:/i)) as HTMLInputElement;
    const futureValue = '2027-01-15T10:30';
    fireEvent.change(scheduleInput, { target: { value: futureValue } });

    await user.click(within(dialog).getByRole('button', { name: /Close composer/i }));
    expect(within(dialog).getByText(/Save this draft before closing\?/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Keep editing/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^Discard$/i })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /Save draft/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    // Restore from Drafts modal and confirm scheduled time was preserved
    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const dialog2 = await screen.findByRole('dialog', { name: /New Post/i });
    await user.click(await within(dialog2).findByRole('button', { name: /Drafts \(1\)/i }));
    const draftsDialog = await screen.findByRole('dialog', { name: /Drafts \(1\)/i });
    await user.click(within(draftsDialog).getByRole('button', { name: /Restore/i }));

    const restoredDialog = await screen.findByRole('dialog', { name: /New Post/i });
    const restoredScheduleInput = (await within(restoredDialog).findByLabelText(
      /Publish at:/i,
    )) as HTMLInputElement;
    expect(restoredScheduleInput.value).toBe(futureValue);
  }, 15_000);

  it('uses the themed ConfirmDialog when clearing all drafts in DraftsModal', async () => {
    const sessionA = 'demo:solarium.demo';
    await saveDraft(
      makeDraftInput({ id: 'composer:one', sessionId: sessionA, text: 'First draft to clear' }),
    );
    await saveDraft(
      makeDraftInput({ id: 'composer:two', sessionId: sessionA, text: 'Second draft to clear' }),
    );

    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.click(await within(dialog).findByRole('button', { name: /Drafts \(2\)/i }));

    const draftsDialog = await screen.findByRole('dialog', { name: /Drafts \(2\)/i });
    await user.click(within(draftsDialog).getByRole('button', { name: /Clear all/i }));

    const confirmAlert = await screen.findByRole('alertdialog', {
      name: /Delete all 2 saved drafts\?/i,
    });
    await user.click(within(confirmAlert).getByRole('button', { name: /Delete all drafts/i }));

    await waitFor(async () => {
      expect(await countDrafts(sessionA)).toBe(0);
      expect(within(draftsDialog).getByText(/No saved drafts for this account/i)).toBeInTheDocument();
    });
  }, 15_000);

  it('keeps Drafts out of main navigation menus and exposes live badges in ComposerModal, Quick Compose, and SettingsView (and hides them in guest mode)', async () => {
    const sessionA = 'demo:solarium.demo';
    await saveDraft(
      makeDraftInput({ id: 'composer:workspace-1', sessionId: sessionA, text: 'Workspace draft one' }),
    );

    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // 1. Main navigation (LeftRail & mobile nav) does not expose a dedicated Drafts entry
    const leftRail = screen.getByRole('complementary', { name: /Primary navigation and timeline controls/i });
    expect(within(leftRail).queryByRole('button', { name: /Drafts/i })).not.toBeInTheDocument();
    const mobileNav = screen.getByRole('navigation', { name: /Mobile navigation/i });
    expect(within(mobileNav).queryByRole('button', { name: /Drafts/i })).not.toBeInTheDocument();
    const mobileMenuBtn = screen.getByRole('button', {
      name: /^Open navigation menu and timeline filters$/i,
    });
    expect(mobileMenuBtn).toBeInTheDocument();

    // 2. RightRail Quick Compose Drafts button shows live count 1 and opens DraftsModal directly
    const quickSection = screen.getByRole('region', { name: /Quick post composer/i });
    const quickDraftsBtn = await within(quickSection).findByRole('button', { name: /^Drafts \(1\)$/i });
    await user.click(quickDraftsBtn);
    let draftsDialog = await screen.findByRole('dialog', { name: /Drafts \(1\)/i });
    expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    await user.click(within(draftsDialog).getByRole('button', { name: /Close drafts/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Drafts \(1\)/i })).not.toBeInTheDocument();
    });

    // 3. ComposerModal header exposes Drafts with live count 1 and opens DraftsModal
    await user.click(within(leftRail).getByRole('button', { name: /^New Post$/i }));
    const composerDialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.click(await within(composerDialog).findByRole('button', { name: /^Drafts \(1\)$/i }));
    draftsDialog = await screen.findByRole('dialog', { name: /Drafts \(1\)/i });
    await user.click(within(draftsDialog).getByRole('button', { name: /Close drafts/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Drafts \(1\)/i })).not.toBeInTheDocument();
    });

    // 4. Live count updates immediately across surfaces when another draft is saved
    await act(async () => {
      await saveDraft(
        makeDraftInput({ id: 'composer:workspace-2', sessionId: sessionA, text: 'Workspace draft two' }),
      );
    });
    await waitFor(() => {
      expect(within(quickSection).getByRole('button', { name: /^Drafts \(2\)$/i })).toBeInTheDocument();
    });

    // 5. Account Settings Profile & Queue exposes Manage drafts with live count 2
    await user.click(within(leftRail).getByRole('button', { name: /^Settings$/i }));
    const accountTab = await screen.findByRole('tab', { name: /Account/i });
    await user.click(accountTab);
    const manageDraftsBtn = await screen.findByRole('button', { name: /^Manage drafts \(2\)$/i });
    await user.click(manageDraftsBtn);
    draftsDialog = await screen.findByRole('dialog', { name: /Drafts \(2\)/i });
    expect(within(draftsDialog).getByText(/Workspace draft two/i)).toBeInTheDocument();
    await user.click(within(draftsDialog).getByRole('button', { name: /Close drafts/i }));

    // 6. Signed-out public guest mode hides Drafts triggers
    unmount();
    localStorage.clear();
    localStorage.setItem(
      'solarium:sessions:v1',
      JSON.stringify([
        {
          id: 'public:mastodon.social',
          instance: 'mastodon.social',
          accessToken: '',
          mode: 'public',
        },
      ]),
    );
    localStorage.setItem('solarium:active-session:v1', 'public:mastodon.social');

    render(<App />);
    const guestLeftRail = await screen.findByRole('complementary', {
      name: /Primary navigation and timeline controls/i,
    });
    expect(within(guestLeftRail).queryByRole('button', { name: /Drafts/i })).not.toBeInTheDocument();
    const guestMobileNav = screen.getByRole('navigation', { name: /Mobile navigation/i });
    expect(within(guestMobileNav).queryByRole('button', { name: /Drafts/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Quick post composer/i })).not.toBeInTheDocument();
  }, 15_000);

  it('syncs restored quick draft edits from ComposerModal back to RightRail without an auto-save loop', async () => {
    const sessionA = 'demo:solarium.demo';
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Type in Quick Compose and wait for auto-save
    const quickInput = screen.getByLabelText(/Write a quick post/i) as HTMLTextAreaElement;
    await user.type(quickInput, 'Original quick text');
    await waitFor(
      async () => {
        expect((await getDraft(sessionA, QUICK_DRAFT_ID))?.text).toBe('Original quick text');
      },
      { timeout: 2000 },
    );

    // Open DraftsModal from Quick Compose header and restore the quick draft into ComposerModal
    const quickSection = screen.getByRole('region', { name: /Quick post composer/i });
    await user.click(within(quickSection).getByRole('button', { name: /^Drafts \(1\)$/i }));
    const draftsDialog = await screen.findByRole('dialog', { name: /Drafts \(1\)/i });
    await user.click(within(draftsDialog).getByRole('button', { name: /Restore/i }));

    const composerDialog = await screen.findByRole('dialog', { name: /New Post/i });
    const composerTextarea = within(composerDialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement;
    expect(composerTextarea.value).toBe('Original quick text');

    // Track save events emitted for QUICK_DRAFT_ID
    let quickSaveCount = 0;
    const unsubscribe = subscribeDraftChanges((ev) => {
      if (ev.type === 'save' && ev.sessionId === sessionA && ev.draftId === QUICK_DRAFT_ID) {
        quickSaveCount += 1;
      }
    });

    try {
      // Edit in ComposerModal and save via Close -> Save draft
      fireEvent.change(composerTextarea, { target: { value: 'Updated quick text from composer' } });
      await user.click(within(composerDialog).getByRole('button', { name: /Close composer/i }));
      await user.click(within(composerDialog).getByRole('button', { name: /Save draft/i }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
      });

      // RightRail Quick Compose immediately reflects updated text without reload
      await waitFor(() => {
        expect(quickInput.value).toBe('Updated quick text from composer');
      });

      const savesAfterSync = quickSaveCount;
      expect(savesAfterSync).toBeGreaterThanOrEqual(1);

      // Wait past Quick Compose's 300ms debounce to confirm zero write-back loop
      await new Promise((r) => setTimeout(r, 450));
      expect(quickSaveCount).toBe(savesAfterSync);

      // Deleting the quick draft still clears RightRail Quick Compose
      await act(async () => {
        await deleteDraft(sessionA, QUICK_DRAFT_ID);
      });
      await waitFor(() => {
        expect(quickInput.value).toBe('');
      });
    } finally {
      unsubscribe();
    }
  }, 15_000);

  it('syncs restored inline-reply draft edits from ComposerModal back to ContextualInspector without an auto-save loop', async () => {
    const sessionA = 'demo:solarium.demo';
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Open thread inspector and write an inline reply draft
    const feed = screen.getByRole('region', { name: 'Home' });
    const firstCard = within(feed).getAllByRole('article')[0];
    await user.click(within(firstCard).getByRole('button', { name: /^Reply \d+$/i }));

    const threadRegion = await screen.findByRole('region', { name: /Thread Inspector/i });
    const inlineReply = await within(threadRegion).findByRole('region', { name: /Reply to thread/i });
    const replyBox = within(inlineReply).getByRole('combobox', { name: /Reply/i }) as HTMLTextAreaElement;

    await waitFor(() => {
      expect(replyBox.value).toMatch(/^@[\w.@+-]+\s$/);
    });
    const mentionPrefix = replyBox.value;
    await user.type(replyBox, 'Initial inline reply draft');

    let inlineDraftId = '';
    await waitFor(
      async () => {
        const saved = (await listDrafts(sessionA)).find((d) => d.surface === 'inline-reply');
        expect(saved?.text).toContain('Initial inline reply draft');
        inlineDraftId = saved!.id;
      },
      { timeout: 2000 },
    );

    // Open DraftsModal from ComposerModal and restore the inline-reply draft while Thread Inspector stays open
    const leftRail = screen.getByRole('complementary', { name: /Primary navigation and timeline controls/i });
    await user.click(within(leftRail).getByRole('button', { name: /^New Post$/i }));
    const initialComposer = await screen.findByRole('dialog', { name: /New Post/i });
    await user.click(within(initialComposer).getByRole('button', { name: /^Drafts \(1\)$/i }));
    const draftsDialog = await screen.findByRole('dialog', { name: /Drafts \(1\)/i });
    await user.click(within(draftsDialog).getByRole('button', { name: /Restore/i }));

    const composerDialog = await screen.findByRole('dialog', { name: /Reply to @/i });
    const composerTextarea = within(composerDialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement;

    let inlineSaveCount = 0;
    const unsubscribe = subscribeDraftChanges((ev) => {
      if (ev.type === 'save' && ev.sessionId === sessionA && ev.draftId === inlineDraftId) {
        inlineSaveCount += 1;
      }
    });

    try {
      const updatedReply = `${mentionPrefix}Updated inline reply from composer`;
      fireEvent.change(composerTextarea, { target: { value: updatedReply } });

      // Wait for ComposerModal's debounced auto-save to sync into ContextualInspector
      await waitFor(
        () => {
          expect(replyBox.value).toBe(updatedReply);
        },
        { timeout: 2000 },
      );

      // Close ComposerModal cleanly
      await user.click(within(composerDialog).getByRole('button', { name: /Close composer/i }));
      await user.click(within(composerDialog).getByRole('button', { name: /Save draft/i }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: /Reply to @/i })).not.toBeInTheDocument();
      });

      const savesAfterSync = inlineSaveCount;
      expect(savesAfterSync).toBeGreaterThanOrEqual(1);

      // Wait past ContextualInspector's 300ms debounce to verify zero write-back loop
      await new Promise((r) => setTimeout(r, 450));
      expect(inlineSaveCount).toBe(savesAfterSync);

      // Deleting the inline draft still clears ContextualInspector's reply box
      await act(async () => {
        await deleteDraft(sessionA, inlineDraftId);
      });
      await waitFor(() => {
        expect(replyBox.value).toBe('');
      });
    } finally {
      unsubscribe();
    }
  }, 15_000);
});
