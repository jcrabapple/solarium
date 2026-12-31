import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  DEFAULT_REMOTE_CONTEXT_TIMEOUT_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  RestMastodonClient,
  createAbortError,
  isAbortError,
  type IMastodonClient,
} from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import { detectCapabilities } from '../api/capabilities';
import type { Account, Status } from '../api/types';

const mockUseApp = vi.fn();
const mockUseAppCore = vi.fn();
const mockUseAppActions = vi.fn();
const mockUseAppOverlays = vi.fn();

vi.mock('../state/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../state/AppContext')>();
  return {
    ...actual,
    useApp: () => mockUseApp(),
    useAppCore: () => mockUseAppCore(),
    useAppSession: () => mockUseAppCore(),
    useAppDirectory: () => mockUseAppCore(),
    useAppPrefs: () => mockUseAppCore(),
    useAppNavigation: () => mockUseAppCore(),
    useAppActions: () => mockUseAppActions(),
    useAppOverlays: () => mockUseAppOverlays(),
    useAppInspector: () => mockUseAppOverlays(),
    useAppDrawers: () => mockUseAppOverlays(),
    useAppDraftCount: () => mockUseAppOverlays(),
    useAppModals: () => mockUseAppOverlays(),
  };
});

import { MentionTextarea } from '../components/MentionTextarea';
import { RightRail } from '../components/RightRail';
import { SearchView } from '../components/SearchView';
import { TimelineView } from '../components/TimelineView';
import { ContextualInspector } from '../components/ContextualInspector';

const BASE_PREFS = {
  theme: 'sunroom' as const,
  accent: 'terracotta' as const,
  fontScale: 'md' as const,
  groupBoosts: true,
  hideBoosts: false,
  hideReplies: false,
  onlyMedia: false,
  reduceMotion: false,
  followSystemMotion: false,
  enableKeyboardShortcuts: true,
  requireAltReminder: true,
  alwaysShowAltText: false,
  autoExpandCW: false,
  confirmBeforeBoost: false,
  defaultBoostVisibility: 'public' as const,
  translationTargetLang: 'en',
  alwaysOfferTranslate: false,
  timeFormat: 'relative' as const,
  streamingEnabled: false,
  newPostsBehavior: 'bar' as const,
  infiniteScroll: false,
  autoplayGifs: true,
  defaultNotifTab: 'all' as const,
  defaultMuteDuration: 0,
  defaultMuteNotifications: true,
  pinTrending: false,
  fediscrobbleEnabled: false,
  fediscrobbleShowOnPosts: false,
  fediscrobbleOriginalPostsOnly: true,
  fediscrobbleShowOnProfiles: false,
  fediscrobbleShowArtwork: false,
  fediscrobbleRequireVerified: true,
  fediscrobbleFollowingOnly: false,
};

function makeAccount(id: string, username: string): Account {
  return {
    id,
    username,
    acct: `${username}@remote.example`,
    display_name: username,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '',
    url: `https://remote.example/@${username}`,
    avatar: 'https://remote.example/avatar.png',
    avatar_static: 'https://remote.example/avatar.png',
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 10,
    statuses_count: 5,
    emojis: [],
    fields: [],
  };
}

function makeRemoteStatus(id: string, remoteId: string): Status {
  return {
    id,
    created_at: '2026-01-01T12:00:00Z',
    edited_at: null,
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://slow.example/users/alice/statuses/${remoteId}`,
    url: `https://slow.example/@alice/${remoteId}`,
    replies_count: 2,
    reblogs_count: 0,
    favourites_count: 0,
    content: '<p>Hello from a remote server</p>',
    reblog: null,
    account: makeAccount('acc-remote', 'alice'),
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    favourited: false,
    reblogged: false,
    bookmarked: false,
    muted: false,
  };
}

