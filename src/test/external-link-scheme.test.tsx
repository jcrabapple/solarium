import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { detectCapabilities } from '../api/capabilities';
import type { IMastodonClient } from '../api/client';
import type { Account, AccountField, Status, TrendLink } from '../api/types';
import type { InspectorTarget } from '../state/AppContext';
import { FediScrobbleClient } from '../utils/fediscrobble';
import { safeExternalUrl } from '../utils/html';
import { parseRemoteStatusRef } from '../utils/thread';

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
import { ListeningPill } from '../components/ListeningPill';
import { RightRail } from '../components/RightRail';
import { StatusCard } from '../components/StatusCard';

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

function makeAccount(id = '1', username = 'alice'): Account {
  return {
    id,
    username,
    acct: `${username}@remote.example.invalid`,
    display_name: 'Alice',
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '',
    url: `https://remote.example.invalid/@${username}`,
    avatar: 'https://remote.example.invalid/avatar.png',
    avatar_static: 'https://remote.example.invalid/avatar.png',
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 10,
    statuses_count: 5,
    emojis: [],
    fields: [],
  };
}

function makeStatus(overrides: Partial<Status> = {}): Status {
  const account = overrides.account ?? makeAccount();
  return {
    id: 'st-1',
    created_at: '2026-12-27T12:00:00Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://remote.example.invalid/@alice/12345',
    url: 'https://remote.example.invalid/@alice/12345',
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    content: '<p>Hello fediverse</p>',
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

function setupMockApp(
  clientOverrides: Partial<IMastodonClient> = {},
  inspector: InspectorTarget | null = null,
) {
  const client: Partial<IMastodonClient> = {
    instance: 'home.example.invalid',
    isAuthenticated: true,
    getTrendingStatuses: vi.fn().mockResolvedValue([]),
    getTrendingTags: vi.fn().mockResolvedValue([]),
    getTrendingLinks: vi.fn().mockResolvedValue([]),
    getStatus: vi.fn().mockResolvedValue(makeStatus()),
    getStatusContext: vi.fn().mockResolvedValue({ ancestors: [], descendants: [] }),
    search: vi.fn().mockResolvedValue({ accounts: [], statuses: [], hashtags: [] }),
    ...clientOverrides,
  };

  const instanceInfo = {
    domain: 'home.example.invalid',
    title: 'Home Instance',
    version: '5.0.0',
    description: 'Test instance',
  };
  const capabilities = detectCapabilities(instanceInfo);
  const appValue = {
    client: client as IMastodonClient,
    activeSession: { id: 'sess-1', instance: 'home.example.invalid', accessToken: 'tok' },
    currentAccount: makeAccount('me', 'me'),
    instanceInfo,
    capabilities,
    prefs: BASE_PREFS,
    route: { view: 'home' as const },
    inspector,
    inspectorHistory: inspector ? [inspector] : [],
    customEmojis: [],
    filters: [],
    mentionDirectory: [],
    maxChars: 500,
    navigate: vi.fn(),
    openInspector: vi.fn(),
    inspectorBack: vi.fn(),
    closeInspector: vi.fn(),
    openComposer: vi.fn(),
    openLightbox: vi.fn(),
    registerMentionAccounts: vi.fn(),
    subscribeReplyCreated: vi.fn(() => () => {}),
    notifyReplyCreated: vi.fn(),
    setPrefs: vi.fn(),
    announce: vi.fn(),
    showToast: vi.fn(),
    confirm: vi.fn().mockResolvedValue(true),
  };

  mockUseApp.mockReturnValue(appValue);
  mockUseAppCore.mockReturnValue(appValue);
  mockUseAppActions.mockReturnValue(appValue);
  mockUseAppOverlays.mockReturnValue(appValue);
  return appValue;
}

describe('safeExternalUrl', () => {
  it('allows valid http and https URLs including queries, fragments, uppercase schemes, and IDNs', () => {
    expect(safeExternalUrl('https://example.com/path?a=1&b=2#section')).toBe(
      'https://example.com/path?a=1&b=2#section',
    );
    expect(safeExternalUrl('http://example.com')).toBe('http://example.com');
    expect(safeExternalUrl('HTTPS://EXAMPLE.COM/Post')).toBe('HTTPS://EXAMPLE.COM/Post');
    expect(safeExternalUrl('https://münchen.de/über?q=1#top')).toBe(
      'https://münchen.de/über?q=1#top',
    );
    expect(safeExternalUrl('  https://example.com/trimmed  ')).toBe('https://example.com/trimmed');
  });

  it('rejects non-HTTP schemes, scheme-relative URLs, control characters, and malformed input', () => {
    const rejected = [
      null,
      undefined,
      '',
      '   ',
      '//example.com/path',
      'data:text/html,<script>alert(1)</script>',
      'blob:https://example.com/uuid',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'custom-scheme:status-marker',
      'mailto:alice@example.com',
      'ht\ttp://example.com',
      'https://',
      'not a url',
    ];
    for (const input of rejected) {
      expect(safeExternalUrl(input)).toBeNull();
    }
  });
});

describe('parseRemoteStatusRef', () => {
  it('falls back to valid HTTPS uri when status.url uses a non-HTTP scheme', () => {
    const ref = parseRemoteStatusRef(
      {
        url: 'custom-scheme:status-marker',
        uri: 'https://remote.example.invalid/@alice/12345',
      },
      'home.example.invalid',
    );
    expect(ref).toEqual({
      host: 'remote.example.invalid',
      remoteId: '12345',
      originalUrl: 'https://remote.example.invalid/@alice/12345',
    });
  });

  it('never leaks non-HTTP status.url for ActivityPub /users/.../statuses/ or /notice/ URIs', () => {
    const apRef = parseRemoteStatusRef(
      {
        url: 'javascript:alert(1)',
        uri: 'https://remote.example.invalid/users/alice/statuses/98765',
      },
      'home.example.invalid',
    );
    expect(apRef?.originalUrl).toBe('https://remote.example.invalid/users/alice/statuses/98765');

    const noticeRef = parseRemoteStatusRef(
      {
        url: 'file:///tmp/bad',
        uri: 'https://pleroma.example.invalid/notice/abc123',
      },
      'home.example.invalid',
    );
    expect(noticeRef?.originalUrl).toBe('https://pleroma.example.invalid/notice/abc123');
  });

  it('returns null when neither url nor uri uses http or https', () => {
    expect(
      parseRemoteStatusRef(
        {
          url: 'custom-scheme:status-marker',
          uri: 'data:text/plain,nope',
        },
        'home.example.invalid',
      ),
    ).toBeNull();
  });
});

describe('External link scheme allowlist in components', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('StatusCard blocks custom-scheme status and preview card links and renders safe fallbacks', async () => {
    setupMockApp();
    const user = userEvent.setup();

    const unsafeStatus = makeStatus({
      url: 'custom-scheme:status-marker',
      card: {
        url: 'custom-scheme:card-marker',
        title: 'Untrusted Card',
        description: 'Card description',
        type: 'link',
        provider_name: 'Untrusted Provider',
        image: null,
      },
    });

    const { container } = render(<StatusCard status={unsafeStatus} />);

    // Timestamp falls back to plain <time> (no <a> wrapping it)
    expect(container.querySelector('a.status-time-link')).toBeNull();
    expect(container.querySelector('time')).not.toBeNull();

    // Preview card renders as non-link container with content preserved
    expect(container.querySelector('a.preview-card')).toBeNull();
    expect(container.querySelector('div.preview-card')).not.toBeNull();
    expect(screen.getByText('Untrusted Card')).toBeInTheDocument();

    // Open menu: "Open original" anchor is omitted
    await user.click(screen.getByRole('button', { name: 'More post actions' }));
    expect(screen.queryByRole('menuitem', { name: /Open original/i })).toBeNull();

    // Zero custom-scheme hrefs anywhere
    expect(container.querySelectorAll('a[href^="custom-scheme:"]')).toHaveLength(0);
    expect(container.innerHTML).not.toContain('href="custom-scheme:status-marker"');
    expect(container.innerHTML).not.toContain('href="custom-scheme:card-marker"');
  });

  it('StatusCard renders valid https status and preview card links with rel="noopener noreferrer"', async () => {
    setupMockApp();
    const user = userEvent.setup();

    const safeStatus = makeStatus({
      url: 'https://remote.example.invalid/@alice/12345',
      card: {
        url: 'https://news.example.invalid/article?id=1#top',
        title: 'Safe Card',
        description: 'Safe description',
        type: 'link',
        provider_name: 'News',
        image: null,
      },
    });

    const { container } = render(<StatusCard status={safeStatus} />);

    const timeLink = container.querySelector('a.status-time-link');
    expect(timeLink).toHaveAttribute('href', 'https://remote.example.invalid/@alice/12345');
    expect(timeLink).toHaveAttribute('target', '_blank');
    expect(timeLink).toHaveAttribute('rel', 'noopener noreferrer');

    const cardLink = container.querySelector('a.preview-card');
    expect(cardLink).toHaveAttribute('href', 'https://news.example.invalid/article?id=1#top');
    expect(cardLink).toHaveAttribute('target', '_blank');
    expect(cardLink).toHaveAttribute('rel', 'noopener noreferrer');

    await user.click(screen.getByRole('button', { name: 'More post actions' }));
    const openOriginal = screen.getByRole('menuitem', { name: /Open original/i });
    expect(openOriginal).toHaveAttribute('href', 'https://remote.example.invalid/@alice/12345');
    expect(openOriginal).toHaveAttribute('target', '_blank');
    expect(openOriginal).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('ContextualInspector blocks custom-scheme URLs in unrolled preview cards and remote error banners', async () => {
    const author = makeAccount('1', 'alice');
    const rootPost = makeStatus({
      id: 'root-1',
      account: author,
      url: 'custom-scheme:status-marker',
      uri: 'https://remote.example.invalid/@alice/12345',
      content: '<p>Thread post 1</p>',
      card: {
        url: 'custom-scheme:card-marker',
        title: 'Unsafe Unrolled Card',
        description: 'Desc',
        type: 'link',
        provider_name: 'Provider',
        image: null,
      },
    });
    const secondPost = makeStatus({
      id: 'reply-2',
      account: author,
      in_reply_to_id: 'root-1',
      content: '<p>Thread post 2</p>',
      card: {
        url: 'https://valid.example.invalid/story',
        title: 'Safe Unrolled Card',
        description: 'Desc',
        type: 'link',
        provider_name: 'Valid News',
        image: null,
      },
    });

    setupMockApp(
      {
        getStatus: vi.fn().mockResolvedValue(rootPost),
        getStatusContext: vi.fn().mockResolvedValue({
          ancestors: [],
          descendants: [secondPost],
        }),
      },
      { kind: 'thread', statusId: 'root-1' },
    );

    const user = userEvent.setup();
    const { container } = render(<ContextualInspector />);

    await waitFor(() => {
      expect(screen.getByText('Thread post 1')).toBeInTheDocument();
    });

    // Switch to Unroll view to render post.card in ContextualInspector
    await user.click(screen.getByRole('button', { name: /Unroll/i }));

    await waitFor(() => {
      expect(screen.getByText('Unsafe Unrolled Card')).toBeInTheDocument();
      expect(screen.getByText('Safe Unrolled Card')).toBeInTheDocument();
    });

    expect(container.querySelectorAll('a[href^="custom-scheme:"]')).toHaveLength(0);
    const safeCardLink = screen.getByText('Safe Unrolled Card').closest('a');
    expect(safeCardLink).toHaveAttribute('href', 'https://valid.example.invalid/story');
    expect(safeCardLink).toHaveAttribute('target', '_blank');
    expect(safeCardLink).toHaveAttribute('rel', 'noopener noreferrer');

    const unsafeCardEl = screen.getByText('Unsafe Unrolled Card').closest('.preview-card');
    expect(unsafeCardEl?.tagName).toBe('DIV');
  });

  it('ExploreView blocks custom-scheme trending links while keeping valid https links clickable', async () => {
    const trendingLinks: TrendLink[] = [
      {
        url: 'custom-scheme:trending-marker',
        title: 'Unsafe Trending Story',
        description: 'Should not be a link',
        type: 'link',
        provider_name: 'Bad Source',
        image: null,
      },
      {
        url: 'https://news.example.invalid/good-story',
        title: 'Safe Trending Story',
        description: 'Should be a link',
        type: 'link',
        provider_name: 'Good Source',
        image: null,
      },
    ];

    setupMockApp({
      getTrendingLinks: vi.fn().mockResolvedValue(trendingLinks),
    });

    const user = userEvent.setup();
    const { container } = render(<ExploreView />);

    await user.click(screen.getByRole('tab', { name: 'News' }));

    await waitFor(() => {
      expect(screen.getByText('Unsafe Trending Story')).toBeInTheDocument();
      expect(screen.getByText('Safe Trending Story')).toBeInTheDocument();
    });

    expect(container.querySelectorAll('a[href^="custom-scheme:"]')).toHaveLength(0);
    expect(screen.getByText('Unsafe Trending Story').closest('a')).toBeNull();

    const safeLink = screen.getByText('Safe Trending Story').closest('a');
    expect(safeLink).toHaveAttribute('href', 'https://news.example.invalid/good-story');
    expect(safeLink).toHaveAttribute('target', '_blank');
    expect(safeLink).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('RightRail blocks custom-scheme trending links while keeping valid https links clickable', async () => {
    const trendingLinks: TrendLink[] = [
      {
        url: 'custom-scheme:rail-marker',
        title: 'Unsafe Rail Story',
        description: '',
        type: 'link',
        provider_name: 'Bad Rail',
        image: null,
      },
      {
        url: 'https://rail.example.invalid/story',
        title: 'Safe Rail Story',
        description: '',
        type: 'link',
        provider_name: 'Good Rail',
        image: null,
      },
    ];

    setupMockApp({
      getTrendingLinks: vi.fn().mockResolvedValue(trendingLinks),
    });

    const { container } = render(<RightRail />);

    await waitFor(() => {
      expect(screen.getByText('Unsafe Rail Story')).toBeInTheDocument();
      expect(screen.getByText('Safe Rail Story')).toBeInTheDocument();
    });

    expect(container.querySelectorAll('a[href^="custom-scheme:"]')).toHaveLength(0);
    expect(screen.getByText('Unsafe Rail Story').closest('a')).toBeNull();

    const safeLink = screen.getByText('Safe Rail Story').closest('a');
    expect(safeLink).toHaveAttribute('href', 'https://rail.example.invalid/story');
    expect(safeLink).toHaveAttribute('target', '_blank');
    expect(safeLink).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('ListeningPill rejects custom-scheme track URLs and cover URLs via safeExternalUrl', async () => {
    const fields: AccountField[] = [
      {
        name: 'Listening',
        value: '<a href="https://fediscrobble.app/users/alice" rel="me">fediscrobble.app/users/alice</a>',
        verified_at: '2026-12-08T12:00:00Z',
      },
    ];

    const mockFetch = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            playing: true,
            track: 'Safe Track',
            artist: 'Safe Artist',
            album: null,
            cover_url: 'javascript:alert(1)',
            url: 'custom-scheme:track-marker',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    const client = new FediScrobbleClient({ fetchImpl: mockFetch });

    const { container } = render(
      <ListeningPill fields={fields} variant="profile" showArtwork client={client} />,
    );

    const link = await screen.findByRole('link', { name: /Listening now to Safe Artist — Safe Track/i });
    expect(link).toHaveAttribute('href', 'https://fediscrobble.app/users/alice');
    expect(container.querySelectorAll('a[href^="custom-scheme:"]')).toHaveLength(0);
    expect(container.querySelector('img.listening-pill-cover')).toBeNull();
  });
});
