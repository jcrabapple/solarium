import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { detectCapabilities, isGoToSocialInstance } from '../api/capabilities';
import type { IMastodonClient } from '../api/client';
import type { Account, InstanceV2, Status, Tag, TrendLink } from '../api/types';
import type { InspectorTarget } from '../state/AppContext';
import { loadExploreSource, saveExploreSource } from '../utils/exploreSource';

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

import { ContextualInspector } from '../components/ContextualInspector';
import { ExploreView } from '../components/ExploreView';
import { RightRail } from '../components/RightRail';

const BASE_PREFS = {
  theme: 'sunroom' as const,
  accent: 'amber' as const,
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

function makeAccount(id: string, username: string, host = 'social.hildebrind.space'): Account {
  return {
    id,
    username,
    acct: `${username}@${host}`,
    display_name: username,
    locked: false,
    bot: false,
    created_at: '2025-06-01T00:00:00Z',
    note: '',
    url: `https://${host}/@${username}`,
    avatar: `https://${host}/avatar.png`,
    avatar_static: `https://${host}/avatar.png`,
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 10,
    statuses_count: 5,
    emojis: [],
    fields: [],
  };
}

function makeStatus(
  id: string,
  account: Account,
  content: string,
  overrides: Partial<Status> = {},
): Status {
  return {
    id,
    created_at: '2026-12-27T19:00:00Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://social.hildebrind.space/users/${account.username}/statuses/${id}`,
    url: `https://social.hildebrind.space/@${account.username}/statuses/${id}`,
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
    ...overrides,
  };
}

const GTS_INSTANCE: InstanceV2 = {
  domain: 'social.hildebrind.space',
  title: 'social.hildebrind.space',
  version: '0.22.6+git-bca68fa',
  source_url: 'https://codeberg.org/superseriousbusiness/gotosocial',
  description: 'GoToSocial server',
};

function setupMocks(opts: {
  client: IMastodonClient;
  instanceInfo?: InstanceV2 | null;
  inspector?: InspectorTarget | null;
  openInspector?: ReturnType<typeof vi.fn>;
  navigate?: ReturnType<typeof vi.fn>;
  announce?: ReturnType<typeof vi.fn>;
}) {
  const instanceInfo = opts.instanceInfo === undefined ? GTS_INSTANCE : opts.instanceInfo;
  const openInspector = opts.openInspector ?? vi.fn();
  const navigate = opts.navigate ?? vi.fn();
  const announce = opts.announce ?? vi.fn();
  const currentAccount = {
    ...makeAccount('me', 'zrb'),
    source: { privacy: 'public' as const, sensitive: false, language: 'en', note: '', fields: [] },
  };
  const shared = {
    client: opts.client,
    activeSession: {
      id: `oauth:${opts.client.instance}:me`,
      instance: opts.client.instance,
      accessToken: 'tok',
      mode: 'oauth' as const,
      account: currentAccount,
      instanceInfo,
    },
    instanceInfo,
    capabilities: detectCapabilities(instanceInfo),
    capabilitiesReady: true,
    currentAccount,
    lists: [],
    collections: [],
    customEmojis: [],
    mentionDirectory: [],
    prefs: BASE_PREFS,
    updatePrefs: vi.fn(),
    route: { view: 'explore' as const },
    navigate,
    timelineVersion: 0,
    authError: null,
    inspector: opts.inspector ?? null,
    inspectorHistory: opts.inspector ? [opts.inspector] : [],
    openInspector,
    backInspector: vi.fn(),
    closeInspector: vi.fn(),
    openComposer: vi.fn(),
    closeComposer: vi.fn(),
    bumpTimeline: vi.fn(),
    notifyReplyCreated: vi.fn(),
    subscribeReplyCreated: vi.fn(() => () => {}),
    refreshSidebarData: vi.fn(),
    refreshLists: vi.fn(),
    refreshCollections: vi.fn(),
    ensureCustomEmojis: vi.fn().mockResolvedValue([]),
    subscribeUserStream: vi.fn(() => () => {}),
    openLightbox: vi.fn(),
    closeLightbox: vi.fn(),
    setShortcutsOpen: vi.fn(),
    setAuthModalOpen: vi.fn(),
    setMobileMenuOpen: vi.fn(),
    setMobileSearchOpen: vi.fn(),
    openReportModal: vi.fn(),
    closeReportModal: vi.fn(),
    setEditProfileOpen: vi.fn(),
    setScheduledModalOpen: vi.fn(),
    setDraftsModalOpen: vi.fn(),
    refreshDraftCount: vi.fn(),
    confirm: vi.fn().mockResolvedValue(true),
    resolveConfirm: vi.fn(),
    announce,
    mobileSearchOpen: false,
    draftCount: 0,
  };

  mockUseApp.mockReturnValue(shared);
  mockUseAppCore.mockReturnValue(shared);
  mockUseAppActions.mockReturnValue(shared);
  mockUseAppOverlays.mockReturnValue(shared);
  return { openInspector, navigate, announce };
}

describe('Thread Inspector focus scrolling', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('scrolls the inspector container directly to the focused post when opening a thread with ancestors without scrolling window', async () => {
    const alice = makeAccount('acc-alice', 'jcrabapple', 'dmv.community');
    const zrb = makeAccount('acc-zrb', 'zrb', 'social.hildebrind.space');

    const rootPost = makeStatus('st-root', alice, '<p>Top of thread post</p>');
    const midPost = makeStatus('st-mid', zrb, '<p>Middle reply post</p>', {
      in_reply_to_id: 'st-root',
    });
    const focusedPost = makeStatus('st-notif', alice, '<p>Specific notification post</p>', {
      in_reply_to_id: 'st-mid',
    });

    const client = {
      isAuthenticated: true,
      instance: 'social.hildebrind.space',
      getStatus: vi.fn().mockResolvedValue(focusedPost),
      getStatusContext: vi.fn().mockResolvedValue({
        ancestors: [rootPost, midPost],
        descendants: [],
      }),
    } as unknown as IMastodonClient;

    setupMocks({
      client,
      inspector: { kind: 'thread', statusId: 'st-notif' },
    });

    const windowScrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    const { container } = render(
      <aside className="right-rail">
        <ContextualInspector />
      </aside>,
    );

    expect(await screen.findByText('Specific notification post')).toBeInTheDocument();

    const rightRail = container.querySelector('.right-rail') as HTMLElement;
    const focusWrap = container.querySelector('.thread-focus-wrap') as HTMLElement;
    expect(rightRail).toBeTruthy();
    expect(focusWrap).toBeTruthy();

    // Simulate an overflowing right-rail where ancestors push the focused post down to y=640
    Object.defineProperty(rightRail, 'scrollHeight', { value: 1400, configurable: true });
    Object.defineProperty(rightRail, 'clientHeight', { value: 600, configurable: true });
    vi.spyOn(rightRail, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 600,
      left: 0,
      right: 400,
      width: 400,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => {},
    });
    vi.spyOn(focusWrap, 'getBoundingClientRect').mockReturnValue({
      top: 640,
      bottom: 800,
      left: 0,
      right: 400,
      width: 400,
      height: 160,
      x: 0,
      y: 640,
      toJSON: () => {},
    });

    await waitFor(() => {
      // Positioned at 640 - 24px breathing margin = 616
      expect(rightRail.scrollTop).toBe(616);
    });

    expect(windowScrollTo).not.toHaveBeenCalled();
  });

  it('re-scrolls to the focused post when focusNonce increments (re-clicking same notification)', async () => {
    const alice = makeAccount('acc-alice', 'jcrabapple', 'dmv.community');
    const rootPost = makeStatus('st-root', alice, '<p>Root post</p>');
    const focusedPost = makeStatus('st-notif', alice, '<p>Target notification reply</p>', {
      in_reply_to_id: 'st-root',
    });

    const client = {
      isAuthenticated: true,
      instance: 'social.hildebrind.space',
      getStatus: vi.fn().mockResolvedValue(focusedPost),
      getStatusContext: vi.fn().mockResolvedValue({
        ancestors: [rootPost],
        descendants: [],
      }),
    } as unknown as IMastodonClient;

    setupMocks({
      client,
      inspector: { kind: 'thread', statusId: 'st-notif', focusNonce: 1 },
    });

    const { container, rerender } = render(
      <aside className="right-rail">
        <ContextualInspector />
      </aside>,
    );

    expect(await screen.findByText('Target notification reply')).toBeInTheDocument();

    const rightRail = container.querySelector('.right-rail') as HTMLElement;
    const focusWrap = container.querySelector('.thread-focus-wrap') as HTMLElement;
    Object.defineProperty(rightRail, 'scrollHeight', { value: 1200, configurable: true });
    Object.defineProperty(rightRail, 'clientHeight', { value: 500, configurable: true });
    vi.spyOn(rightRail, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 500,
      left: 0,
      right: 400,
      width: 400,
      height: 500,
      x: 0,
      y: 0,
      toJSON: () => {},
    });
    vi.spyOn(focusWrap, 'getBoundingClientRect').mockReturnValue({
      top: 424,
      bottom: 580,
      left: 0,
      right: 400,
      width: 400,
      height: 156,
      x: 0,
      y: 424,
      toJSON: () => {},
    });

    await waitFor(() => {
      expect(rightRail.scrollTop).toBe(400);
    });

    // User manually scrolls back to top of thread, then clicks the same notification again
    rightRail.scrollTop = 0;
    setupMocks({
      client,
      inspector: { kind: 'thread', statusId: 'st-notif', focusNonce: 2 },
    });
    rerender(
      <aside className="right-rail">
        <ContextualInspector />
      </aside>,
    );

    await waitFor(() => {
      expect(rightRail.scrollTop).toBe(400);
    });
  });

  it('resets stale inspector scroll position to top when opening a root post with no ancestors', async () => {
    const alice = makeAccount('acc-alice', 'jcrabapple', 'dmv.community');
    const rootPost = makeStatus('st-only', alice, '<p>Standalone root post</p>');

    const client = {
      isAuthenticated: true,
      instance: 'social.hildebrind.space',
      getStatus: vi.fn().mockResolvedValue(rootPost),
      getStatusContext: vi.fn().mockResolvedValue({
        ancestors: [],
        descendants: [],
      }),
    } as unknown as IMastodonClient;

    setupMocks({
      client,
      inspector: { kind: 'thread', statusId: 'st-only' },
    });

    const { container } = render(
      <aside className="right-rail">
        <ContextualInspector />
      </aside>,
    );

    const rightRail = container.querySelector('.right-rail') as HTMLElement;
    rightRail.scrollTop = 350;

    expect(await screen.findByText('Standalone root post')).toBeInTheDocument();

    await waitFor(() => {
      expect(rightRail.scrollTop).toBe(0);
    });
  });
});

