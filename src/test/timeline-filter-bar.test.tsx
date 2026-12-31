import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Account, Status, Tag } from '../api/types';
import type { IMastodonClient } from '../api/client';
import { detectCapabilities } from '../api/capabilities';
import type { UserPreferences } from '../state/AppContext';

const mockUseAppCore = vi.fn();
const mockUseAppActions = vi.fn();
const mockUseAppOverlays = vi.fn();
const mockUseAppUnread = vi.fn();

vi.mock('../state/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../state/AppContext')>();
  return {
    ...actual,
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
    useAppUnread: () => mockUseAppUnread(),
  };
});

import { TimelineView } from '../components/TimelineView';
import { TopicsView } from '../components/TopicsView';
import { LeftRail } from '../components/LeftRail';

const BASE_PREFS: UserPreferences = {
  theme: 'sunroom',
  accent: 'amber',
  fontScale: 'md',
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
  defaultBoostVisibility: 'public',
  translationTargetLang: 'en',
  alwaysOfferTranslate: false,
  timeFormat: 'relative',
  streamingEnabled: false,
  newPostsBehavior: 'bar',
  infiniteScroll: false,
  autoplayGifs: true,
  defaultNotifTab: 'all',
  defaultMuteDuration: 0,
  defaultMuteNotifications: true,
  pinTrending: false,
  catchupEnabled: true,
  homeMarkerEnabled: false,
  fediscrobbleEnabled: false,
  fediscrobbleShowOnPosts: false,
  fediscrobbleOriginalPostsOnly: true,
  fediscrobbleShowOnProfiles: false,
  fediscrobbleShowArtwork: false,
  fediscrobbleRequireVerified: true,
  fediscrobbleFollowingOnly: false,
};

