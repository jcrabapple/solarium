import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  DEFAULT_TOPICS_CONCURRENCY,
  RestMastodonClient,
  createAbortError,
  isAbortError,
  type IMastodonClient,
  type TopicsTimelineOptions,
} from '../api/client';
import { detectCapabilities } from '../api/capabilities';
import type { Account, Status, Tag } from '../api/types';

const mockUseApp = vi.fn();
const mockUseAppCore = vi.fn();
const mockUseAppActions = vi.fn();
const mockUseAppOverlays = vi.fn();
const mockUseAppSession = vi.fn();
const mockUseAppDirectory = vi.fn();
const mockUseAppPrefs = vi.fn();
const mockUseAppNavigation = vi.fn();

vi.mock('../state/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../state/AppContext')>();
  return {
    ...actual,
    useApp: () => mockUseApp(),
    useAppCore: () => mockUseAppCore(),
    useAppActions: () => mockUseAppActions(),
    useAppOverlays: () => mockUseAppOverlays(),
    useAppInspector: () => mockUseAppOverlays(),
    useAppDrawers: () => mockUseAppOverlays(),
    useAppDraftCount: () => mockUseAppOverlays(),
    useAppModals: () => mockUseAppOverlays(),
    useAppSession: () => mockUseAppSession(),
    useAppDirectory: () => mockUseAppDirectory(),
    useAppPrefs: () => mockUseAppPrefs(),
    useAppNavigation: () => mockUseAppNavigation(),
  };
});

import { TopicsView } from '../components/TopicsView';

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

function makeAccount(id = 'acc-1', username = 'alice'): Account {
  return {
    id,
    username,
    acct: `${username}@mastodon.example`,
    display_name: username,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '',
    url: `https://mastodon.example/@${username}`,
    avatar: 'https://mastodon.example/avatar.png',
    avatar_static: 'https://mastodon.example/avatar.png',
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 10,
    statuses_count: 5,
    emojis: [],
    fields: [],
  };
}

function makeStatus(id: string, createdAt: string, tagName: string, content?: string): Status {
  return {
    id,
    created_at: createdAt,
    edited_at: null,
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://mastodon.example/statuses/${id}`,
    url: `https://mastodon.example/@alice/${id}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    content: content ?? `<p>Post ${id} about #${tagName}</p>`,
    reblog: null,
    account: makeAccount(),
    media_attachments: [],
    mentions: [],
    tags: [{ name: tagName, url: `https://mastodon.example/tags/${tagName}` }],
    emojis: [],
    card: null,
    poll: null,
    favourited: false,
    reblogged: false,
    bookmarked: false,
    muted: false,
  };
}

function makeTag(name: string): Tag {
  return {
    name,
    url: `https://mastodon.example/tags/${name}`,
    following: true,
  };
}

function setupAppMocks(client: Partial<IMastodonClient>, sessionId = 'sess-topics-1') {
  const ctx = {
    client: {
      instance: 'mastodon.example',
      isAuthenticated: true,
      mode: 'oauth' as const,
      getFollowedTags: vi.fn().mockResolvedValue([]),
      getTrendingTags: vi.fn().mockResolvedValue([]),
      getTopicsTimeline: vi.fn().mockResolvedValue([]),
      followTag: vi.fn(),
      ...client,
    } as unknown as IMastodonClient,
    activeSession: { id: sessionId, instance: 'mastodon.example', mode: 'oauth' as const },
    currentAccount: null,
    capabilities: detectCapabilities(null),
    capabilitiesReady: true,
    prefs: BASE_PREFS,
    timelineVersion: 0,
    mentionDirectory: [],
    followingAccountIds: new Set<string>(),
    inspector: null,
    inspectorHistory: [],
    popInspector: vi.fn(),
    notifyReplyCreated: vi.fn(),
    route: { view: 'topics' as const },
    navigate: vi.fn(),
    announce: vi.fn(),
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
  };
  mockUseApp.mockReturnValue(ctx);
  mockUseAppCore.mockReturnValue(ctx);
  mockUseAppActions.mockReturnValue(ctx);
  mockUseAppOverlays.mockReturnValue(ctx);
  mockUseAppSession.mockReturnValue(ctx);
  mockUseAppDirectory.mockReturnValue(ctx);
  mockUseAppPrefs.mockReturnValue(ctx);
  mockUseAppNavigation.mockReturnValue(ctx);
  return ctx;
}

