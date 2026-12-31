import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import type {
  Account,
  Collection,
  Conversation,
  List,
  MutedAccount,
  NotificationPolicy,
  NotificationRequest,
  Status,
} from '../api/types';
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

import { usePendingActions } from '../state/usePendingActions';
import { BoostsCarousel } from '../components/BoostsCarousel';
import { StatusCard } from '../components/StatusCard';
import { NotificationsView } from '../components/NotificationsView';
import { ListsView } from '../components/ListsView';
import { CollectionsView } from '../components/CollectionsView';
import { MessagesView } from '../components/MessagesView';
import { SettingsModerationPanel } from '../components/SettingsModerationPanel';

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
    followers_count: 10,
    following_count: 5,
    statuses_count: 3,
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
    reblogs_count: 4,
    favourites_count: 9,
    quotes_count: 0,
    favourited: false,
    reblogged: false,
    bookmarked: false,
    muted: false,
    content: '<p>Hello fediverse!</p>',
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

function setupMockApp(overrides: {
  client?: Partial<IMastodonClient>;
  prefs?: Partial<typeof BASE_PREFS>;
  lists?: List[];
  collections?: Collection[];
  currentAccount?: Account;
  confirm?: ReturnType<typeof vi.fn>;
  announce?: ReturnType<typeof vi.fn>;
} = {}) {
  const client = {
    isAuthenticated: true,
    instance: 'https://example.social',
    favouriteStatus: vi.fn(),
    reblogStatus: vi.fn(),
    bookmarkStatus: vi.fn(),
    deleteStatus: vi.fn(),
    getStatusSource: vi.fn().mockResolvedValue({ id: 'st-1', text: 'source text', spoiler_text: '' }),
    muteAccount: vi.fn(),
    blockAccount: vi.fn(),
    muteStatus: vi.fn(),
    getGroupedNotifications: vi.fn().mockResolvedValue({ accounts: [], statuses: [], notification_groups: [] }),
    getNotificationRequests: vi.fn().mockResolvedValue([]),
    getFollowRequests: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
    getNotificationPolicy: vi.fn().mockResolvedValue(null),
    updateNotificationPolicy: vi.fn(),
    authorizeFollowRequest: vi.fn(),
    rejectFollowRequest: vi.fn(),
    acceptNotificationRequest: vi.fn(),
    dismissNotificationRequest: vi.fn(),
    clearNotifications: vi.fn(),
    createList: vi.fn(),
    updateList: vi.fn(),
    deleteList: vi.fn(),
    getListAccounts: vi.fn().mockResolvedValue([]),
    searchAccounts: vi.fn().mockResolvedValue([]),
    addListAccounts: vi.fn(),
    removeListAccounts: vi.fn(),
    getCollections: vi.fn().mockResolvedValue([]),
    createCollection: vi.fn(),
    updateCollection: vi.fn(),
    deleteCollection: vi.fn(),
    getConversations: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
    markConversationRead: vi.fn(),
    deleteConversation: vi.fn(),
    getBlocks: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
    getMutes: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
    getDomainBlocks: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
    blockDomain: vi.fn(),
    unblockDomain: vi.fn(),
    ...overrides.client,
  } as unknown as IMastodonClient;

  const announce = overrides.announce ?? vi.fn();
  const confirm = overrides.confirm ?? vi.fn().mockResolvedValue(true);

  const ctx = {
    activeSession: { id: 'sess-1', instance: 'https://example.social', accountId: 'me', mode: 'oauth' },
    client,
    capabilities: { ...detectCapabilities(null), collections: true, notificationRequests: true },
    capabilitiesReady: true,
    currentAccount: overrides.currentAccount ?? makeAccount('me', 'me'),
    prefs: { ...BASE_PREFS, ...overrides.prefs },
    lists: overrides.lists ?? [],
    collections: overrides.collections ?? [],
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
    markNotificationsRead: vi.fn(),
    refreshSidebarData: vi.fn(),
    refreshLists: vi.fn().mockResolvedValue(undefined),
    refreshCollections: vi.fn().mockResolvedValue(undefined),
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

describe('usePendingActions', () => {
  it('ignores concurrent calls for the same key synchronously, allows independent keys in parallel, and releases keys after rejection', async () => {
    const { result } = renderHook(() => usePendingActions());

    const d1 = deferred<string>();
    const d2 = deferred<string>();
    const task1 = vi.fn(() => d1.promise);
    const task2 = vi.fn(() => d2.promise);

    let p1!: Promise<string | undefined>;
    let p1Dup!: Promise<string | undefined>;
    let p2!: Promise<string | undefined>;

    act(() => {
      // Two synchronous invocations for the same key within the same render frame
      p1 = result.current.run('item:1', task1);
      p1Dup = result.current.run('item:1', task1);
      // Independent key runs concurrently
      p2 = result.current.run('item:2', task2);
    });

    expect(task1).toHaveBeenCalledTimes(1);
    expect(task2).toHaveBeenCalledTimes(1);
    expect(result.current.isPending('item:1')).toBe(true);
    expect(result.current.isPending('item:2')).toBe(true);
    expect(result.current.hasPending('item:')).toBe(true);
    expect(await p1Dup).toBeUndefined();

    // Reject item:1 -> key must be released in finally
    await act(async () => {
      d1.reject(new Error('Boom'));
      await expect(p1).rejects.toThrow('Boom');
    });

    expect(result.current.isPending('item:1')).toBe(false);
    expect(result.current.isPendingSync('item:1')).toBe(false);
    expect(result.current.isPending('item:2')).toBe(true);

    // Retry item:1 now succeeds
    const retryTask = vi.fn().mockResolvedValue('recovered');
    await act(async () => {
      const val = await result.current.run('item:1', retryTask);
      expect(val).toBe('recovered');
    });
    expect(retryTask).toHaveBeenCalledTimes(1);
    expect(result.current.isPending('item:1')).toBe(false);

    // Resolve item:2
    await act(async () => {
      d2.resolve('ok');
      expect(await p2).toBe('ok');
    });
    expect(result.current.isPending('item:2')).toBe(false);
    expect(result.current.hasPending()).toBe(false);
  });
});

describe('BoostsCarousel optimistic boost & favorite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('optimistically updates Boost and Favorite, passes pending to StatusActionButton, blocks duplicate clicks, and rolls back on failure', async () => {
    const boostReq = deferred<Status>();
    const favReq = deferred<Status>();
    const reblogStatus = vi.fn().mockReturnValue(boostReq.promise);
    const favouriteStatus = vi.fn().mockReturnValue(favReq.promise);
    const { announce } = setupMockApp({ client: { reblogStatus, favouriteStatus } });

    const orig = makeStatus('orig-1', { reblogged: false, reblogs_count: 4, favourited: false, favourites_count: 9 });
    const boostedWrapper = makeStatus('boost-1', {
      account: makeAccount('booster-1', 'sam'),
      reblog: orig,
    });

    render(<BoostsCarousel items={[boostedWrapper]} />);

    const boostBtn = screen.getByRole('button', { name: /^Boost\b/i });
    const favBtn = screen.getByRole('button', { name: /^Favorite\b/i });

    // Rapid double click on Boost -> only 1 API call, immediate optimistic update
    fireEvent.click(boostBtn);
    fireEvent.click(boostBtn);

    expect(reblogStatus).toHaveBeenCalledTimes(1);
    expect(boostBtn).toHaveAttribute('aria-pressed', 'true');
    expect(boostBtn).toHaveAttribute('aria-busy', 'true');
    expect(boostBtn).toBeDisabled();
    expect(boostBtn.className).toContain('is-pending');
    expect(boostBtn).toHaveTextContent('5');

    // Independent Favorite works in parallel and also blocks duplicate clicks
    fireEvent.click(favBtn);
    fireEvent.click(favBtn);

    expect(favouriteStatus).toHaveBeenCalledTimes(1);
    expect(favBtn).toHaveAttribute('aria-pressed', 'true');
    expect(favBtn).toHaveAttribute('aria-busy', 'true');
    expect(favBtn).toBeDisabled();
    expect(favBtn.className).toContain('is-pending');
    expect(favBtn).toHaveTextContent('10');

    // Reject both -> rollback cleanly and announce errors
    await act(async () => {
      boostReq.reject(new Error('Boost failed'));
      favReq.reject(new Error('Fav failed'));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(boostBtn).toHaveAttribute('aria-pressed', 'false');
      expect(boostBtn).not.toHaveAttribute('aria-busy');
      expect(boostBtn).not.toBeDisabled();
      expect(boostBtn).toHaveTextContent('4');

      expect(favBtn).toHaveAttribute('aria-pressed', 'false');
      expect(favBtn).not.toHaveAttribute('aria-busy');
      expect(favBtn).not.toBeDisabled();
      expect(favBtn).toHaveTextContent('9');
    });

    expect(announce).toHaveBeenCalledWith('Boost failed');
    expect(announce).toHaveBeenCalledWith('Fav failed');
  });
});

