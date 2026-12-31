import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Account, Relationship } from '../api/types';
import type { IMastodonClient } from '../api/client';
import { detectCapabilities } from '../api/capabilities';
import type { InspectorTarget } from '../state/AppContext';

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

import { useProfileRelationship } from '../state/useProfileRelationship';
import { ProfileView } from '../components/ProfileView';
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
    acct: `${username}@remote.example`,
    display_name: username.charAt(0).toUpperCase() + username.slice(1),
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '<p>Bio</p>',
    url: `https://remote.example/@${username}`,
    avatar: 'https://remote.example/avatar.png',
    avatar_static: 'https://remote.example/avatar.png',
    header: '',
    header_static: '',
    followers_count: 100,
    following_count: 20,
    statuses_count: 5,
    emojis: [],
    fields: [],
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

function createMockContext(overrides: {
  client?: Partial<IMastodonClient>;
  inspector?: InspectorTarget | null;
  confirm?: ReturnType<typeof vi.fn>;
  bumpTimeline?: ReturnType<typeof vi.fn>;
  announce?: ReturnType<typeof vi.fn>;
  openComposer?: ReturnType<typeof vi.fn>;
  openReportModal?: ReturnType<typeof vi.fn>;
} = {}) {
  const client = {
    isAuthenticated: true,
    instance: 'https://home.example',
    getAccount: vi.fn(),
    getRelationships: vi.fn(),
    getCollections: vi.fn().mockResolvedValue([]),
    getInCollections: vi.fn().mockResolvedValue([]),
    getAccountStatuses: vi.fn().mockResolvedValue([]),
    getAccountLists: vi.fn().mockResolvedValue([]),
    followAccount: vi.fn(),
    muteAccount: vi.fn(),
    blockAccount: vi.fn(),
    ...overrides.client,
  } as unknown as IMastodonClient;

  const announce = overrides.announce ?? vi.fn();
  const bumpTimeline = overrides.bumpTimeline ?? vi.fn();
  const confirm = overrides.confirm ?? vi.fn().mockResolvedValue(true);
  const openComposer = overrides.openComposer ?? vi.fn();
  const openReportModal = overrides.openReportModal ?? vi.fn();

  const ctx = {
    activeSession: { id: 'sess-1', instance: 'https://home.example', accountId: 'me', mode: 'oauth' },
    client,
    capabilities: detectCapabilities(null),
    capabilitiesReady: true,
    currentAccount: makeAccount('me', 'me', { acct: 'me' }),
    prefs: BASE_PREFS,
    lists: [],
    inspector: overrides.inspector ?? null,
    inspectorHistory: [],
    backInspector: vi.fn(),
    closeInspector: vi.fn(),
    openInspector: vi.fn(),
    openComposer,
    openReportModal,
    setEditProfileOpen: vi.fn(),
    refreshSidebarData: vi.fn(),
    refreshLists: vi.fn(),
    refreshCollections: vi.fn(),
    ensureCustomEmojis: vi.fn().mockResolvedValue([]),
    timelineVersion: 0,
    bumpTimeline,
    notifyReplyCreated: vi.fn(),
    subscribeReplyCreated: vi.fn(() => () => {}),
    navigate: vi.fn(),
    announce,
    confirm,
  };

  mockUseApp.mockReturnValue(ctx);
  return { ctx, client, announce, bumpTimeline, confirm, openComposer, openReportModal };
}

