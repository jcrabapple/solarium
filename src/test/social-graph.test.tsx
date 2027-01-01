import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RestMastodonClient, type IMastodonClient } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import { detectCapabilities } from '../api/capabilities';
import type { Account, Relationship } from '../api/types';
import type { InspectorTarget } from '../state/AppContext';

const MockTestContext = React.createContext<unknown>(null);

vi.mock('../state/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../state/AppContext')>();
  const useResolved = <T,>(fallback: () => T): T => {
    const mockVal = React.useContext(MockTestContext);
    return (mockVal ?? fallback()) as T;
  };
  return {
    ...actual,
    useApp: () => useResolved(actual.useApp),
    useAppCore: () => useResolved(actual.useAppCore),
    useAppSession: () => useResolved(actual.useAppSession),
    useAppDirectory: () => useResolved(actual.useAppDirectory),
    useAppPrefs: () => useResolved(actual.useAppPrefs),
    useAppNavigation: () => useResolved(actual.useAppNavigation),
    useAppActions: () => useResolved(actual.useAppActions),
    useAppOverlays: () => useResolved(actual.useAppOverlays),
    useAppInspector: () => useResolved(actual.useAppInspector),
    useAppDrawers: () => useResolved(actual.useAppDrawers),
    useAppDraftCount: () => useResolved(actual.useAppDraftCount),
    useAppModals: () => useResolved(actual.useAppModals),
  };
});

import { ContextualInspector } from '../components/ContextualInspector';
import { ProfileTrustHeader } from '../components/ProfileTrustHeader';
import { ProfileView } from '../components/ProfileView';