describe('StatusCard destructive menu action pending guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('guards Delete post and Delete & redraft with pending state and blocks duplicate API calls', async () => {
    const delReq = deferred<void>();
    const deleteStatus = vi.fn().mockReturnValue(delReq.promise);
    const me = makeAccount('me', 'me');
    const { announce } = setupMockApp({
      currentAccount: me,
      client: { deleteStatus },
    });

    const ownStatus = makeStatus('own-1', { account: me });
    render(<StatusCard status={ownStatus} />);

    // Open menu and trigger Delete post
    fireEvent.click(screen.getByRole('button', { name: /More post actions/i }));
    const deleteBtn = screen.getByRole('menuitem', { name: /Delete post/i });
    fireEvent.click(deleteBtn);

    await waitFor(() => expect(deleteStatus).toHaveBeenCalledTimes(1));

    // Reopen menu while delete is in flight -> Delete and Delete & redraft are disabled, Delete has aria-busy + is-pending
    fireEvent.click(screen.getByRole('button', { name: /More post actions/i }));
    const busyDeleteBtn = screen.getByRole('menuitem', { name: /Delete post/i });
    const busyRedraftBtn = screen.getByRole('menuitem', { name: /Delete & redraft/i });
    expect(busyDeleteBtn).toBeDisabled();
    expect(busyDeleteBtn).toHaveAttribute('aria-busy', 'true');
    expect(busyDeleteBtn.className).toContain('is-pending');
    expect(busyRedraftBtn).toBeDisabled();

    // Extra click while pending sends no second API call
    fireEvent.click(busyDeleteBtn);
    expect(deleteStatus).toHaveBeenCalledTimes(1);

    // Reject -> re-enables cleanly
    await act(async () => {
      delReq.reject(new Error('Delete error'));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(busyDeleteBtn).not.toBeDisabled();
      expect(busyDeleteBtn).not.toHaveAttribute('aria-busy');
    });
    expect(announce).toHaveBeenCalledWith('Delete error');
  });

  it('guards Mute author and Block author with pending state and blocks duplicate API calls', async () => {
    const muteReq = deferred<void>();
    const blockReq = deferred<void>();
    const muteAccount = vi.fn().mockReturnValue(muteReq.promise);
    const blockAccount = vi.fn().mockReturnValue(blockReq.promise);
    setupMockApp({ client: { muteAccount, blockAccount } });

    const otherStatus = makeStatus('other-1', { account: makeAccount('author-2', 'alex') });
    render(<StatusCard status={otherStatus} />);

    // Trigger Mute author
    fireEvent.click(screen.getByRole('button', { name: /More post actions/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Mute @alex/i }));
    await waitFor(() => expect(muteAccount).toHaveBeenCalledTimes(1));

    // Reopen menu -> Mute is disabled + aria-busy, Block is still interactive
    fireEvent.click(screen.getByRole('button', { name: /More post actions/i }));
    const muteItem = screen.getByRole('menuitem', { name: /Mute @alex/i });
    const blockItem = screen.getByRole('menuitem', { name: /Block @alex/i });
    expect(muteItem).toBeDisabled();
    expect(muteItem).toHaveAttribute('aria-busy', 'true');
    expect(muteItem.className).toContain('is-pending');
    expect(blockItem).not.toBeDisabled();

    // Trigger Block author
    fireEvent.click(blockItem);
    await waitFor(() => expect(blockAccount).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: /More post actions/i }));
    const busyBlockItem = screen.getByRole('menuitem', { name: /Block @alex/i });
    expect(busyBlockItem).toBeDisabled();
    expect(busyBlockItem).toHaveAttribute('aria-busy', 'true');
    expect(busyBlockItem.className).toContain('is-pending');

    await act(async () => {
      muteReq.reject(new Error('Mute failed'));
      blockReq.reject(new Error('Block failed'));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByRole('menuitem', { name: /Mute @alex/i })).not.toBeDisabled();
      expect(screen.getByRole('menuitem', { name: /Block @alex/i })).not.toBeDisabled();
    });
  });
});

