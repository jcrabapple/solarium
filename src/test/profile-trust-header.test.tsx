import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Account, Collection, FeaturedTag, Relationship, Status } from '../api/types';
import { RestMastodonClient, type IMastodonClient } from '../api/client';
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

import {
  ProfileTrustHeader,
  formatFamiliarFollowersSummary,
  formatJoinDate,
  hasSufficientRoleContrast,
} from '../components/ProfileTrustHeader';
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
    acct: `${username}@typo.social`,
    display_name: username.charAt(0).toUpperCase() + username.slice(1),
    locked: false,
    bot: false,
    created_at: '2022-11-04T08:30:00Z',
    note: '<p>Bio text</p>',
    url: `https://typo.social/@${username}`,
    avatar: `https://typo.social/avatars/${id}.png`,
    avatar_static: `https://typo.social/avatars/${id}.png`,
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
    following: true,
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

function makeStatus(id: string, account: Account, text: string, tags: string[] = []): Status {
  return {
    id,
    created_at: '2026-12-01T12:00:00Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://typo.social/statuses/${id}`,
    url: `https://typo.social/@${account.username}/${id}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    content: `<p>${text}</p>`,
    reblog: null,
    account,
    media_attachments: [],
    mentions: [],
    tags: tags.map((name) => ({ name, url: `#tag-${name}` })),
    emojis: [],
    card: null,
    poll: null,
  };
}

function createMockContext(overrides: {
  client?: Partial<IMastodonClient>;
  inspector?: InspectorTarget | null;
  theme?: 'sunroom' | 'light' | 'dark' | 'sunroom-light' | 'high-contrast';
} = {}) {
  const client = {
    isAuthenticated: true,
    instance: 'https://home.example',
    getAccount: vi.fn(),
    getRelationships: vi.fn().mockResolvedValue([]),
    getCollections: vi.fn().mockResolvedValue([]),
    getInCollections: vi.fn().mockResolvedValue([]),
    getAccountStatuses: vi.fn().mockResolvedValue([]),
    getAccountLists: vi.fn().mockResolvedValue([]),
    getFamiliarFollowers: vi.fn().mockResolvedValue([]),
    getFeaturedTags: vi.fn().mockResolvedValue([]),
    getEndorsements: vi.fn().mockResolvedValue([]),
    endorseAccount: vi.fn(),
    followAccount: vi.fn(),
    muteAccount: vi.fn(),
    blockAccount: vi.fn(),
    ...overrides.client,
  } as unknown as IMastodonClient;

  const navigate = vi.fn();
  const openInspector = vi.fn();
  const announce = vi.fn();

  const ctx = {
    activeSession: { id: 'sess-1', instance: 'https://home.example', accountId: 'me', mode: 'oauth' },
    client,
    capabilities: detectCapabilities({
      domain: 'home.example',
      title: 'Home',
      version: '5.0.0',
      description: 'Test',
      api_versions: { mastodon: 12 },
    }),
    capabilitiesReady: true,
    currentAccount: makeAccount('me', 'me', { acct: 'me' }),
    prefs: { ...BASE_PREFS, theme: overrides.theme ?? 'sunroom' },
    lists: [],
    inspector: overrides.inspector ?? null,
    inspectorHistory: [],
    backInspector: vi.fn(),
    closeInspector: vi.fn(),
    openInspector,
    openComposer: vi.fn(),
    openReportModal: vi.fn(),
    setEditProfileOpen: vi.fn(),
    refreshSidebarData: vi.fn(),
    refreshLists: vi.fn(),
    refreshCollections: vi.fn(),
    ensureCustomEmojis: vi.fn().mockResolvedValue([]),
    timelineVersion: 0,
    bumpTimeline: vi.fn(),
    notifyReplyCreated: vi.fn(),
    subscribeReplyCreated: vi.fn(() => () => {}),
    navigate,
    announce,
    confirm: vi.fn().mockResolvedValue(true),
  };

  mockUseApp.mockReturnValue(ctx);
  return { ctx, client, navigate, openInspector, announce };
}

