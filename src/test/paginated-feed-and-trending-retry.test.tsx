import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  RestMastodonClient,
  isAbortError,
  type IMastodonClient,
} from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import { detectCapabilities } from '../api/capabilities';
import type {
  Account,
  PaginatedResult,
  Relationship,
  ScheduledStatus,
  SearchResult,
  Status,
  Tag,
  TrendLink,
} from '../api/types';
import { usePaginatedFeed } from '../state/usePaginatedFeed';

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

import { SearchView, SEARCH_PAGE_LIMIT } from '../components/SearchView';
import { ProfileView } from '../components/ProfileView';
import { TopicsView } from '../components/TopicsView';
import { ScheduledPostsModal } from '../components/ScheduledPostsModal';
import { RightRail } from '../components/RightRail';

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
  pinTrending: true,
  fediscrobbleEnabled: false,
  fediscrobbleShowOnPosts: false,
  fediscrobbleOriginalPostsOnly: true,
  fediscrobbleShowOnProfiles: false,
  fediscrobbleShowArtwork: false,
  fediscrobbleRequireVerified: true,
  fediscrobbleFollowingOnly: false,
};

function makeAccount(id: string, username: string, displayName = username): Account {
  return {
    id,
    username,
    acct: `${username}@example.social`,
    display_name: displayName,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '<p>Bio text</p>',
    url: `https://example.social/@${username}`,
    avatar: 'https://example.social/avatar.png',
    avatar_static: 'https://example.social/avatar.png',
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 5,
    statuses_count: 25,
    emojis: [],
    fields: [],
  };
}

function makeStatus(id: string, account: Account, content: string, tagName?: string): Status {
  return {
    id,
    created_at: '2026-12-01T12:00:00Z',
    edited_at: null,
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://example.social/statuses/${id}`,
    url: `https://example.social/@${account.username}/${id}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    content,
    reblog: null,
    account,
    media_attachments: [],
    mentions: [],
    tags: tagName ? [{ name: tagName, url: `https://example.social/tags/${tagName}` }] : [],
    emojis: [],
    card: null,
    poll: null,
    favourited: false,
    reblogged: false,
    bookmarked: false,
    muted: false,
  };
}

function makeScheduled(id: string, text: string): ScheduledStatus {
  return {
    id,
    scheduled_at: '2027-02-01T12:00:00Z',
    params: { text, visibility: 'public' },
    media_attachments: [],
  };
}

function makeRelationship(id: string): Relationship {
  return {
    id,
    following: false,
    showing_reblogs: true,
    notifying: false,
    followed_by: false,
    blocking: false,
    blocked_by: false,
    muting: false,
    muting_notifications: false,
    requested: false,
    requested_by: false,
    domain_blocking: false,
    endorsed: false,
    note: '',
  };
}