describe('NotificationsView per-control and per-account pending guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('guards policy selects per control while keeping other dropdowns interactive', async () => {
    const policyReq = deferred<NotificationPolicy>();
    const basePolicy: NotificationPolicy = {
      for_not_following: 'accept',
      for_not_followers: 'accept',
      for_new_accounts: 'accept',
      for_private_mentions: 'accept',
      for_limited_accounts: 'accept',
    };
    const updateNotificationPolicy = vi.fn().mockReturnValue(policyReq.promise);
    setupMockApp({
      client: {
        getNotificationPolicy: vi.fn().mockResolvedValue(basePolicy),
        updateNotificationPolicy,
      },
    });

    render(<NotificationsView />);

    fireEvent.click(screen.getByRole('tab', { name: /Filter Policy/i }));

    const firstSelect = await screen.findByLabelText(/People you don’t follow/i);
    const secondSelect = screen.getByLabelText(/People who don’t follow you/i);

    fireEvent.change(firstSelect, { target: { value: 'filter' } });
    fireEvent.change(firstSelect, { target: { value: 'drop' } });

    expect(updateNotificationPolicy).toHaveBeenCalledTimes(1);
    expect(firstSelect).toBeDisabled();
    expect(firstSelect).toHaveAttribute('aria-busy', 'true');
    expect(firstSelect.className).toContain('is-pending');
    expect(secondSelect).not.toBeDisabled();

    await act(async () => {
      policyReq.resolve({ ...basePolicy, for_not_following: 'filter' });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(firstSelect).not.toBeDisabled();
      expect(firstSelect).not.toHaveAttribute('aria-busy');
    });
  });

  it('guards follow-request and notification-request buttons per item and blocks rapid double clicks', async () => {
    const authReq = deferred<void>();
    const acceptReq = deferred<void>();
    const authorizeFollowRequest = vi.fn().mockReturnValue(authReq.promise);
    const acceptNotificationRequest = vi.fn().mockReturnValue(acceptReq.promise);

    const acc1 = makeAccount('f-1', 'nora');
    const acc2 = makeAccount('f-2', 'omar');
    const notifReq: NotificationRequest = {
      id: 'nr-1',
      created_at: '2026-01-01T12:00:00Z',
      updated_at: '2026-01-01T12:00:00Z',
      account: makeAccount('nr-acc', 'pat'),
      notifications_count: 2,
    };

    setupMockApp({
      client: {
        getFollowRequests: vi.fn().mockResolvedValue({ items: [acc1, acc2], nextMaxId: null }),
        getNotificationRequests: vi.fn().mockResolvedValue([notifReq]),
        authorizeFollowRequest,
        acceptNotificationRequest,
      },
    });

    render(<NotificationsView />);

    const requestsTab = await screen.findByRole('tab', { name: /^Requests$/i });
    fireEvent.click(requestsTab);

    await screen.findByRole('tab', { name: /Requests \(3\)/i });
    const acceptButtons = await screen.findAllByRole('button', { name: /^Accept$/i });
    expect(acceptButtons).toHaveLength(3);

    // Double click first follow request Accept
    fireEvent.click(acceptButtons[0]);
    fireEvent.click(acceptButtons[0]);

    expect(authorizeFollowRequest).toHaveBeenCalledTimes(1);
    expect(acceptButtons[0]).toBeDisabled();
    expect(acceptButtons[0]).toHaveAttribute('aria-busy', 'true');
    expect(acceptButtons[0].className).toContain('is-pending');
    // Second follow request remains interactive
    expect(acceptButtons[1]).not.toBeDisabled();

    // Double click notification request Accept
    fireEvent.click(acceptButtons[2]);
    fireEvent.click(acceptButtons[2]);
    expect(acceptNotificationRequest).toHaveBeenCalledTimes(1);
    expect(acceptButtons[2]).toBeDisabled();
    expect(acceptButtons[2]).toHaveAttribute('aria-busy', 'true');

    await act(async () => {
      authReq.reject(new Error('Follow accept failed'));
      acceptReq.reject(new Error('Notif accept failed'));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(acceptButtons[0]).not.toBeDisabled();
      expect(acceptButtons[0]).not.toHaveAttribute('aria-busy');
      expect(acceptButtons[2]).not.toBeDisabled();
      expect(acceptButtons[2]).not.toHaveAttribute('aria-busy');
    });
  });
});

