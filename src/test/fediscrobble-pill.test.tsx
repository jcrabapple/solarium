import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import {
  ListeningPill,
  resetFollowingRelationshipStateForTests,
  setFollowingBatchDelayMsForTests,
} from '../components/ListeningPill';
import { ErrorBoundary } from '../components/ErrorBoundary';
import {
  DEFAULT_FEDISCROBBLE_PREFERENCES,
  FediScrobbleClient,
  discoverFediScrobbleProfile,
  isPublicHttpsUrl,
  shouldShowPostListeningPill,
} from '../utils/fediscrobble';
import { AppProvider, useApp } from '../state/AppContext';
import type { AccountField, Relationship } from '../api/types';
import type { IMastodonClient } from '../api/client';

const linkedFields: AccountField[] = [
  {
    name: 'Listening',
    value: '<a href="https://fediscrobble.app/users/jason" rel="me">fediscrobble.app/users/jason</a>',
    verified_at: '2026-12-08T12:00:00Z',
  },
];

const mockMatchedTrackResponse = () =>
  new Response(
    JSON.stringify({
      matched: true,
      live: false,
      track: 'Digital Bath',
      artist: 'Deftones',
      album: 'White Pony',
      cover_url: 'https://images.example.com/pony.jpg',
      listened_at: '2026-12-08T17:14:30Z',
      delta_seconds: 30,
      url: 'https://fediscrobble.app/users/jason',
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );

describe('Solarium FediScrobble ListeningPill integration', () => {
  it('renders a post-time listening pill when a scrobble matches the post timestamp', async () => {
    const mockFetch = vi.fn<typeof fetch>(() => Promise.resolve(mockMatchedTrackResponse()));
    const client = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    render(
      <ListeningPill
        fields={linkedFields}
        timestamp="2026-12-08T17:15:00Z"
        variant="post"
        client={client}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Listening to Deftones — Digital Bath/i })).toBeInTheDocument();
    });
    expect(screen.getByText(/Listening to:/i)).toBeInTheDocument();
    expect(document.querySelector('img.listening-pill-cover')).not.toBeNull();
  });

  it('renders a live profile Now Playing pill when timestamp is omitted', async () => {
    const mockFetch = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            playing: true,
            track: 'Roygbiv',
            artist: 'Boards of Canada',
            album: 'Music Has the Right to Children',
            cover_url: null,
            url: 'https://fediscrobble.app/users/jason',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    const client = new FediScrobbleClient({ fetchImpl: mockFetch });

    render(<ListeningPill fields={linkedFields} variant="profile" client={client} />);

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Listening now to Boards of Canada — Roygbiv/i })).toBeInTheDocument();
    });
    expect(screen.getByText(/Listening now/i)).toBeInTheDocument();
  });

  it('hides pill on replies and quote posts when originalPostsOnly is enabled', () => {
    const mockFetch = vi.fn<typeof fetch>(() => Promise.resolve(mockMatchedTrackResponse()));
    const client = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    const { container: replyContainer } = render(
      <ListeningPill
        fields={linkedFields}
        timestamp="2026-12-08T17:15:00Z"
        variant="post"
        originalPostsOnly
        status={{ visibility: 'public', in_reply_to_id: '999', quote: null }}
        client={client}
      />,
    );
    expect(replyContainer.firstChild).toBeNull();

    const { container: quoteContainer } = render(
      <ListeningPill
        fields={linkedFields}
        timestamp="2026-12-08T17:15:00Z"
        variant="post"
        originalPostsOnly
        status={{ visibility: 'public', in_reply_to_id: null, quote: { state: 'accepted' } }}
        client={client}
      />,
    );
    expect(quoteContainer.firstChild).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('always skips direct messages and respects showArtwork, requireVerified, and followingOnly', async () => {
    const mockFetch = vi.fn<typeof fetch>(() => Promise.resolve(mockMatchedTrackResponse()));
    const client = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    // Direct messages never trigger requests
    const { container: dmContainer } = render(
      <ListeningPill
        fields={linkedFields}
        timestamp="2026-12-08T17:15:00Z"
        variant="post"
        status={{ visibility: 'direct', in_reply_to_id: null, quote: null }}
        client={client}
      />,
    );
    expect(dmContainer.firstChild).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();

    // requireVerified skips bio-only links
    const { container: unverifiedContainer } = render(
      <ListeningPill
        fields={[]}
        note='<p>FediScrobble: <a href="https://music.example.org/@alice">music.example.org/@alice</a></p>'
        timestamp="2026-12-08T17:15:00Z"
        variant="post"
        requireVerified
        client={client}
      />,
    );
    expect(unverifiedContainer.firstChild).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();

    // followingOnly blocks non-followed accounts
    const { container: unfollowedContainer } = render(
      <ListeningPill
        fields={linkedFields}
        timestamp="2026-12-08T17:15:00Z"
        variant="post"
        followingOnly
        isKnownFollowing={false}
        client={client}
      />,
    );
    expect(unfollowedContainer.firstChild).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();

    // showArtwork={false} renders pill without remote cover <img>
    render(
      <ListeningPill
        fields={linkedFields}
        timestamp="2026-12-08T17:15:00Z"
        variant="post"
        showArtwork={false}
        followingOnly
        isKnownFollowing
        status={{ visibility: 'public', in_reply_to_id: null, quote: null }}
        client={client}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Listening to Deftones — Digital Bath/i })).toBeInTheDocument();
    });
    expect(document.querySelector('img.listening-pill-cover')).toBeNull();
  });

  it('discovers custom self-hosted FediScrobble domains labeled in account bio', async () => {
    const mockFetch = vi.fn<typeof fetch>(() => Promise.resolve(mockMatchedTrackResponse()));
    const client = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    render(
      <ListeningPill
        fields={[]}
        note='<p>FediScrobble: <a href="https://music.example.org/@alice">music.example.org/@alice</a></p>'
        timestamp="2026-12-08T17:15:00Z"
        variant="post"
        client={client}
      />,
    );

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
    const firstCallUrl = String(mockFetch.mock.calls[0]?.[0] ?? '');
    expect(firstCallUrl).toContain('https://music.example.org/api/v1/actors/alice/at');
  });

  it('sanitizes non-http(s) javascript: track URLs and blocks bio label bleed onto Mastodon links', async () => {
    const xssFetch = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            matched: true,
            live: false,
            track: 'Safe Track',
            artist: 'Safe Artist',
            url: 'javascript:alert(1)',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    const client = new FediScrobbleClient({ fetchImpl: xssFetch, batchDelayMs: 1 });

    // Bio label bleed must NOT trigger fetch against dmv.community
    const { container: bleedContainer } = render(
      <ListeningPill
        fields={[]}
        note='<p>Creator of FediScrobble. Follow me: <a href="https://dmv.community/@jcrabapple">@jcrabapple</a></p>'
        timestamp="2026-12-08T17:15:00Z"
        variant="post"
        client={client}
      />,
    );
    expect(bleedContainer.firstChild).toBeNull();
    expect(xssFetch).not.toHaveBeenCalled();

    render(
      <ListeningPill
        fields={linkedFields}
        timestamp="2026-12-08T17:15:00Z"
        variant="post"
        client={client}
      />,
    );
    await waitFor(() => {
      const link = screen.getByRole('link', { name: /Listening to Safe Artist — Safe Track/i });
      expect(link.getAttribute('href')).toBe('https://fediscrobble.app/users/jason');
    });
  });

  it('renders nothing when account has no FediScrobble metadata field', () => {
    const mockFetch = vi.fn<typeof fetch>();
    const client = new FediScrobbleClient({ fetchImpl: mockFetch });

    const { container } = render(
      <ListeningPill
        fields={[{ name: 'Website', value: '<a href="https://example.com">example.com</a>', verified_at: null }]}
        timestamp="2026-12-08T17:15:00Z"
        client={client}
      />,
    );

    expect(container.firstChild).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('rejects plaintext HTTP, loopback, private IP, IPv6 local, and .local/.internal URLs with zero fetch calls', async () => {
    const mockFetch = vi.fn<typeof fetch>(() => Promise.resolve(mockMatchedTrackResponse()));
    const client = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    const disallowedUrls = [
      'http://127.0.0.1:18080/users/marker-probe',
      'http://localhost/users/a',
      'https://localhost/users/a',
      'https://192.168.1.1/users/a',
      'https://10.0.0.5/users/a',
      'https://172.16.0.1/users/a',
      'https://169.254.169.254/users/a',
      'https://[::1]/users/a',
      'https://[::ffff:127.0.0.1]/users/a',
      'https://[::ffff:192.168.1.1]/users/a',
      'https://[fd00::1]/users/a',
      'https://[fe80::1]/users/a',
      'https://2130706433/users/a',
      'https://0177.0.0.1/users/a',
      'HTTP://fediscrobble.app/users/a',
      'http://fediscrobble.app/users/a',
      'https://music.local/users/a',
      'https://scrobble.internal/users/a',
    ];

    for (const badUrl of disallowedUrls) {
      expect(isPublicHttpsUrl(badUrl)).toBe(false);

      const fromField = discoverFediScrobbleProfile([
        { name: 'Music', value: `<a href="${badUrl}">${badUrl}</a>`, verified_at: '2026-12-08T12:00:00Z' },
      ]);
      expect(fromField).toBeNull();

      const fromBio = discoverFediScrobbleProfile([], {
        note: `<p>FediScrobble: <a href="${badUrl}">${badUrl}</a></p>`,
      });
      expect(fromBio).toBeNull();

      const parsed = new URL(badUrl);
      const nowPlaying = await client.getNowPlaying({ origin: parsed.origin, handle: 'a' });
      expect(nowPlaying).toBeNull();

      const atResult = await client.getListeningAt({ origin: parsed.origin, handle: 'a' }, '2026-12-08T17:15:00Z');
      expect(atResult).toBeNull();

      const batchResult = await client.getListeningBatch(
        { origin: parsed.origin, handle: 'a' },
        ['2026-12-08T17:15:00Z', '2026-12-08T17:20:00Z'],
      );
      expect(batchResult.get('2026-12-08T17:15:00Z')).toBeNull();
      expect(batchResult.get('2026-12-08T17:20:00Z')).toBeNull();
    }

    // Legitimate public HTTPS origins remain allowed
    expect(isPublicHttpsUrl('https://fediscrobble.app/users/jason')).toBe(true);
    expect(isPublicHttpsUrl('https://scrobble.example.org/users/alice')).toBe(true);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('enforces privacy-safe opt-in defaults in DEFAULT_FEDISCROBBLE_PREFERENCES and AppContext', () => {
    const mockFetch = vi.fn<typeof fetch>(() => Promise.resolve(mockMatchedTrackResponse()));

    expect(DEFAULT_FEDISCROBBLE_PREFERENCES.enabled).toBe(false);
    expect(DEFAULT_FEDISCROBBLE_PREFERENCES.requireVerified).toBe(true);
    expect(DEFAULT_FEDISCROBBLE_PREFERENCES.followingOnly).toBe(true);

    const eligible = shouldShowPostListeningPill(
      { visibility: 'public', in_reply_to_id: null, quote: null },
      DEFAULT_FEDISCROBBLE_PREFERENCES,
    );
    expect(eligible).toBe(false);

    const loopback = eligible
      ? discoverFediScrobbleProfile(
          [{ name: 'Music', value: 'http://127.0.0.1:18080/users/marker-probe' }],
          { requireVerified: DEFAULT_FEDISCROBBLE_PREFERENCES.requireVerified },
        )
      : null;
    expect(loopback).toBeNull();

    // Even if a caller checks discovery directly with default requireVerified, unverified bio links are rejected
    const unverifiedBio = discoverFediScrobbleProfile([], {
      note: '<p>FediScrobble: <a href="https://tracker.example.org/users/marker-bio">tracker</a></p>',
      requireVerified: DEFAULT_FEDISCROBBLE_PREFERENCES.requireVerified,
    });
    expect(unverifiedBio).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();

    // Verify AppContext DEFAULT_PREFS matches hardened defaults for a fresh session
    localStorage.clear();
    let capturedPrefs: {
      fediscrobbleEnabled: boolean;
      fediscrobbleRequireVerified: boolean;
      fediscrobbleFollowingOnly: boolean;
    } | null = null;
    const PrefsProbe = () => {
      const { prefs } = useApp();
      capturedPrefs = {
        fediscrobbleEnabled: prefs.fediscrobbleEnabled,
        fediscrobbleRequireVerified: prefs.fediscrobbleRequireVerified,
        fediscrobbleFollowingOnly: prefs.fediscrobbleFollowingOnly,
      };
      return null;
    };
    render(
      <AppProvider>
        <PrefsProbe />
      </AppProvider>,
    );
    expect(capturedPrefs).toEqual({
      fediscrobbleEnabled: false,
      fediscrobbleRequireVerified: true,
      fediscrobbleFollowingOnly: true,
    });
  });

  it('sends credentials: omit and referrerPolicy: no-referrer on FediScrobble requests', async () => {
    const mockFetch = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            playing: true,
            track: 'Roygbiv',
            artist: 'Boards of Canada',
            cover_url: 'https://images.example.com/cover.jpg',
            url: 'https://fediscrobble.app/users/jason',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    const client = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    await client.getNowPlaying({ origin: 'https://fediscrobble.app', handle: 'jason' });
    await client.getListeningBatch(
      { origin: 'https://fediscrobble.app', handle: 'jason' },
      ['2026-12-08T17:15:00Z', '2026-12-08T17:20:00Z'],
    );

    expect(mockFetch).toHaveBeenCalledTimes(2);
    for (const call of mockFetch.mock.calls) {
      const init = call[1];
      expect(init?.credentials).toBe('omit');
      expect(init?.referrerPolicy).toBe('no-referrer');
    }
  });

  it('blocks plaintext HTTP and private-host cover_url and track url in ListeningPill', async () => {
    const unsafeMediaFetch = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            matched: true,
            live: false,
            track: 'Private Cover Track',
            artist: 'Test Artist',
            cover_url: 'http://127.0.0.1:18080/pixel.png',
            url: 'http://192.168.1.1/users/jason',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    const client = new FediScrobbleClient({ fetchImpl: unsafeMediaFetch, batchDelayMs: 1 });

    render(
      <ListeningPill
        fields={linkedFields}
        timestamp="2026-12-08T17:15:00Z"
        variant="post"
        showArtwork
        client={client}
      />,
    );

    await waitFor(() => {
      const link = screen.getByRole('link', { name: /Listening to Test Artist — Private Cover Track/i });
      expect(link.getAttribute('href')).toBe('https://fediscrobble.app/users/jason');
    });
    expect(document.querySelector('img.listening-pill-cover')).toBeNull();
  });

  it('safely ignores malformed percent-encoded, whitespace-only, and control-character handles without throwing', () => {
    // Malformed percent-encoded URL in verified field returns null instead of throwing URIError
    expect(
      discoverFediScrobbleProfile(
        [
          {
            name: 'Music',
            value: '<a href="https://fediscrobble.example/users/%E0%A4%A">Listening</a>',
            verified_at: '2026-01-01T00:00:00Z',
          },
        ],
        { requireVerified: true },
      ),
    ).toBeNull();

    // Stray % and truncated percent-encoding in fields return null
    for (const badHandle of ['alice%', 'alice%2', 'alice%ZZ', '%20%20', '%00', 'alice%0A', 'alice%7F']) {
      expect(
        discoverFediScrobbleProfile(
          [
            {
              name: 'Music',
              value: `<a href="https://fediscrobble.example/users/${badHandle}">Listening</a>`,
              verified_at: '2026-01-01T00:00:00Z',
            },
          ],
          { requireVerified: true },
        ),
      ).toBeNull();
    }

    // Malformed percent-encoded URL in bio HTML returns null instead of throwing URIError
    expect(
      discoverFediScrobbleProfile([], {
        requireVerified: false,
        note: '<p>Scrobbling: <a href="https://fediscrobble.example/users/%E0%A4%A">music</a></p>',
      }),
    ).toBeNull();

    // Malformed candidate earlier in account.fields skips cleanly to a later valid field
    const fromLaterField = discoverFediScrobbleProfile(
      [
        {
          name: 'Music',
          value: '<a href="https://fediscrobble.example/users/%E0%A4%A">broken</a>',
          verified_at: '2026-01-01T00:00:00Z',
        },
        {
          name: 'Listening',
          value: '<a href="https://fediscrobble.app/users/jos%C3%A9">valid</a>',
          verified_at: '2026-01-01T00:00:00Z',
        },
      ],
      { requireVerified: true },
    );
    expect(fromLaterField).toEqual({
      origin: 'https://fediscrobble.app',
      handle: 'josé',
      profileUrl: 'https://fediscrobble.app/users/jos%C3%A9',
      verified: true,
      source: 'field',
    });

    // Malformed candidate earlier in bio HTML skips cleanly to a later valid bio link
    const fromLaterBio = discoverFediScrobbleProfile([], {
      requireVerified: false,
      note: '<p>Scrobbling: <a href="https://fediscrobble.example/users/%E0%A4%A">broken</a></p><p>FediScrobble: <a href="https://music.example.org/@alice">valid</a></p>',
    });
    expect(fromLaterBio).toEqual({
      origin: 'https://music.example.org',
      handle: 'alice',
      profileUrl: 'https://music.example.org/users/alice',
      verified: false,
      source: 'bio',
    });
  });

  it('does not crash ErrorBoundary when ListeningPill receives malformed percent-encoded handles with followingOnly', () => {
    const mockFetch = vi.fn<typeof fetch>(() => Promise.resolve(mockMatchedTrackResponse()));
    const client = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    const { container } = render(
      <ErrorBoundary>
        <ListeningPill
          fields={[
            {
              name: 'Music',
              value: '<a href="https://fediscrobble.example/users/%E0%A4%A">Listening</a>',
              verified_at: '2026-01-01T00:00:00Z',
            },
          ]}
          timestamp="2026-12-08T17:15:00Z"
          variant="post"
          requireVerified
          followingOnly
          client={client}
        />
      </ErrorBoundary>,
    );

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/Something went wrong/i)).toBeNull();
    expect(container.firstChild).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

function makeAuthorFields(handle: string): AccountField[] {
  return [
    {
      name: 'Listening',
      value: `<a href="https://fediscrobble.app/users/${handle}" rel="me">fediscrobble.app/users/${handle}</a>`,
      verified_at: '2026-12-08T12:00:00Z',
    },
  ];
}

function makeRelationship(id: string, following: boolean): Relationship {
  return {
    id,
    following,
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
  };
}

function makeTrackResponseForHandle(handle: string): Response {
  return new Response(
    JSON.stringify({
      matched: true,
      live: false,
      track: `Track-${handle}`,
      artist: `Artist-${handle}`,
      album: 'Album',
      cover_url: null,
      listened_at: '2026-12-08T17:14:30Z',
      delta_seconds: 30,
      url: `https://fediscrobble.app/users/${handle}`,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('ListeningPill relationship micro-batching', () => {
  beforeEach(() => {
    resetFollowingRelationshipStateForTests();
    setFollowingBatchDelayMsForTests(5);
  });

  afterEach(() => {
    resetFollowingRelationshipStateForTests();
  });

  it('batches distinct unknown authors into one getRelationships call and only queries FediScrobble for followed authors', async () => {
    const events: string[] = [];
    const followedSet = new Set(['acct-1', 'acct-3']);
    const getRelationships = vi.fn(async (ids: string[]): Promise<Relationship[]> => {
      events.push(`rel:${ids.join(',')}`);
      return ids.map((id) => makeRelationship(id, followedSet.has(id)));
    });
    const mastodonClient = {
      isAuthenticated: true,
      getRelationships,
    } as unknown as IMastodonClient;

    const mockFetch = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      const match = url.match(/\/actors\/([^/]+)\//);
      const handle = match?.[1] ?? 'unknown';
      events.push(`scrobble:${handle}`);
      return Promise.resolve(makeTrackResponseForHandle(handle));
    });
    const client = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    render(
      <div>
        {['acct-1', 'acct-2', 'acct-3', 'acct-4'].map((id) => (
          <ListeningPill
            key={id}
            fields={makeAuthorFields(id)}
            timestamp="2026-12-08T17:15:00Z"
            variant="post"
            followingOnly
            accountId={id}
            sessionKey="session-batch"
            mastodonClient={mastodonClient}
            client={client}
          />
        ))}
      </div>,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Listening to Artist-acct-1 — Track-acct-1/i })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Listening to Artist-acct-3 — Track-acct-3/i })).toBeInTheDocument();
    });

    // Must be coalesced into 1 batched call with all 4 unique IDs (not 4 per-author calls)
    expect(getRelationships).toHaveBeenCalledTimes(1);
    expect(getRelationships.mock.calls[0]?.[0]).toEqual(['acct-1', 'acct-2', 'acct-3', 'acct-4']);

    // Privacy contract: FediScrobble queried strictly after getRelationships and only for followed authors
    expect(events[0]).toBe('rel:acct-1,acct-2,acct-3,acct-4');
    expect(mockFetch).toHaveBeenCalledTimes(2);
    const queriedUrls = mockFetch.mock.calls.map((c) => String(c[0]));
    expect(queriedUrls.some((u) => u.includes('/actors/acct-1/'))).toBe(true);
    expect(queriedUrls.some((u) => u.includes('/actors/acct-3/'))).toBe(true);
    expect(queriedUrls.some((u) => u.includes('/actors/acct-2/'))).toBe(false);
    expect(queriedUrls.some((u) => u.includes('/actors/acct-4/'))).toBe(false);
    expect(screen.queryByRole('link', { name: /acct-2/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /acct-4/i })).toBeNull();
  });

  it('deduplicates repeated accountIds within the same batch window', async () => {
    const getRelationships = vi.fn(async (ids: string[]): Promise<Relationship[]> =>
      ids.map((id) => makeRelationship(id, true)),
    );
    const mastodonClient = {
      isAuthenticated: true,
      getRelationships,
    } as unknown as IMastodonClient;

    const mockFetch = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      const handle = url.match(/\/actors\/([^/]+)\//)?.[1] ?? 'dup';
      return Promise.resolve(makeTrackResponseForHandle(handle));
    });
    const client = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    render(
      <div>
        <ListeningPill
          fields={makeAuthorFields('dup-author')}
          timestamp="2026-12-08T17:15:00Z"
          variant="post"
          followingOnly
          accountId="dup-author"
          sessionKey="session-dedup"
          mastodonClient={mastodonClient}
          client={client}
        />
        <ListeningPill
          fields={makeAuthorFields('dup-author')}
          timestamp="2026-12-08T17:15:00Z"
          variant="post"
          followingOnly
          accountId="dup-author"
          sessionKey="session-dedup"
          mastodonClient={mastodonClient}
          client={client}
        />
        <ListeningPill
          fields={makeAuthorFields('other-author')}
          timestamp="2026-12-08T17:15:00Z"
          variant="post"
          followingOnly
          accountId="other-author"
          sessionKey="session-dedup"
          mastodonClient={mastodonClient}
          client={client}
        />
      </div>,
    );

    await waitFor(() => {
      expect(screen.getAllByRole('link', { name: /Artist-dup-author/i })).toHaveLength(2);
      expect(screen.getByRole('link', { name: /Artist-other-author/i })).toBeInTheDocument();
    });

    expect(getRelationships).toHaveBeenCalledTimes(1);
    expect(getRelationships.mock.calls[0]?.[0]).toEqual(['dup-author', 'other-author']);
  });

  it('chunks batches exceeding 40 distinct unknown authors into ceil(U / 40) requests', async () => {
    const getRelationships = vi.fn(async (ids: string[]): Promise<Relationship[]> =>
      ids.map((id) => makeRelationship(id, id === 'user-1' || id === 'user-85')),
    );
    const mastodonClient = {
      isAuthenticated: true,
      getRelationships,
    } as unknown as IMastodonClient;

    const mockFetch = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      const handle = url.match(/\/actors\/([^/]+)\//)?.[1] ?? 'u';
      return Promise.resolve(makeTrackResponseForHandle(handle));
    });
    const client = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    const authors = Array.from({ length: 85 }, (_, i) => `user-${i + 1}`);
    render(
      <div>
        {authors.map((id) => (
          <ListeningPill
            key={id}
            fields={makeAuthorFields(id)}
            timestamp="2026-12-08T17:15:00Z"
            variant="post"
            followingOnly
            accountId={id}
            sessionKey="session-chunk"
            mastodonClient={mastodonClient}
            client={client}
          />
        ))}
      </div>,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Artist-user-1 — Track-user-1/i })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Artist-user-85 — Track-user-85/i })).toBeInTheDocument();
    });

    expect(getRelationships).toHaveBeenCalledTimes(3);
    expect(getRelationships.mock.calls.map((c) => c[0].length)).toEqual([40, 40, 5]);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('caches resolved relationships (including omitted IDs as false) for 5 minutes with zero repeat calls', async () => {
    const getRelationships = vi.fn(async (): Promise<Relationship[]> => [
      // 'omitted-user' is intentionally omitted from the successful response
      makeRelationship('cached-user', true),
    ]);
    const mastodonClient = {
      isAuthenticated: true,
      getRelationships,
    } as unknown as IMastodonClient;

    const mockFetch = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      const handle = url.match(/\/actors\/([^/]+)\//)?.[1] ?? 'u';
      return Promise.resolve(makeTrackResponseForHandle(handle));
    });
    const client = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    const { unmount } = render(
      <div>
        <ListeningPill
          fields={makeAuthorFields('cached-user')}
          timestamp="2026-12-08T17:15:00Z"
          variant="post"
          followingOnly
          accountId="cached-user"
          sessionKey="session-cache"
          mastodonClient={mastodonClient}
          client={client}
        />
        <ListeningPill
          fields={makeAuthorFields('omitted-user')}
          timestamp="2026-12-08T17:15:00Z"
          variant="post"
          followingOnly
          accountId="omitted-user"
          sessionKey="session-cache"
          mastodonClient={mastodonClient}
          client={client}
        />
      </div>,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Artist-cached-user/i })).toBeInTheDocument();
    });
    expect(getRelationships).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    unmount();

    // Subsequent mount within 5-minute TTL triggers zero additional getRelationships calls
    render(
      <div>
        <ListeningPill
          fields={makeAuthorFields('cached-user')}
          timestamp="2026-12-08T17:15:00Z"
          variant="post"
          followingOnly
          accountId="cached-user"
          sessionKey="session-cache"
          mastodonClient={mastodonClient}
          client={client}
        />
        <ListeningPill
          fields={makeAuthorFields('omitted-user')}
          timestamp="2026-12-08T17:15:00Z"
          variant="post"
          followingOnly
          accountId="omitted-user"
          sessionKey="session-cache"
          mastodonClient={mastodonClient}
          client={client}
        />
      </div>,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Artist-cached-user/i })).toBeInTheDocument();
    });
    expect(getRelationships).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('link', { name: /Artist-omitted-user/i })).toBeNull();
  });

  it('isolates queued batches and caches across sessionKey values and mastodonClient instances', async () => {
    const getRelClientA = vi.fn(async (ids: string[]): Promise<Relationship[]> =>
      ids.map((id) => makeRelationship(id, true)),
    );
    const getRelClientB = vi.fn(async (ids: string[]): Promise<Relationship[]> =>
      ids.map((id) => makeRelationship(id, false)),
    );
    const clientA = { isAuthenticated: true, getRelationships: getRelClientA } as unknown as IMastodonClient;
    const clientB = { isAuthenticated: true, getRelationships: getRelClientB } as unknown as IMastodonClient;

    const mockFetch = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      const handle = url.match(/\/actors\/([^/]+)\//)?.[1] ?? 'u';
      return Promise.resolve(makeTrackResponseForHandle(handle));
    });
    const scrobbleClient = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    // Two different sessionKeys on clientA + same sessionKey on clientB
    render(
      <div>
        <ListeningPill
          fields={makeAuthorFields('shared-id')}
          timestamp="2026-12-08T17:15:00Z"
          variant="post"
          followingOnly
          accountId="shared-id"
          sessionKey="session-1"
          mastodonClient={clientA}
          client={scrobbleClient}
        />
        <ListeningPill
          fields={makeAuthorFields('shared-id')}
          timestamp="2026-12-08T17:15:00Z"
          variant="post"
          followingOnly
          accountId="shared-id"
          sessionKey="session-2"
          mastodonClient={clientA}
          client={scrobbleClient}
        />
        <ListeningPill
          fields={makeAuthorFields('shared-id')}
          timestamp="2026-12-08T17:15:00Z"
          variant="post"
          followingOnly
          accountId="shared-id"
          sessionKey="session-1"
          mastodonClient={clientB}
          client={scrobbleClient}
        />
      </div>,
    );

    await waitFor(() => {
      // clientA renders 2 pills (session-1 and session-2), clientB returns false so renders 0
      expect(screen.getAllByRole('link', { name: /Artist-shared-id/i })).toHaveLength(2);
    });

    // clientA had 2 separate session batches; clientB had its own isolated batch
    expect(getRelClientA).toHaveBeenCalledTimes(2);
    expect(getRelClientB).toHaveBeenCalledTimes(1);
  });

  it('resolves pending callers to false on getRelationships error without caching the failure', async () => {
    let shouldFail = true;
    const getRelationships = vi.fn(async (ids: string[]): Promise<Relationship[]> => {
      if (shouldFail) {
        throw new Error('Network error');
      }
      return ids.map((id) => makeRelationship(id, true));
    });
    const mastodonClient = {
      isAuthenticated: true,
      getRelationships,
    } as unknown as IMastodonClient;

    const mockFetch = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      const handle = url.match(/\/actors\/([^/]+)\//)?.[1] ?? 'u';
      return Promise.resolve(makeTrackResponseForHandle(handle));
    });
    const client = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    const { unmount } = render(
      <ListeningPill
        fields={makeAuthorFields('flaky-user')}
        timestamp="2026-12-08T17:15:00Z"
        variant="post"
        followingOnly
        accountId="flaky-user"
        sessionKey="session-error"
        mastodonClient={mastodonClient}
        client={client}
      />,
    );

    await waitFor(() => {
      expect(getRelationships).toHaveBeenCalledTimes(1);
    });
    // Give microtasks a turn to settle and verify FediScrobble was never queried
    await new Promise((r) => setTimeout(r, 20));
    expect(mockFetch).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: /Artist-flaky-user/i })).toBeNull();
    unmount();

    // Now network recovers; since failure was not cached, retry succeeds
    shouldFail = false;
    render(
      <ListeningPill
        fields={makeAuthorFields('flaky-user')}
        timestamp="2026-12-08T17:15:00Z"
        variant="post"
        followingOnly
        accountId="flaky-user"
        sessionKey="session-error"
        mastodonClient={mastodonClient}
        client={client}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Artist-flaky-user — Track-flaky-user/i })).toBeInTheDocument();
    });
    expect(getRelationships).toHaveBeenCalledTimes(2);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('benchmark: coalesces 20 distinct unknown authors under 100ms network delay into 1 getRelationships call', async () => {
    setFollowingBatchDelayMsForTests(25);
    const getRelationships = vi.fn(async (ids: string[]): Promise<Relationship[]> => {
      await new Promise((r) => setTimeout(r, 100));
      return ids.map((id) => makeRelationship(id, true));
    });
    const mastodonClient = {
      isAuthenticated: true,
      getRelationships,
    } as unknown as IMastodonClient;

    const mockFetch = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      const handle = url.match(/\/actors\/([^/]+)\//)?.[1] ?? 'u';
      return Promise.resolve(makeTrackResponseForHandle(handle));
    });
    const client = new FediScrobbleClient({ fetchImpl: mockFetch, batchDelayMs: 1 });

    const authors = Array.from({ length: 20 }, (_, i) => `bench-author-${i + 1}`);
    const t0 = performance.now();
    render(
      <div>
        {authors.map((id) => (
          <ListeningPill
            key={id}
            fields={makeAuthorFields(id)}
            timestamp="2026-12-08T17:15:00Z"
            variant="post"
            followingOnly
            accountId={id}
            sessionKey="session-bench"
            mastodonClient={mastodonClient}
            client={client}
          />
        ))}
      </div>,
    );

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledTimes(20);
    });
    const elapsedMs = Math.round(performance.now() - t0);
    expect(getRelationships).toHaveBeenCalledTimes(1);
    expect(getRelationships.mock.calls[0]?.[0]).toHaveLength(20);
    // Sanity check: single batched 100ms RTT + 25ms coalesce window resolves well under 1s
    expect(elapsedMs).toBeLessThan(1000);
  });
});