function setupAppMocks(
  client: IMastodonClient,
  overrides: Record<string, unknown> = {},
) {
  const announce = vi.fn();
  const ctx = {
    client,
    activeSession: { id: 'sess-1', instance: 'mastodon.example', mode: 'oauth' as const },
    currentAccount: null,
    capabilities: detectCapabilities(null),
    capabilitiesReady: true,
    prefs: BASE_PREFS,
    timelineVersion: 0,
    mentionDirectory: [],
    inspector: null,
    inspectorHistory: [],
    popInspector: vi.fn(),
    notifyReplyCreated: vi.fn(),
    route: { view: 'home' as const },
    navigate: vi.fn(),
    announce,
    openInspector: vi.fn(),
    closeInspector: vi.fn(),
    openComposer: vi.fn(),
    openShortcuts: vi.fn(),
    setTheme: vi.fn(),
    updatePrefs: vi.fn(),
    bumpTimeline: vi.fn(),
    subscribeUserStream: vi.fn(() => () => {}),
    subscribeReplyCreated: vi.fn(() => () => {}),
    confirm: vi.fn(async () => true),
    ...overrides,
  };
  mockUseApp.mockReturnValue(ctx);
  mockUseAppCore.mockReturnValue(ctx);
  mockUseAppActions.mockReturnValue(ctx);
  mockUseAppOverlays.mockReturnValue(ctx);
  return { ctx, announce };
}

function createAbortAwareFetchHarness(
  delayMs: number,
  payloadFactory: (url: string) => unknown,
) {
  const stats = { started: 0, aborted: 0, completed: 0, jsonParseCalls: 0 };
  const origParse = JSON.parse;
  vi.spyOn(JSON, 'parse').mockImplementation((...args) => {
    stats.jsonParseCalls += 1;
    return origParse(...args);
  });

  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    stats.started += 1;
    return new Promise<Response>((resolve, reject) => {
      if (init?.signal?.aborted) {
        stats.aborted += 1;
        reject(createAbortError());
        return;
      }
      const timer = globalThis.setTimeout(() => {
        init?.signal?.removeEventListener('abort', onAbort);
        stats.completed += 1;
        resolve(
          new Response(JSON.stringify(payloadFactory(url)), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }, delayMs);
      const onAbort = () => {
        globalThis.clearTimeout(timer);
        stats.aborted += 1;
        reject(createAbortError());
      };
      init?.signal?.addEventListener('abort', onAbort, { once: true });
    });
  });

  return stats;
}