describe('RestMastodonClient.getTopicsTimeline bounded concurrency & AbortSignal', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('caps concurrent chunk fetches at 4 for 200 hashtags while preserving 5-tag chunking, deduplication, and descending created_at sort', async () => {
    const client = new RestMastodonClient('mastodon.example', 'token-123');
    const tags = Array.from({ length: 200 }, (_, i) => `tag${i + 1}`);

    let inFlight = 0;
    let peakInFlight = 0;
    let totalRequests = 0;
    const requestedUrls: string[] = [];

    const sharedDup = makeStatus('dup-shared', '2026-01-01T12:00:00Z', 'tag1');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      const idx = ++totalRequests;
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);

      // Yield across microtasks + macrotask so concurrent calls overlap deterministically
      await new Promise((resolve) => setTimeout(resolve, 4));
      inFlight -= 1;

      const ts = new Date(Date.UTC(2026, 0, 1, 0, 0, idx)).toISOString();
      const body: Status[] = [makeStatus(`st-${idx}`, ts, `tag${idx}`)];
      if (idx === 1 || idx === 20) {
        body.push(sharedDup);
      }

      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const statuses = await client.getTopicsTimeline(tags, { max_id: '999', only_media: true });

    expect(totalRequests).toBe(40);
    expect(peakInFlight).toBeLessThanOrEqual(DEFAULT_TOPICS_CONCURRENCY);
    expect(peakInFlight).toBeLessThanOrEqual(4);
    expect(peakInFlight).toBeGreaterThan(1);

    // 40 unique chunk statuses + 1 deduplicated shared status = 41
    expect(statuses).toHaveLength(41);
    expect(statuses.filter((s) => s.id === 'dup-shared')).toHaveLength(1);

    // Descending created_at order
    for (let i = 1; i < statuses.length; i += 1) {
      expect(new Date(statuses[i - 1].created_at).getTime()).toBeGreaterThanOrEqual(
        new Date(statuses[i].created_at).getTime(),
      );
    }

    // Verify 5-tag chunking and query parameters on the first chunk
    const firstUrl = new URL(requestedUrls[0]);
    expect(firstUrl.pathname).toBe('/api/v1/timelines/tag/tag1');
    expect(firstUrl.searchParams.getAll('any[]')).toEqual(['tag2', 'tag3', 'tag4', 'tag5']);
    expect(firstUrl.searchParams.get('max_id')).toBe('999');
    expect(firstUrl.searchParams.get('only_media')).toBe('true');
  });

  it('aborts in-flight chunk requests via AbortSignal and does not dispatch queued chunks', async () => {
    const client = new RestMastodonClient('mastodon.example', 'token-123');
    const tags = Array.from({ length: 100 }, (_, i) => `tag${i + 1}`); // 20 chunks

    let started = 0;
    let aborted = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
      started += 1;
      return new Promise<Response>((_resolve, reject) => {
        if (init?.signal?.aborted) {
          aborted += 1;
          reject(createAbortError());
          return;
        }
        init?.signal?.addEventListener(
          'abort',
          () => {
            aborted += 1;
            reject(createAbortError());
          },
          { once: true },
        );
      });
    });

    const controller = new AbortController();
    const pending = client.getTopicsTimeline(tags, { signal: controller.signal });

    // Wait a tick for the initial bounded pool of 4 chunks to start
    await Promise.resolve();
    expect(started).toBe(4);

    controller.abort();

    let caught: unknown;
    try {
      await pending;
    } catch (err) {
      caught = err;
    }

    expect(isAbortError(caught)).toBe(true);
    expect(aborted).toBe(4);
    // Remaining 16 queued chunks must never have been dispatched
    expect(started).toBe(4);
  });
});

