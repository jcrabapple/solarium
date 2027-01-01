import React, { useState } from 'react';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RestMastodonClient, type IMastodonClient } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import { detectCapabilities } from '../api/capabilities';
import type { Account, MastodonCapabilities, Relationship, Status } from '../api/types';
import type { InspectorTarget, StatusMutationEvent } from '../state/AppContext';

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

import { App } from '../App';
import { ContextualInspector } from '../components/ContextualInspector';
import { StatusCard } from '../components/StatusCard';
import { ThreadContent } from '../components/ThreadContent';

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
    avatar: '',
    avatar_static: '',
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 5,
    statuses_count: 20,
    emojis: [],
    fields: [],
    ...overrides,
  };
}

function makeStatus(id: string, overrides: Partial<Status> = {}): Status {
  return {
    id,
    created_at: '2026-12-20T12:00:00Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://example.social/users/author/statuses/${id}`,
    url: `https://example.social/@author/${id}`,
    replies_count: 0,
    reblogs_count: 2,
    favourites_count: 3,
    edited_at: null,
    content: '<p>Hello fediverse</p>',
    reblog: null,
    account: makeAccount('author-1', 'author'),
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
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
    capabilities?: MastodonCapabilities;
    subscribeStatusMutation?: (cb: (ev: StatusMutationEvent) => void) => () => void;
  },
) {
  const announce = vi.fn();
  const openInspectorSpy = vi.fn();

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
          top.kind === 'reactions' &&
          target.kind === 'reactions' &&
          top.statusId === target.statusId
        ) {
          const prevTab = top.tab ?? 'reblogs';
          const nextTab = target.tab ?? 'reblogs';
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
      capabilities: opts.capabilities ?? detectCapabilities(null),
      capabilitiesReady: true,
      instanceInfo: null,
      currentAccount: opts.currentAccount ?? null,
      prefs: {
        theme: 'system',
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
      route: { view: 'home' },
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
      notifyStatusMutation: vi.fn(),
      subscribeStatusMutation: opts.subscribeStatusMutation ?? vi.fn(() => () => {}),
      refreshCollections: vi.fn(),
      navigate: vi.fn(),
      announce,
      confirm: vi.fn().mockResolvedValue(true),
      openLightbox: vi.fn(),
      openReportModal: vi.fn(),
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
  };
}