function setupAppMocks(
  clientOverrides: Partial<IMastodonClient>,
  overlayOverrides: {
    scheduledModalOpen?: boolean;
    prefs?: Partial<typeof BASE_PREFS>;
  } = {},
) {
  const announce = vi.fn();
  const navigate = vi.fn();
  const setScheduledModalOpen = vi.fn();
  const client = {
    instance: 'example.social',
    isAuthenticated: true,
    mode: 'oauth' as const,
    getAccount: vi.fn().mockResolvedValue(makeAccount('acc-1', 'elena', 'Elena')),
    getRelationships: vi.fn().mockResolvedValue([makeRelationship('acc-1')]),
    getCollections: vi.fn().mockResolvedValue([]),
    getInCollections: vi.fn().mockResolvedValue([]),
    getAccountStatuses: vi.fn().mockResolvedValue([]),
    getFollowedTags: vi.fn().mockResolvedValue([]),
    getTopicsTimeline: vi.fn().mockResolvedValue([]),
    getTrendingTags: vi.fn().mockResolvedValue([]),
    getTrendingLinks: vi.fn().mockResolvedValue([]),
    getScheduledStatuses: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
    search: vi.fn().mockResolvedValue({ accounts: [], statuses: [], hashtags: [] }),
    ...clientOverrides,
  } as unknown as IMastodonClient;

  const shared = {
    client,
    activeSession: {
      id: 'oauth:example.social:me',
      instance: 'example.social',
      accessToken: 'tok',
      mode: 'oauth' as const,
    },
    currentAccount: {
      ...makeAccount('me', 'viewer', 'Viewer'),
      source: { privacy: 'public' as const, sensitive: false, language: 'en', note: '', fields: [] },
    },
    serverPreferences: null,
    capabilities: detectCapabilities(null),
    capabilitiesReady: true,
    prefs: { ...BASE_PREFS, ...overlayOverrides.prefs },
    timelineVersion: 0,
    mentionDirectory: [],
    recordMentionedAccount: vi.fn(),
    ensureCustomEmojis: vi.fn().mockResolvedValue([]),
    route: { view: 'home' as const },
    inspector: null,
    inspectorHistory: [],
    mobileSearchOpen: false,
    scheduledModalOpen: overlayOverrides.scheduledModalOpen ?? false,
    draftsModalOpen: false,
    draftCount: 0,
    confirmDialog: null,
    navigate,
    announce,
    updatePrefs: vi.fn(),
    openInspector: vi.fn(),
    closeInspector: vi.fn(),
    openComposer: vi.fn(),
    bumpTimeline: vi.fn(),
    setShortcutsOpen: vi.fn(),
    setMobileSearchOpen: vi.fn(),
    setDraftsModalOpen: vi.fn(),
    setScheduledModalOpen,
    setEditProfileOpen: vi.fn(),
    confirm: vi.fn().mockResolvedValue(true),
    subscribeUserStream: vi.fn(() => () => {}),
    subscribeReplyCreated: vi.fn(() => () => {}),
    notifyReplyCreated: vi.fn(),
  };

  mockUseApp.mockReturnValue(shared);
  mockUseAppCore.mockReturnValue(shared);
  mockUseAppActions.mockReturnValue(shared);
  mockUseAppOverlays.mockReturnValue(shared);

  return { client, announce, navigate, setScheduledModalOpen };
}