const sampleAccount: Account = {
  id: 'acc-1',
  username: 'alex',
  acct: 'alex@solarium.demo',
  display_name: 'Alex Rivera',
  locked: false,
  bot: false,
  created_at: '2025-01-01T00:00:00Z',
  note: '',
  url: 'https://solarium.demo/@alex',
  avatar: 'https://example.com/avatar.png',
  avatar_static: 'https://example.com/avatar.png',
  header: '',
  header_static: '',
  followers_count: 642,
  following_count: 218,
  statuses_count: 42,
  emojis: [],
  fields: [],
};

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
    uri: `https://solarium.demo/users/alex/statuses/${id}`,
    url: `https://solarium.demo/@alex/${id}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    quotes_count: 0,
    edited_at: null,
    content: `<p>Post ${id}</p>`,
    reblog: null,
    account: sampleAccount,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    ...overrides,
  };
}

function createMockClient(overrides: Partial<IMastodonClient> = {}): IMastodonClient {
  return {
    instance: 'solarium.demo',
    isAuthenticated: true,
    getTimelinePage: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
    getTimeline: vi.fn().mockResolvedValue([]),
    getTag: vi.fn().mockResolvedValue({ name: 'design', url: 'https://solarium.demo/tags/design', following: true }),
    followTag: vi.fn(),
    getFollowedTags: vi.fn().mockResolvedValue([
      { name: 'design', url: 'https://solarium.demo/tags/design', following: true },
      { name: 'photography', url: 'https://solarium.demo/tags/photography', following: true },
    ] satisfies Tag[]),
    getTrendingTags: vi.fn().mockResolvedValue([]),
    getTopicsTimeline: vi.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as IMastodonClient;
}

describe('Inline active filter bar, saved collection exemptions, and LeftRail boost toggle', () => {
  let updatePrefs: ReturnType<typeof vi.fn>;
  let announce: ReturnType<typeof vi.fn>;

  function setupMocks(
    prefOverrides: Partial<UserPreferences> = {},
    client: IMastodonClient = createMockClient(),
  ) {
    const prefs: UserPreferences = { ...BASE_PREFS, ...prefOverrides };
    updatePrefs = vi.fn();
    announce = vi.fn();

    mockUseAppCore.mockReturnValue({
      client,
      capabilities: detectCapabilities({
        domain: 'solarium.demo',
        title: 'Solarium Demo',
        description: 'Demo instance',
        version: '5.0.0',
        api_versions: { mastodon: 12 },
      }),
      capabilitiesReady: true,
      currentAccount: sampleAccount,
      activeSession: { id: 'demo-1', instance: 'solarium.demo', mode: 'demo' },
      sessions: [{ id: 'demo-1', instance: 'solarium.demo', mode: 'demo', account: sampleAccount }],
      lists: [],
      collections: [],
      prefs,
      route: { view: 'home' },
      timelineVersion: 0,
    });

    mockUseAppActions.mockReturnValue({
      updatePrefs,
      announce,
      navigate: vi.fn(),
      openInspector: vi.fn(),
      openComposer: vi.fn(),
      subscribeUserStream: vi.fn(() => () => {}),
      subscribeReplyCreated: vi.fn(() => () => {}),
      confirm: vi.fn().mockResolvedValue(true),
      switchSession: vi.fn(),
      removeSession: vi.fn(),
      setAuthModalOpen: vi.fn(),
      setMobileMenuOpen: vi.fn(),
      setMobileSearchOpen: vi.fn(),
    });

    mockUseAppOverlays.mockReturnValue({
      inspector: null,
      mobileMenuOpen: false,
    });

    mockUseAppUnread.mockReturnValue({
      unreadNotifCount: 0,
      unreadMessagesCount: 0,
    });
  }

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  it('hides the active filter bar when zero Timeline Lens filters are active', async () => {
    const client = createMockClient({
      getTimelinePage: vi.fn().mockResolvedValue({ items: [makeStatus('1')], nextMaxId: null }),
    });
    setupMocks({}, client);

    render(<TimelineView kind="home" title="Home" subtitle="solarium.demo" />);
    await waitFor(() => expect(screen.getByText('Post 1')).toBeInTheDocument());

    expect(screen.queryByRole('region', { name: /Active timeline filters/i })).not.toBeInTheDocument();
  });

  it.each([
    { kind: 'home' as const, title: 'Home' },
    { kind: 'local' as const, title: 'Local' },
    { kind: 'federated' as const, title: 'Federated' },
    { kind: 'list' as const, title: 'Designers', listId: 'list-1' },
    { kind: 'tag' as const, title: '#design', tag: 'design' },
  ])('renders removable chips and Clear filters on $kind timeline', async ({ kind, title, listId, tag }) => {
    const user = userEvent.setup();
    const client = createMockClient({
      getTimelinePage: vi.fn().mockResolvedValue({ items: [makeStatus('1')], nextMaxId: null }),
    });
    setupMocks({ hideBoosts: true, hideReplies: true, onlyMedia: true }, client);

    render(<TimelineView kind={kind} title={title} listId={listId} tag={tag} />);

    const bar = await screen.findByRole('region', { name: /Active timeline filters/i });
    expect(within(bar).getByText('Hiding boosts')).toBeInTheDocument();
    expect(within(bar).getByText('Hiding replies')).toBeInTheDocument();
    expect(within(bar).getByText('Media only')).toBeInTheDocument();

    await user.click(within(bar).getByRole('button', { name: 'Remove Hiding boosts filter' }));
    expect(updatePrefs).toHaveBeenCalledWith({ hideBoosts: false });
    expect(announce).toHaveBeenCalledWith('Removed Hiding boosts filter');

    await user.click(within(bar).getByRole('button', { name: 'Clear filters' }));
    expect(updatePrefs).toHaveBeenCalledWith({
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
    });
    expect(announce).toHaveBeenCalledWith('Cleared all timeline filters');
  });

  it.each([
    { kind: 'bookmarks' as const, title: 'Bookmarks' },
    { kind: 'favourites' as const, title: 'Favorites' },
  ])('exempts $kind from hideBoosts, hideReplies, and onlyMedia in both API query and rendering', async ({ kind, title }) => {
    const textOnlyPost = makeStatus('text-1', { content: '<p>Saved text-only note</p>' });
    const replyPost = makeStatus('reply-1', {
      in_reply_to_id: 'parent-1',
      content: '<p>Saved reply post</p>',
    });
    const boostedPost = makeStatus('boost-1', {
      reblog: makeStatus('orig-1', { content: '<p>Saved boosted post</p>' }),
    });

    const getTimelinePage = vi.fn().mockResolvedValue({
      items: [textOnlyPost, replyPost, boostedPost],
      nextMaxId: null,
    });
    const client = createMockClient({ getTimelinePage });
    setupMocks({ hideBoosts: true, hideReplies: true, onlyMedia: true }, client);

    render(<TimelineView kind={kind} title={title} />);

    await waitFor(() => {
      expect(screen.getByText('Saved text-only note')).toBeInTheDocument();
      expect(screen.getByText('Saved reply post')).toBeInTheDocument();
      expect(screen.getByText('Saved boosted post')).toBeInTheDocument();
    });

    expect(getTimelinePage).toHaveBeenCalledWith(
      kind,
      expect.objectContaining({
        exclude_reblogs: undefined,
        exclude_replies: undefined,
        only_media: undefined,
      }),
    );
    expect(screen.queryByRole('region', { name: /Active timeline filters/i })).not.toBeInTheDocument();
  });

  it('shows kind-specific empty state copy without mentioning filters or the left rail when unfiltered', async () => {
    const client = createMockClient({
      getTimelinePage: vi.fn().mockResolvedValue({ items: [], nextMaxId: null }),
    });
    setupMocks({ hideBoosts: true, onlyMedia: true }, client);

    // Bookmarks is exempt from lens filters, so even with global filters active it shows Bookmarks copy
    const { rerender } = render(<TimelineView kind="bookmarks" title="Bookmarks" />);
    await waitFor(() => {
      expect(screen.getByText('No bookmarks yet.')).toBeInTheDocument();
    });
    expect(screen.queryByText(/left rail/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/filter/i)).not.toBeInTheDocument();

    // Unfiltered Home timeline
    setupMocks({}, client);
    rerender(<TimelineView kind="home" title="Home" />);
    await waitFor(() => {
      expect(screen.getByText('Your Home timeline is quiet right now.')).toBeInTheDocument();
    });
    expect(screen.queryByText(/left rail/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/filter/i)).not.toBeInTheDocument();
  });

  it('shows a direct Clear filters button in the empty state when active lens filters hide all posts', async () => {
    const user = userEvent.setup();
    const client = createMockClient({
      getTimelinePage: vi.fn().mockResolvedValue({ items: [makeStatus('text-only')], nextMaxId: null }),
    });
    setupMocks({ onlyMedia: true }, client);

    render(<TimelineView kind="home" title="Home" />);
    await waitFor(() => {
      expect(screen.getByText('No posts match your active timeline filters.')).toBeInTheDocument();
    });
    expect(screen.queryByText(/left rail/i)).not.toBeInTheDocument();

    const emptyState = screen.getByText('No posts match your active timeline filters.').closest('.empty-state')!;
    const clearBtn = within(emptyState as HTMLElement).getByRole('button', { name: 'Clear filters' });
    await user.click(clearBtn);

    expect(updatePrefs).toHaveBeenCalledWith({
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
    });
    expect(announce).toHaveBeenCalledWith('Cleared all timeline filters');
  });

  it('disables Boosts carousel and shows helper note in LeftRail when Hide boosts is enabled', async () => {
    const user = userEvent.setup();
    setupMocks({ hideBoosts: true, groupBoosts: true });

    render(<LeftRail />);

    const lensToggle = screen.getByRole('button', { name: /Timeline Lens/i });
    await user.click(lensToggle);

    const carouselSwitch = screen.getByRole('switch', { name: /Boosts carousel/i });
    expect(carouselSwitch).toBeDisabled();
    expect(carouselSwitch).toHaveAttribute('aria-checked', 'false');
    expect(carouselSwitch).toHaveAttribute('aria-describedby', 'sw-group-boosts-note');
    expect(screen.getByText('Boosts are hidden')).toBeInTheDocument();

    await user.click(carouselSwitch);
    expect(updatePrefs).not.toHaveBeenCalled();
  });

  it('includes active Timeline Lens chips in TopicsView active filter bar and reflects them in the Filters button', async () => {
    const user = userEvent.setup();
    const client = createMockClient({
      getTopicsTimeline: vi.fn().mockResolvedValue([makeStatus('topic-1')]),
    });
    setupMocks({ hideBoosts: true, onlyMedia: true }, client);

    render(<TopicsView />);

    const filtersBtn = await screen.findByRole('button', { name: /Filters \(2\)/i });
    expect(filtersBtn).toHaveClass('btn-primary');

    const bar = screen.getByRole('region', { name: /Active topics and timeline filters/i });
    expect(within(bar).getByText('Hiding boosts')).toBeInTheDocument();
    expect(within(bar).getByText('Media only')).toBeInTheDocument();

    await user.click(within(bar).getByRole('button', { name: 'Remove Media only filter' }));
    expect(updatePrefs).toHaveBeenCalledWith({ onlyMedia: false });
    expect(announce).toHaveBeenCalledWith('Removed Media only filter');
  });
});