function makeAccount(id: string, username: string, overrides: Partial<Account> = {}): Account {
  return {
    id,
    username,
    acct: `${username}@example.social`,
    display_name: username.charAt(0).toUpperCase() + username.slice(1),
    locked: false,
    bot: false,
    created_at: '2024-06-15T00:00:00Z',
    note: '<p>Bio</p>',
    url: `https://example.social/@${username}`,
    avatar: `https://example.social/avatars/${id}.png`,
    avatar_static: `https://example.social/avatars/${id}.png`,
    header: '',
    header_static: '',
    followers_count: 120,
    following_count: 45,
    statuses_count: 300,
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

function renderWithMockApp(
  ui: React.ReactNode,
  opts: {
    client: Partial<IMastodonClient>;
    initialInspector?: InspectorTarget | null;
    currentAccount?: Account | null;
  },
) {
  const announce = vi.fn();
  const openInspectorSpy = vi.fn();
  const navigate = vi.fn();

  const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [stack, setStack] = useState<InspectorTarget[]>(
      opts.initialInspector ? [opts.initialInspector] : [],
    );

    const openInspector = (target: InspectorTarget) => {
      openInspectorSpy(target);
      setStack((prev) => {
        const top = prev[prev.length - 1];
        if (
          top &&
          top.kind === 'socialGraph' &&
          target.kind === 'socialGraph' &&
          top.accountId === target.accountId
        ) {
          const prevTab = top.tab ?? 'followers';
          const nextTab = target.tab ?? 'followers';
          if (prevTab !== nextTab) {
            return [...prev.slice(0, -1), { ...top, tab: nextTab }];
          }
          return prev;
        }
        return [...prev, target];
      });
    };

    const backInspector = () => setStack((prev) => prev.slice(0, -1));
    const closeInspector = () => setStack([]);

    const value = {
      sessions: [],
      activeSession: {
        id: 'sess-1',
        instance: 'example.social',
        mode: opts.client.isAuthenticated ? 'oauth' : 'public',
      },
      client: opts.client as IMastodonClient,
      capabilities: detectCapabilities(null),
      capabilitiesReady: true,
      instanceInfo: null,
      currentAccount: opts.currentAccount ?? null,
      prefs: {
        theme: 'sunroom',
        accent: 'amber',
        density: 'comfortable',
        fontScale: 'md',
        reduceMotion: false,
        showMediaPreviews: true,
        autoExpandSpoilers: false,
        autoPlayGifs: false,
        showAltBadges: true,
        confirmBeforeBoost: false,
        defaultBoostVisibility: 'public',
        timeFormat: 'relative',
        alwaysOfferTranslate: false,
        translationTargetLang: '',
        fediscrobbleEnabled: false,
        fediscrobbleShowOnPosts: false,
        fediscrobbleShowOnProfiles: false,
        fediscrobbleOriginalPostsOnly: false,
        fediscrobbleShowArtwork: false,
        fediscrobbleRequireVerified: false,
        fediscrobbleFollowingOnly: false,
      },
      route: { view: 'profile', accountId: 'elena' },
      inspector: stack[stack.length - 1] ?? null,
      inspectorHistory: stack,
      openInspector,
      backInspector,
      closeInspector,
      openComposer: vi.fn(),
      closeComposer: vi.fn(),
      composer: { open: false },
      lists: [],
      collections: [],
      followedTags: [],
      customEmojis: [],
      mentionDirectory: [],
      timelineVersion: 0,
      bumpTimeline: vi.fn(),
      notifyReplyCreated: vi.fn(),
      subscribeReplyCreated: vi.fn(() => () => {}),
      subscribeStatusMutation: vi.fn(() => () => {}),
      refreshCollections: vi.fn(),
      ensureFullTextSearchCapability: vi.fn(),
      navigate,
      announce,
      confirm: vi.fn().mockResolvedValue(true),
      openLightbox: vi.fn(),
      openReportModal: vi.fn(),
      setEditProfileOpen: vi.fn(),
      ensureCustomEmojis: vi.fn().mockResolvedValue([]),
      setMobileMenuOpen: vi.fn(),
      setMobileSearchOpen: vi.fn(),
    };

    return <MockTestContext.Provider value={value}>{children}</MockTestContext.Provider>;
  };

  return {
    ...render(<Wrapper>{ui}</Wrapper>),
    announce,
    openInspectorSpy,
    navigate,
  };
}

describe('Profile Social Graph Inspector', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('RestMastodonClient paginates following/followers via Link headers and propagates errors', async () => {
    const kai = makeAccount('kai', 'kai');
    const mira = makeAccount('mira', 'mira');

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify([kai]), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            Link: '<https://mastodon.social/api/v1/accounts/elena/followers?limit=2&max_id=cursor-9>; rel="next"',
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([mira]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'The access token is invalid' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const client = new RestMastodonClient('https://mastodon.social', 'token-123');
    const page1 = await client.getFollowersPage('elena', { limit: 2 });
    expect(page1.items.map((a) => a.id)).toEqual(['kai']);
    expect(page1.nextMaxId).toBe('cursor-9');
    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/accounts/elena/followers?limit=2');

    const page2 = await client.getFollowingPage('elena', { max_id: 'cursor-9', limit: 2 });
    expect(page2.items.map((a) => a.id)).toEqual(['mira']);
    expect(page2.nextMaxId).toBeNull();
    expect(fetchMock.mock.calls[1][0]).toContain(
      '/api/v1/accounts/elena/following?max_id=cursor-9&limit=2',
    );

    await expect(client.getFollowersPage('elena')).rejects.toThrow(/access token|401/i);
  });

  it('DemoMastodonClient returns target-specific social graphs and supports max_id pagination', async () => {
    const demo = new DemoMastodonClient();
    const elenaPage1 = await demo.getFollowersPage('elena', { limit: 2 });
    expect(elenaPage1.items.length).toBe(2);
    expect(elenaPage1.nextMaxId).toBe(elenaPage1.items[1].id);
    expect(elenaPage1.items.some((a) => a.id === 'elena')).toBe(false);

    const elenaPage2 = await demo.getFollowersPage('elena', {
      limit: 2,
      max_id: elenaPage1.nextMaxId!,
    });
    expect(elenaPage2.items.length).toBeGreaterThan(0);
    expect(elenaPage2.items.map((a) => a.id)).not.toContain(elenaPage1.items[0].id);

    const meFollowing = await demo.getFollowing('me', 80);
    const elenaFollowing = await demo.getFollowing('elena', 80);
    expect(elenaFollowing.some((a) => a.id === 'elena-new')).toBe(true);
    expect(meFollowing.some((a) => a.id === 'elena')).toBe(true);
  });

  it('ProfileTrustHeader renders accessible following/followers buttons when handler is provided and keeps posts/join date non-interactive', async () => {
    const user = userEvent.setup();
    const elena = makeAccount('elena', 'elena', {
      display_name: 'Elena Rostova',
      following_count: 312,
      followers_count: 4820,
      statuses_count: 2910,
    });
    const onOpenSocialGraph = vi.fn();

    renderWithMockApp(
      <ProfileTrustHeader
        account={elena}
        rel={makeRel('elena', { following: true })}
        isMe={false}
        isAuthenticated
        relationshipBusy={false}
        onToggleFollow={vi.fn()}
        onToggleMute={vi.fn()}
        onToggleBlock={vi.fn()}
        onRelChange={vi.fn()}
        onOpenAccount={vi.fn()}
        onOpenSocialGraph={onOpenSocialGraph}
        activeSocialGraphTab="followers"
      />,
      { client: { isAuthenticated: true } },
    );

    const followingBtn = screen.getByRole('button', {
      name: /View 312 accounts Elena Rostova follows/i,
    });
    const followersBtn = screen.getByRole('button', {
      name: /View 4820 followers of Elena Rostova/i,
    });

    expect(followingBtn).toHaveAttribute('aria-pressed', 'false');
    expect(followersBtn).toHaveAttribute('aria-pressed', 'true');
    expect(followersBtn).toHaveClass('is-active');

    // Posts count and join date remain non-interactive
    expect(screen.queryByRole('button', { name: /2910/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Joined/i })).toBeNull();

    await user.click(followingBtn);
    expect(onOpenSocialGraph).toHaveBeenCalledWith('following');

    await user.click(followersBtn);
    expect(onOpenSocialGraph).toHaveBeenCalledWith('followers');
  });

  it('opens Social Graph from ProfileView and profile preview, preserves back-navigation, switches tabs lazily, paginates with deduplication, and toggles follow with announce', async () => {
    const user = userEvent.setup();
    const me = makeAccount('me', 'alex', { display_name: 'Alex Rivera' });
    const elena = makeAccount('elena', 'elena', {
      display_name: 'Elena Rostova',
      following_count: 312,
      followers_count: 4820,
    });
    const kai = makeAccount('kai', 'kai', { display_name: 'Kai Takahashi' });
    const mira = makeAccount('mira', 'mira', { display_name: 'Mira Lindqvist' });
    const soren = makeAccount('soren', 'soren', { display_name: 'Soren Okafor' });

    const getAccount = vi.fn().mockImplementation(async (id: string) => {
      if (id === 'elena') return elena;
      if (id === 'kai') return kai;
      return mira;
    });
    const getFollowersPage = vi.fn().mockImplementation(async (_id: string, opts?: { max_id?: string }) => {
      if (!opts?.max_id) {
        return { items: [kai, me], nextMaxId: 'cursor-1' };
      }
      // Include duplicate kai to verify deduplication
      return { items: [kai, soren], nextMaxId: null };
    });
    const getFollowingPage = vi.fn().mockResolvedValue({
      items: [mira],
      nextMaxId: null,
    });
    const getRelationships = vi.fn().mockImplementation(async (ids: string[]) =>
      ids.map((id) =>
        id === 'kai'
          ? makeRel('kai', { following: true })
          : id === 'mira'
            ? makeRel('mira', { requested: true })
            : makeRel(id, { following: false }),
      ),
    );
    const followAccount = vi.fn().mockImplementation(async (id: string, follow: boolean) =>
      makeRel(id, { following: follow }),
    );

    const client: Partial<IMastodonClient> = {
      isAuthenticated: true,
      getAccount,
      getAccountStatuses: vi.fn().mockResolvedValue([]),
      getFeaturedTags: vi.fn().mockResolvedValue([]),
      getFamiliarFollowers: vi.fn().mockResolvedValue([]),
      getCollections: vi.fn().mockResolvedValue([]),
      getInCollections: vi.fn().mockResolvedValue([]),
      getEndorsements: vi.fn().mockResolvedValue([]),
      getFollowersPage,
      getFollowingPage,
      getRelationships,
      followAccount,
    };

    const { announce } = renderWithMockApp(
      <>
        <ProfileView accountId="elena" />
        <ContextualInspector />
      </>,
      { client, currentAccount: me },
    );

    // Wait for ProfileView to load and click 4820 followers
    const followersStatBtn = await screen.findByRole('button', {
      name: /View 4820 followers of Elena Rostova/i,
    });
    expect(getFollowersPage).not.toHaveBeenCalled();
    expect(getFollowingPage).not.toHaveBeenCalled();

    await user.click(followersStatBtn);

    const inspector = await screen.findByRole('region', { name: /Followers · Elena Rostova/i });
    expect(within(inspector).getByText('Kai Takahashi')).toBeInTheDocument();
    expect(within(inspector).getByText('Alex Rivera')).toBeInTheDocument();
    // Self row has no follow button; Kai has Following button
    expect(within(inspector).queryByRole('button', { name: /Follow @alex/i })).toBeNull();
    expect(within(inspector).getByRole('button', { name: /Unfollow @kai/i })).toBeInTheDocument();
    // Batch relationship lookup called excluding self
    expect(getRelationships).toHaveBeenCalledWith(['kai']);
    // Following tab was not fetched yet
    expect(getFollowingPage).not.toHaveBeenCalled();

    // Load more deduplicates kai and adds soren
    await user.click(within(inspector).getByRole('button', { name: 'Load more' }));
    expect(await within(inspector).findByText('Soren Okafor')).toBeInTheDocument();
    expect(within(inspector).getAllByText('Kai Takahashi')).toHaveLength(1);
    expect(getFollowersPage).toHaveBeenCalledWith('elena', { max_id: 'cursor-1' });

    // Follow Soren inline
    const followSorenBtn = within(inspector).getByRole('button', { name: /Follow @soren/i });
    await user.click(followSorenBtn);
    await waitFor(() => {
      expect(followAccount).toHaveBeenCalledWith('soren', true);
      expect(announce).toHaveBeenCalledWith('Following @soren@example.social');
    });

    // Switch to Following tab lazily
    await user.click(within(inspector).getByRole('tab', { name: /Following/i }));
    expect(await within(inspector).findByText('Mira Lindqvist')).toBeInTheDocument();
    expect(within(inspector).getByRole('button', { name: /Cancel follow request for @mira/i })).toBeInTheDocument();
    expect(getFollowingPage).toHaveBeenCalledTimes(1);

    // Switch back to Followers — uses cached data without re-fetching
    await user.click(within(inspector).getByRole('tab', { name: /Followers/i }));
    expect(within(inspector).getByText('Soren Okafor')).toBeInTheDocument();
    expect(getFollowersPage).toHaveBeenCalledTimes(2);

    // Click Kai row -> opens Profile Preview, Back returns to Followers list
    await user.click(within(inspector).getByRole('button', { name: /Kai Takahashi/i }));
    const preview = await screen.findByRole('region', { name: 'Profile Preview' });
    await user.click(within(preview).getByRole('button', { name: 'Back in inspector' }));
    await screen.findByRole('region', { name: /Followers · Elena Rostova/i });
  });

  it('opens Social Graph from compact Profile Preview in ContextualInspector and preserves back navigation', async () => {
    const user = userEvent.setup();
    const elena = makeAccount('elena', 'elena', {
      display_name: 'Elena Rostova',
      following_count: 312,
      followers_count: 4820,
    });
    const mira = makeAccount('mira', 'mira', { display_name: 'Mira Lindqvist' });

    const client: Partial<IMastodonClient> = {
      isAuthenticated: true,
      getAccount: vi.fn().mockResolvedValue(elena),
      getAccountStatuses: vi.fn().mockResolvedValue([]),
      getRelationships: vi.fn().mockResolvedValue([makeRel('elena', { following: true })]),
      getFamiliarFollowers: vi.fn().mockResolvedValue([]),
      getFollowingPage: vi.fn().mockResolvedValue({ items: [mira], nextMaxId: null }),
      getFollowersPage: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
    };

    renderWithMockApp(<ContextualInspector />, {
      client,
      initialInspector: { kind: 'profile', accountId: 'elena' },
      currentAccount: makeAccount('me', 'alex'),
    });

    const preview = await screen.findByRole('region', { name: 'Profile Preview' });
    const followingBtn = await within(preview).findByRole('button', {
      name: /View 312 accounts Elena Rostova follows/i,
    });
    await user.click(followingBtn);

    const graphPanel = await screen.findByRole('region', { name: /Following · Elena Rostova/i });
    expect(await within(graphPanel).findByText('Mira Lindqvist')).toBeInTheDocument();

    await user.click(within(graphPanel).getByRole('button', { name: 'Back in inspector' }));
    await screen.findByRole('region', { name: 'Profile Preview' });
  });

  it('renders retryable ViewErrorState on API failure and distinct empty states for unauthenticated, remote-hidden, and zero counts', async () => {
    const user = userEvent.setup();
    const elena = makeAccount('elena', 'elena', {
      display_name: 'Elena Rostova',
      following_count: 0,
      followers_count: 42,
    });
    const kai = makeAccount('kai', 'kai', { display_name: 'Kai Takahashi' });

    // 1. Error + retry
    const getFollowersPage = vi
      .fn()
      .mockRejectedValueOnce(new Error('Server timeout'))
      .mockResolvedValueOnce({ items: [kai], nextMaxId: null });
    const getFollowingPage = vi.fn().mockResolvedValue({ items: [], nextMaxId: null });

    const { unmount } = renderWithMockApp(<ContextualInspector />, {
      client: {
        isAuthenticated: true,
        getAccount: vi.fn().mockResolvedValue(elena),
        getFollowersPage,
        getFollowingPage,
        getRelationships: vi.fn().mockResolvedValue([]),
      },
      initialInspector: { kind: 'socialGraph', accountId: 'elena', tab: 'followers' },
      currentAccount: makeAccount('me', 'alex'),
    });

    expect(await screen.findByText('Server timeout')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Kai Takahashi')).toBeInTheDocument();

    // 2. Zero count empty state on Following tab
    await user.click(screen.getByRole('tab', { name: /Following/i }));
    expect(await screen.findByText('Not following any accounts yet.')).toBeInTheDocument();
    unmount();

    // 3. Remote-hidden empty state (followers_count > 0 but API returns [])
    const { unmount: unmountHidden } = renderWithMockApp(<ContextualInspector />, {
      client: {
        isAuthenticated: true,
        getAccount: vi.fn().mockResolvedValue(elena),
        getFollowersPage: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
        getFollowingPage: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
        getRelationships: vi.fn().mockResolvedValue([]),
      },
      initialInspector: { kind: 'socialGraph', accountId: 'elena', tab: 'followers' },
      currentAccount: makeAccount('me', 'alex'),
    });
    expect(
      await screen.findByText(
        /No visible followers found\. Remote servers may hide or limit follower lists\./i,
      ),
    ).toBeInTheDocument();
    unmountHidden();

    // 4. Unauthenticated empty state
    renderWithMockApp(<ContextualInspector />, {
      client: {
        isAuthenticated: false,
        getAccount: vi.fn().mockResolvedValue(elena),
        getFollowersPage: vi.fn(),
        getFollowingPage: vi.fn(),
      },
      initialInspector: { kind: 'socialGraph', accountId: 'elena', tab: 'followers' },
      currentAccount: null,
    });
    expect(
      await screen.findByText(/Sign in to view who follows this account\./i),
    ).toBeInTheDocument();
  });
});