describe('usePaginatedFeed shared hook', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('tracks refresh/nextPage errors separately, preserves items and hasMore on nextPage failure, and retries the exact failed mode', async () => {
    const calls: Array<{ mode: string; cursor: string | null | undefined }> = [];
    let failNextPage = true;
    let failSecondRefresh = true;

    const fetchPage = vi.fn(async ({ mode, cursor }: { mode: 'refresh' | 'nextPage'; cursor: string | null | undefined; signal: AbortSignal }) => {
      calls.push({ mode, cursor });
      if (mode === 'refresh') {
        if (calls.filter((c) => c.mode === 'refresh').length === 2 && failSecondRefresh) {
          failSecondRefresh = false;
          throw new Error('Refresh timeout');
        }
        return {
          items: [{ id: '1' }, { id: '2' }],
          hasMore: true,
          nextCursor: '2',
        };
      }
      if (failNextPage) {
        failNextPage = false;
        throw new Error('Page 2 timeout');
      }
      return {
        items: [{ id: '2' }, { id: '3' }],
        hasMore: false,
        nextCursor: '3',
      };
    });

    const { result } = renderHook(() =>
      usePaginatedFeed<{ id: string }, string | null>({
        scopeKey: 'feed-1',
        initialCursor: null,
        getItemKey: (item) => item.id,
        fetchPage,
      }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items).toEqual([{ id: '1' }, { id: '2' }]);
    expect(result.current.hasMore).toBe(true);

    // Next page fails -> keeps items, keeps hasMore = true, sets loadMoreError and failedMode = 'nextPage'
    await act(async () => {
      await result.current.loadMore();
    });
    expect(result.current.items).toEqual([{ id: '1' }, { id: '2' }]);
    expect(result.current.hasMore).toBe(true);
    expect(result.current.loadMoreError).toBe('Page 2 timeout');
    expect(result.current.failedMode).toBe('nextPage');

    // Retry re-runs nextPage with cursor '2', deduplicates '2', appends '3'
    await act(async () => {
      await result.current.retry();
    });
    expect(result.current.items).toEqual([{ id: '1' }, { id: '2' }, { id: '3' }]);
    expect(result.current.pages).toEqual([[{ id: '1' }, { id: '2' }], [{ id: '3' }]]);
    expect(result.current.loadMoreError).toBeNull();
    expect(result.current.hasMore).toBe(false);
    expect(calls[calls.length - 1]).toEqual({ mode: 'nextPage', cursor: '2' });

    // Manual refresh fails -> preserves items, sets failedMode = 'refresh'
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.initialError).toBe('Refresh timeout');
    expect(result.current.failedMode).toBe('refresh');
    expect(result.current.items).toEqual([{ id: '1' }, { id: '2' }, { id: '3' }]);

    // Retry re-runs refresh (cursor = null), NOT nextPage
    await act(async () => {
      await result.current.retry();
    });
    expect(calls[calls.length - 1]).toEqual({ mode: 'refresh', cursor: null });
    expect(result.current.initialError).toBeNull();
    expect(result.current.items).toEqual([{ id: '1' }, { id: '2' }]);
  });

  it('aborts and discards an in-flight loadMore request when scopeKey changes', async () => {
    let resolveStaleLoadMore!: (val: { items: Array<{ id: string }>; hasMore: boolean; nextCursor: string }) => void;
    let staleSignal: AbortSignal | undefined;

    const fetchPage = vi.fn(
      ({ mode, signal }: { mode: 'refresh' | 'nextPage'; cursor: string | null | undefined; signal: AbortSignal }) => {
        if (mode === 'nextPage') {
          staleSignal = signal;
          return new Promise<{ items: Array<{ id: string }>; hasMore: boolean; nextCursor: string }>((resolve) => {
            resolveStaleLoadMore = resolve;
          });
        }
        return Promise.resolve({
          items: [{ id: `page1-${fetchPage.mock.calls.length}` }],
          hasMore: true,
          nextCursor: 'c1',
        });
      },
    );

    const { result, rerender } = renderHook(
      ({ scopeKey }) =>
        usePaginatedFeed<{ id: string }, string | null>({
          scopeKey,
          initialCursor: null,
          getItemKey: (item) => item.id,
          fetchPage,
        }),
      { initialProps: { scopeKey: 'tab-a' } },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    // Start loadMore on tab-a
    act(() => {
      void result.current.loadMore();
    });
    expect(result.current.loadingMore).toBe(true);
    expect(staleSignal?.aborted).toBe(false);

    // Switch scopeKey before loadMore resolves
    rerender({ scopeKey: 'tab-b' });
    expect(staleSignal?.aborted).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));
    const tabBItems = result.current.items;

    // Even if the stale promise resolves anyway, it must not mutate tab-b items or hasMore
    await act(async () => {
      resolveStaleLoadMore({ items: [{ id: 'stale-from-tab-a' }], hasMore: false, nextCursor: 'c2' });
      await Promise.resolve();
    });

    expect(result.current.items).toEqual(tabBItems);
    expect(result.current.hasMore).toBe(true);
  });

  it('sets hasMore to false when nextPage returns zero new deduplicated items', async () => {
    const fetchPage = vi.fn(async ({ mode }: { mode: 'refresh' | 'nextPage' }) => {
      if (mode === 'refresh') {
        return { items: [{ id: '1' }, { id: '2' }], hasMore: true, nextCursor: '2' };
      }
      return { items: [{ id: '1' }, { id: '2' }], hasMore: true, nextCursor: '2' };
    });

    const { result } = renderHook(() =>
      usePaginatedFeed<{ id: string }, string | null>({
        scopeKey: 'dedupe-end',
        initialCursor: null,
        getItemKey: (item) => item.id,
        fetchPage,
      }),
    );

    await waitFor(() => expect(result.current.hasMore).toBe(true));

    await act(async () => {
      await result.current.loadMore();
    });

    expect(result.current.items).toEqual([{ id: '1' }, { id: '2' }]);
    expect(result.current.hasMore).toBe(false);
  });
});

