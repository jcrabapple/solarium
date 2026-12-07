import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';

describe('Real OAuth session stability (no infinite refetch loop)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('fetches home timeline, instance info, and credentials exactly once for a real OAuth session', async () => {
    const counts = new Map<string, number>();

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      counts.set(url.pathname, (counts.get(url.pathname) ?? 0) + 1);

      const json = (data: unknown) =>
        new Response(JSON.stringify(data), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });

      if (url.pathname === '/api/v2/instance') {
        return json({
          domain: 'example.social',
          title: 'Example Social',
          version: '5.0.0',
          description: 'Test',
          api_versions: { mastodon: 12 },
        });
      }
      if (url.pathname === '/api/v1/accounts/verify_credentials') {
        return json({
          id: '42',
          username: 'jason',
          acct: 'jason',
          display_name: 'Jason',
          locked: false,
          bot: false,
          created_at: '2024-01-01T00:00:00Z',
          note: '',
          url: 'https://example.social/@jason',
          avatar: '',
          avatar_static: '',
          header: '',
          header_static: '',
          followers_count: 10,
          following_count: 10,
          statuses_count: 10,
          emojis: [],
          fields: [],
          state: { functional: true, confirmed: true, approved: true },
        });
      }
      if (url.pathname === '/api/v1/timelines/home') {
        return json([
          {
            id: '100',
            created_at: '2026-12-03T12:00:00Z',
            in_reply_to_id: null,
            in_reply_to_account_id: null,
            sensitive: false,
            spoiler_text: '',
            visibility: 'public',
            language: 'en',
            uri: 'https://example.social/100',
            url: 'https://example.social/@jason/100',
            replies_count: 0,
            reblogs_count: 0,
            favourites_count: 0,
            edited_at: null,
            content: '<p>Single fetch verified!</p>',
            reblog: null,
            account: {
              id: '42',
              username: 'jason',
              acct: 'jason',
              display_name: 'Jason',
              locked: false,
              bot: false,
              created_at: '2024-01-01T00:00:00Z',
              note: '',
              url: 'https://example.social/@jason',
              avatar: '',
              avatar_static: '',
              header: '',
              header_static: '',
              followers_count: 10,
              following_count: 10,
              statuses_count: 10,
              emojis: [],
              fields: [],
            },
            media_attachments: [],
            mentions: [],
            tags: [],
            emojis: [],
            card: null,
            poll: null,
          },
        ]);
      }
      if (url.pathname === '/api/v1/statuses/100/reblog') {
        return json({
          id: 'reblog-999',
          created_at: '2026-12-03T12:05:00Z',
          in_reply_to_id: null,
          in_reply_to_account_id: null,
          sensitive: false,
          spoiler_text: '',
          visibility: 'public',
          language: 'en',
          uri: 'https://example.social/reblog-999',
          url: null,
          replies_count: 0,
          reblogs_count: 0,
          favourites_count: 0,
          edited_at: null,
          content: '',
          account: {
            id: '42',
            username: 'jason',
            acct: 'jason',
            display_name: 'Jason',
            locked: false,
            bot: false,
            created_at: '2024-01-01T00:00:00Z',
            note: '',
            url: 'https://example.social/@jason',
            avatar: '',
            avatar_static: '',
            header: '',
            header_static: '',
            followers_count: 10,
            following_count: 10,
            statuses_count: 10,
            emojis: [],
            fields: [],
          },
          reblog: {
            id: '100',
            created_at: '2026-12-03T12:00:00Z',
            in_reply_to_id: null,
            in_reply_to_account_id: null,
            sensitive: false,
            spoiler_text: '',
            visibility: 'public',
            language: 'en',
            uri: 'https://example.social/100',
            url: 'https://example.social/@jason/100',
            replies_count: 0,
            reblogs_count: 1,
            favourites_count: 0,
            reblogged: true,
            edited_at: null,
            content: '<p>Single fetch verified!</p>',
            reblog: null,
            account: {
              id: '42',
              username: 'jason',
              acct: 'jason',
              display_name: 'Jason',
              locked: false,
              bot: false,
              created_at: '2024-01-01T00:00:00Z',
              note: '',
              url: 'https://example.social/@jason',
              avatar: '',
              avatar_static: '',
              header: '',
              header_static: '',
              followers_count: 10,
              following_count: 10,
              statuses_count: 10,
              emojis: [],
              fields: [],
            },
            media_attachments: [],
            mentions: [],
            tags: [],
            emojis: [],
            card: null,
            poll: null,
          },
          media_attachments: [],
          mentions: [],
          tags: [],
          emojis: [],
          card: null,
          poll: null,
        });
      }
      if (url.pathname === '/api/v2/notifications') {
        return json({ accounts: [], statuses: [], notification_groups: [] });
      }
      return json([]);
    }) as typeof fetch;

    localStorage.setItem(
      'solarium:sessions:v1',
      JSON.stringify([
        {
          id: 'oauth:example.social:42',
          instance: 'example.social',
          accessToken: 'test-token',
          mode: 'oauth',
          account: null,
        },
      ]),
    );
    localStorage.setItem('solarium:active-session:v1', 'oauth:example.social:42');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Single fetch verified!')).toBeInTheDocument();
    });

    // Wait an extra beat to prove no cascading re-fetches occur
    await new Promise((r) => setTimeout(r, 150));

    expect(counts.get('/api/v1/timelines/home')).toBe(1);
    expect(counts.get('/api/v2/instance')).toBe(1);
    expect(counts.get('/api/v1/accounts/verify_credentials')).toBe(1);

    // Boosting a post unwraps Mastodon's reblog wrapper and keeps the post visible in place
    const user = userEvent.setup();
    const boostBtn = screen.getByRole('button', { name: /Boost \(0\)/i });
    await user.click(boostBtn);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Boost \(1\)/i })).toHaveAttribute('aria-pressed', 'true');
    });
    expect(screen.getByText('Single fetch verified!')).toBeInTheDocument();
  });
});