describe('ProfileTrustHeader helpers', () => {
  it('formats join dates consistently and handles invalid dates', () => {
    expect(formatJoinDate('2022-11-04T08:30:00Z')).toBe('Nov 2022');
    expect(formatJoinDate('')).toBeNull();
    expect(formatJoinDate('not-a-date')).toBeNull();
  });

  it('validates server role hex colors against WCAG AA contrast', () => {
    expect(hasSufficientRoleContrast('#4fd1a5', 'sunroom')).toBe(true);
    expect(hasSufficientRoleContrast('#332d25', 'sunroom')).toBe(false);
    expect(hasSufficientRoleContrast('#16684c', 'light')).toBe(true);
    expect(hasSufficientRoleContrast('#eeeeee', 'light')).toBe(false);
    expect(hasSufficientRoleContrast('', 'sunroom')).toBe(false);
    expect(hasSufficientRoleContrast('rgb(255,0,0)', 'sunroom')).toBe(false);
  });

  it('formats plain-language familiar follower summaries', () => {
    const a1 = makeAccount('1', 'kai', { display_name: 'Kai Takahashi' });
    const a2 = makeAccount('2', 'mira', { display_name: 'Mira Lindqvist' });
    const a3 = makeAccount('3', 'sam', { display_name: 'Samira Osei' });
    const a4 = makeAccount('4', 'devon', { display_name: 'Devon Park' });
    expect(formatFamiliarFollowersSummary([])).toBe('');
    expect(formatFamiliarFollowersSummary([a1])).toBe('Followed by Kai Takahashi');
    expect(formatFamiliarFollowersSummary([a1, a2])).toBe('Followed by Kai Takahashi and Mira Lindqvist');
    expect(formatFamiliarFollowersSummary([a1, a2, a3])).toBe(
      'Followed by Kai Takahashi, Mira Lindqvist, and Samira Osei',
    );
    expect(formatFamiliarFollowersSummary([a1, a2, a3, a4])).toBe(
      'Followed by Kai Takahashi, Mira Lindqvist, and 2 others you follow',
    );
  });
});

describe('RestMastodonClient profile discovery and endorsement methods', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('calls the expected endpoints and gracefully falls back on 404/501 for discovery methods', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('/familiar_followers')) {
        return new Response(JSON.stringify([{ id: 'acc-1', accounts: [] }]), { status: 200 });
      }
      if (url.includes('/featured_tags')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.includes('/endorsements')) {
        return new Response('Not Implemented', { status: 501 });
      }
      if (url.endsWith('/pin') || url.endsWith('/unpin')) {
        return new Response(JSON.stringify(makeRel('acc-1', { endorsed: url.endsWith('/pin') })), {
          status: 200,
        });
      }
      if (url.includes('/statuses')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url} ${init?.method ?? 'GET'}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const client = new RestMastodonClient('https://example.social', 'token-123');

    const familiar = await client.getFamiliarFollowers(['acc-1']);
    expect(familiar).toEqual([{ id: 'acc-1', accounts: [] }]);
    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/accounts/familiar_followers?id%5B%5D=acc-1');

    expect(await client.getFeaturedTags('acc-1')).toEqual([]);
    expect(await client.getEndorsements('acc-1')).toEqual([]);

    const endorsed = await client.endorseAccount('acc-1', true);
    expect(endorsed.endorsed).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.social/api/v1/accounts/acc-1/pin',
      expect.objectContaining({ method: 'POST' }),
    );

    const unendorsed = await client.endorseAccount('acc-1', false);
    expect(unendorsed.endorsed).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.social/api/v1/accounts/acc-1/unpin',
      expect.objectContaining({ method: 'POST' }),
    );

    await client.getAccountStatuses('acc-1', { exclude_replies: true, tagged: 'wcag' });
    const statusesCall = fetchMock.mock.calls.find((c) => String(c[0]).includes('/statuses'));
    expect(String(statusesCall?.[0])).toContain('tagged=wcag');
  });
});