describe('API client AbortSignal propagation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('RestMastodonClient.getAccountStatuses and getScheduledStatuses reject with AbortError when signal is aborted', async () => {
    const client = new RestMastodonClient('example.social', 'tok');
    const controller = new AbortController();
    controller.abort();

    await expect(
      client.getAccountStatuses('acc-1', { signal: controller.signal }),
    ).rejects.toSatisfy(isAbortError);

    await expect(
      client.getScheduledStatuses({ signal: controller.signal }),
    ).rejects.toSatisfy(isAbortError);
  });

  it('DemoMastodonClient.getScheduledStatuses paginates with max_id and respects AbortSignal', async () => {
    const demo = new DemoMastodonClient();
    const initial = await demo.getScheduledStatuses({ limit: 50 });
    const future = new Date(Date.now() + 3_600_000).toISOString();
    await demo.scheduleStatus({ status: 'Sched 1', scheduled_at: future });
    await demo.scheduleStatus({ status: 'Sched 2', scheduled_at: future });
    await demo.scheduleStatus({ status: 'Sched 3', scheduled_at: future });
    const total = initial.items.length + 3;

    const page1 = await demo.getScheduledStatuses({ limit: 2 });
    expect(page1.items).toHaveLength(2);
    expect(page1.nextMaxId).toBe(page1.items[1].id);

    const page2 = await demo.getScheduledStatuses({ limit: total, max_id: page1.nextMaxId! });
    expect(page2.items).toHaveLength(total - 2);
    expect(page2.nextMaxId).toBeNull();

    const controller = new AbortController();
    controller.abort();
    await expect(demo.getScheduledStatuses({ signal: controller.signal })).rejects.toSatisfy(
      isAbortError,
    );
    await expect(
      demo.getAccountStatuses('elena', { signal: controller.signal }),
    ).rejects.toSatisfy(isAbortError);
  });
});

describe('SearchView pagination error recovery', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps Load more visible, shows inline ViewErrorState banner on transient pagination error, and succeeds on Retry', async () => {
    const user = userEvent.setup();
    const acc = makeAccount('acc-1', 'elena', 'Elena');
    const page1 = Array.from({ length: SEARCH_PAGE_LIMIT }, (_, i) =>
      makeStatus(`sp-${i + 1}`, acc, `<p>Search post ${i + 1}</p>`),
    );
    const page2 = [makeStatus('sp-21', acc, '<p>Search post 21</p>')];

    let page2Attempts = 0;
    const search = vi.fn(async (_q: string, opts?: { offset?: number }): Promise<SearchResult> => {
      if ((opts?.offset ?? 0) === 0) {
        return { statuses: page1, accounts: [], hashtags: [] };
      }
      page2Attempts += 1;
      if (page2Attempts === 1) {
        throw new Error('Search page timeout');
      }
      return { statuses: page2, accounts: [], hashtags: [] };
    });

    const { announce } = setupAppMocks({ search });
    render(<SearchView query="design" tab="posts" />);

    const loadMoreBtn = await screen.findByRole('button', { name: 'Load more' });
    expect(screen.getAllByRole('article')).toHaveLength(SEARCH_PAGE_LIMIT);

    // Trigger transient pagination failure
    await user.click(loadMoreBtn);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Search page timeout');
    expect(announce).toHaveBeenCalledWith('Search page timeout');
    // Loaded results and Load more button remain visible
    expect(screen.getAllByRole('article')).toHaveLength(SEARCH_PAGE_LIMIT);
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument();

    // Clicking Retry recovers page 2
    await user.click(within(alert).getByRole('button', { name: /Retry/i }));

    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(SEARCH_PAGE_LIMIT + 1);
    });
    expect(screen.getByText('Search post 21')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });
});