describe('GoToSocial Explore compatibility & remote Explore server switcher', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('detects GoToSocial instances via source_url or version', () => {
    expect(isGoToSocialInstance(GTS_INSTANCE)).toBe(true);
    expect(
      isGoToSocialInstance({
        domain: 'gts.example',
        title: 'GTS',
        version: '0.19.0+gotosocial',
        description: '',
      }),
    ).toBe(true);
    expect(
      isGoToSocialInstance({
        domain: 'mastodon.social',
        title: 'Mastodon',
        version: '4.4.0',
        source_url: 'https://github.com/mastodon/mastodon',
        description: '',
      }),
    ).toBe(false);
    expect(isGoToSocialInstance(null)).toBe(false);
  });

  it('shows a helpful server chooser on GoToSocial, hides unsupported Collections tab, loads trends from a chosen public server, and resolves posts locally on click', async () => {
    const user = userEvent.setup();
    const remoteAuthor = makeAccount('rem-acc-1', 'pat', 'mastodon.social');
    const remotePost = makeStatus('rem-post-1', remoteAuthor, '<p>Trending from mastodon.social</p>', {
      uri: 'https://mastodon.social/users/pat/statuses/rem-post-1',
      url: 'https://mastodon.social/@pat/rem-post-1',
    });
    const localResolvedPost = makeStatus('gts-local-99', remoteAuthor, '<p>Trending from mastodon.social</p>', {
      uri: remotePost.uri,
      url: remotePost.url,
    });
    const remoteTags: Tag[] = [
      {
        name: 'fediverse',
        url: 'https://mastodon.social/tags/fediverse',
        history: [{ day: '1', uses: '42', accounts: '20' }],
      },
    ];
    const remoteLinks: TrendLink[] = [
      {
        url: 'https://example.org/article',
        title: 'Fediverse News',
        description: 'Open web updates',
        type: 'link',
        provider_name: 'Example Press',
        image: null,
      },
    ];

    const notFoundErr = Object.assign(new Error('HTTP 404'), { status: 404 });
    const resolveStatus = vi.fn().mockResolvedValue(localResolvedPost);
    const client = {
      isAuthenticated: true,
      instance: 'social.hildebrind.space',
      getTrendingStatuses: vi.fn().mockRejectedValue(notFoundErr),
      getTrendingTags: vi.fn().mockRejectedValue(notFoundErr),
      getTrendingLinks: vi.fn().mockRejectedValue(notFoundErr),
      resolveStatus,
    } as unknown as IMastodonClient;

    const { openInspector, navigate } = setupMocks({ client, instanceInfo: GTS_INSTANCE });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://mastodon.social/api/v1/trends/statuses')) {
        return new Response(JSON.stringify([remotePost]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('https://mastodon.social/api/v1/trends/tags')) {
        return new Response(JSON.stringify(remoteTags), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('https://mastodon.social/api/v1/trends/links')) {
        return new Response(JSON.stringify(remoteLinks), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify([]), { status: 404 });
    });

    render(<ExploreView />);

    // Collections tab is hidden on GoToSocial (capabilities.collections === false)
    expect(screen.queryByRole('tab', { name: 'Collections' })).not.toBeInTheDocument();

    // Shows friendly chooser instead of raw 404 alert
    expect(
      await screen.findByRole('heading', { name: /social\.hildebrind\.space doesn’t publish trending feeds/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Pick mastodon.social from suggested servers
    await user.click(screen.getByRole('button', { name: 'mastodon.social' }));

    // Loads remote trending posts and persists choice
    expect(await screen.findByText('Trending from mastodon.social')).toBeInTheDocument();
    expect(screen.getByText('Trending on mastodon.social')).toBeInTheDocument();
    expect(loadExploreSource('oauth:social.hildebrind.space:me')).toBe('mastodon.social');

    // Clicking the remote trending post resolves it on the user's GoToSocial server before opening Thread Inspector
    await user.click(screen.getByRole('button', { name: /^Open thread by/i }));
    await waitFor(() => {
      expect(resolveStatus).toHaveBeenCalledWith('https://mastodon.social/@pat/rem-post-1');
      expect(openInspector).toHaveBeenCalledWith({ kind: 'thread', statusId: 'gts-local-99' });
    });

    // Hashtags tab shows remote trending tags and clicking navigates to local tag timeline
    await user.click(screen.getByRole('tab', { name: 'Hashtags' }));
    const tagBtn = await screen.findByRole('button', { name: /fediverse/i });
    await user.click(tagBtn);
    expect(navigate).toHaveBeenCalledWith({ view: 'tag', tag: 'fediverse' });

    // News tab shows remote trending links
    await user.click(screen.getByRole('tab', { name: 'News' }));
    expect(await screen.findByText('Fediverse News')).toBeInTheDocument();
  });

  it('shows the server chooser when GoToSocial returns empty stub arrays for all trend endpoints', async () => {
    const client = {
      isAuthenticated: true,
      instance: 'social.hildebrind.space',
      getTrendingStatuses: vi.fn().mockResolvedValue([]),
      getTrendingTags: vi.fn().mockResolvedValue([]),
      getTrendingLinks: vi.fn().mockResolvedValue([]),
    } as unknown as IMastodonClient;

    setupMocks({ client, instanceInfo: GTS_INSTANCE });

    render(<ExploreView />);

    expect(
      await screen.findByRole('heading', { name: /social\.hildebrind\.space doesn’t publish trending feeds/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/GoToSocial servers stay lightweight/i)).toBeInTheDocument();
  });

  it('uses the persisted remote Explore server in RightRail Trending widget for GoToSocial users', async () => {
    saveExploreSource('oauth:social.hildebrind.space:me', 'mastodon.social');

    const client = {
      isAuthenticated: true,
      instance: 'social.hildebrind.space',
      getTrendingTags: vi.fn().mockResolvedValue([]),
      getTrendingLinks: vi.fn().mockResolvedValue([]),
    } as unknown as IMastodonClient;

    setupMocks({ client, instanceInfo: GTS_INSTANCE });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://mastodon.social/api/v1/trends/tags')) {
        return new Response(
          JSON.stringify([
            {
              name: 'smallweb',
              url: 'https://mastodon.social/tags/smallweb',
              history: [{ day: '1', uses: '19', accounts: '12' }],
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('https://mastodon.social/api/v1/trends/links')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify([]), { status: 404 });
    });

    render(<RightRail />);

    const trendingSection = screen.getByRole('region', { name: /Trending topics/i });
    expect(await within(trendingSection).findByText('smallweb')).toBeInTheDocument();
    expect(client.getTrendingTags).not.toHaveBeenCalled();
  });
});
