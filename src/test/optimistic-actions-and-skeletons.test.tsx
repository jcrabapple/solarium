import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Account, Relationship, Status } from '../api/types';
import type { IMastodonClient } from '../api/client';
import { detectCapabilities } from '../api/capabilities';

const mockUseApp = vi.fn();

vi.mock('../state/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../state/AppContext')>();
  return {
    ...actual,
    useApp: () => mockUseApp(),
    useAppCore: () => mockUseApp(),
    useAppSession: () => mockUseApp(),
    useAppDirectory: () => mockUseApp(),
    useAppPrefs: () => mockUseApp(),
    useAppNavigation: () => mockUseApp(),
    useAppActions: () => mockUseApp(),
    useAppOverlays: () => mockUseApp(),
    useAppInspector: () => mockUseApp(),
    useAppDrawers: () => mockUseApp(),
    useAppDraftCount: () => mockUseApp(),
    useAppModals: () => mockUseApp(),
  };
});

import { StatusCard } from '../components/StatusCard';
import { TimelineView } from '../components/TimelineView';
import { NotificationsView } from '../components/NotificationsView';
import { ProfileView } from '../components/ProfileView';
import { ExploreView } from '../components/ExploreView';
import { MessagesView } from '../components/MessagesView';
import { CollectionsView } from '../components/CollectionsView';
import { CardSkeleton, ProfileHeaderSkeleton, SkeletonLine, StatusSkeleton } from '../components/Skeleton';
import { useProfileRelationship } from '../state/useProfileRelationship';

function deferred<T>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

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
  defaultMuteDuration: 3600,
  defaultMuteNotifications: false,
  pinTrending: true,
  fediscrobbleEnabled: false,
  fediscrobbleShowOnPosts: false,
  fediscrobbleOriginalPostsOnly: true,
  fediscrobbleShowOnProfiles: false,
  fediscrobbleShowArtwork: false,
  fediscrobbleRequireVerified: true,
  fediscrobbleFollowingOnly: false,
};

function makeAccount(id: string, username: string, overrides: Partial<Account> = {}): Account {
  return {
    id,
    username,
    acct: `${username}@example.social`,
    display_name: username.charAt(0).toUpperCase() + username.slice(1),
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '<p>Bio</p>',
    url: `https://example.social/@${username}`,
    avatar: 'https://example.social/avatar.png',
    avatar_static: 'https://example.social/avatar.png',
    header: '',
    header_static: '',
    followers_count: 42,
    following_count: 10,
    statuses_count: 5,
    emojis: [],
    fields: [],
    ...overrides,
  };
}

function makeStatus(id: string, overrides: Partial<Status> = {}): Status {
  const account = makeAccount('author-1', 'elena');
  return {
    id,
    created_at: '2026-01-01T12:00:00Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://example.social/users/elena/statuses/${id}`,
    url: `https://example.social/@elena/${id}`,
    replies_count: 1,
    reblogs_count: 3,
    favourites_count: 7,
    quotes_count: 0,
    favourited: false,
    reblogged: false,
    bookmarked: false,
    muted: false,
    content: '<p>Optimistic updates make everything feel snappy.</p>',
    reblog: null,
    account,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    edited_at: null,
    ...overrides,
  };
}

function makeRel(id: string, overrides: Partial<Relationship> = {}): Relationship {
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
    domain_blocking: false,
    endorsed: false,
    note: '',
    ...overrides,
  };
}