describe('ProfileView tab and account switch pagination guard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('aborts and discards an in-flight loadOlder request when switching profile tabs', async () => {
    const user = userEvent.setup();
    const acc = makeAccount('acc-1', 'elena', 'Elena');
    const postsPage1 = Array.from({ length: 20 }, (_, i) =>
      makeStatus(`p-${i + 1}`, acc, `<p>Post item ${i + 1}</p>`),
    );
    const mediaPosts = [makeStatus('m-1', acc, '<p>Media tab item 1</p>')];

    let resolveOlder!: (statuses: Status[]) => void;
    let olderSignal: AbortSignal | undefined;

    const getAccountStatuses = vi.fn(
      (
        _id: string,
        opts?: { pinned?: boolean; only_media?: boolean; max_id?: string; signal?: AbortSignal },
      ) => {
        if (opts?.pinned) return Promise.resolve([]);
        if (opts?.only_media) return Promise.resolve(mediaPosts);
        if (opts?.max_id) {
          olderSignal = opts.signal;
          return new Promise<Status[]>((resolve) => {
            resolveOlder = resolve;
          });
        }
        return Promise.resolve(postsPage1);
      },
    );

    setupAppMocks({ getAccountStatuses });
    render(<ProfileView accountId="acc-1" />);

    const loadOlderBtn = await screen.findByRole('button', { name: 'Load older posts' });
    await user.click(loadOlderBtn);
    expect(olderSignal?.aborted).toBe(false);

    // Switch to Media tab while loadOlder is still pending
    await user.click(screen.getByRole('tab', { name: 'Media' }));
    expect(olderSignal?.aborted).toBe(true);

    expect(await screen.findByText('Media tab item 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load older posts' })).toBeNull();

    // Resolving the stale older-posts promise must not append stale posts or flip hasMore
    await act(async () => {
      resolveOlder(
        Array.from({ length: 20 }, (_, i) =>
          makeStatus(`stale-${i + 1}`, acc, `<p>Stale older post ${i + 1}</p>`),
        ),
      );
      await Promise.resolve();
    });

    expect(screen.queryByText('Stale older post 1')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Load older posts' })).toBeNull();
  });

  it('aborts and discards an in-flight loadOlder request when navigating to another profile', async () => {
    const user = userEvent.setup();
    const acc1 = makeAccount('acc-1', 'elena', 'Elena');
    const acc2 = makeAccount('acc-2', 'marcus', 'Marcus');
    const acc1Page1 = Array.from({ length: 20 }, (_, i) =>
      makeStatus(`a1-${i + 1}`, acc1, `<p>Elena post ${i + 1}</p>`),
    );
    const acc2Page1 = [makeStatus('a2-1', acc2, '<p>Marcus only post</p>')];

    let resolveOlder!: (statuses: Status[]) => void;
    let olderSignal: AbortSignal | undefined;

    const getAccount = vi.fn(async (id: string) => (id === 'acc-1' ? acc1 : acc2));
    const getAccountStatuses = vi.fn(
      (id: string, opts?: { pinned?: boolean; max_id?: string; signal?: AbortSignal }) => {
        if (opts?.pinned) return Promise.resolve([]);
        if (id === 'acc-2') return Promise.resolve(acc2Page1);
        if (opts?.max_id) {
          olderSignal = opts.signal;
          return new Promise<Status[]>((resolve) => {
            resolveOlder = resolve;
          });
        }
        return Promise.resolve(acc1Page1);
      },
    );

    setupAppMocks({ getAccount, getAccountStatuses });
    const { rerender } = render(<ProfileView accountId="acc-1" />);

    const loadOlderBtn = await screen.findByRole('button', { name: 'Load older posts' });
    await user.click(loadOlderBtn);
    expect(olderSignal?.aborted).toBe(false);

    rerender(<ProfileView accountId="acc-2" />);
    expect(olderSignal?.aborted).toBe(true);

    expect(await screen.findByText('Marcus only post')).toBeInTheDocument();

    await act(async () => {
      resolveOlder([makeStatus('stale-a1', acc1, '<p>Stale Elena post</p>')]);
      await Promise.resolve();
    });

    expect(screen.queryByText('Stale Elena post')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Load older posts' })).toBeNull();
  });
});

