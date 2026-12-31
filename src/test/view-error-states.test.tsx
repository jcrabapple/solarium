import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  Account,
  CollectionWithAccounts,
  Conversation,
  GroupedNotificationsResults,
  NotificationRequest,
  Relationship,
  SearchResult,
  Status,
  StatusEdit,
  Tag,
  TrendLink,
} from '../api/types';
import type { IMastodonClient } from '../api/client';
import { detectCapabilities } from '../api/capabilities';
import type { InspectorTarget } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import { ViewErrorState } from '../components/ViewErrorState';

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

import { ProfileView } from '../components/ProfileView';
import { ContextualInspector } from '../components/ContextualInspector';
import { ExploreView } from '../components/ExploreView';
import { TimelineView } from '../components/TimelineView';
import { NotificationsView } from '../components/NotificationsView';
import { MessagesView } from '../components/MessagesView';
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

function makeAccount(id: string, username: string, displayName: string): Account {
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
    followers_count: 42,
    following_count: 15,
    statuses_count: 7,
    emojis: [],
    fields: [],
  };
}

function makeStatus(id: string, account: Account, content: string): Status {
  return {
    id,
    created_at: '2026-12-01T12:00:00Z',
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
    edited_at: null,
    content,
    reblog: null,
    account,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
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

function createMockClient(overrides: Partial<IMastodonClient> = {}): IMastodonClient {
  const defaultAccount = makeAccount('acc-1', 'elena', 'Elena Rostova');
  const defaultStatus = makeStatus('st-1', defaultAccount, '<p>Hello Fediverse</p>');
  const base: Partial<IMastodonClient> = {
    isAuthenticated: true,
    instance: 'example.social',
    getAccount: vi.fn().mockResolvedValue(defaultAccount),
    getRelationships: vi.fn().mockResolvedValue([makeRelationship('acc-1')]),
    getCollections: vi.fn().mockResolvedValue([]),
    getInCollections: vi.fn().mockResolvedValue([]),
    getAccountStatuses: vi.fn().mockResolvedValue([defaultStatus]),
    getStatus: vi.fn().mockResolvedValue(defaultStatus),
    getStatusContext: vi.fn().mockResolvedValue({ ancestors: [], descendants: [] }),
    getStatusHistory: vi.fn().mockResolvedValue([] as StatusEdit[]),
    getCollection: vi.fn().mockResolvedValue({
      collection: {
        id: 'col-1',
        name: 'Curated Feeds',
        description: 'Great people',
        visibility: 'public',
        created_at: '2025-01-01T00:00:00Z',
        item_count: 1,
      },
      accounts: [defaultAccount],
      items: [{ id: 'item-1', account_id: defaultAccount.id, account: defaultAccount }],
    } as CollectionWithAccounts),
    getTrendingStatuses: vi.fn().mockResolvedValue([defaultStatus]),
    getTrendingTags: vi.fn().mockResolvedValue([
      { name: 'solarium', url: 'https://example.social/tags/solarium', history: [{ day: '1', uses: '12', accounts: '8' }] },
    ] as Tag[]),
    getTrendingLinks: vi.fn().mockResolvedValue([
      {
        url: 'https://example.org/news',
        title: 'Fediverse News Story',
        description: 'Summary',
        type: 'link',
        provider_name: 'Example News',
      },
    ] as TrendLink[]),
    getTimelinePage: vi.fn().mockResolvedValue({ items: [defaultStatus], nextMaxId: null }),
    getGroupedNotifications: vi.fn().mockResolvedValue({
      accounts: [],
      statuses: [],
      notification_groups: [],
    } as GroupedNotificationsResults),
    getNotificationRequests: vi.fn().mockResolvedValue([] as NotificationRequest[]),
    getFollowRequests: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
    getNotificationPolicy: vi.fn().mockResolvedValue(null),
    clearNotifications: vi.fn().mockResolvedValue(undefined),
    acceptNotificationRequest: vi.fn().mockResolvedValue(undefined),
    dismissNotificationRequest: vi.fn().mockResolvedValue(undefined),
    getConversations: vi.fn().mockResolvedValue({ items: [] as Conversation[], nextMaxId: null }),
    search: vi.fn().mockResolvedValue({ accounts: [], statuses: [], hashtags: [] } as SearchResult),
    ...overrides,
  };
  return base as IMastodonClient;
}

function setupAppMocks(
  client: IMastodonClient,
  overrides: {
    inspector?: InspectorTarget | null;
    announce?: ReturnType<typeof vi.fn>;
    setUnreadMessagesCount?: ReturnType<typeof vi.fn>;
    markNotificationsRead?: ReturnType<typeof vi.fn>;
  } = {},
) {
  const announce = overrides.announce ?? vi.fn();
  const setUnreadMessagesCount = overrides.setUnreadMessagesCount ?? vi.fn();
  const markNotificationsRead = overrides.markNotificationsRead ?? vi.fn();
  const currentAccount = {
    ...makeAccount('me', 'viewer', 'Viewer'),
    source: { privacy: 'public' as const, sensitive: false, language: 'en', note: '', fields: [] },
  };
  const shared = {
    client,
    activeSession: {
      id: 'oauth:example.social:me',
      instance: 'example.social',
      accessToken: 'tok',
      mode: 'oauth' as const,
    },
    capabilities: detectCapabilities({
      domain: 'example.social',
      title: 'Example',
      version: '5.0.0',
      description: '',
      api_versions: { mastodon: 12 },
    }),
    capabilitiesReady: true,
    instanceInfo: { domain: 'example.social', title: 'Example', version: '5.0.0', description: '' },
    currentAccount,
    prefs: BASE_PREFS,
    updatePrefs: vi.fn(),
    route: { view: 'home' as const },
    navigate: vi.fn(),
    inspector: overrides.inspector ?? null,
    inspectorHistory: [],
    openInspector: vi.fn(),
    backInspector: vi.fn(),
    closeInspector: vi.fn(),
    openComposer: vi.fn(),
    openReportModal: vi.fn(),
    setEditProfileOpen: vi.fn(),
    setShortcutsOpen: vi.fn(),
    mobileSearchOpen: false,
    setMobileSearchOpen: vi.fn(),
    refreshSidebarData: vi.fn(),
    refreshLists: vi.fn(),
    refreshCollections: vi.fn(),
    ensureCustomEmojis: vi.fn().mockResolvedValue([]),
    timelineVersion: 0,
    bumpTimeline: vi.fn(),
    notifyReplyCreated: vi.fn(),
    subscribeReplyCreated: vi.fn(() => () => {}),
    subscribeUserStream: vi.fn(() => () => {}),
    mentionDirectory: [],
    recordMentionedAccount: vi.fn(),
    markNotificationsRead,
    setUnreadMessagesCount,
    announce,
    confirm: vi.fn().mockResolvedValue(true),
    confirmDialog: null,
    resolveConfirm: vi.fn(),
    draftCount: 0,
    draftsModalOpen: false,
    setDraftsModalOpen: vi.fn(),
    refreshDraftCount: vi.fn(),
  };

  mockUseApp.mockReturnValue(shared);
  mockUseAppCore.mockReturnValue(shared);
  mockUseAppActions.mockReturnValue(shared);
  mockUseAppOverlays.mockReturnValue(shared);

  return { announce, setUnreadMessagesCount, markNotificationsRead };
}

describe('Shared ViewErrorState component and useAsyncViewState hook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ViewErrorState renders role="alert", message, and optional Retry callback', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();

    const { rerender } = render(<ViewErrorState message="Network timeout" onRetry={onRetry} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Network timeout');

    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(<ViewErrorState message="Read-only failure" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Read-only failure');
    expect(screen.queryByRole('button', { name: /Retry/i })).toBeNull();
  });

  it('useAsyncViewState transitions loading -> error -> retry -> ready and cancels stale requests', async () => {
    let attempt = 0;
    let resolveFirst: ((val: string) => void) | null = null;

    const { result, rerender } = renderHook(
      ({ id }) =>
        useAsyncViewState(
          async () => {
            attempt += 1;
            if (id === 'slow' && attempt === 1) {
              return new Promise<string>((resolve) => {
                resolveFirst = resolve;
              });
            }
            if (attempt === 2) {
              throw new Error('Server unavailable');
            }
            return `loaded-${id}-${attempt}`;
          },
          [id],
        ),
      { initialProps: { id: 'slow' } },
    );

    expect(result.current.status).toBe('loading');

    // Switch deps before first request resolves -> first response should be ignored
    rerender({ id: 'fast' });

    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });
    expect(result.current.error).toBe('Server unavailable');

    // Resolving the cancelled first request must not clobber the error state
    await act(async () => {
      resolveFirst?.('stale-value');
    });
    expect(result.current.status).toBe('error');
    expect(result.current.data).toBeUndefined();

    // Retry recovers cleanly
    act(() => {
      result.current.retry();
    });

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });
    expect(result.current.error).toBeNull();
    expect(result.current.data).toBe('loaded-fast-3');
  });
});