function setupMockApp(overrides: {
  client?: Partial<IMastodonClient>;
  prefs?: Partial<typeof BASE_PREFS>;
  confirm?: ReturnType<typeof vi.fn>;
  announce?: ReturnType<typeof vi.fn>;
} = {}) {
  const client = {
    isAuthenticated: true,
    instance: 'https://example.social',
    favouriteStatus: vi.fn(),
    reblogStatus: vi.fn(),
    bookmarkStatus: vi.fn(),
    followAccount: vi.fn(),
    getRelationships: vi.fn().mockResolvedValue([]),
    getTimelinePage: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
    getTag: vi.fn().mockResolvedValue({ name: 'solarium', url: '', following: false }),
    followTag: vi.fn(),
    getGroupedNotifications: vi.fn().mockResolvedValue({ accounts: [], statuses: [], notification_groups: [] }),
    getNotificationRequests: vi.fn().mockResolvedValue([]),
    getFollowRequests: vi.fn().mockResolvedValue([]),
    getNotificationPolicy: vi.fn().mockResolvedValue(null),
    getAccount: vi.fn(),
    getCollections: vi.fn().mockResolvedValue([]),
    getInCollections: vi.fn().mockResolvedValue([]),
    getAccountStatuses: vi.fn().mockResolvedValue([]),
    getTrendingStatuses: vi.fn().mockResolvedValue([]),
    getTrendingTags: vi.fn().mockResolvedValue([]),
    getTrendingLinks: vi.fn().mockResolvedValue([]),
    getConversationsPage: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
    ...overrides.client,
  } as unknown as IMastodonClient;

  const announce = overrides.announce ?? vi.fn();
  const confirm = overrides.confirm ?? vi.fn().mockResolvedValue(true);

  const ctx = {
    activeSession: { id: 'sess-1', instance: 'https://example.social', accountId: 'me', mode: 'oauth' },
    client,
    capabilities: { ...detectCapabilities(null), collections: true },
    capabilitiesReady: true,
    currentAccount: makeAccount('me', 'me'),
    prefs: { ...BASE_PREFS, ...overrides.prefs },
    lists: [],
    mentionDirectory: [],
    inspector: null,
    inspectorHistory: [],
    backInspector: vi.fn(),
    closeInspector: vi.fn(),
    openInspector: vi.fn(),
    openComposer: vi.fn(),
    openReportModal: vi.fn(),
    openLightbox: vi.fn(),
    setEditProfileOpen: vi.fn(),
    setUnreadNotifCount: vi.fn(),
    setUnreadMessagesCount: vi.fn(),
    refreshSidebarData: vi.fn(),
    refreshLists: vi.fn(),
    refreshCollections: vi.fn(),
    ensureCustomEmojis: vi.fn().mockResolvedValue([]),
    timelineVersion: 0,
    bumpTimeline: vi.fn(),
    subscribeUserStream: vi.fn(() => () => {}),
    subscribeReplyCreated: vi.fn(() => () => {}),
    notifyReplyCreated: vi.fn(),
    navigate: vi.fn(),
    announce,
    confirm,
  };

  mockUseApp.mockReturnValue(ctx);
  return { ctx, client, announce, confirm };
}

