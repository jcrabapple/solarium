import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { detectCapabilities } from '../api/capabilities';
import { RestMastodonClient } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import type { Account, InstanceV2, Relationship, Suggestion } from '../api/types';
import { saveExploreSource } from '../utils/exploreSource';
import { pathToRoute, routeToPath } from '../utils/routing';

const mockUseAppCore = vi.fn();
const mockUseAppActions = vi.fn();
const mockUseAppPrefs = vi.fn();
const mockUseAppDirectory = vi.fn();
const mockUseAppInspector = vi.fn();
const mockUseAppModals = vi.fn();

vi.mock('../state/AppContext', async () => {
  const actual = await vi.importActual<typeof import('../state/AppContext')>('../state/AppContext');
  return {
    ...actual,
    useAppCore: () => mockUseAppCore(),
    useAppSession: () => ({ isOnline: true, ...mockUseAppCore() }),
    useAppDirectory: () => mockUseAppDirectory(),
    useAppPrefs: () => mockUseAppPrefs(),
    useAppNavigation: () => mockUseAppCore(),
    useAppInspector: () => mockUseAppInspector(),
    useAppModals: () => mockUseAppModals(),
    useAppActions: () => mockUseAppActions(),
  };
});

import { ExploreView } from '../components/ExploreView';
import { TimelineView } from '../components/TimelineView';