describe('TopicsView accurate hasMore and failed-mode banner Retry', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hides Load older posts when a page has fewer than 30 items or 0 new deduplicated statuses', async () => {
    const user = userEvent.setup();
    const acc = makeAccount('acc-1', 'elena', 'Elena');
    const shortPage = Array.from({ length: 16 }, (_, i) =>
      makeStatus(`short-${i + 1}`, acc, `<p>Short page post ${i + 1}</p>`, 'rust'),
    );

    setupAppMocks({
      getFollowedTags: vi.fn().mockResolvedValue([{ name: 'rust', url: 'https://example.social/tags/rust' }]),
      getTopicsTimeline: vi.fn().mockResolvedValue(shortPage),
    });

    const first = render(<TopicsView />);
    await screen.findByText('Short page post 1');
    // Previously statuses.length >= 15 showed Load older posts; now 16 < 30 hides it
    expect(screen.queryByRole('button', { name: 'Load older posts' })).toBeNull();
    first.unmount();

    // Full 30-item page followed by duplicate-only page hides Load older posts
    const fullPage = Array.from({ length: 30 }, (_, i) =>
      makeStatus(`full-${i + 1}`, acc, `<p>Full page post ${i + 1}</p>`, 'rust'),
    );
    const getTopicsTimeline = vi
      .fn()
      .mockResolvedValueOnce(fullPage)
      .mockResolvedValueOnce(fullPage);

    setupAppMocks({
      getFollowedTags: vi.fn().mockResolvedValue([{ name: 'rust', url: 'https://example.social/tags/rust' }]),
      getTopicsTimeline,
    });

    render(<TopicsView />);
    const loadOlderBtn = await screen.findByRole('button', { name: 'Load older posts' });
    await user.click(loadOlderBtn);

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Load older posts' })).toBeNull();
    });
  });

  it('retries a failed top-level refresh without passing a stale max_id', async () => {
    const user = userEvent.setup();
    const acc = makeAccount('acc-1', 'elena', 'Elena');
    const initialPosts = [makeStatus('t-1', acc, '<p>Initial topic post</p>', 'rust')];
    const refreshedPosts = [makeStatus('t-2', acc, '<p>Refreshed topic post</p>', 'rust')];

    const getTopicsTimeline = vi
      .fn()
      .mockResolvedValueOnce(initialPosts)
      .mockRejectedValueOnce(new Error('Refresh failed'))
      .mockResolvedValueOnce(refreshedPosts);

    setupAppMocks({
      getFollowedTags: vi.fn().mockResolvedValue([{ name: 'rust', url: 'https://example.social/tags/rust' }]),
      getTopicsTimeline,
    });

    render(<TopicsView />);
    await screen.findByText('Initial topic post');

    // Trigger manual refresh that fails
    await user.click(screen.getByRole('button', { name: 'Refresh topics timeline' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Refresh failed');
    // Existing entry remains visible under banner
    expect(screen.getByText('Initial topic post')).toBeInTheDocument();

    // Clicking Retry on banner must re-run refresh WITHOUT max_id
    await user.click(within(alert).getByRole('button', { name: /Retry/i }));

    await screen.findByText('Refreshed topic post');
    expect(getTopicsTimeline).toHaveBeenCalledTimes(3);
    expect(getTopicsTimeline.mock.calls[2][1]?.max_id).toBeUndefined();
  });
});

describe('ScheduledPostsModal pagination and inline error retry', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('paginates via nextMaxId without duplicates and retries failed page loads inline', async () => {
    const user = userEvent.setup();
    const page1: PaginatedResult<ScheduledStatus> = {
      items: [makeScheduled('s-1', 'First scheduled post'), makeScheduled('s-2', 'Second scheduled post')],
      nextMaxId: 's-2',
    };
    const page2: PaginatedResult<ScheduledStatus> = {
      items: [makeScheduled('s-2', 'Second scheduled post'), makeScheduled('s-3', 'Third scheduled post')],
      nextMaxId: null,
    };

    let page2Calls = 0;
    const getScheduledStatuses = vi.fn(async (opts?: { max_id?: string }) => {
      if (!opts?.max_id) return page1;
      page2Calls += 1;
      if (page2Calls === 1) {
        throw new Error('Scheduled page 2 failed');
      }
      return page2;
    });

    const { announce } = setupAppMocks({ getScheduledStatuses }, { scheduledModalOpen: true });
    render(<ScheduledPostsModal />);

    expect(await screen.findByText('First scheduled post')).toBeInTheDocument();
    expect(screen.getByText('Second scheduled post')).toBeInTheDocument();
    const loadMoreBtn = screen.getByRole('button', { name: 'Load older scheduled posts' });

    // Page 2 fails transiently
    await user.click(loadMoreBtn);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Scheduled page 2 failed');
    expect(announce).toHaveBeenCalledWith('Scheduled page 2 failed');
    expect(screen.getByRole('button', { name: 'Load older scheduled posts' })).toBeInTheDocument();

    // Retry loads page 2 without duplicating s-2 and hides Load more
    await user.click(within(alert).getByRole('button', { name: /Retry/i }));

    expect(await screen.findByText('Third scheduled post')).toBeInTheDocument();
    expect(screen.getAllByText('Second scheduled post')).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Load older scheduled posts' })).toBeNull();
    expect(getScheduledStatuses).toHaveBeenLastCalledWith(
      expect.objectContaining({ max_id: 's-2', signal: expect.any(AbortSignal) }),
    );
  });
});