describe('Inline error states and retry flows across all seven primary views', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ProfileView exits loading and renders retryable ViewErrorState when getAccount rejects', async () => {
    const user = userEvent.setup();
    const account = makeAccount('acc-1', 'elena', 'Elena Rostova');
    const getAccount = vi
      .fn()
      .mockRejectedValueOnce(new Error('Profile lookup failed'))
      .mockResolvedValueOnce(account);

    const client = createMockClient({ getAccount });
    setupAppMocks(client);

    render(<ProfileView accountId="acc-1" />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Profile lookup failed');
    expect(screen.queryByText(/Loading profile…/i)).toBeNull();

    await user.click(screen.getByRole('button', { name: /Retry/i }));

    expect(await screen.findByRole('heading', { name: 'Elena Rostova', level: 1 })).toBeInTheDocument();
    expect(getAccount).toHaveBeenCalledTimes(2);
  });

  it('ProfileView renders tab-level ViewErrorState with Retry when tab status fetch rejects', async () => {
    const user = userEvent.setup();
    const account = makeAccount('acc-1', 'elena', 'Elena Rostova');
    const post = makeStatus('st-9', account, '<p>Recovered profile post</p>');
    const getAccountStatuses = vi.fn().mockImplementation((_id: string, opts?: { pinned?: boolean }) => {
      if (opts?.pinned) return Promise.resolve([]);
      if (getAccountStatuses.mock.calls.filter((c) => !c[1]?.pinned).length === 1) {
        return Promise.reject(new Error('Posts endpoint down'));
      }
      return Promise.resolve([post]);
    });

    const client = createMockClient({ getAccountStatuses });
    setupAppMocks(client);

    render(<ProfileView accountId="acc-1" />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Posts endpoint down');

    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Recovered profile post')).toBeInTheDocument();
  });

  it('ContextualInspector clears stale target data and renders retryable ViewErrorState on fetch failure', async () => {
    const user = userEvent.setup();
    const acc1 = makeAccount('acc-1', 'elena', 'Elena Rostova');
    const st1 = makeStatus('st-1', acc1, '<p>First loaded thread content</p>');
    const st2 = makeStatus('st-2', acc1, '<p>Second recovered thread content</p>');

    const getStatus = vi
      .fn()
      .mockResolvedValueOnce(st1)
      .mockRejectedValueOnce(new Error('Thread temporarily unavailable'))
      .mockResolvedValueOnce(st2);

    const client = createMockClient({ getStatus });
    setupAppMocks(client, { inspector: { kind: 'thread', statusId: 'st-1' } });

    const { rerender } = render(<ContextualInspector />);
    expect(await screen.findByText('First loaded thread content')).toBeInTheDocument();

    // Switch to a second thread that rejects
    setupAppMocks(client, { inspector: { kind: 'thread', statusId: 'st-2' } });
    rerender(<ContextualInspector />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Thread temporarily unavailable');
    // Stale content from st-1 must not remain visible
    expect(screen.queryByText('First loaded thread content')).toBeNull();

    // Retry recovers st-2
    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Second recovered thread content')).toBeInTheDocument();
  });

  it('ExploreView isolates trending endpoint failures with Promise.allSettled and shows Hashtags/News empty states', async () => {
    const user = userEvent.setup();
    const acc = makeAccount('acc-1', 'elena', 'Elena Rostova');
    const trendingPost = makeStatus('tr-1', acc, '<p>Healthy trending post</p>');
    const getTrendingTags = vi
      .fn()
      .mockRejectedValueOnce(new Error('Trending tags disabled'))
      .mockResolvedValueOnce([]);

    const client = createMockClient({
      getTrendingStatuses: vi.fn().mockResolvedValue([trendingPost]),
      getTrendingTags,
      getTrendingLinks: vi.fn().mockResolvedValue([]),
    });
    setupAppMocks(client);

    render(<ExploreView />);

    // Healthy Trending Posts tab still renders data
    expect(await screen.findByText('Healthy trending post')).toBeInTheDocument();

    // News tab renders explicit empty state when array is empty without error
    await user.click(screen.getByRole('tab', { name: 'News' }));
    expect(await screen.findByText('No trending news available.')).toBeInTheDocument();

    // Failed Hashtags tab renders ViewErrorState with Retry
    await user.click(screen.getByRole('tab', { name: 'Hashtags' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Trending tags disabled');

    // Retrying Hashtags resolves to empty array and shows honest empty state
    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('No trending hashtags available.')).toBeInTheDocument();
    expect(getTrendingTags).toHaveBeenCalledTimes(2);
  });

  it('TimelineView renders retryable ViewErrorState and suppresses empty-filter copy when error occurs with zero entries', async () => {
    const user = userEvent.setup();
    const acc = makeAccount('acc-1', 'elena', 'Elena Rostova');
    const post = makeStatus('tl-1', acc, '<p>Recovered timeline post</p>');
    const getTimelinePage = vi
      .fn()
      .mockRejectedValueOnce(new Error('Timeline request failed'))
      .mockResolvedValueOnce({ items: [post], nextMaxId: null });

    const client = createMockClient({ getTimelinePage });
    setupAppMocks(client);

    render(<TimelineView kind="home" title="Home" />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Timeline request failed');
    expect(screen.queryByText(/No posts match the current timeline filters/i)).toBeNull();

    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Recovered timeline post')).toBeInTheDocument();
  });

  it('TimelineView clears stale posts when switching to a failing timeline', async () => {
    const user = userEvent.setup();
    const acc = makeAccount('acc-1', 'elena', 'Elena Rostova');
    const homePost = makeStatus('home-1', acc, '<p>Loaded home post</p>');
    const localPost = makeStatus('local-1', acc, '<p>Recovered local post</p>');
    const getTimelinePage = vi.fn().mockImplementation((kind: string) => {
      if (kind === 'home') return Promise.resolve({ items: [homePost], nextMaxId: null });
      if (kind === 'local' && getTimelinePage.mock.calls.filter((c) => c[0] === 'local').length === 1) {
        return Promise.reject(new Error('Local timeline unavailable'));
      }
      return Promise.resolve({ items: [localPost], nextMaxId: null });
    });

    const client = createMockClient({ getTimelinePage });
    setupAppMocks(client);

    const { rerender } = render(<TimelineView kind="home" title="Home" />);
    expect(await screen.findByText('Loaded home post')).toBeInTheDocument();

    rerender(<TimelineView kind="local" title="Local Timeline" />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Local timeline unavailable');
    expect(screen.queryByText('Loaded home post')).toBeNull();
    expect(screen.queryByText(/No posts match the current timeline filters/i)).toBeNull();

    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Recovered local post')).toBeInTheDocument();
  });

  it('NotificationsView shows retryable ViewErrorState on load failure and catches clear/accept/dismiss rejections', async () => {
    const user = userEvent.setup();

    const requester = makeAccount('req-acc', 'samira', 'Samira Osei');
    const notifRequest: NotificationRequest = {
      id: 'nreq-1',
      created_at: '2026-12-01T12:00:00Z',
      updated_at: '2026-12-01T12:00:00Z',
      account: requester,
      notifications_count: 2,
    };

    const getGroupedNotifications = vi
      .fn()
      .mockRejectedValueOnce(new Error('Notifications offline'))
      .mockResolvedValue({ accounts: [], statuses: [], notification_groups: [] });

    const client = createMockClient({
      getGroupedNotifications,
      getNotificationRequests: vi.fn().mockResolvedValue([notifRequest]),
      clearNotifications: vi.fn().mockRejectedValue(new Error('Clear failed')),
      acceptNotificationRequest: vi.fn().mockRejectedValue(new Error('Accept failed')),
      dismissNotificationRequest: vi.fn().mockRejectedValue(new Error('Dismiss failed')),
    });
    const { announce } = setupAppMocks(client);

    render(<NotificationsView />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Notifications offline');
    expect(screen.queryByText(/You’re all caught up/i)).toBeNull();

    // Retry recovers to empty notifications + 1 request
    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText(/You’re all caught up/i)).toBeInTheDocument();

    // Clear rejection is caught and announced
    await user.click(screen.getByRole('button', { name: /Clear/i }));
    await waitFor(() => {
      expect(announce).toHaveBeenCalledWith('Clear failed');
    });

    // Accept & Dismiss rejections are caught and announced without unhandled rejections
    await user.click(screen.getByRole('tab', { name: /Requests/i }));
    await user.click(await screen.findByRole('button', { name: /^Accept$/i }));
    await waitFor(() => {
      expect(announce).toHaveBeenCalledWith('Accept failed');
    });

    await user.click(screen.getByRole('button', { name: /^Dismiss$/i }));
    await waitFor(() => {
      expect(announce).toHaveBeenCalledWith('Dismiss failed');
    });
  });

  it('MessagesView renders retryable ViewErrorState instead of empty state when initial load fails', async () => {
    const user = userEvent.setup();
    const other = makeAccount('acc-2', 'maya', 'Maya Lin');
    const dm = makeStatus('dm-1', other, '<p>Secret hello</p>');
    const getConversations = vi
      .fn()
      .mockRejectedValueOnce(new Error('Messages inbox unavailable'))
      .mockResolvedValueOnce({
        items: [{ id: 'conv-1', unread: true, accounts: [other], last_status: dm }],
        nextMaxId: null,
      });

    const client = createMockClient({ getConversations });
    setupAppMocks(client);

    render(<MessagesView />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Messages inbox unavailable');
    expect(screen.queryByText(/No private conversations yet/i)).toBeNull();

    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Secret hello')).toBeInTheDocument();
  });

  it('RightRail isolates trending failures with Promise.allSettled and renders retryable search error', async () => {
    const user = userEvent.setup();
    const acc = makeAccount('acc-3', 'nora', 'Nora Chen');
    const search = vi
      .fn()
      .mockRejectedValueOnce(new Error('Search service unavailable'))
      .mockResolvedValueOnce({ accounts: [acc], hashtags: [], statuses: [] });

    const client = createMockClient({
      getTrendingTags: vi.fn().mockRejectedValue(new Error('Tags disabled')),
      getTrendingLinks: vi.fn().mockResolvedValue([
        {
          url: 'https://example.org/story',
          title: 'Healthy Trending Link',
          description: 'Desc',
          type: 'link',
          provider_name: 'Example',
        },
      ]),
      search,
    });
    setupAppMocks(client);

    render(<RightRail />);

    // Healthy trending links still render even though getTrendingTags rejected
    expect(await screen.findByText('Healthy Trending Link')).toBeInTheDocument();

    // Instant search error renders inline ViewErrorState with Retry
    const searchInput = screen.getByLabelText(/Search posts, people, and hashtags/i);
    await user.type(searchInput, 'nora');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Search service unavailable');

    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Nora Chen')).toBeInTheDocument();
    expect(search).toHaveBeenCalledTimes(2);
  });
});