describe('useProfileRelationship and shared profile relationship controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('polls remote unlocked follow accepts, updates follower count, and clears remaining timers', async () => {
    vi.useFakeTimers();
    const accA = makeAccount('acc-a', 'alice', { followers_count: 10 });
    const relA = makeRel('acc-a');
    const requestedRel = makeRel('acc-a', { requested: true });
    const acceptedRel = makeRel('acc-a', { following: true, requested: false });

    const { client, announce } = createMockContext({
      client: {
        followAccount: vi.fn().mockResolvedValue(requestedRel),
        getRelationships: vi.fn().mockResolvedValue([acceptedRel]),
      },
    });

    const { result } = renderHook(() => {
      const [account, setAccount] = useState<Account | null>(accA);
      const [rel, setRel] = useState<Relationship | null>(relA);
      const hook = useProfileRelationship({
        account,
        rel,
        setAccount,
        setRel,
        resetKey: account?.id ?? null,
      });
      return { account, rel, ...hook };
    });

    await act(async () => {
      await result.current.handleToggleFollow();
    });

    expect(client.followAccount).toHaveBeenCalledWith('acc-a', true);
    expect(result.current.rel?.requested).toBe(true);
    expect(result.current.account?.followers_count).toBe(10);
    expect(announce).toHaveBeenCalledWith('Follow requested for @alice@remote.example…');

    // First poll fires at 2000ms and accepts follow
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(client.getRelationships).toHaveBeenCalledTimes(1);
    expect(client.getRelationships).toHaveBeenCalledWith(['acc-a']);
    expect(result.current.rel?.following).toBe(true);
    expect(result.current.account?.followers_count).toBe(11);

    // Remaining 5000ms timer was cleared after acceptance
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(client.getRelationships).toHaveBeenCalledTimes(1);
  });

  it('clears pending poll timers on account switch and guards against stale in-flight poll responses', async () => {
    vi.useFakeTimers();
    const accA = makeAccount('acc-a', 'alice', { followers_count: 10 });
    const accB = makeAccount('acc-b', 'bob', { followers_count: 50 });
    const relA = makeRel('acc-a');
    const relB = makeRel('acc-b');
    const requestedRelA = makeRel('acc-a', { requested: true });
    const acceptedRelA = makeRel('acc-a', { following: true, requested: false });

    let resolveInFlightPoll: ((rels: Relationship[]) => void) | null = null;
    const getRelationships = vi.fn().mockImplementation(
      () =>
        new Promise<Relationship[]>((resolve) => {
          resolveInFlightPoll = resolve;
        }),
    );

    createMockContext({
      client: {
        followAccount: vi.fn().mockResolvedValue(requestedRelA),
        getRelationships,
      },
    });

    const { result } = renderHook(() => {
      const [account, setAccount] = useState<Account | null>(accA);
      const [rel, setRel] = useState<Relationship | null>(relA);
      const hook = useProfileRelationship({
        account,
        rel,
        setAccount,
        setRel,
        resetKey: account?.id ?? null,
      });
      return { account, rel, setAccount, setRel, ...hook };
    });

    await act(async () => {
      await result.current.handleToggleFollow();
    });

    // Advance to 2000ms so first poll is in-flight, while 5000ms timer is still pending
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(getRelationships).toHaveBeenCalledTimes(1);

    // Switch to account B before the in-flight poll resolves
    act(() => {
      result.current.setAccount(accB);
      result.current.setRel(relB);
    });

    // Resolve stale in-flight poll for acc-a
    await act(async () => {
      resolveInFlightPoll?.([acceptedRelA]);
      await Promise.resolve();
    });

    // Account B's follower count and relationship must remain untouched
    expect(result.current.account?.id).toBe('acc-b');
    expect(result.current.account?.followers_count).toBe(50);
    expect(result.current.rel?.id).toBe('acc-b');
    expect(result.current.rel?.following).toBe(false);

    // Advancing past 5000ms must NOT trigger the second poll because timers were cleared on switch
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(getRelationships).toHaveBeenCalledTimes(1);
  });

  it('clears pending poll timers on unmount', async () => {
    vi.useFakeTimers();
    const accA = makeAccount('acc-a', 'alice');
    const relA = makeRel('acc-a');
    const getRelationships = vi.fn().mockResolvedValue([makeRel('acc-a', { following: true })]);

    createMockContext({
      client: {
        followAccount: vi.fn().mockResolvedValue(makeRel('acc-a', { requested: true })),
        getRelationships,
      },
    });

    const { result, unmount } = renderHook(() => {
      const [account, setAccount] = useState<Account | null>(accA);
      const [rel, setRel] = useState<Relationship | null>(relA);
      return useProfileRelationship({
        account,
        rel,
        setAccount,
        setRel,
        resetKey: account?.id ?? null,
      });
    });

    await act(async () => {
      await result.current.handleToggleFollow();
    });

    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000);
    });
    expect(getRelationships).not.toHaveBeenCalled();
  });

  it('ProfileView refreshes timeline, announces target handle, uses account-specific labels, and respects confirm on mute/block', async () => {
    const user = userEvent.setup();
    const acc = makeAccount('acc-1', 'elena');
    const initialRel = makeRel('acc-1');
    const mutedRel = makeRel('acc-1', { muting: true });
    const blockedRel = makeRel('acc-1', { blocking: true });

    const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const { client, bumpTimeline, announce, openReportModal } = createMockContext({
      confirm,
      client: {
        getAccount: vi.fn().mockResolvedValue(acc),
        getRelationships: vi.fn().mockResolvedValue([initialRel]),
        muteAccount: vi.fn().mockResolvedValue(mutedRel),
        blockAccount: vi.fn().mockResolvedValue(blockedRel),
      },
    });

    render(<ProfileView accountId="acc-1" />);

    const muteBtn = await screen.findByRole('button', { name: 'Mute @elena' });
    expect(muteBtn).toHaveAttribute('title', 'Mute @elena@remote.example');
    expect(muteBtn.querySelector('svg')).toHaveAttribute('width', '15');

    const blockBtn = screen.getByRole('button', { name: 'Block @elena' });
    expect(blockBtn).toHaveAttribute('title', 'Block @elena@remote.example');

    const reportBtn = screen.getByRole('button', { name: 'Report @elena' });
    expect(reportBtn).toHaveAttribute('title', 'Report @elena@remote.example');

    // Mute passes user prefs, bumps timeline, and announces @acct
    await user.click(muteBtn);
    await waitFor(() => {
      expect(client.muteAccount).toHaveBeenCalledWith('acc-1', true, {
        notifications: false,
        duration: 3600,
      });
    });
    expect(bumpTimeline).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Muted @elena@remote.example');

    // Cancelled block confirm does not call blockAccount
    await user.click(blockBtn);
    await waitFor(() => {
      expect(confirm).toHaveBeenCalledTimes(1);
    });
    expect(client.blockAccount).not.toHaveBeenCalled();

    // Confirmed block calls blockAccount, bumps timeline, and announces @acct
    await user.click(blockBtn);
    await waitFor(() => {
      expect(client.blockAccount).toHaveBeenCalledWith('acc-1', true);
    });
    expect(bumpTimeline).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenCalledWith('Blocked @elena@remote.example');

    // Report opens report modal with target account
    await user.click(reportBtn);
    expect(openReportModal).toHaveBeenCalledWith({ account: acc });
  });

  it('ContextualInspector renders compact shared toolbar and refreshes timeline + announces handle on mute/block', async () => {
    const user = userEvent.setup();
    const acc = makeAccount('acc-2', 'marcus');
    const initialRel = makeRel('acc-2');
    const mutedRel = makeRel('acc-2', { muting: true });
    const blockedRel = makeRel('acc-2', { blocking: true });

    const { client, bumpTimeline, announce, confirm } = createMockContext({
      inspector: { kind: 'profile', accountId: 'acc-2' },
      client: {
        getAccount: vi.fn().mockResolvedValue(acc),
        getRelationships: vi.fn().mockResolvedValue([initialRel]),
        muteAccount: vi.fn().mockResolvedValue(mutedRel),
        blockAccount: vi.fn().mockResolvedValue(blockedRel),
      },
    });

    render(<ContextualInspector />);

    const muteBtn = await screen.findByRole('button', { name: 'Mute @marcus' });
    expect(muteBtn).toHaveAttribute('title', 'Mute @marcus@remote.example');
    expect(muteBtn.querySelector('svg')).toHaveAttribute('width', '14');

    const blockBtn = screen.getByRole('button', { name: 'Block @marcus' });
    expect(blockBtn).toHaveAttribute('title', 'Block @marcus@remote.example');

    await user.click(muteBtn);
    await waitFor(() => {
      expect(client.muteAccount).toHaveBeenCalledWith('acc-2', true, {
        notifications: false,
        duration: 3600,
      });
    });
    expect(bumpTimeline).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Muted @marcus@remote.example');

    await user.click(blockBtn);
    await waitFor(() => {
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Block @marcus@remote.example?',
          confirmLabel: 'Block account',
          tone: 'danger',
        }),
      );
      expect(client.blockAccount).toHaveBeenCalledWith('acc-2', true);
    });
    expect(bumpTimeline).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenCalledWith('Blocked @marcus@remote.example');
  });

  it('list-picker-popover focuses its first interactive control even while lists are loading and restores focus on Escape', async () => {
    const user = userEvent.setup();
    const acc = makeAccount('acc-3', 'nadia');
    const followingRel = makeRel('acc-3', { following: true });
    let resolveLists: ((lists: []) => void) | undefined;
    const pendingLists = new Promise<[]>((resolve) => {
      resolveLists = resolve;
    });

    createMockContext({
      inspector: { kind: 'profile', accountId: 'acc-3' },
      client: {
        getAccount: vi.fn().mockResolvedValue(acc),
        getRelationships: vi.fn().mockResolvedValue([followingRel]),
        getAccountLists: vi.fn().mockReturnValue(pendingLists),
      },
    });

    render(<ContextualInspector />);

    const listsTrigger = await screen.findByRole('button', { name: 'Manage lists for @nadia' });
    await user.click(listsTrigger);

    expect(screen.getByText('Loading lists…')).toBeInTheDocument();
    const closeBtn = screen.getByRole('button', { name: 'Close list picker' });
    await waitFor(() => {
      expect(closeBtn).toHaveFocus();
    });

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Lists for @nadia' })).not.toBeInTheDocument();
    expect(listsTrigger).toHaveFocus();

    // Clean up pending promise
    await act(async () => {
      resolveLists?.([]);
    });
  });

  it('ProfileView syncs own profile display name and header when currentAccount updates', async () => {
    const meInitial = makeAccount('me', 'me', {
      acct: 'me',
      display_name: 'Initial Me',
      header: 'https://home.example/header.jpg',
      header_static: 'https://home.example/header.jpg',
    });

    const { ctx } = createMockContext({
      client: {
        getAccount: vi.fn().mockResolvedValue(meInitial),
        getRelationships: vi.fn().mockResolvedValue([]),
      },
    });
    ctx.currentAccount = meInitial;

    const { rerender, container } = render(<ProfileView accountId="me" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Initial Me' })).toBeInTheDocument();
    expect(container.querySelector('img.profile-banner')).toHaveAttribute('src', 'https://home.example/header.jpg');

    const meUpdated = makeAccount('me', 'me', {
      acct: 'me',
      display_name: 'Updated Me',
      header: 'https://home.example/headers/original/missing.png',
      header_static: 'https://home.example/headers/original/missing.png',
    });
    mockUseApp.mockReturnValue({ ...ctx, currentAccount: meUpdated });
    rerender(<ProfileView accountId="me" />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Updated Me' })).toBeInTheDocument();
    expect(container.querySelector('img.profile-banner')).not.toBeInTheDocument();
  });
});