describe('Optimistic social actions and rollback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('optimistically updates Favorite, sets pending/aria-busy, blocks duplicate clicks, and rolls back on failure', async () => {
    const req = deferred<Status>();
    const favouriteStatus = vi.fn().mockReturnValue(req.promise);
    const { announce } = setupMockApp({ client: { favouriteStatus } });
    const status = makeStatus('st-1', { favourited: false, favourites_count: 7 });

    render(<StatusCard status={status} />);

    const favBtn = screen.getByRole('button', { name: /Favorite/i });
    expect(favBtn).toHaveAttribute('aria-pressed', 'false');
    expect(favBtn).toHaveTextContent('7');

    fireEvent.click(favBtn);

    // Immediately updated optimistically while in flight
    expect(favBtn).toHaveAttribute('aria-pressed', 'true');
    expect(favBtn).toHaveAttribute('aria-busy', 'true');
    expect(favBtn).toBeDisabled();
    expect(favBtn.className).toContain('is-faved');
    expect(favBtn.className).toContain('is-pending');
    expect(favBtn).toHaveTextContent('8');

    // Duplicate click while pending is ignored
    fireEvent.click(favBtn);
    await waitFor(() => expect(favouriteStatus).toHaveBeenCalledTimes(1));

    // Reject API call -> rolls back to prior snapshot and announces error
    await act(async () => {
      req.reject(new Error('Network offline'));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(favBtn).toHaveAttribute('aria-pressed', 'false');
      expect(favBtn).not.toHaveAttribute('aria-busy');
      expect(favBtn).not.toBeDisabled();
      expect(favBtn).toHaveTextContent('7');
    });
    expect(announce).toHaveBeenCalledWith('Network offline');
  });

  it('honours prefs.confirmBeforeBoost before applying optimistic boost and rolls back when remote resolution fails', async () => {
    const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const reblogStatus = vi.fn();
    setupMockApp({
      client: { reblogStatus },
      prefs: { confirmBeforeBoost: true },
      confirm,
    });

    const onResolveRemote = vi.fn().mockResolvedValue(null);
    const status = makeStatus('st-remote', { reblogged: false, reblogs_count: 3 });

    render(
      <StatusCard
        status={status}
        remoteOrigin="remote.example"
        onResolveRemote={onResolveRemote}
      />,
    );

    const boostBtn = screen.getByRole('button', { name: /Boost/i });

    // First click: user cancels confirm dialog -> no optimistic mutation
    fireEvent.click(boostBtn);
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(boostBtn).toHaveAttribute('aria-pressed', 'false');
    expect(boostBtn).toHaveTextContent('3');
    expect(reblogStatus).not.toHaveBeenCalled();

    // Second click: user confirms, remote resolution returns null -> rolls back cleanly
    fireEvent.click(boostBtn);
    await waitFor(() => expect(onResolveRemote).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      expect(boostBtn).toHaveAttribute('aria-pressed', 'false');
      expect(boostBtn).toHaveTextContent('3');
      expect(boostBtn).not.toBeDisabled();
    });
    expect(reblogStatus).not.toHaveBeenCalled();
  });

  it('optimistically updates Bookmark with aria-busy and reconciles on success', async () => {
    const req = deferred<Status>();
    const bookmarkStatus = vi.fn().mockReturnValue(req.promise);
    const { announce } = setupMockApp({ client: { bookmarkStatus } });
    const status = makeStatus('st-bm', { bookmarked: false });

    render(<StatusCard status={status} />);

    const bmBtn = screen.getByRole('button', { name: /Bookmark post/i });
    fireEvent.click(bmBtn);

    expect(bmBtn).toHaveAttribute('aria-pressed', 'true');
    expect(bmBtn).toHaveAttribute('aria-busy', 'true');
    expect(bmBtn).toBeDisabled();
    expect(bmBtn.className).toContain('is-bookmarked');
    expect(bmBtn.className).toContain('is-pending');

    await act(async () => {
      req.resolve({ ...status, bookmarked: true });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(bmBtn).not.toHaveAttribute('aria-busy');
      expect(bmBtn).not.toBeDisabled();
      expect(bmBtn).toHaveAttribute('aria-pressed', 'true');
    });
    expect(announce).toHaveBeenCalledWith('Saved to bookmarks');
  });

  it('handles TimelineView f/b keyboard shortcuts optimistically with confirmBeforeBoost, concurrency guard, and rollback', async () => {
    const favReq = deferred<Status>();
    const favouriteStatus = vi.fn().mockReturnValue(favReq.promise);
    const reblogStatus = vi.fn();
    const confirm = vi.fn().mockResolvedValue(false);
    const status = makeStatus('st-kbd', { favourited: false, favourites_count: 5, reblogged: false, reblogs_count: 2 });

    const { announce } = setupMockApp({
      client: {
        getTimelinePage: vi.fn().mockResolvedValue({ items: [status], nextMaxId: null }),
        favouriteStatus,
        reblogStatus,
      },
      prefs: { confirmBeforeBoost: true },
      confirm,
    });

    render(<TimelineView kind="home" title="Home" />);

    await screen.findByText(/Optimistic updates make everything feel snappy/);

    // Focus first post via 'j'
    fireEvent.keyDown(window, { key: 'j' });

    // Press 'f' twice rapidly -> only 1 API call, immediate optimistic update
    fireEvent.keyDown(window, { key: 'f' });
    fireEvent.keyDown(window, { key: 'f' });

    expect(favouriteStatus).toHaveBeenCalledTimes(1);
    const favBtn = screen.getByRole('button', { name: /Favorite/i });
    expect(favBtn).toHaveAttribute('aria-pressed', 'true');
    expect(favBtn).toHaveTextContent('6');

    // Reject -> reverts to 5 and announces error
    await act(async () => {
      favReq.reject(new Error('Favorite failed'));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(favBtn).toHaveAttribute('aria-pressed', 'false');
      expect(favBtn).toHaveTextContent('5');
    });
    expect(announce).toHaveBeenCalledWith('Favorite failed');

    // Press 'b' with confirmBeforeBoost enabled and rejected -> no boost API call
    fireEvent.keyDown(window, { key: 'b' });
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(reblogStatus).not.toHaveBeenCalled();
  });

  it('optimistically toggles hashtag follow in TimelineView and rolls back on error', async () => {
    const user = userEvent.setup();
    const followReq = deferred<{ name: string; url: string; following: boolean }>();
    const followTag = vi.fn().mockReturnValue(followReq.promise);
    const { announce } = setupMockApp({
      client: {
        getTimelinePage: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
        getTag: vi.fn().mockResolvedValue({ name: 'solarium', url: '', following: false }),
        followTag,
      },
    });

    render(<TimelineView kind="tag" tag="solarium" title="#solarium" />);

    const followBtn = await screen.findByRole('button', { name: /^Follow$/i });
    await user.click(followBtn);

    expect(followBtn).toHaveTextContent('Following');
    expect(followBtn).toHaveAttribute('aria-busy', 'true');
    expect(followBtn).toBeDisabled();

    await act(async () => {
      followReq.reject(new Error('Tag follow error'));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(followBtn).toHaveTextContent('Follow');
      expect(followBtn).not.toHaveAttribute('aria-busy');
    });
    expect(announce).toHaveBeenCalledWith('Tag follow error');
  });

  it('optimistically toggles follow in useProfileRelationship, reconciles requested state, and rolls back on failure', async () => {
    const req1 = deferred<Relationship>();
    const req2 = deferred<Relationship>();
    const followAccount = vi.fn().mockReturnValueOnce(req1.promise).mockReturnValueOnce(req2.promise);
    const { announce } = setupMockApp({ client: { followAccount } });

    const initialAccount = makeAccount('acc-1', 'sam', { followers_count: 10, locked: false });
    const initialRel = makeRel('acc-1', { following: false, requested: false });

    const { result } = renderHook(() => {
      const [account, setAccount] = useState<Account | null>(initialAccount);
      const [rel, setRel] = useState<Relationship | null>(initialRel);
      const hook = useProfileRelationship({ account, rel, setAccount, setRel, resetKey: 'acc-1' });
      return { account, rel, ...hook };
    });

    // Trigger follow -> immediately optimistic following + count 11
    let followPromise!: Promise<void>;
    act(() => {
      followPromise = result.current.handleToggleFollow();
    });

    expect(result.current.rel?.following).toBe(true);
    expect(result.current.account?.followers_count).toBe(11);

    // Server returns requested: true (remote account) -> reconciles to requested and restores count to 10
    await act(async () => {
      req1.resolve(makeRel('acc-1', { following: false, requested: true }));
      await followPromise;
    });

    expect(result.current.rel?.following).toBe(false);
    expect(result.current.rel?.requested).toBe(true);
    expect(result.current.account?.followers_count).toBe(10);

    // Cancel request -> optimistic unrequested, then server fails -> rolls back to requested: true
    let cancelPromise!: Promise<void>;
    act(() => {
      cancelPromise = result.current.handleToggleFollow();
    });
    expect(result.current.rel?.requested).toBe(false);

    await act(async () => {
      req2.reject(new Error('Server unavailable'));
      await cancelPromise;
    });

    expect(result.current.rel?.requested).toBe(true);
    expect(result.current.account?.followers_count).toBe(10);
    expect(announce).toHaveBeenCalledWith('Server unavailable');
  });
});