describe('ListsView per-item pending guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('guards deleting lists and adding/removing members with pending state and blocks double clicks', async () => {
    const deleteReq = deferred<void>();
    const addReq = deferred<void>();
    const removeReq = deferred<void>();

    const list1: List = { id: 'l-1', title: 'Friends', replies_policy: 'list', exclusive: false };
    const list2: List = { id: 'l-2', title: 'News', replies_policy: 'followed', exclusive: false };
    const existingMember = makeAccount('m-1', 'maya');
    const candidateMember = makeAccount('m-2', 'liam');

    const deleteList = vi.fn().mockReturnValue(deleteReq.promise);
    const addListAccounts = vi.fn().mockReturnValue(addReq.promise);
    const removeListAccounts = vi.fn().mockReturnValue(removeReq.promise);

    setupMockApp({
      lists: [list1, list2],
      client: {
        deleteList,
        getListAccounts: vi.fn().mockResolvedValue([existingMember]),
        searchAccounts: vi.fn().mockResolvedValue([candidateMember]),
        addListAccounts,
        removeListAccounts,
      },
    });

    render(<ListsView />);

    // Delete list1 twice rapidly
    const delList1Btn = screen.getByRole('button', { name: 'Delete list Friends' });
    const delList2Btn = screen.getByRole('button', { name: 'Delete list News' });
    fireEvent.click(delList1Btn);
    fireEvent.click(delList1Btn);

    await waitFor(() => expect(deleteList).toHaveBeenCalledTimes(1));
    expect(delList1Btn).toBeDisabled();
    expect(delList1Btn).toHaveAttribute('aria-busy', 'true');
    expect(delList1Btn.className).toContain('is-pending');
    expect(delList2Btn).not.toBeDisabled();

    // Open members panel for list2
    fireEvent.click(screen.getByRole('button', { name: 'Manage members of News' }));
    const removeBtn = await screen.findByRole('button', { name: 'Remove @maya from News' });

    // Search and add candidateMember
    const searchInput = screen.getByLabelText('Add account to News');
    fireEvent.change(searchInput, { target: { value: 'liam' } });
    const addBtn = await screen.findByRole('button', { name: /^Add$/i });

    fireEvent.click(addBtn);
    fireEvent.click(addBtn);
    expect(addListAccounts).toHaveBeenCalledTimes(1);
    expect(addBtn).toBeDisabled();
    expect(addBtn).toHaveAttribute('aria-busy', 'true');

    // Remove existingMember twice rapidly
    fireEvent.click(removeBtn);
    fireEvent.click(removeBtn);
    expect(removeListAccounts).toHaveBeenCalledTimes(1);
    expect(removeBtn).toBeDisabled();
    expect(removeBtn).toHaveAttribute('aria-busy', 'true');

    await act(async () => {
      deleteReq.reject(new Error('Delete list error'));
      addReq.reject(new Error('Add member error'));
      removeReq.reject(new Error('Remove member error'));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(delList1Btn).not.toBeDisabled();
      expect(addBtn).not.toBeDisabled();
      expect(removeBtn).not.toBeDisabled();
    });
  });
});