describe('RestMastodonClient AbortSignal propagation and timeouts', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('forwards caller AbortSignal and aborts all updated read methods before JSON.parse', async () => {
    const client = new RestMastodonClient('mastodon.example', 'token-123');
    const parseSpy = vi.spyOn(JSON, 'parse');

    const cases: Array<{
      name: string;
      invoke: (signal: AbortSignal) => Promise<unknown>;
    }> = [
      { name: 'search', invoke: (signal) => client.search('solarium', { signal }) },
      { name: 'searchAccounts', invoke: (signal) => client.searchAccounts('alice', { signal }) },
      { name: 'getTimelinePage', invoke: (signal) => client.getTimelinePage('home', { signal }) },
      { name: 'getTimeline', invoke: (signal) => client.getTimeline('local', { signal }) },
      {
        name: 'fetchRemoteContext',
        invoke: (signal) => client.fetchRemoteContext('slow.example', '42', { signal }),
      },
      { name: 'getTrendingTags', invoke: (signal) => client.getTrendingTags({ signal }) },
      { name: 'getTrendingLinks', invoke: (signal) => client.getTrendingLinks({ signal }) },
    ];

    for (const c of cases) {
      let seenSignal: AbortSignal | null | undefined;
      vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_input, init) => {
        seenSignal = init?.signal;
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(createAbortError()), { once: true });
        });
      });

      const controller = new AbortController();
      const pending = c.invoke(controller.signal);
      expect(seenSignal, `${c.name} should pass an AbortSignal to fetch`).toBeDefined();
      expect(seenSignal?.aborted).toBe(false);

      controller.abort();
      expect(seenSignal?.aborted, `${c.name} signal should abort when caller aborts`).toBe(true);

      await expect(pending).rejects.toSatisfy((err: unknown) => isAbortError(err));
    }

    expect(parseSpy).not.toHaveBeenCalled();
  });

  it('applies default 15s timeout in requestWithMeta, supports overrides/disabling, and clears timers in finally', async () => {
    vi.useFakeTimers();
    const client = new RestMastodonClient('mastodon.example', 'token-123');

    // Default 15s timeout rejects with TimeoutError (not AbortError)
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(createAbortError()), { once: true });
      });
    });

    const defaultPromise = client.getTrendingTags();
    const defaultExpectation = expect(defaultPromise).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(DEFAULT_REQUEST_TIMEOUT_MS - 1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await defaultExpectation;
    expect(vi.getTimerCount()).toBe(0);

    // Custom shorter timeout override
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(createAbortError()), { once: true });
      });
    });
    const shortPromise = client.search('fast', { timeoutMs: 250 });
    const shortExpectation = expect(shortPromise).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(250);
    await shortExpectation;
    expect(vi.getTimerCount()).toBe(0);

    // Disabled timeout (timeoutMs: 0) does not schedule a timer
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    const disabledPromise = client.getTrendingTags({ timeoutMs: 0 });
    expect(vi.getTimerCount()).toBe(0);
    await expect(disabledPromise).resolves.toEqual([]);

    // Successful default request cleans up its timeout timer in finally
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    await expect(client.getTrendingLinks()).resolves.toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('enforces default 8s timeout on stalled fetchRemoteContext and rejects with TimeoutError', async () => {
    vi.useFakeTimers();
    const client = new RestMastodonClient('mastodon.example', 'token-123');
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(createAbortError()), { once: true });
      });
    });

    const start = Date.now();
    let settledAt: number | null = null;
    let caughtError: unknown = null;

    const pending = client.fetchRemoteContext('slow.example', '999').catch((err) => {
      settledAt = Date.now() - start;
      caughtError = err;
    });

    await vi.advanceTimersByTimeAsync(DEFAULT_REMOTE_CONTEXT_TIMEOUT_MS);
    await pending;

    expect(settledAt).toBe(DEFAULT_REMOTE_CONTEXT_TIMEOUT_MS);
    expect(caughtError).toBeInstanceOf(Error);
    expect((caughtError as Error).name).toBe('TimeoutError');
    expect(isAbortError(caughtError)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps searchAccounts returning [] on non-abort errors while rethrowing AbortError', async () => {
    const client = new RestMastodonClient('mastodon.example', 'token-123');

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(client.searchAccounts('alice')).resolves.toEqual([]);

    const controller = new AbortController();
    controller.abort();
    await expect(
      client.searchAccounts('alice', { signal: controller.signal }),
    ).rejects.toSatisfy((err: unknown) => isAbortError(err));
  });

  it('allows uploadMedia to run beyond the 15s default read timeout while still honoring AbortSignal', async () => {
    vi.useFakeTimers();
    const client = new RestMastodonClient('mastodon.example', 'token-123');
    const controller = new AbortController();

    vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(createAbortError()), { once: true });
      });
    });

    const file = new File(['video-bytes'], 'clip.mp4', { type: 'video/mp4' });
    let settled = false;
    const uploadPromise = client
      .uploadMedia(file, undefined, { signal: controller.signal })
      .then(() => {
        settled = true;
      })
      .catch((err) => {
        settled = true;
        throw err;
      });

    await vi.advanceTimersByTimeAsync(DEFAULT_REQUEST_TIMEOUT_MS + 5_000);
    expect(settled).toBe(false);

    controller.abort();
    await expect(uploadPromise).rejects.toSatisfy((err: unknown) => isAbortError(err));
  });
});