describe('Reusable view skeletons and accessibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('marks skeleton containers with aria-busy and aria-label and hides decorative blocks', () => {
    const { container } = render(
      <div>
        <SkeletonLine width="50%" />
        <StatusSkeleton count={2} showMedia label="Loading timeline posts" />
        <CardSkeleton count={2} variant="row" showAvatar label="Loading rows" />
        <ProfileHeaderSkeleton label="Loading profile header" />
      </div>,
    );

    const statusRegions = screen.getAllByRole('status');
    expect(statusRegions).toHaveLength(3);
    for (const region of statusRegions) {
      expect(region).toHaveAttribute('aria-busy', 'true');
      expect(region).toHaveAttribute('aria-label');
    }

    const decorativeBlocks = container.querySelectorAll('.skeleton-block');
    expect(decorativeBlocks.length).toBeGreaterThan(5);
    for (const block of decorativeBlocks) {
      const hidden =
        block.getAttribute('aria-hidden') === 'true' || Boolean(block.closest('[aria-hidden="true"]'));
      expect(hidden).toBe(true);
    }
  });

  it('renders layout-matched skeletons instead of bare Loading text in primary views while fetching', () => {
    const never = new Promise<never>(() => {});
    setupMockApp({
      client: {
        getTimelinePage: vi.fn().mockReturnValue(never),
        getGroupedNotifications: vi.fn().mockReturnValue(never),
        getAccount: vi.fn().mockReturnValue(never),
        getTrendingStatuses: vi.fn().mockReturnValue(never),
        getTrendingTags: vi.fn().mockReturnValue(never),
        getTrendingLinks: vi.fn().mockReturnValue(never),
        getConversations: vi.fn().mockReturnValue(never),
        getCollections: vi.fn().mockReturnValue(never),
      },
    });

    const { unmount: u1 } = render(<TimelineView kind="home" title="Home" />);
    expect(screen.getByRole('status', { name: 'Loading posts' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText(/Loading posts…/)).toBeNull();
    u1();

    const { unmount: u2 } = render(<NotificationsView />);
    expect(screen.getByRole('status', { name: 'Loading notifications' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText(/Loading notifications…/)).toBeNull();
    u2();

    const { unmount: u3 } = render(<ProfileView accountId="acc-1" />);
    expect(screen.getByRole('status', { name: 'Loading profile' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText(/Loading profile…/)).toBeNull();
    u3();

    const { unmount: u4 } = render(<ExploreView />);
    expect(screen.getByRole('status', { name: 'Loading trending posts' })).toHaveAttribute('aria-busy', 'true');
    u4();

    const { unmount: u5 } = render(<MessagesView />);
    expect(screen.getByRole('status', { name: 'Loading private messages' })).toHaveAttribute('aria-busy', 'true');
    u5();

    const { unmount: u6 } = render(<CollectionsView />);
    expect(screen.getByRole('status', { name: 'Loading collections' })).toHaveAttribute('aria-busy', 'true');
    u6();
  });
});