describe('CollectionsView saving and per-item pending guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('guards create, edit, and delete collection actions against duplicate submits', async () => {
    const createReq = deferred<Collection>();
    const editReq = deferred<Collection>();
    const deleteReq = deferred<void>();

    const col1: Collection = {
      id: 'col-1',
      name: 'Designers',
      description: 'Design folks',
      discoverable: true,
      item_count: 2,
      created_at: '2026-01-01T12:00:00Z',
    };

    const createCollection = vi.fn().mockReturnValue(createReq.promise);
    const updateCollection = vi.fn().mockReturnValue(editReq.promise);
    const deleteCollection = vi.fn().mockReturnValue(deleteReq.promise);

    setupMockApp({
      client: {
        getCollections: vi.fn().mockResolvedValue([col1]),
        createCollection,
        updateCollection,
        deleteCollection,
      },
    });

    render(<CollectionsView />);
    await screen.findByText('Designers');

    // Create collection
    fireEvent.click(screen.getByRole('button', { name: /New Collection/i }));
    fireEvent.change(screen.getByLabelText(/Collection name/i), { target: { value: 'Writers' } });
    const createSubmit = screen.getByRole('button', { name: /Create Collection/i });
    fireEvent.submit(createSubmit.closest('form')!);
    fireEvent.submit(createSubmit.closest('form')!);

    expect(createCollection).toHaveBeenCalledTimes(1);
    expect(createSubmit).toBeDisabled();
    expect(createSubmit).toHaveAttribute('aria-busy', 'true');
    expect(createSubmit.className).toContain('is-pending');

    // Edit collection
    fireEvent.click(screen.getByRole('button', { name: 'Edit collection Designers' }));
    const saveSubmit = screen.getByRole('button', { name: /Save changes/i });
    fireEvent.submit(saveSubmit.closest('form')!);
    fireEvent.submit(saveSubmit.closest('form')!);

    expect(updateCollection).toHaveBeenCalledTimes(1);
    expect(saveSubmit).toBeDisabled();
    expect(saveSubmit).toHaveAttribute('aria-busy', 'true');
    expect(saveSubmit.className).toContain('is-pending');

    // Delete collection
    const deleteBtn = screen.getByRole('button', { name: 'Delete collection Designers' });
    fireEvent.click(deleteBtn);
    fireEvent.click(deleteBtn);

    await waitFor(() => expect(deleteCollection).toHaveBeenCalledTimes(1));
    expect(deleteBtn).toBeDisabled();
    expect(deleteBtn).toHaveAttribute('aria-busy', 'true');
    expect(deleteBtn.className).toContain('is-pending');

    await act(async () => {
      createReq.reject(new Error('Create failed'));
      editReq.reject(new Error('Edit failed'));
      deleteReq.reject(new Error('Delete failed'));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(createSubmit).not.toBeDisabled();
      expect(saveSubmit).not.toBeDisabled();
      expect(deleteBtn).not.toBeDisabled();
    });
  });
});

