import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { ListeningPill } from '../components/ListeningPill';
import { FediScrobbleClient } from '../utils/fediscrobble';
import type { AccountField } from '../api/types';

const linkedFields: AccountField[] = [
  {
    name: 'Listening',
    value: '<a href="https://fediscrobble.snakepit.us/users/jason" rel="me">fediscrobble.snakepit.us/users/jason</a>',
    verified_at: '2026-12-08T12:00:00Z',
  },
];

describe('Solarium FediScrobble ListeningPill integration', () => {
  it('renders a post-time listening pill when a scrobble matches the post timestamp', async () => {
    const mockFetch = vi.fn<typeof fetch>(() =>
      Promise.resolve(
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
            url: 'https://fediscrobble.snakepit.us/users/jason',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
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
            url: 'https://fediscrobble.snakepit.us/users/jason',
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