describe('RightRail trending error state and cache safety', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows compact Retry error when both trending endpoints reject, does not cache failures, and loads on Retry', async () => {
    const user = userEvent.setup();
    const tag: Tag = {
      name: 'solarium',
      url: 'https://example.social/tags/solarium',
      history: [{ day: '1', uses: '42', accounts: '12' }],
    };
    const link: TrendLink = {
      url: 'https://example.org/story',
      title: 'Recovered Trending Link',
      description: 'Summary',
      type: 'link',
      provider_name: 'Example',
      image: null,
    };

    const getTrendingTags = vi
      .fn()
      .mockRejectedValueOnce(new Error('Trending service unavailable'))
      .mockResolvedValueOnce([tag]);
    const getTrendingLinks = vi
      .fn()
      .mockRejectedValueOnce(new Error('Trending links unavailable'))
      .mockResolvedValueOnce([link]);

    setupAppMocks({ getTrendingTags, getTrendingLinks }, { prefs: { pinTrending: true } });
    render(<RightRail />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Trending service unavailable');
    expect(screen.queryByText('No trending topics right now.')).toBeNull();

    // Collapse and reopen without clicking Retry: failure must NOT have been cached
    const toggleBtn = screen.getByRole('button', { name: /Trending/i });
    await user.click(toggleBtn);
    await user.click(toggleBtn);

    expect(await screen.findByText('solarium')).toBeInTheDocument();
    expect(screen.getByText('Recovered Trending Link')).toBeInTheDocument();
    expect(getTrendingTags).toHaveBeenCalledTimes(2);
    expect(getTrendingLinks).toHaveBeenCalledTimes(2);
  });

  it('recovers directly via the compact Retry button when both trending endpoints reject', async () => {
    const user = userEvent.setup();
    const getTrendingTags = vi
      .fn()
      .mockRejectedValueOnce(new Error('Trending tags offline'))
      .mockResolvedValueOnce([{ name: 'fediverse', url: 'https://example.social/tags/fediverse' }]);
    const getTrendingLinks = vi
      .fn()
      .mockRejectedValueOnce(new Error('Trending links offline'))
      .mockResolvedValueOnce([]);

    setupAppMocks({ getTrendingTags, getTrendingLinks }, { prefs: { pinTrending: true } });
    render(<RightRail />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Trending tags offline');

    await user.click(within(alert).getByRole('button', { name: /Retry/i }));

    expect(await screen.findByText('fediverse')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(getTrendingTags).toHaveBeenCalledTimes(2);
    expect(getTrendingLinks).toHaveBeenCalledTimes(2);
  });

  it('does not cache partial trending failures across collapse/reopen', async () => {
    const user = userEvent.setup();
    const getTrendingTags = vi
      .fn()
      .mockRejectedValueOnce(new Error('Tags failed once'))
      .mockResolvedValueOnce([{ name: 'recoveredtag', url: 'https://example.social/tags/recoveredtag' }]);
    const getTrendingLinks = vi.fn().mockResolvedValue([
      {
        url: 'https://example.org/link',
        title: 'Partial Link',
        description: 'Desc',
        type: 'link',
        provider_name: 'Example',
      },
    ]);

    setupAppMocks({ getTrendingTags, getTrendingLinks }, { prefs: { pinTrending: true } });
    render(<RightRail />);

    expect(await screen.findByText('Partial Link')).toBeInTheDocument();
    expect(screen.queryByText('recoveredtag')).toBeNull();

    // Collapse and reopen -> since partial failure was not cached, it re-fetches and loads recoveredtag
    const toggleBtn = screen.getByRole('button', { name: /Trending/i });
    await user.click(toggleBtn);
    await user.click(toggleBtn);

    expect(await screen.findByText('recoveredtag')).toBeInTheDocument();
    expect(getTrendingTags).toHaveBeenCalledTimes(2);
  });
});