describe('MessagesView per-conversation pending guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('guards Mark read and Remove per conversation while leaving other conversations interactive', async () => {
    const readReq = deferred<Conversation>();
    const deleteReq = deferred<void>();
    const markConversationRead = vi.fn().mockReturnValue(readReq.promise);
    const deleteConversation = vi.fn().mockReturnValue(deleteReq.promise);

    const conv1: Conversation = {
      id: 'c-1',
      unread: true,
      accounts: [makeAccount('u-1', 'claire')],
      last_status: makeStatus('dm-1', { visibility: 'direct', content: '<p>Hey there</p>' }),
    };
    const conv2: Conversation = {
      id: 'c-2',
      unread: true,
      accounts: [makeAccount('u-2', 'devon')],
      last_status: makeStatus('dm-2', { visibility: 'direct', content: '<p>Second DM</p>' }),
    };

    setupMockApp({
      client: {
        getConversations: vi.fn().mockResolvedValue({ items: [conv1, conv2], nextMaxId: null }),
        markConversationRead,
        deleteConversation,
      },
    });

    render(<MessagesView />);
    await screen.findByText('Hey there');

    const markReadBtns = screen.getAllByRole('button', { name: /Mark read/i });
    const removeBtns = screen.getAllByRole('button', { name: /Remove conversation from inbox/i });

    // Double click Mark read on conv1
    fireEvent.click(markReadBtns[0]);
    fireEvent.click(markReadBtns[0]);
    expect(markConversationRead).toHaveBeenCalledTimes(1);
    expect(markReadBtns[0]).toBeDisabled();
    expect(markReadBtns[0]).toHaveAttribute('aria-busy', 'true');
    expect(markReadBtns[0].className).toContain('is-pending');
    expect(markReadBtns[1]).not.toBeDisabled();

    // Double click Remove on conv2
    fireEvent.click(removeBtns[1]);
    fireEvent.click(removeBtns[1]);
    await waitFor(() => expect(deleteConversation).toHaveBeenCalledTimes(1));
    expect(removeBtns[1]).toBeDisabled();
    expect(removeBtns[1]).toHaveAttribute('aria-busy', 'true');
    expect(removeBtns[1].className).toContain('is-pending');
    expect(removeBtns[0]).not.toBeDisabled();

    await act(async () => {
      readReq.reject(new Error('Read failed'));
      deleteReq.reject(new Error('Delete failed'));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(markReadBtns[0]).not.toBeDisabled();
      expect(removeBtns[1]).not.toBeDisabled();
    });
  });
});

