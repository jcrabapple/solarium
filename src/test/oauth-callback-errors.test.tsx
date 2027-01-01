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
      'Sign-in was canceled on mastodon.social. Click Sign in below to try again.',
    );

    // Alert is positioned above the Sign in button
    const signInBtn = screen.getByRole('button', { name: /^Sign in$/i });
    expect(
      alert.compareDocumentPosition(signInBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Global toast announces the cancellation
    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent('Sign-in canceled on mastodon.social');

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

  it('sanitizes and bounds untrusted error_description when state matches pending session', async () => {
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
      state: 'expected-state',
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

    // Cleans URL and consumes pending storage because state matched
    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem(OAUTH_STORAGE_KEY)).toBeNull();
  });

  it('rejects missing state and preserves pending OAuth session and never shows error_description', async () => {
    const pendingRaw = JSON.stringify({
      instance: 'hachyderm.io',
      clientId: 'cid',
      clientSecret: 'csec',
      redirectUri: 'http://localhost:3000/',
      state: 'expected-state',
      codeVerifier: 'verifier',
    });
    sessionStorage.setItem(OAUTH_STORAGE_KEY, pendingRaw);
    const params = new URLSearchParams({
      error: 'access_denied',
      error_description: 'Untrusted attacker description',
    });
    window.history.replaceState({}, '', `/?${params.toString()}`);

    render(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/request could not be verified/i);
    expect(alert.textContent).not.toContain('Untrusted attacker description');
    expect(alert.textContent).not.toContain('canceled on');

    // Callback URL is cleaned, but pending session must remain reusable
    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem(OAUTH_STORAGE_KEY)).toBe(pendingRaw);
  });

  it('rejects mismatched state on signed-in callback and keeps pending session and active session intact', async () => {
    seedSignedInSession();
    globalThis.fetch = mockAuthenticatedWorkspaceFetch();
    const pendingRaw = JSON.stringify({
      instance: 'fosstodon.org',
      clientId: 'cid',
      clientSecret: 'csec',
      redirectUri: 'http://localhost:3000/',
      state: 'expected-state',
      codeVerifier: 'verifier-2',
    });
    sessionStorage.setItem(OAUTH_STORAGE_KEY, pendingRaw);
    const params = new URLSearchParams({
      error: 'server_error',
      error_description: 'Forged description from attacker',
      state: 'attacker-state',
    });
    window.history.replaceState({}, '', `/?${params.toString()}`);

    render(<App />);

    const dialog = await screen.findByRole('dialog', { name: /Connect another server/i });
    const alert = within(dialog).getByRole('alert');
    expect(alert).toHaveTextContent(/request could not be verified/i);
    expect(alert.textContent).not.toContain('Forged description from attacker');

    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem(OAUTH_STORAGE_KEY)).toBe(pendingRaw);
    await waitFor(() => {
      expect(screen.getByText('Active session remains intact!')).toBeInTheDocument();
    });
  });

  it('ignores ?error callback and strips query params when no pending OAuth session exists', async () => {
    const params = new URLSearchParams({
      error: 'server_error',
      error_description: 'Untrusted description with no pending session',
    });
    window.history.replaceState({}, '', `/?${params.toString()}`);

    render(<App />);

    await waitFor(() => {
      expect(window.location.search).toBe('');
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(document.querySelector('.toast')).toBeNull();
    expect(document.querySelector('[data-feedback-announcer]')?.textContent ?? '').toBe('');
  });

  it('ignores untrusted signed-out ?error callback when sessionStorage is empty', async () => {
    window.history.replaceState({}, '', '/?error=UNAUTH_OAUTH_MARKER_123');

    render(<App />);

    await waitFor(() => {
      expect(window.location.search).toBe('');
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(document.querySelector('.toast')).toBeNull();
    expect(document.querySelector('[data-feedback-announcer]')?.textContent ?? '').toBe('');
    expect(document.body.textContent).not.toContain('UNAUTH_OAUTH_MARKER_123');
  });

  it('ignores untrusted signed-in ?error callback and does not open auth modal when sessionStorage is empty', async () => {
    seedSignedInSession();
    globalThis.fetch = mockAuthenticatedWorkspaceFetch();
    window.history.replaceState({}, '', '/?error=UNAUTH_OAUTH_MARKER_123');

    render(<App />);

    await waitFor(() => {
      expect(window.location.search).toBe('');
    });
    await waitFor(() => {
      expect(screen.getByText('Active session remains intact!')).toBeInTheDocument();
    });
    expect(screen.queryByRole('dialog', { name: /Connect another server/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(document.querySelector('.toast')).toBeNull();
    for (const statusEl of screen.queryAllByRole('status')) {
      expect(statusEl.textContent).not.toContain('UNAUTH_OAUTH_MARKER_123');
    }
    expect(document.body.textContent).not.toContain('UNAUTH_OAUTH_MARKER_123');
  });

  it('falls back to a generic failure message for non-allowlisted error codes when state matches', async () => {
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
    window.history.replaceState(
      {},
      '',
      '/?error=UNAUTH_OAUTH_MARKER_123&state=expected-state',
    );

    render(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Sign-in failed on hachyderm.io. Please try again.');
    expect(alert.textContent).not.toContain('UNAUTH_OAUTH_MARKER_123');

    await waitFor(() => {
      const toast = document.querySelector('.toast');
      expect(toast).toHaveAttribute('aria-hidden', 'true');
      expect(toast).not.toHaveAttribute('role');
      expect(toast).toHaveTextContent('Sign-in failed on hachyderm.io. Please try again.');
      expect(toast?.textContent).not.toContain('UNAUTH_OAUTH_MARKER_123');
      const liveRegion = document.querySelector('[data-feedback-announcer][role="status"]');
      expect(liveRegion).toHaveTextContent('Sign-in failed on hachyderm.io. Please try again.');
      expect(liveRegion?.textContent).not.toContain('UNAUTH_OAUTH_MARKER_123');
    });

    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem(OAUTH_STORAGE_KEY)).toBeNull();
  });

  it('renders allowlisted RFC 6749 error codes when state matches and no description is provided', async () => {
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
    window.history.replaceState(
      {},
      '',
      '/?error=temporarily_unavailable&state=expected-state',
    );

    render(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Sign-in failed on hachyderm.io (temporarily_unavailable). Please try again.',
    );

    await waitFor(() => {
      const toast = document.querySelector('.toast');
      expect(toast).toHaveAttribute('aria-hidden', 'true');
      expect(toast).not.toHaveAttribute('role');
      expect(toast).toHaveTextContent('Sign-in failed on hachyderm.io (temporarily_unavailable)');
      const liveRegion = document.querySelector('[data-feedback-announcer][role="status"]');
      expect(liveRegion).toHaveTextContent('Sign-in failed on hachyderm.io (temporarily_unavailable)');
    });

    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem(OAUTH_STORAGE_KEY)).toBeNull();
  });

  it('strips bidi/format controls from OAuth error text and preserves history.state', async () => {
    const pendingRaw = JSON.stringify({
      instance: 'hachyderm.io',
      clientId: 'cid',
      clientSecret: 'csec',
      redirectUri: 'http://localhost:3000/',
      state: 'expected-state',
      codeVerifier: 'verifier',
    });
    sessionStorage.setItem(OAUTH_STORAGE_KEY, pendingRaw);
    const params = new URLSearchParams({
      error: 'server_error',
      error_description: 'Alert\u202Eevil\u2066text\u2069 here',
      state: 'expected-state',
    });
    window.history.replaceState({ preserved: 'keep-me' }, '', `/?${params.toString()}`);

    render(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toMatch(/[\u200e-\u200f\u202a-\u202e\u2066-\u2069]/);
    expect(alert.textContent).toContain('Alert evil text here');
    expect(window.history.state).toEqual({ preserved: 'keep-me' });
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
    window.history.replaceState({}, '', '/?error=access_denied&state=state-2');

    render(<App />);

    // Modal reopens automatically with the error alert
    const dialog = await screen.findByRole('dialog', { name: /Connect another server/i });
    const alert = within(dialog).getByRole('alert');
    expect(alert).toHaveTextContent(
      'Sign-in was canceled on fosstodon.org. Click Sign in below to try again.',
    );

    // Toast is also shown (decorative) and announced via the single polite live region
    await waitFor(() => {
      const toast = document.querySelector('.toast');
      expect(toast).toHaveAttribute('aria-hidden', 'true');
      expect(toast).not.toHaveAttribute('role');
      expect(toast).toHaveTextContent('Sign-in canceled on fosstodon.org');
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

    // Toast shows the failure visually (decorative) while LiveStatus announces it once
    await waitFor(() => {
      const toast = document.querySelector('.toast');
      expect(toast).toHaveAttribute('aria-hidden', 'true');
      expect(toast).not.toHaveAttribute('role');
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