describe('Status reactions (Boosted by & Favorited by)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('RestMastodonClient fetches paginated reblogged_by and favourited_by with Link header parsing in both OAuth and public modes', async () => {
    const alice = makeAccount('acc-1', 'alice');
    const bob = makeAccount('acc-2', 'bob');

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify([alice]), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            Link: '<https://mastodon.social/api/v1/statuses/42/reblogged_by?limit=2&max_id=cursor-1>; rel="next"',
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([bob]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const authClient = new RestMastodonClient('mastodon.social', 'tok-123');
    const page1 = await authClient.getStatusRebloggedBy('42', { limit: 2 });
    expect(page1.items).toHaveLength(1);
    expect(page1.items[0].id).toBe('acc-1');
    expect(page1.nextMaxId).toBe('cursor-1');
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://mastodon.social/api/v1/statuses/42/reblogged_by?limit=2',
    );

    const publicClient = new RestMastodonClient('mastodon.social', null);
    const page2 = await publicClient.getStatusFavouritedBy('42', { max_id: 'cursor-1', limit: 2 });
    expect(page2.items).toHaveLength(1);
    expect(page2.items[0].id).toBe('acc-2');
    expect(page2.nextMaxId).toBeNull();
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      'https://mastodon.social/api/v1/statuses/42/favourited_by?max_id=cursor-1&limit=2',
    );
  });

  it('DemoMastodonClient paginates reaction accounts and updates lists on reblogStatus and favouriteStatus', async () => {
    const demo = new DemoMastodonClient();
    const statuses = await demo.getTimeline('home');
    const target = statuses.find((s) => !(s.reblog ?? s).reblogged && (s.reblog ?? s).reblogs_count >= 2);
    expect(target).toBeDefined();
    const statusId = (target!.reblog ?? target!).id;

    const firstPage = await demo.getStatusRebloggedBy(statusId, { limit: 2 });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.nextMaxId).toBe(firstPage.items[1].id);

    const secondPage = await demo.getStatusRebloggedBy(statusId, {
      limit: 2,
      max_id: firstPage.nextMaxId!,
    });
    expect(secondPage.items.length).toBeGreaterThan(0);
    expect(secondPage.items.some((a) => a.id === firstPage.items[0].id)).toBe(false);

    await demo.reblogStatus(statusId, true);
    const afterBoost = await demo.getStatusRebloggedBy(statusId);
    expect(afterBoost.items[0]?.id).toBe('me');

    await demo.reblogStatus(statusId, false);
    const afterUnboost = await demo.getStatusRebloggedBy(statusId);
    expect(afterUnboost.items.some((a) => a.id === 'me')).toBe(false);

    await demo.favouriteStatus(statusId, true);
    const afterFav = await demo.getStatusFavouritedBy(statusId);
    expect(afterFav.items[0]?.id).toBe('me');
  });

  it('supports Load more pagination, tab switching, Follow toggling, and profile navigation with back stack', async () => {
    const user = userEvent.setup();
    const alice = makeAccount('acc-1', 'alice');
    const bob = makeAccount('acc-2', 'bob');
    const clara = makeAccount('acc-3', 'clara');
    const status = makeStatus('st-1', { reblogs_count: 2, favourites_count: 1 });

    const getStatusRebloggedBy = vi
      .fn()
      .mockResolvedValueOnce({ items: [alice], nextMaxId: 'cursor-1' })
      .mockResolvedValueOnce({ items: [bob], nextMaxId: null });
    const getStatusFavouritedBy = vi.fn().mockResolvedValue({ items: [clara], nextMaxId: null });
    const getRelationships = vi.fn(async (ids: string[]) =>
      ids.map((id) => makeRel(id, { following: id === 'acc-2' })),
    );
    const followAccount = vi.fn(async (id: string, follow: boolean) => makeRel(id, { following: follow }));
    const getAccount = vi.fn(async () => clara);
    const getAccountStatuses = vi.fn(async () => []);

    renderWithMockApp(<ContextualInspector />, {
      initialInspector: { kind: 'reactions', statusId: 'st-1', tab: 'reblogs' },
      currentAccount: makeAccount('me', 'me'),
      client: {
        isAuthenticated: true,
        instance: 'example.social',
        mode: 'oauth',
        getStatus: vi.fn().mockResolvedValue(status),
        getStatusRebloggedBy,
        getStatusFavouritedBy,
        getRelationships,
        followAccount,
        getAccount,
        getAccountStatuses,
      },
    });

    const inspector = await screen.findByRole('region', { name: 'Reactions' });
    expect(await within(inspector).findByText('@alice@example.social')).toBeInTheDocument();

    // Load more boosters
    const loadMoreBtn = within(inspector).getByRole('button', { name: 'Load more' });
    await user.click(loadMoreBtn);
    expect(await within(inspector).findByText('@bob@example.social')).toBeInTheDocument();
    expect(getStatusRebloggedBy).toHaveBeenCalledWith('st-1', { max_id: 'cursor-1' });
    expect(within(inspector).queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();

    // Follow alice
    const followAliceBtn = within(inspector).getByRole('button', { name: 'Follow @alice@example.social' });
    await user.click(followAliceBtn);
    expect(followAccount).toHaveBeenCalledWith('acc-1', true);
    expect(
      await within(inspector).findByRole('button', { name: 'Unfollow @alice@example.social' }),
    ).toBeInTheDocument();

    // Switch to Favorited by tab
    const favTab = within(inspector).getByRole('tab', { name: /Favorited by/i });
    await user.click(favTab);
    expect(favTab).toHaveAttribute('aria-selected', 'true');
    expect(await within(inspector).findByText('@clara@example.social')).toBeInTheDocument();
    expect(getStatusFavouritedBy).toHaveBeenCalledWith('st-1');

    // Navigate to Clara's profile and verify Back returns to Reactions
    await user.click(within(inspector).getByText('@clara@example.social'));
    expect(await screen.findByRole('region', { name: 'Profile Preview' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back in inspector' }));
    expect(await screen.findByRole('region', { name: 'Reactions' })).toBeInTheDocument();
  });

  it('hides Follow buttons and skips getRelationships in unauthenticated public mode, and renders empty states', async () => {
    const user = userEvent.setup();
    const alice = makeAccount('acc-1', 'alice');
    const getRelationships = vi.fn();

    renderWithMockApp(<ContextualInspector />, {
      initialInspector: { kind: 'reactions', statusId: 'st-public', tab: 'reblogs' },
      currentAccount: null,
      client: {
        isAuthenticated: false,
        instance: 'example.social',
        mode: 'public',
        getStatus: vi.fn().mockResolvedValue(
          makeStatus('st-public', { reblogs_count: 1, favourites_count: 4 }),
        ),
        getStatusRebloggedBy: vi.fn().mockResolvedValue({ items: [alice], nextMaxId: null }),
        getStatusFavouritedBy: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
        getRelationships,
      },
    });

    const inspector = await screen.findByRole('region', { name: 'Reactions' });
    expect(await within(inspector).findByText('@alice@example.social')).toBeInTheDocument();
    expect(within(inspector).queryByRole('button', { name: /Follow/i })).not.toBeInTheDocument();
    expect(getRelationships).not.toHaveBeenCalled();

    // Non-zero favourites_count with empty local list -> remote-only empty state
    await user.click(within(inspector).getByRole('tab', { name: /Favorited by/i }));
    expect(
      await within(inspector).findByText(/No local favoriters found/i),
    ).toBeInTheDocument();
  });

  it('shows zero-reaction empty state when a post has zero boosts and zero favorites', async () => {
    const user = userEvent.setup();
    renderWithMockApp(<ContextualInspector />, {
      initialInspector: { kind: 'reactions', statusId: 'st-zero', tab: 'reblogs' },
      currentAccount: makeAccount('me', 'me'),
      client: {
        isAuthenticated: true,
        instance: 'example.social',
        mode: 'oauth',
        getStatus: vi.fn().mockResolvedValue(
          makeStatus('st-zero', { reblogs_count: 0, favourites_count: 0 }),
        ),
        getStatusRebloggedBy: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
        getStatusFavouritedBy: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
        getRelationships: vi.fn().mockResolvedValue([]),
      },
    });

    const inspector = await screen.findByRole('region', { name: 'Reactions' });
    expect(await within(inspector).findByText('No boosts yet.')).toBeInTheDocument();
    await user.click(within(inspector).getByRole('tab', { name: /Favorited by/i }));
    expect(await within(inspector).findByText('No favorites yet.')).toBeInTheDocument();
  });

  it('resolves remote posts via ensureLocalStatus before opening Reactions from StatusCard menu', async () => {
    const user = userEvent.setup();
    const remoteStatus = makeStatus('remote-99', { url: 'https://remote.example/@user/99' });
    const localResolved = makeStatus('local-500', { url: 'https://remote.example/@user/99' });
    const onResolveRemote = vi.fn().mockResolvedValue(localResolved);

    const { openInspectorSpy } = renderWithMockApp(
      <StatusCard
        status={remoteStatus}
        remoteOrigin="remote.example"
        onResolveRemote={onResolveRemote}
      />,
      {
        currentAccount: makeAccount('me', 'me'),
        client: {
          isAuthenticated: true,
          instance: 'example.social',
          mode: 'oauth',
        },
      },
    );

    await user.click(screen.getByRole('button', { name: 'More post actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Show reactions' }));

    await waitFor(() => {
      expect(onResolveRemote).toHaveBeenCalledWith(remoteStatus);
      expect(openInspectorSpy).toHaveBeenCalledWith({
        kind: 'reactions',
        statusId: 'local-500',
        tab: 'reblogs',
      });
    });
  });

  it('opens Reactions from both StatusCard menu and focused thread post counts in the full app', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const firstArticle = screen.getAllByRole('article')[0];

    // 1. Open from StatusCard post options menu
    await user.click(within(firstArticle).getByRole('button', { name: 'More post actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Show reactions' }));

    const reactionsPanel = await screen.findByRole('region', { name: 'Reactions' });
    expect(await within(reactionsPanel).findByRole('tab', { name: /Boosted by/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.click(within(reactionsPanel).getByRole('button', { name: /Close inspector/i }));

    // 2. Open Thread Inspector and click Favorites count under focused post
    await user.click(within(firstArticle).getByRole('button', { name: /^Reply/i }));
    const threadPanel = await screen.findByRole('region', { name: 'Thread Inspector' });
    const threadReactionsBar = await within(threadPanel).findByLabelText('Post reactions');
    const favStatBtn = within(threadReactionsBar).getByRole('button', { name: /Favorite/i });
    await user.click(favStatBtn);

    const reactionsFromThread = await screen.findByRole('region', { name: 'Reactions' });
    expect(
      await within(reactionsFromThread).findByRole('tab', { name: /Favorited by/i }),
    ).toHaveAttribute('aria-selected', 'true');

    // Back returns directly to Thread Inspector even after switching tabs
    await user.click(within(reactionsFromThread).getByRole('tab', { name: /Boosted by/i }));
    await user.click(within(reactionsFromThread).getByRole('button', { name: 'Back in inspector' }));
    expect(await screen.findByRole('region', { name: 'Thread Inspector' })).toBeInTheDocument();
  });

  it('supports keyboard ArrowRight/ArrowLeft navigation and roving tabindex on Reactions tabs', async () => {
    const user = userEvent.setup();
    const status = makeStatus('st-kbd', { reblogs_count: 1, favourites_count: 1 });
    const booster = makeAccount('b1', 'booster');
    const favouriter = makeAccount('f1', 'favouriter');

    renderWithMockApp(<ContextualInspector />, {
      initialInspector: { kind: 'reactions', statusId: 'st-kbd', tab: 'reblogs' },
      currentAccount: makeAccount('me', 'me'),
      client: {
        isAuthenticated: true,
        getStatus: vi.fn().mockResolvedValue(status),
        getStatusRebloggedBy: vi.fn().mockResolvedValue({ items: [booster], nextMaxId: null }),
        getStatusFavouritedBy: vi.fn().mockResolvedValue({ items: [favouriter], nextMaxId: null }),
        getRelationships: vi.fn().mockResolvedValue([makeRel('b1'), makeRel('f1')]),
      },
    });

    const reblogsTab = await screen.findByRole('tab', { name: /Boosted by/i });
    const favsTab = screen.getByRole('tab', { name: /Favorited by/i });
    expect(reblogsTab).toHaveAttribute('tabindex', '0');
    expect(favsTab).toHaveAttribute('tabindex', '-1');

    reblogsTab.focus();
    await user.keyboard('{ArrowRight}');

    expect(favsTab).toHaveAttribute('aria-selected', 'true');
    expect(favsTab).toHaveAttribute('tabindex', '0');
    expect(reblogsTab).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(favsTab);
    expect(await screen.findByText('@favouriter@example.social')).toBeInTheDocument();

    await user.keyboard('{ArrowLeft}');
    expect(reblogsTab).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(reblogsTab);
  });

  it('RestMastodonClient.getStatusQuotes parses Link header pagination and encodes status ID', async () => {
    const quote1 = makeStatus('q-1', { content: '<p>First quote</p>' });
    const quote2 = makeStatus('q-2', { content: '<p>Second quote</p>' });

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify([quote1]), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            Link: '<https://mastodon.social/api/v1/statuses/42/quotes?limit=1&max_id=q-cursor-1>; rel="next"',
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([quote2]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const authClient = new RestMastodonClient('mastodon.social', 'tok-123');
    const page1 = await authClient.getStatusQuotes('42', { limit: 1 });
    expect(page1.items).toHaveLength(1);
    expect(page1.items[0].id).toBe('q-1');
    expect(page1.nextMaxId).toBe('q-cursor-1');
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://mastodon.social/api/v1/statuses/42/quotes?limit=1',
    );

    const page2 = await authClient.getStatusQuotes('42', { max_id: 'q-cursor-1', limit: 1 });
    expect(page2.items).toHaveLength(1);
    expect(page2.items[0].id).toBe('q-2');
    expect(page2.nextMaxId).toBeNull();
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      'https://mastodon.social/api/v1/statuses/42/quotes?max_id=q-cursor-1&limit=1',
    );
  });

  it('DemoMastodonClient.getStatusQuotes filters quoting posts and supports max_id pagination', async () => {
    const demo = new DemoMastodonClient();
    const initial = await demo.getStatusQuotes('st-quoted-origin');
    expect(initial.items.some((s) => s.id === 'st-1')).toBe(true);

    const q1 = await demo.createStatus({
      status: 'First new quote',
      quoted_status_id: 'st-quoted-origin',
    });
    const q2 = await demo.createStatus({
      status: 'Second new quote',
      quoted_status_id: 'st-quoted-origin',
    });

    const page1 = await demo.getStatusQuotes('st-quoted-origin', { limit: 2 });
    expect(page1.items).toHaveLength(2);
    expect(page1.items.map((s) => s.id)).toEqual([q2.id, q1.id]);
    expect(page1.nextMaxId).toBe(q1.id);

    const page2 = await demo.getStatusQuotes('st-quoted-origin', {
      limit: 2,
      max_id: page1.nextMaxId!,
    });
    expect(page2.items.some((s) => s.id === 'st-1')).toBe(true);
    expect(page2.items.some((s) => s.id === q2.id)).toBe(false);
    expect(page2.nextMaxId).toBeNull();
  });

  it('gates the Quotes button in .thread-reactions-bar on capabilities.quoteAuthoring', async () => {
    const user = userEvent.setup();
    const focused = makeStatus('st-thread-1', {
      reblogs_count: 4,
      favourites_count: 7,
      quotes_count: 1,
    });
    const baseClient: Partial<IMastodonClient> = {
      isAuthenticated: true,
      instance: 'example.social',
      mode: 'oauth',
      getStatus: vi.fn().mockResolvedValue(focused),
      getStatusContext: vi.fn().mockResolvedValue({ ancestors: [], descendants: [] }),
    };

    const quoteCapable = { ...detectCapabilities(null), quoteAuthoring: true };
    const { openInspectorSpy, unmount } = renderWithMockApp(
      <ThreadContent statusId="st-thread-1" variant="page" />,
      {
        client: baseClient,
        currentAccount: makeAccount('me', 'me'),
        capabilities: quoteCapable,
      },
    );

    const bar = await screen.findByLabelText('Post reactions');
    const quoteBtn = within(bar).getByRole('button', { name: /1\s*Quote$/i });
    await user.click(quoteBtn);
    expect(openInspectorSpy).toHaveBeenCalledWith({
      kind: 'reactions',
      statusId: 'st-thread-1',
      tab: 'quotes',
    });

    unmount();

    const noQuoteCapable = { ...detectCapabilities(null), quoteAuthoring: false };
    renderWithMockApp(<ThreadContent statusId="st-thread-1" variant="page" />, {
      client: baseClient,
      currentAccount: makeAccount('me', 'me'),
      capabilities: noQuoteCapable,
    });

    const barWithoutQuotes = await screen.findByLabelText('Post reactions');
    expect(within(barWithoutQuotes).queryByRole('button', { name: /Quote/i })).not.toBeInTheDocument();
  });

  it('renders Quotes tab with compact status cards, Load more deduplication, and status mutation sync', async () => {
    const user = userEvent.setup();
    const status = makeStatus('st-q-target', {
      reblogs_count: 2,
      favourites_count: 5,
      quotes_count: 3,
    });
    const q1 = makeStatus('quote-1', {
      account: makeAccount('acc-q1', 'elena'),
      content: '<p>Quoting post one</p>',
    });
    const q2 = makeStatus('quote-2', {
      account: makeAccount('acc-q2', 'mira'),
      content: '<p>Quoting post two</p>',
    });
    const getStatusQuotes = vi
      .fn()
      .mockResolvedValueOnce({ items: [q1], nextMaxId: 'quote-cursor-1' })
      .mockResolvedValueOnce({ items: [q1, q2], nextMaxId: null });

    const mutationListeners = new Set<(ev: StatusMutationEvent) => void>();
    const subscribeStatusMutation = vi.fn((cb: (ev: StatusMutationEvent) => void) => {
      mutationListeners.add(cb);
      return () => {
        mutationListeners.delete(cb);
      };
    });
    const emitMutation = (ev: StatusMutationEvent) => {
      act(() => {
        for (const fn of mutationListeners) fn(ev);
      });
    };

    renderWithMockApp(<ContextualInspector />, {
      initialInspector: { kind: 'reactions', statusId: 'st-q-target', tab: 'quotes' },
      currentAccount: makeAccount('me', 'me'),
      capabilities: { ...detectCapabilities(null), quoteAuthoring: true },
      subscribeStatusMutation,
      client: {
        isAuthenticated: true,
        instance: 'example.social',
        mode: 'oauth',
        getStatus: vi.fn().mockResolvedValue(status),
        getStatusRebloggedBy: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
        getStatusFavouritedBy: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
        getStatusQuotes,
        getRelationships: vi.fn().mockResolvedValue([]),
      },
    });

    const inspector = await screen.findByRole('region', { name: 'Reactions' });
    const quotesTab = await within(inspector).findByRole('tab', { name: /Quotes/i });
    expect(quotesTab).toHaveAttribute('aria-selected', 'true');
    expect(await within(inspector).findByText('Quoting post one')).toBeInTheDocument();

    // Load more deduplicates quote-1 and appends quote-2
    await user.click(within(inspector).getByRole('button', { name: 'Load more' }));
    expect(await within(inspector).findByText('Quoting post two')).toBeInTheDocument();
    expect(within(inspector).getAllByText('Quoting post one')).toHaveLength(1);
    expect(getStatusQuotes).toHaveBeenCalledWith('st-q-target', { max_id: 'quote-cursor-1' });
    expect(within(inspector).queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();

    // Status mutation events update and delete items in the Quotes tab
    emitMutation({
      type: 'updated',
      status: { ...q1, content: '<p>Quoting post one edited</p>' },
    });
    expect(await within(inspector).findByText('Quoting post one edited')).toBeInTheDocument();

    emitMutation({ type: 'deleted', statusId: 'quote-2' });
    await waitFor(() => {
      expect(within(inspector).queryByText('Quoting post two')).not.toBeInTheDocument();
    });
  });

  it('shows sign-in notice instead of calling getStatusQuotes when unauthenticated', async () => {
    const getStatusQuotes = vi.fn();

    renderWithMockApp(<ContextualInspector />, {
      initialInspector: { kind: 'reactions', statusId: 'st-unauth', tab: 'quotes' },
      currentAccount: null,
      capabilities: { ...detectCapabilities(null), quoteAuthoring: true },
      client: {
        isAuthenticated: false,
        instance: 'example.social',
        mode: 'public',
        getStatus: vi.fn().mockResolvedValue(
          makeStatus('st-unauth', { reblogs_count: 1, favourites_count: 2, quotes_count: 4 }),
        ),
        getStatusRebloggedBy: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
        getStatusFavouritedBy: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
        getStatusQuotes,
      },
    });

    const inspector = await screen.findByRole('region', { name: 'Reactions' });
    expect(
      await within(inspector).findByText(/Sign in to view posts quoting this post/i),
    ).toBeInTheDocument();
    expect(getStatusQuotes).not.toHaveBeenCalled();
  });

  it('shows remote-visibility empty state when quotes_count > 0 but no local quotes return, and zero empty state otherwise', async () => {
    const { unmount } = renderWithMockApp(<ContextualInspector />, {
      initialInspector: { kind: 'reactions', statusId: 'st-remote-quotes', tab: 'quotes' },
      currentAccount: makeAccount('me', 'me'),
      capabilities: { ...detectCapabilities(null), quoteAuthoring: true },
      client: {
        isAuthenticated: true,
        instance: 'example.social',
        mode: 'oauth',
        getStatus: vi.fn().mockResolvedValue(
          makeStatus('st-remote-quotes', { reblogs_count: 0, favourites_count: 0, quotes_count: 3 }),
        ),
        getStatusQuotes: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
      },
    });

    const inspector = await screen.findByRole('region', { name: 'Reactions' });
    expect(await within(inspector).findByText(/No local quotes found/i)).toBeInTheDocument();
    unmount();

    renderWithMockApp(<ContextualInspector />, {
      initialInspector: { kind: 'reactions', statusId: 'st-zero-quotes', tab: 'quotes' },
      currentAccount: makeAccount('me', 'me'),
      capabilities: { ...detectCapabilities(null), quoteAuthoring: true },
      client: {
        isAuthenticated: true,
        instance: 'example.social',
        mode: 'oauth',
        getStatus: vi.fn().mockResolvedValue(
          makeStatus('st-zero-quotes', { reblogs_count: 0, favourites_count: 0, quotes_count: 0 }),
        ),
        getStatusQuotes: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
      },
    });

    const zeroInspector = await screen.findByRole('region', { name: 'Reactions' });
    expect(await within(zeroInspector).findByText('No quotes yet.')).toBeInTheDocument();
  });
});