describe('SettingsModerationPanel per-item and pagination pending guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('guards unmute, unblock, domain block/unblock, and both Load more pagination buttons', async () => {
    const unmuteReq = deferred<void>();
    const unblockReq = deferred<void>();
    const blockDomReq = deferred<void>();
    const unblockDomReq = deferred<void>();
    const moreMutesReq = deferred<{ items: MutedAccount[]; nextMaxId: string | null }>();
    const moreBlocksReq = deferred<{ items: Account[]; nextMaxId: string | null }>();

    const muted1: MutedAccount = { ...makeAccount('mu-1', 'noisy') };
    const blocked1: Account = makeAccount('bl-1', 'troll');

    const muteAccount = vi.fn().mockReturnValue(unmuteReq.promise);
    const blockAccount = vi.fn().mockReturnValue(unblockReq.promise);
    const blockDomain = vi.fn().mockReturnValue(blockDomReq.promise);
    const unblockDomain = vi.fn().mockReturnValue(unblockDomReq.promise);
    const getMutes = vi
      .fn()
      .mockResolvedValueOnce({ items: [muted1], nextMaxId: 'cursor-m' })
      .mockReturnValueOnce(moreMutesReq.promise);
    const getBlocks = vi
      .fn()
      .mockResolvedValueOnce({ items: [blocked1], nextMaxId: 'cursor-b' })
      .mockReturnValueOnce(moreBlocksReq.promise);

    setupMockApp({
      client: {
        getMutes,
        getBlocks,
        getDomainBlocks: vi.fn().mockResolvedValue({ items: ['spam.example'], nextMaxId: null }),
        muteAccount,
        blockAccount,
        blockDomain,
        unblockDomain,
      },
    });

    render(<SettingsModerationPanel />);
    await screen.findByText('@noisy@example.social');

    // Unmute
    const unmuteBtn = screen.getByRole('button', { name: /^Unmute$/i });
    fireEvent.click(unmuteBtn);
    fireEvent.click(unmuteBtn);
    expect(muteAccount).toHaveBeenCalledTimes(1);
    expect(unmuteBtn).toBeDisabled();
    expect(unmuteBtn).toHaveAttribute('aria-busy', 'true');
    expect(unmuteBtn.className).toContain('is-pending');

    // Load more muted accounts
    const loadMoreMutesBtn = screen.getByRole('button', { name: /Load more muted accounts/i });
    fireEvent.click(loadMoreMutesBtn);
    fireEvent.click(loadMoreMutesBtn);
    expect(getMutes).toHaveBeenCalledTimes(2);
    expect(loadMoreMutesBtn).toBeDisabled();
    expect(loadMoreMutesBtn).toHaveAttribute('aria-busy', 'true');

    // Unblock account & Load more blocked accounts
    const blockedSection = screen.getByText(/Blocked Accounts \(1\)/i).closest('section')!;
    const unblockAccBtn = within(blockedSection).getByRole('button', { name: /^Unblock$/i });
    fireEvent.click(unblockAccBtn);
    fireEvent.click(unblockAccBtn);
    expect(blockAccount).toHaveBeenCalledTimes(1);
    expect(unblockAccBtn).toBeDisabled();
    expect(unblockAccBtn).toHaveAttribute('aria-busy', 'true');

    const loadMoreBlocksBtn = screen.getByRole('button', { name: /Load more blocked accounts/i });
    fireEvent.click(loadMoreBlocksBtn);
    fireEvent.click(loadMoreBlocksBtn);
    expect(getBlocks).toHaveBeenCalledTimes(2);
    expect(loadMoreBlocksBtn).toBeDisabled();
    expect(loadMoreBlocksBtn).toHaveAttribute('aria-busy', 'true');

    // Block domain & Unblock domain
    const domainInput = screen.getByLabelText('Domain to block');
    fireEvent.change(domainInput, { target: { value: 'bad.example' } });
    const blockDomBtn = screen.getByRole('button', { name: /Block domain/i });
    fireEvent.submit(blockDomBtn.closest('form')!);
    fireEvent.submit(blockDomBtn.closest('form')!);
    expect(blockDomain).toHaveBeenCalledTimes(1);
    expect(blockDomBtn).toBeDisabled();
    expect(blockDomBtn).toHaveAttribute('aria-busy', 'true');

    const domainsSection = screen.getByText(/Blocked Domains \(1\)/i).closest('section')!;
    const unblockDomBtn = within(domainsSection).getByRole('button', { name: /^Unblock$/i });
    fireEvent.click(unblockDomBtn);
    fireEvent.click(unblockDomBtn);
    expect(unblockDomain).toHaveBeenCalledTimes(1);
    expect(unblockDomBtn).toBeDisabled();
    expect(unblockDomBtn).toHaveAttribute('aria-busy', 'true');

    // Reject all -> every control recovers cleanly
    await act(async () => {
      unmuteReq.reject(new Error('Unmute err'));
      unblockReq.reject(new Error('Unblock err'));
      blockDomReq.reject(new Error('Block dom err'));
      unblockDomReq.reject(new Error('Unblock dom err'));
      moreMutesReq.reject(new Error('More mutes err'));
      moreBlocksReq.reject(new Error('More blocks err'));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(unmuteBtn).not.toBeDisabled();
      expect(loadMoreMutesBtn).not.toBeDisabled();
      expect(unblockAccBtn).not.toBeDisabled();
      expect(loadMoreBlocksBtn).not.toBeDisabled();
      expect(blockDomBtn).not.toBeDisabled();
      expect(unblockDomBtn).not.toBeDisabled();
    });
  });
});