describe('ProfileView and ContextualInspector trust header & discovery bar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders moved banner, badges with contrast fallback, join date, suspended notice, and non-blocking familiar followers in ProfileView', async () => {
    const movedTarget = makeAccount('elena-new', 'elena', { acct: 'elena@typefoundry.social' });
    const elena = makeAccount('elena', 'elena', {
      display_name: 'Elena Rostova',
      locked: true,
      bot: true,
      group: true,
      suspended: true,
      created_at: '2022-11-04T08:30:00Z',
      moved: movedTarget,
      roles: [
        { id: 'r1', name: 'Moderator', color: '#4fd1a5' },
        { id: 'r2', name: 'LowContrast', color: '#2b251f' },
      ],
    });
    const mutuals = [
      makeAccount('kai', 'kai', { display_name: 'Kai Takahashi' }),
      makeAccount('mira', 'mira', { display_name: 'Mira Lindqvist' }),
      makeAccount('sam', 'sam', { display_name: 'Samira Osei' }),
      makeAccount('devon', 'devon', { display_name: 'Devon Park' }),
    ];

    let resolveFamiliar!: (v: Array<{ id: string; accounts: Account[] }>) => void;
    const familiarPromise = new Promise<Array<{ id: string; accounts: Account[] }>>((resolve) => {
      resolveFamiliar = resolve;
    });

    const { navigate } = createMockContext({
      client: {
        getAccount: vi.fn().mockResolvedValue(elena),
        getRelationships: vi.fn().mockResolvedValue([makeRel('elena')]),
        getFamiliarFollowers: vi.fn().mockReturnValue(familiarPromise),
        getFeaturedTags: vi.fn().mockRejectedValue(new Error('501 Not Implemented')),
      },
    });

    const user = userEvent.setup();
    render(<ProfileView accountId="elena" />);

    // Core header renders immediately without waiting for familiar_followers
    expect(await screen.findByRole('heading', { level: 2, name: 'Elena Rostova' })).toBeInTheDocument();
    expect(screen.getByText(/Account moved to/i)).toBeInTheDocument();
    expect(screen.getByText('@elena@typefoundry.social')).toBeInTheDocument();
    expect(screen.getByText('This account has been suspended.')).toBeInTheDocument();
    expect(screen.getByText('Private')).toBeInTheDocument();
    expect(screen.getByText('Automated')).toBeInTheDocument();
    expect(screen.getByText('Group')).toBeInTheDocument();
    expect(screen.getByText('Joined Nov 2022')).toBeInTheDocument();

    const modBadge = screen.getByText('Moderator');
    expect(modBadge).toHaveStyle({ color: 'rgb(79, 209, 165)' });
    const lowContrastBadge = screen.getByText('LowContrast');
    expect(lowContrastBadge.getAttribute('style')).toBeNull();

    // Clicking Go to new profile navigates directly to the destination profile
    await user.click(screen.getByRole('button', { name: /Go to new profile/i }));
    expect(navigate).toHaveBeenCalledWith({ view: 'profile', accountId: 'elena-new' });

    // Resolving familiar_followers populates up to 3 overlapping avatars + summary
    resolveFamiliar([{ id: 'elena', accounts: mutuals }]);
    const summaryText = 'Followed by Kai Takahashi, Mira Lindqvist, and 2 others you follow';
    const familiarText = await screen.findByText(summaryText);
    const familiarRow = familiarText.closest('.profile-familiar-followers') as HTMLElement;
    expect(familiarRow).toBeInTheDocument();
    expect(familiarRow).not.toHaveAttribute('aria-label');
    expect(familiarRow.querySelectorAll('img.profile-familiar-avatar')).toHaveLength(3);
  });

  it('filters timeline by featured hashtag pills and restores all posts on reset', async () => {
    const elena = makeAccount('elena', 'elena', { display_name: 'Elena Rostova' });
    const postAll = makeStatus('st-1', elena, 'General update');
    const postType = makeStatus('st-2', elena, 'Optical margins and typography notes', ['typography']);
    const featuredTags: FeaturedTag[] = [
      { id: 't1', name: 'typography', url: '#tag-typography', statuses_count: '42', last_status_at: null },
      { id: 't2', name: 'wcag', url: '#tag-wcag', statuses_count: '19', last_status_at: null },
    ];

    const getAccountStatuses = vi.fn().mockImplementation(async (_id: string, opts?: { pinned?: boolean; tagged?: string }) => {
      if (opts?.pinned) return [];
      if (opts?.tagged === 'typography') return [postType];
      return [postAll, postType];
    });

    createMockContext({
      client: {
        getAccount: vi.fn().mockResolvedValue(elena),
        getRelationships: vi.fn().mockResolvedValue([makeRel('elena')]),
        getAccountStatuses,
        getFeaturedTags: vi.fn().mockResolvedValue(featuredTags),
      },
    });

    const user = userEvent.setup();
    render(<ProfileView accountId="elena" />);

    expect(await screen.findByText('General update')).toBeInTheDocument();
    const tagGroup = await screen.findByRole('group', { name: 'Featured hashtags' });
    const typoPill = within(tagGroup).getByRole('button', { name: /#typography/i });
    const allPill = within(tagGroup).getByRole('button', { name: 'All posts' });
    expect(allPill).toHaveAttribute('aria-pressed', 'true');

    await user.click(typoPill);
    expect(typoPill).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => {
      expect(getAccountStatuses).toHaveBeenCalledWith(
        'elena',
        expect.objectContaining({ exclude_replies: true, tagged: 'typography' }),
      );
    });
    expect(screen.queryByText('General update')).not.toBeInTheDocument();
    expect(screen.getByText('Optical margins and typography notes')).toBeInTheDocument();

    await user.click(allPill);
    expect(allPill).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText('General update')).toBeInTheDocument();
  });

  it('displays endorsed accounts alongside collections in Featured tab and supports Endorse toggle in toolbar', async () => {
    const elena = makeAccount('elena', 'elena', { display_name: 'Elena Rostova' });
    const kai = makeAccount('kai', 'kai', { display_name: 'Kai Takahashi', acct: 'kai@fedi.builders' });
    const col: Collection = {
      id: 'col-1',
      name: 'Type Designers',
      description: 'Foundries',
      account_id: 'elena',
      discoverable: true,
      item_count: 3,
      created_at: '2026-01-01T00:00:00Z',
    };

    const endorseAccount = vi
      .fn()
      .mockResolvedValueOnce(makeRel('elena', { endorsed: true }))
      .mockResolvedValueOnce(makeRel('elena', { endorsed: false }));

    const { navigate, announce } = createMockContext({
      client: {
        getAccount: vi.fn().mockResolvedValue(elena),
        getRelationships: vi.fn().mockResolvedValue([makeRel('elena', { following: true, endorsed: false })]),
        getCollections: vi.fn().mockResolvedValue([col]),
        getInCollections: vi.fn().mockResolvedValue([]),
        getEndorsements: vi.fn().mockResolvedValue([kai]),
        endorseAccount,
      },
    });

    const user = userEvent.setup();
    render(<ProfileView accountId="elena" />);

    const endorseBtn = await screen.findByRole('button', { name: /Endorse @elena/i });
    expect(endorseBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(endorseBtn);
    expect(endorseAccount).toHaveBeenCalledWith('elena', true);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Remove endorsement for @elena/i })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });
    expect(announce).toHaveBeenCalledWith('Endorsed @elena@typo.social on your profile');

    await user.click(screen.getByRole('button', { name: /Remove endorsement for @elena/i }));
    expect(endorseAccount).toHaveBeenCalledWith('elena', false);

    // Open Featured tab -> lists both endorsed accounts and collections
    await user.click(screen.getByRole('tab', { name: 'Featured' }));
    expect(await screen.findByText('Endorsed accounts')).toBeInTheDocument();
    expect(screen.getByText('Kai Takahashi')).toBeInTheDocument();
    expect(screen.getByText('Type Designers')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Featured (2)' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /View profile for @kai@fedi.builders/i }));
    expect(navigate).toHaveBeenCalledWith({ view: 'profile', accountId: 'kai' });
  });

  it('renders trust header cues and migration navigation in ContextualInspector compact mode', async () => {
    const movedTarget = makeAccount('elena-new', 'elena', { acct: 'elena@typefoundry.social' });
    const elena = makeAccount('elena', 'elena', {
      display_name: 'Elena Rostova',
      locked: true,
      bot: true,
      group: true,
      created_at: '2022-11-04T08:30:00Z',
      moved: movedTarget,
      roles: [{ id: 'r1', name: 'Moderator', color: '' }],
    });
    const kai = makeAccount('kai', 'kai', { display_name: 'Kai Takahashi' });

    const { openInspector } = createMockContext({
      inspector: { kind: 'profile', accountId: 'elena' },
      client: {
        getAccount: vi.fn().mockResolvedValue(elena),
        getRelationships: vi.fn().mockResolvedValue([makeRel('elena')]),
        getAccountStatuses: vi.fn().mockResolvedValue([]),
        getFamiliarFollowers: vi.fn().mockResolvedValue([{ id: 'elena', accounts: [kai] }]),
      },
    });

    const user = userEvent.setup();
    render(<ContextualInspector />);

    expect(await screen.findByText('Elena Rostova')).toBeInTheDocument();
    expect(screen.getByText('@elena@typefoundry.social')).toBeInTheDocument();
    expect(screen.getByText('Private')).toBeInTheDocument();
    expect(screen.getByText('Automated')).toBeInTheDocument();
    expect(screen.getByText('Group')).toBeInTheDocument();
    expect(screen.getByText('Moderator')).toBeInTheDocument();
    expect(screen.getByText('Joined Nov 2022')).toBeInTheDocument();
    expect(await screen.findByText('Followed by Kai Takahashi')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Go to new profile/i }));
    expect(openInspector).toHaveBeenCalledWith({ kind: 'profile', accountId: 'elena-new' });
  });

  it('resolves system theme when checking role contrast and omits missing.png banners', () => {
    document.documentElement.dataset.theme = 'sunroom-light';
    expect(hasSufficientRoleContrast('#2ee59d', 'system')).toBe(false);
    document.documentElement.dataset.theme = 'sunroom';
    expect(hasSufficientRoleContrast('#2ee59d', 'system')).toBe(true);
    delete document.documentElement.dataset.theme;

    const acc = makeAccount('elena', 'elena', {
      header: 'https://home.example/headers/original/missing.png',
      header_static: 'https://home.example/headers/original/missing.png',
    });
    createMockContext();
    const { container } = render(
      <ProfileTrustHeader
        account={acc}
        rel={makeRel('elena')}
        isMe={false}
        isAuthenticated={true}
        relationshipBusy={false}
        onToggleFollow={vi.fn()}
        onToggleMute={vi.fn()}
        onToggleBlock={vi.fn()}
        onRelChange={vi.fn()}
        onOpenAccount={vi.fn()}
      />,
    );
    expect(container.querySelector('img.profile-banner')).not.toBeInTheDocument();
  });
});
