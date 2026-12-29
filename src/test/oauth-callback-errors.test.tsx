import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';

const OAUTH_STORAGE_KEY = 'solarium:oauth:pending';
const LEGACY_OAUTH_STORAGE_KEY = 'solis:oauth:pending';

function seedSignedInSession() {
  localStorage.setItem(
    'solarium:sessions:v1',
    JSON.stringify([
      {
        id: 'oauth:example.social:42',
        instance: 'example.social',
        accessToken: 'existing-token',
        mode: 'oauth',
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
      },
    ]),
  );
  localStorage.setItem('solarium:active-session:v1', 'oauth:example.social:42');
}

function mockAuthenticatedWorkspaceFetch(tokenErrorStatus?: number) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    if (url.pathname === '/oauth/token' && tokenErrorStatus) {
      return json({ error: 'invalid_grant' }, tokenErrorStatus);
    }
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
          content: '<p>Active session remains intact!</p>',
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
    if (url.pathname === '/api/v2/notifications') {
      return json({ accounts: [], statuses: [], notification_groups: [] });
    }
    return json([]);
  }) as typeof fetch;
}

describe('OAuth callback error handling and global auth alerts', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
  });

  it('surfaces signed-out ?error=access_denied, cleans URL and pending storage, and supports dismissal', async () => {
    sessionStorage.setItem(
      OAUTH_STORAGE_KEY,
      JSON.stringify({
        instance: 'mastodon.social',
        clientId: 'cid',
        clientSecret: 'csec',
        redirectUri: 'http://localhost:3000/',
        state: 'expected-state',
        codeVerifier: 'verifier',
      }),
    );
    sessionStorage.setItem(LEGACY_OAUTH_STORAGE_KEY, '{"instance":"legacy.social"}');
    window.history.replaceState(
      {},
      '',
      '/?error=access_denied&error_description=The+resource+owner+denied+the+request&state=expected-state',
    );

    const user = userEvent.setup();
    render(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveClass('state-banner');
    expect(alert).toHaveTextContent(
      'Sign-in was cancelled on mastodon.social. Click Sign in below to try again.',
    );

    // Alert is positioned above the Sign in button
    const signInBtn = screen.getByRole('button', { name: /^Sign in$/i });
    expect(
      alert.compareDocumentPosition(signInBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Global toast announces the cancellation
    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent('Sign-in cancelled on mastodon.social');

    // Callback query params and pending storage are cleaned up
    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem(OAUTH_STORAGE_KEY)).toBeNull();
    expect(sessionStorage.getItem(LEGACY_OAUTH_STORAGE_KEY)).toBeNull();

    // Dismissing the alert clears it and returns focus to the server input
    const dismissBtn = within(alert).getByRole('button', { name: /Dismiss alert/i });
    await user.click(dismissBtn);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Mastodon server domain/i)).toHaveFocus();
  });

  it('sanitizes and bounds untrusted error_description and clears pending storage even without state', async () => {
    sessionStorage.setItem(
      OAUTH_STORAGE_KEY,
      JSON.stringify({
        instance: 'hachyderm.io',
        clientId: 'cid',
        clientSecret: 'csec',
        redirectUri: 'http://localhost:3000/',
        state: 'expected-state',
        codeVerifier: 'verifier',
      }),
    );

    const longUntrusted = `<img src=x onerror=alert(1)>\n\t${'A'.repeat(260)}`;
    const params = new URLSearchParams({
      error: 'server_error',
      error_description: longUntrusted,
    });
    window.history.replaceState({}, '', `/?${params.toString()}`);

    render(<App />);

    const alert = await screen.findByRole('alert');
    // Plain text rendering (no injected img element)
    expect(alert.querySelector('img')).toBeNull();
    expect(alert.textContent).toContain('Sign-in failed on hachyderm.io:');
    expect(alert.textContent).toContain('…');
    // Bounded length (prefix + <=200 chars description)
    expect((alert.textContent ?? '').length).toBeLessThan(260);

    // Cleans URL and pending storage even though state was absent
    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem(OAUTH_STORAGE_KEY)).toBeNull();
  });

  it('reopens Connect another server modal on signed-in ?error=access_denied while keeping active session intact', async () => {
    seedSignedInSession();
    globalThis.fetch = mockAuthenticatedWorkspaceFetch();

    sessionStorage.setItem(
      OAUTH_STORAGE_KEY,
      JSON.stringify({
        instance: 'fosstodon.org',
        clientId: 'cid',
        clientSecret: 'csec',
        redirectUri: 'http://localhost:3000/',
        state: 'state-2',
        codeVerifier: 'verifier-2',
      }),
    );
    window.history.replaceState({}, '', '/?error=access_denied');

    render(<App />);

    // Modal reopens automatically with the error alert
    const dialog = await screen.findByRole('dialog', { name: /Connect another server/i });
    const alert = within(dialog).getByRole('alert');
    expect(alert).toHaveTextContent(
      'Sign-in was cancelled on fosstodon.org. Click Sign in below to try again.',
    );

    // Toast is also shown
    await waitFor(() => {
      const toast = document.querySelector('.toast[role="status"]');
      expect(toast).toHaveTextContent('Sign-in cancelled on fosstodon.org');
    });

    // URL and pending storage are cleaned
    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem(OAUTH_STORAGE_KEY)).toBeNull();

    // Active session remains intact in the background
    await waitFor(() => {
      expect(screen.getByText('Active session remains intact!')).toBeInTheDocument();
    });
    expect(localStorage.getItem('solarium:active-session:v1')).toBe('oauth:example.social:42');
  });

  it('reopens Connect another server modal and announces error when signed-in token exchange fails', async () => {
    seedSignedInSession();
    globalThis.fetch = mockAuthenticatedWorkspaceFetch(400);

    sessionStorage.setItem(
      OAUTH_STORAGE_KEY,
      JSON.stringify({
        instance: 'mastodon.social',
        clientId: 'cid',
        clientSecret: 'csec',
        redirectUri: 'http://localhost:3000/',
        state: 'valid-state',
        codeVerifier: 'verifier',
      }),
    );
    window.history.replaceState({}, '', '/?code=bad-code&state=valid-state');

    render(<App />);

    // Modal reopens automatically when token exchange fails
    const dialog = await screen.findByRole('dialog', { name: /Connect another server/i });
    const alert = within(dialog).getByRole('alert');
    expect(alert).toHaveTextContent(/Token exchange failed on mastodon\.social \(HTTP 400\)/i);

    // Toast announces the failure
    await waitFor(() => {
      const toast = document.querySelector('.toast[role="status"]');
      expect(toast).toHaveTextContent(/Token exchange failed on mastodon\.social \(HTTP 400\)/i);
    });

    // URL and pending storage are cleaned
    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem(OAUTH_STORAGE_KEY)).toBeNull();

    // Active session remains intact
    await waitFor(() => {
      expect(screen.getByText('Active session remains intact!')).toBeInTheDocument();
    });
    expect(localStorage.getItem('solarium:active-session:v1')).toBe('oauth:example.social:42');
  });
});