describe('TopicsView modal decoupling, saved-default preloading, and abort cancellation', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('triggers 0 extra getTopicsTimeline calls when opening and closing the filter modal without tag edits', async () => {
    const getFollowedTags = vi.fn().mockResolvedValue([makeTag('rust'), makeTag('typescript')]);
    const getTopicsTimeline = vi
      .fn()
      .mockResolvedValue([makeStatus('p1', '2026-01-02T00:00:00Z', 'rust', '<p>Rust news</p>')]);

    setupAppMocks({ getFollowedTags, getTopicsTimeline });
    render(<TopicsView />);

    await screen.findByText(/Rust news/);
    expect(getTopicsTimeline).toHaveBeenCalledTimes(1);

    // Open filter modal
    fireEvent.click(screen.getByRole('button', { name: /Filters/i }));
    await screen.findByRole('dialog');

    // Close filter modal via Done button
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Open and close again via Close button
    fireEvent.click(screen.getByRole('button', { name: /Filters/i }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Close topics filters' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Must remain strictly 1 call (down from 3+ calls)
    expect(getTopicsTimeline).toHaveBeenCalledTimes(1);
  });

  it('starts getTopicsTimeline immediately on mount before a delayed getFollowedTags resolves when saved defaults exist, and avoids duplicate fetch when all saved tags remain followed', async () => {
    const sessionId = 'sess-preload-1';
    localStorage.setItem(`solarium:topics-default:${sessionId}`, JSON.stringify(['rust', 'typescript']));

    let resolveFollowedTags!: (tags: Tag[]) => void;
    const getFollowedTags = vi.fn(
      () =>
        new Promise<Tag[]>((resolve) => {
          resolveFollowedTags = resolve;
        }),
    );

    const timelineCallOrder: string[] = [];
    const getTopicsTimeline = vi.fn(async (tags: string[]) => {
      timelineCallOrder.push(`timeline:${tags.join(',')}`);
      return [makeStatus('preloaded-1', '2026-01-03T00:00:00Z', 'rust', '<p>Preloaded Rust post</p>')];
    });

    setupAppMocks({ getFollowedTags, getTopicsTimeline }, sessionId);
    render(<TopicsView />);

    // getTopicsTimeline MUST be called before getFollowedTags resolves
    await waitFor(() => {
      expect(getTopicsTimeline).toHaveBeenCalledTimes(1);
    });
    expect(getTopicsTimeline).toHaveBeenCalledWith(
      ['rust', 'typescript'],
      expect.objectContaining({ limit: 30, signal: expect.any(AbortSignal) }),
    );

    // Preloaded post should already render even while getFollowedTags is still pending
    await screen.findByText(/Preloaded Rust post/);

    // Now resolve getFollowedTags with all saved tags still followed
    await act(async () => {
      timelineCallOrder.push('followedTags:resolved');
      resolveFollowedTags([makeTag('rust'), makeTag('typescript'), makeTag('photography')]);
      await Promise.resolve();
    });

    expect(timelineCallOrder).toEqual(['timeline:rust,typescript', 'followedTags:resolved']);
    // No duplicate fetch because reconciled tag set matches preloaded set
    expect(getTopicsTimeline).toHaveBeenCalledTimes(1);
  });

  it('reconciles saved defaults and reloads only when getFollowedTags reveals an unfollowed tag', async () => {
    const sessionId = 'sess-reconcile-1';
    localStorage.setItem(`solarium:topics-default:${sessionId}`, JSON.stringify(['rust', 'removedtag']));

    let resolveFollowedTags!: (tags: Tag[]) => void;
    const getFollowedTags = vi.fn(
      () =>
        new Promise<Tag[]>((resolve) => {
          resolveFollowedTags = resolve;
        }),
    );
    const getTopicsTimeline = vi.fn(async (tags: string[]) => [
      makeStatus(`st-${tags.join('-')}`, '2026-01-03T00:00:00Z', 'rust', `<p>Loaded for ${tags.join(',')}</p>`),
    ]);

    setupAppMocks({ getFollowedTags, getTopicsTimeline }, sessionId);
    render(<TopicsView />);

    await screen.findByText(/Loaded for rust,removedtag/);
    expect(getTopicsTimeline).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFollowedTags([makeTag('rust'), makeTag('typescript')]);
      await Promise.resolve();
    });

    await screen.findByText(/Loaded for rust$/);
    expect(getTopicsTimeline).toHaveBeenCalledTimes(2);
    expect(getTopicsTimeline).toHaveBeenLastCalledWith(
      ['rust'],
      expect.objectContaining({ limit: 30, signal: expect.any(AbortSignal) }),
    );
  });

  it('preserves fallback waiting when no saved default exists, empty state for empty saved defaults, and error display when getFollowedTags rejects', async () => {
    // 1. No saved default (null) -> must wait for getFollowedTags before calling getTopicsTimeline
    let resolveNoDefault!: (tags: Tag[]) => void;
    const getFollowedTagsNull = vi.fn(
      () =>
        new Promise<Tag[]>((resolve) => {
          resolveNoDefault = resolve;
        }),
    );
    const getTopicsTimelineNull = vi
      .fn()
      .mockResolvedValue([makeStatus('all-1', '2026-01-04T00:00:00Z', 'art', '<p>All followed art</p>')]);

    setupAppMocks({ getFollowedTags: getFollowedTagsNull, getTopicsTimeline: getTopicsTimelineNull }, 'sess-null');
    const first = render(<TopicsView />);

    await Promise.resolve();
    expect(getTopicsTimelineNull).not.toHaveBeenCalled();

    await act(async () => {
      resolveNoDefault([makeTag('art')]);
      await Promise.resolve();
    });

    await screen.findByText(/All followed art/);
    expect(getTopicsTimelineNull).toHaveBeenCalledTimes(1);
    first.unmount();

    // 2. Empty saved default ([]) -> renders disabled empty state without calling getTopicsTimeline
    localStorage.setItem('solarium:topics-default:sess-empty', JSON.stringify([]));
    const getFollowedTagsEmpty = vi.fn().mockResolvedValue([makeTag('art')]);
    const getTopicsTimelineEmpty = vi.fn().mockResolvedValue([]);
    setupAppMocks({ getFollowedTags: getFollowedTagsEmpty, getTopicsTimeline: getTopicsTimelineEmpty }, 'sess-empty');
    const second = render(<TopicsView />);

    await screen.findByText(/All hashtags are currently disabled in your filter\./i);
    expect(getTopicsTimelineEmpty).not.toHaveBeenCalled();
    second.unmount();

    // 3. getFollowedTags rejects while saved defaults are loading -> error state is shown and preloaded fetch aborts
    localStorage.setItem('solarium:topics-default:sess-err', JSON.stringify(['rust']));
    let rejectTags!: (err: Error) => void;
    const getFollowedTagsErr = vi.fn(
      () =>
        new Promise<Tag[]>((_resolve, reject) => {
          rejectTags = reject;
        }),
    );
    let capturedSignal: AbortSignal | undefined;
    const getTopicsTimelineErr = vi.fn((_tags: string[], opts?: TopicsTimelineOptions) => {
      capturedSignal = opts?.signal;
      return new Promise<Status[]>((_resolve, reject) => {
        opts?.signal?.addEventListener('abort', () => reject(createAbortError()), { once: true });
      });
    });

    setupAppMocks({ getFollowedTags: getFollowedTagsErr, getTopicsTimeline: getTopicsTimelineErr }, 'sess-err');
    const third = render(<TopicsView />);

    await waitFor(() => {
      expect(getTopicsTimelineErr).toHaveBeenCalledTimes(1);
    });
    expect(capturedSignal?.aborted).toBe(false);

    await act(async () => {
      rejectTags(new Error('Network down'));
      await Promise.resolve();
    });

    await screen.findByText('Topics could not load');
    expect(capturedSignal?.aborted).toBe(true);
    third.unmount();
  });

  it('aborts prior in-flight chunk requests via AbortSignal during rapid hashtag toggles and renders the final selection', async () => {
    vi.useFakeTimers();

    const getFollowedTags = vi.fn().mockResolvedValue([
      makeTag('rust'),
      makeTag('typescript'),
      makeTag('design'),
    ]);

    const requests: Array<{
      tags: string[];
      signal?: AbortSignal;
      resolve: (statuses: Status[]) => void;
    }> = [];

    const getTopicsTimeline = vi.fn((tags: string[], opts?: TopicsTimelineOptions) => {
      return new Promise<Status[]>((resolve, reject) => {
        const entry = { tags: [...tags], signal: opts?.signal, resolve };
        requests.push(entry);
        opts?.signal?.addEventListener('abort', () => reject(createAbortError()), { once: true });
      });
    });

    setupAppMocks({ getFollowedTags, getTopicsTimeline }, 'sess-rapid');
    const { unmount } = render(<TopicsView />);

    // Flush initial mount + getFollowedTags -> initial getTopicsTimeline
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(requests).toHaveLength(1);

    // Resolve initial load so hasLoadedOnceRef becomes true
    await act(async () => {
      requests[0].resolve([
        makeStatus('init-1', '2026-01-01T00:00:00Z', 'rust', '<p>Initial topics post</p>'),
      ]);
      await Promise.resolve();
    });
    expect(screen.getByText(/Initial topics post/)).toBeInTheDocument();

    // Open filter modal (0 extra calls)
    fireEvent.click(screen.getByRole('button', { name: /Filters/i }));
    expect(requests).toHaveLength(1);

    // Toggle #design off -> debounces 300ms -> starts request #2
    fireEvent.click(screen.getByRole('checkbox', { name: '#design' }));
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });
    expect(requests).toHaveLength(2);
    expect(requests[1].tags).toEqual(['rust', 'typescript']);
    expect(requests[1].signal?.aborted).toBe(false);

    // While request #2 is still in flight, rapidly toggle #typescript off -> must abort request #2 immediately
    fireEvent.click(screen.getByRole('checkbox', { name: '#typescript' }));
    expect(requests[1].signal?.aborted).toBe(true);

    // Advance 100ms (still inside 300ms debounce) -> no new request yet
    await act(async () => {
      vi.advanceTimersByTime(100);
      await Promise.resolve();
    });
    expect(requests).toHaveLength(2);

    // Advance remaining 200ms -> request #3 starts for final selection ['rust']
    await act(async () => {
      vi.advanceTimersByTime(200);
      await Promise.resolve();
    });
    expect(requests).toHaveLength(3);
    expect(requests[2].tags).toEqual(['rust']);
    expect(requests[2].signal?.aborted).toBe(false);

    // Resolve final selection
    await act(async () => {
      requests[2].resolve([
        makeStatus('final-1', '2026-01-05T00:00:00Z', 'rust', '<p>Final rust-only selection</p>'),
      ]);
      await Promise.resolve();
    });

    expect(screen.getByText(/Final rust-only selection/)).toBeInTheDocument();
    expect(screen.queryByText(/Initial topics post/)).not.toBeInTheDocument();

    // Trigger another in-flight request and verify unmount aborts it
    fireEvent.click(screen.getByRole('checkbox', { name: '#design' }));
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });
    expect(requests).toHaveLength(4);
    expect(requests[3].signal?.aborted).toBe(false);

    unmount();
    expect(requests[3].signal?.aborted).toBe(true);
  });

  it('benchmark: records before-vs-after metrics for concurrency, modal toggles, and saved-default startup latency', async () => {
    // 1. Baseline vs post-fix peak concurrency for 200 hashtags (40 chunks)
    const tags200 = Array.from({ length: 200 }, (_, i) => `bench${i + 1}`);
    const baselinePeakConcurrency = Math.ceil(tags200.length / 5); // Unbounded Promise.all = 40

    const restClient = new RestMastodonClient('mastodon.example', 'token-bench');
    let activeFetches = 0;
    let postFixPeakConcurrency = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      activeFetches += 1;
      postFixPeakConcurrency = Math.max(postFixPeakConcurrency, activeFetches);
      await new Promise((r) => setTimeout(r, 2));
      activeFetches -= 1;
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    await restClient.getTopicsTimeline(tags200);

    // 2. Mount + modal open + modal close request count + startup latency with delayed getFollowedTags
    const sessionId = 'sess-bench';
    localStorage.setItem(`solarium:topics-default:${sessionId}`, JSON.stringify(['rust', 'webdev']));

    const followedTagsDelayMs = 60;
    const mountStart = performance.now();
    let firstTimelineRequestMs = -1;
    let followedTagsResolvedMs = -1;

    const getFollowedTags = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, followedTagsDelayMs));
      followedTagsResolvedMs = performance.now() - mountStart;
      return [makeTag('rust'), makeTag('webdev'), makeTag('design')];
    });
    const getTopicsTimeline = vi.fn(async () => {
      if (firstTimelineRequestMs < 0) {
        firstTimelineRequestMs = performance.now() - mountStart;
      }
      return [makeStatus('bench-1', '2026-01-06T00:00:00Z', 'rust', '<p>Bench post</p>')];
    });

    setupAppMocks({ getFollowedTags, getTopicsTimeline }, sessionId);
    render(<TopicsView />);

    await screen.findByText(/Bench post/);
    await waitFor(() => expect(followedTagsResolvedMs).toBeGreaterThanOrEqual(0));

    // Open and close modal with no tag edits
    fireEvent.click(screen.getByRole('button', { name: /^Filters/i }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const postFixModalRoundtripCalls = getTopicsTimeline.mock.calls.length;
    const baselineModalRoundtripCalls = 3; // mount (1) + open (2) + close (3)

    console.log('[topics-benchmark]', {
      peakConcurrency200Tags: { baseline: baselinePeakConcurrency, postFix: postFixPeakConcurrency },
      mountPlusModalOpenCloseCalls: {
        baseline: baselineModalRoundtripCalls,
        postFix: postFixModalRoundtripCalls,
      },
      timeToFirstTimelineRequestMs: {
        baselineEstimateMs: Number(followedTagsResolvedMs.toFixed(1)),
        postFixMs: Number(firstTimelineRequestMs.toFixed(1)),
      },
    });

    expect(postFixPeakConcurrency).toBeLessThanOrEqual(4);
    expect(postFixPeakConcurrency).toBeLessThan(baselinePeakConcurrency);
    expect(postFixModalRoundtripCalls).toBe(1);
    expect(firstTimelineRequestMs).toBeLessThan(followedTagsResolvedMs);
  });
});