function makeAccount(id: string, displayName: string, acct: string, note = '<p>Bio text</p>'): Account {
  return {
    id,
    username: id,
    acct,
    display_name: displayName,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note,
    url: `https://solarium.demo/@${id}`,
    avatar: `https://solarium.demo/avatars/${id}.png`,
    avatar_static: `https://solarium.demo/avatars/${id}.png`,
    header: '',
    header_static: '',
    followers_count: 120,
    following_count: 45,
    statuses_count: 30,
    emojis: [],
    fields: [],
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

const BASE_CAPABILITIES = detectCapabilities({
  version: '5.0.0',
  api_versions: { mastodon: 12 },
} as InstanceV2);

const SAMPLE_SUGGESTIONS: Suggestion[] = [
  {
    source: 'staff',
    account: makeAccount(
      'nadia',
      'Nadia Sato',
      'nadia@typo.social',
      '<p>Designing calm reading tools and accessible typography.</p>',
    ),
  },
  {
    source: 'global',
    account: makeAccount(
      'devon',
      'Devon Mercer',
      'devon@fedi.builders',
      '<p>Building Mastodon clients and indie web tools.</p>',
    ),
  },
  {
    source: 'past_interactions',
    account: makeAccount(
      'priya',
      'Priya Lal',
      'priya@fieldnotes.press',
      '<p>Field botanist sharing alpine sketches.</p>',
    ),
  },
];

const DEFAULT_PREFS = {
  theme: 'sunroom',
  accent: 'amber',
  fontScale: 'md',
  groupBoosts: true,
  hideBoosts: false,
  hideReplies: false,
  onlyMedia: false,
  reduceMotion: false,
  followSystemMotion: false,
  enableKeyboardShortcuts: false,
  requireAltReminder: false,
  alwaysShowAltText: false,
  autoExpandCW: false,
  confirmBeforeBoost: false,
  defaultBoostVisibility: 'public',
  translationTargetLang: 'en',
  alwaysOfferTranslate: false,
  timeFormat: 'relative',
  streamingEnabled: false,
  newPostsBehavior: 'bar',
  infiniteScroll: false,
  autoplayGifs: false,
  defaultNotifTab: 'all',
  defaultMuteDuration: 0,
  defaultMuteNotifications: true,
  pinTrending: false,
  catchupEnabled: false,
  homeMarkerEnabled: false,
  fediscrobbleEnabled: false,
  fediscrobbleShowOnPosts: false,
  fediscrobbleOriginalPostsOnly: false,
  fediscrobbleShowOnProfiles: false,
  fediscrobbleShowArtwork: false,
  fediscrobbleRequireVerified: false,
  fediscrobbleFollowingOnly: false,
};

function createMockClient(overrides: Record<string, unknown> = {}) {
  return {
    instance: 'solarium.demo',
    isAuthenticated: true,
    getTrendingStatuses: vi.fn().mockResolvedValue([]),
    getTrendingTags: vi.fn().mockResolvedValue([]),
    getTrendingLinks: vi.fn().mockResolvedValue([]),
    getSuggestions: vi.fn().mockResolvedValue(SAMPLE_SUGGESTIONS),
    dismissSuggestion: vi.fn().mockResolvedValue(undefined),
    getRelationships: vi.fn().mockResolvedValue([
      makeRel('nadia', { following: false }),
      makeRel('devon', { following: true }),
      makeRel('priya', { following: false }),
    ]),
    followAccount: vi.fn().mockImplementation(async (id: string, follow: boolean) =>
      makeRel(id, { following: follow }),
    ),
    getTimelinePage: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
    ...overrides,
  };
}

describe('Explore "For you" tab, Home starter card, routing, and suggestions API', () => {
  let navigate: ReturnType<typeof vi.fn>;
  let announce: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
    navigate = vi.fn();
    announce = vi.fn();

    mockUseAppActions.mockReturnValue({
      navigate,
      announce,
      openInspector: vi.fn(),
      updatePrefs: vi.fn(),
      subscribeStatusMutation: vi.fn(() => () => {}),
      subscribeUserStream: vi.fn(() => () => {}),
      subscribeReplyCreated: vi.fn(() => () => {}),
      subscribePostCreated: vi.fn(() => () => {}),
      registerHomeUnreadJump: vi.fn(() => () => {}),
      updateHomeReadMarker: vi.fn(),
      timelineCache: {
        get: vi.fn(),
        set: vi.fn(),
        clear: vi.fn(),
      },
    });
    mockUseAppPrefs.mockReturnValue({ prefs: DEFAULT_PREFS });
    mockUseAppDirectory.mockReturnValue({
      lists: [],
      followedTags: [],
      filters: [],
      mutedAccountIds: new Set(),
      blockedAccountIds: new Set(),
    });
    mockUseAppInspector.mockReturnValue({ inspector: null });
    mockUseAppModals.mockReturnValue({
      composer: { open: false },
      lightbox: null,
      shortcutsOpen: false,
      authModalOpen: false,
      reportTarget: null,
      filterPostTarget: null,
      guestInteraction: null,
      editProfileOpen: false,
      scheduledModalOpen: false,
      confirmDialog: null,
      draftsModalOpen: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads personalized suggestions with source labels, toggles Follow with announcement, and dismisses accounts', async () => {
    const user = userEvent.setup();
    const client = createMockClient();
    mockUseAppCore.mockReturnValue({
      client,
      activeSession: { id: 'oauth:solarium.demo:me', instance: 'solarium.demo', mode: 'oauth' },
      currentAccount: makeAccount('me', 'Alex Rivera', 'alex@solarium.demo'),
      instanceInfo: null,
    });

    render(<ExploreView initialTab="suggestions" />);

    await waitFor(() => {
      expect(screen.getByText('Nadia Sato')).toBeInTheDocument();
    });

    expect(client.getSuggestions).toHaveBeenCalledWith({ limit: 20 });
    expect(client.getRelationships).toHaveBeenCalledWith(['nadia', 'devon', 'priya']);
    expect(screen.getByText('Featured by staff')).toBeInTheDocument();
    expect(screen.getByText('Popular on server')).toBeInTheDocument();
    expect(screen.getByText('From your past interactions')).toBeInTheDocument();

    // Toggle Follow on Nadia Sato
    const nadiaCard = screen.getByText('Nadia Sato').closest('article')!;
    const followBtn = within(nadiaCard).getByRole('button', { name: 'Follow' });
    await user.click(followBtn);

    await waitFor(() => {
      expect(within(nadiaCard).getByRole('button', { name: 'Following' })).toBeInTheDocument();
    });
    expect(client.followAccount).toHaveBeenCalledWith('nadia', true);
    expect(announce).toHaveBeenCalledWith('Following Nadia Sato');

    // Dismiss Priya Lal
    const dismissPriyaBtn = screen.getByRole('button', { name: 'Dismiss suggestion for Priya Lal' });
    await user.click(dismissPriyaBtn);

    await waitFor(() => {
      expect(screen.queryByText('Priya Lal')).not.toBeInTheDocument();
    });
    expect(client.dismissSuggestion).toHaveBeenCalledWith('priya');
    expect(announce).toHaveBeenCalledWith('Dismissed suggestion for Priya Lal');
  });

  it('restores a dismissed suggestion and announces an error when dismissSuggestion fails', async () => {
    const user = userEvent.setup();
    const client = createMockClient({
      dismissSuggestion: vi.fn().mockRejectedValue(new Error('Network error')),
    });
    mockUseAppCore.mockReturnValue({
      client,
      activeSession: { id: 'oauth:solarium.demo:me', instance: 'solarium.demo', mode: 'oauth' },
      currentAccount: makeAccount('me', 'Alex Rivera', 'alex@solarium.demo'),
      instanceInfo: null,
    });

    render(<ExploreView initialTab="suggestions" />);

    await waitFor(() => {
      expect(screen.getByText('Nadia Sato')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Dismiss suggestion for Nadia Sato' }));

    await waitFor(() => {
      expect(screen.getByText('Nadia Sato')).toBeInTheDocument();
    });
    expect(announce).toHaveBeenCalledWith(
      'Could not dismiss suggestion for Nadia Sato. Please try again.',
    );
  });

  it('shows a clean fallback card when server returns 404 or 501 for /api/v2/suggestions', async () => {
    const err404 = Object.assign(new Error('HTTP 404'), { status: 404 });
    const client = createMockClient({
      getSuggestions: vi.fn().mockRejectedValue(err404),
    });
    mockUseAppCore.mockReturnValue({
      client,
      activeSession: { id: 'oauth:solarium.demo:me', instance: 'solarium.demo', mode: 'oauth' },
      currentAccount: makeAccount('me', 'Alex Rivera', 'alex@solarium.demo'),
      instanceInfo: null,
    });

    render(<ExploreView initialTab="suggestions" />);

    await waitFor(() => {
      expect(
        screen.getByText(/solarium\.demo doesn’t publish follow suggestions/i),
      ).toBeInTheDocument();
    });
    expect(screen.queryByText(/HTTP 404/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Browse Trending Posts' })).toBeInTheDocument();
  });

  it('explains why personalized suggestions are unavailable on a remote Explore server and lets user switch back', async () => {
    const user = userEvent.setup();
    saveExploreSource('oauth:solarium.demo:me', 'mastodon.social');
    const client = createMockClient();
    mockUseAppCore.mockReturnValue({
      client,
      activeSession: { id: 'oauth:solarium.demo:me', instance: 'solarium.demo', mode: 'oauth' },
      currentAccount: makeAccount('me', 'Alex Rivera', 'alex@solarium.demo'),
      instanceInfo: null,
    });

    render(<ExploreView initialTab="suggestions" />);

    expect(
      screen.getByText(/Personalized suggestions require your home server/i),
    ).toBeInTheDocument();
    expect(client.getSuggestions).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Use solarium\.demo/i }));

    await waitFor(() => {
      expect(client.getSuggestions).toHaveBeenCalledWith({ limit: 20 });
      expect(screen.getByText('Nadia Sato')).toBeInTheDocument();
    });
  });

  it('renders the Who to follow starter card on an empty authenticated Home timeline and navigates to Explore For you', async () => {
    const user = userEvent.setup();
    const client = createMockClient();
    mockUseAppCore.mockReturnValue({
      client,
      activeSession: { id: 'oauth:solarium.demo:me', instance: 'solarium.demo', mode: 'oauth' },
      currentAccount: makeAccount('me', 'Alex Rivera', 'alex@solarium.demo'),
      instanceInfo: null,
      capabilities: BASE_CAPABILITIES,
      homeReadMarkerId: null,
    });

    render(<TimelineView kind="home" title="Home" />);

    await waitFor(() => {
      expect(screen.getByText('Your Home timeline is quiet right now.')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Who to follow' })).toBeInTheDocument();
      expect(screen.getByText('Nadia Sato')).toBeInTheDocument();
    });

    expect(client.getSuggestions).toHaveBeenCalledWith({ limit: 5 });

    // Follow inline
    const nadiaCard = screen.getByText('Nadia Sato').closest('article')!;
    await user.click(within(nadiaCard).getByRole('button', { name: 'Follow' }));
    await waitFor(() => {
      expect(within(nadiaCard).getByRole('button', { name: 'Following' })).toBeInTheDocument();
    });

    // Dismiss inline
    await user.click(screen.getByRole('button', { name: 'Dismiss suggestion for Priya Lal' }));
    await waitFor(() => {
      expect(screen.queryByText('Priya Lal')).not.toBeInTheDocument();
    });

    // Explore more people button navigates directly to Explore -> For you tab
    await user.click(screen.getByRole('button', { name: 'Explore more people' }));
    expect(navigate).toHaveBeenCalledWith({ view: 'explore', tab: 'suggestions' });
  });

  it('does not render the Home starter card when active lens filters hide all Home posts', async () => {
    const client = createMockClient();
    mockUseAppPrefs.mockReturnValue({ prefs: { ...DEFAULT_PREFS, onlyMedia: true } });
    mockUseAppCore.mockReturnValue({
      client,
      activeSession: { id: 'oauth:solarium.demo:me', instance: 'solarium.demo', mode: 'oauth' },
      currentAccount: makeAccount('me', 'Alex Rivera', 'alex@solarium.demo'),
      instanceInfo: null,
      capabilities: BASE_CAPABILITIES,
      homeReadMarkerId: null,
    });

    render(<TimelineView kind="home" title="Home" />);

    await waitFor(() => {
      expect(screen.getByText('No posts match your active timeline filters.')).toBeInTheDocument();
    });
    expect(screen.queryByRole('heading', { name: 'Who to follow' })).not.toBeInTheDocument();
    expect(client.getSuggestions).not.toHaveBeenCalled();
  });

  it('serializes and parses /explore?tab=suggestions in routing helpers', () => {
    expect(routeToPath({ view: 'explore' })).toBe('/explore');
    expect(routeToPath({ view: 'explore', tab: 'posts' })).toBe('/explore');
    expect(routeToPath({ view: 'explore', tab: 'suggestions' })).toBe('/explore?tab=suggestions');

    expect(pathToRoute('/explore?tab=suggestions', true)).toEqual({
      view: 'explore',
      tab: 'suggestions',
    });
    expect(pathToRoute('/explore?tab=suggestions', false)).toEqual({
      view: 'explore',
    });
  });

  it('supports DemoMastodonClient suggestions and dismissal offline', async () => {
    const demo = new DemoMastodonClient();
    const initial = await demo.getSuggestions({ limit: 4 });
    expect(initial.length).toBe(4);
    expect(initial[0].account.display_name).toBe('Nadia Sato');

    await demo.dismissSuggestion(initial[0].account.id);
    const afterDismiss = await demo.getSuggestions({ limit: 20 });
    expect(afterDismiss.some((s) => s.account.id === initial[0].account.id)).toBe(false);
  });

  it('calls GET /api/v2/suggestions and DELETE /api/v1/suggestions/:id in RestMastodonClient', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify(SAMPLE_SUGGESTIONS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    const rest = new RestMastodonClient('mastodon.social', 'test-token');
    const results = await rest.getSuggestions({ limit: 10 });
    expect(results).toHaveLength(3);
    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      'https://mastodon.social/api/v2/suggestions?limit=10',
      expect.any(Object),
    );

    await rest.dismissSuggestion('nadia');
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      'https://mastodon.social/api/v1/suggestions/nadia',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});
