import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { ListeningPill } from '../components/ListeningPill';
import { FediScrobbleClient } from '../utils/fediscrobble';
import type { AccountField } from '../api/types';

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
});