describe('DemoMastodonClient AbortSignal support', () => {
  it('rejects with AbortError when called with an aborted signal across all updated read methods', async () => {
    const demo = new DemoMastodonClient();
    const controller = new AbortController();
    controller.abort();
    const opts = { signal: controller.signal };

    await expect(demo.search('mastodon', opts)).rejects.toSatisfy(isAbortError);
    await expect(demo.searchAccounts('elena', opts)).rejects.toSatisfy(isAbortError);
    await expect(demo.getTimeline('home', opts)).rejects.toSatisfy(isAbortError);
    await expect(demo.getTimelinePage('home', opts)).rejects.toSatisfy(isAbortError);
    await expect(demo.fetchRemoteContext('typo.social', '101', opts)).rejects.toSatisfy(isAbortError);
    await expect(demo.getTrendingTags(opts)).rejects.toSatisfy(isAbortError);
    await expect(demo.getTrendingLinks(opts)).rejects.toSatisfy(isAbortError);
  });
});

describe('UI component AbortController cancellation and timeout handling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('MentionTextarea aborts superseded searches across a 5-keystroke burst and does not cache aborted queries', async () => {
    vi.useFakeTimers();
    const client = new RestMastodonClient('mastodon.example', 'token-123');
    setupAppMocks(client);

    const alice = makeAccount('acc-alice', 'alice');
    const stats = createAbortAwareFetchHarness(300, () => [alice]);

    const { rerender, unmount } = render(
      <MentionTextarea value="" onChange={() => {}} ariaLabel="mention-input" />,
    );

    for (const val of ['@a', '@al', '@ali', '@alic', '@alice']) {
      rerender(<MentionTextarea value={val} onChange={() => {}} ariaLabel="mention-input" />);
      const ta = screen.getByLabelText('mention-input') as HTMLTextAreaElement;
      ta.setSelectionRange(val.length, val.length);
      fireEvent.select(ta);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(150);
      });
    }

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    // 5 keystrokes * 2 parallel searchAccounts calls = 10 started; 8 superseded aborted, only 2 complete
    expect(stats.started).toBe(10);
    expect(stats.aborted).toBe(8);
    expect(stats.completed).toBe(2);
    expect(stats.jsonParseCalls).toBe(2);

    // Re-typing previously aborted query '@al' must NOT hit an empty cache entry; it fetches fresh results
    rerender(<MentionTextarea value="@al" onChange={() => {}} ariaLabel="mention-input" />);
    const ta = screen.getByLabelText('mention-input') as HTMLTextAreaElement;
    ta.setSelectionRange(3, 3);
    fireEvent.select(ta);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(stats.started).toBe(12);
    expect(stats.completed).toBe(4);
    unmount();
  });

  it('RightRail aborts superseded instant searches across a 5-keystroke burst without error banners and aborts trending on unmount', async () => {
    vi.useFakeTimers();
    const client = new RestMastodonClient('mastodon.example', 'token-123');
    setupAppMocks(client);

    const stats = createAbortAwareFetchHarness(350, () => ({
      accounts: [],
      statuses: [],
      hashtags: [],
    }));

    const { unmount } = render(<RightRail />);
    const input = screen.getByRole('searchbox');

    for (const val of ['s', 'so', 'sol', 'sola', 'solar']) {
      fireEvent.change(input, { target: { value: val } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(260);
      });
    }

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });

    expect(stats.started).toBe(5);
    expect(stats.aborted).toBe(4);
    expect(stats.completed).toBe(1);
    expect(stats.jsonParseCalls).toBe(1);
    expect(screen.queryByText(/search failed/i)).not.toBeInTheDocument();
    unmount();

    // Trending requests abort on unmount
    vi.restoreAllMocks();
    setupAppMocks(client, { prefs: { ...BASE_PREFS, pinTrending: true } });
    const trendingStats = createAbortAwareFetchHarness(500, () => []);
    const trendingRender = render(<RightRail />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(trendingStats.started).toBe(2);
    trendingRender.unmount();
    expect(trendingStats.aborted).toBe(2);
    expect(trendingStats.completed).toBe(0);
  });

  it('SearchView aborts superseded searches across a 3-step tab switch without error banners', async () => {
    vi.useFakeTimers();
    const client = new RestMastodonClient('mastodon.example', 'token-123');
    setupAppMocks(client);

    const stats = createAbortAwareFetchHarness(300, () => ({
      accounts: [],
      statuses: [],
      hashtags: [],
    }));

    const { rerender, unmount } = render(<SearchView query="mastodon" tab="all" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    rerender(<SearchView query="mastodon" tab="posts" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    rerender(<SearchView query="mastodon" tab="accounts" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(stats.started).toBe(3);
    expect(stats.aborted).toBe(2);
    expect(stats.completed).toBe(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    unmount();
  });

  it('TimelineView aborts superseded getTimelinePage fetches across a 3-step timeline switch without error banners', async () => {
    vi.useFakeTimers();
    const client = new RestMastodonClient('mastodon.example', 'token-123');
    setupAppMocks(client);

    const stats = createAbortAwareFetchHarness(300, () => []);

    const { rerender, unmount } = render(<TimelineView kind="home" title="Home" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    rerender(<TimelineView kind="local" title="Local" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    rerender(<TimelineView kind="federated" title="Federated" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(stats.started).toBe(3);
    expect(stats.aborted).toBe(2);
    expect(stats.completed).toBe(1);
    expect(stats.jsonParseCalls).toBe(1);
    expect(screen.queryByText(/unable to load timeline/i)).not.toBeInTheDocument();
    unmount();
  });

  it('ContextualInspector shows error state on fetchRemoteContext timeout and silently aborts on thread switch', async () => {
    vi.useFakeTimers();
    const client = new RestMastodonClient('mastodon.example', 'token-123');
    const remotePost1 = makeRemoteStatus('local-1', '101');
    const remotePost2 = makeRemoteStatus('local-2', '202');

    let remoteContextAborted = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/v1/statuses/local-1/context') || url.includes('/api/v1/statuses/local-2/context')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ancestors: [], descendants: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url.includes('/api/v1/statuses/local-1')) {
        return Promise.resolve(
          new Response(JSON.stringify(remotePost1), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url.includes('/api/v1/statuses/local-2')) {
        return Promise.resolve(
          new Response(JSON.stringify(remotePost2), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url.startsWith('https://slow.example/')) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => {
              remoteContextAborted += 1;
              reject(createAbortError());
            },
            { once: true },
          );
        });
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });

    // Part 1: Stalled remote server times out after 8000ms and displays the existing error state
    const { announce } = setupAppMocks(client, {
      inspector: { kind: 'thread', statusId: 'local-1' },
    });

    const { rerender, unmount } = render(<ContextualInspector />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    const fetchBtn = screen.getByTitle(/Fetch missing replies directly from slow\.example/i);
    fireEvent.click(fetchBtn);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEFAULT_REMOTE_CONTEXT_TIMEOUT_MS + 50);
    });

    expect(remoteContextAborted).toBe(1);
    expect(screen.getByText(/Could not reach slow\.example directly/i)).toBeInTheDocument();
    expect(announce).toHaveBeenCalledWith('Could not fetch remote replies from slow.example');

    // Part 2: Switching thread while remote fetch is in flight aborts silently without error or announce
    announce.mockClear();
    fireEvent.click(screen.getByTitle(/Fetch missing replies directly from slow\.example/i));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    // Switch inspector to a different thread
    setupAppMocks(client, {
      inspector: { kind: 'thread', statusId: 'local-2' },
      announce,
    });
    rerender(<ContextualInspector />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(remoteContextAborted).toBe(2);
    expect(announce).not.toHaveBeenCalledWith('Could not fetch remote replies from slow.example');
    expect(screen.queryByText(/Could not reach slow\.example directly/i)).not.toBeInTheDocument();
    unmount();
  });
});
