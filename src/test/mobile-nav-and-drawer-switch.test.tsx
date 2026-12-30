import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import type { AuthSession, Conversation, CredentialAccount } from '../api/types';
import { DemoMastodonClient } from '../api/mockClient';

const SESSIONS_KEY = 'solarium:sessions:v1';
const ACTIVE_SESSION_KEY = 'solarium:active-session:v1';

interface MockCompactController {
  setCompact: (compact: boolean) => void;
  restore: () => void;
}

function mockCompactMatchMedia(initialCompact: boolean): MockCompactController {
  const original = window.matchMedia;
  let compact = initialCompact;
  const listeners = new Set<(e: MediaQueryListEvent) => void>();

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('1180px') ? compact : false,
      media: query,
      onchange: null,
      addEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
        if (query.includes('1180px')) listeners.add(cb);
      },
      removeEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
        listeners.delete(cb);
      },
      addListener: (cb: (e: MediaQueryListEvent) => void) => {
        if (query.includes('1180px')) listeners.add(cb);
      },
      removeListener: (cb: (e: MediaQueryListEvent) => void) => {
        listeners.delete(cb);
      },
      dispatchEvent: () => true,
    })),
  });

  return {
    setCompact(next: boolean) {
      compact = next;
      const event = { matches: compact, media: '(max-width: 1180px)' } as MediaQueryListEvent;
      for (const cb of Array.from(listeners)) {
        cb(event);
      }
    },
    restore() {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: original,
      });
    },
  };
}

function makeAccount(overrides: Partial<CredentialAccount> = {}): CredentialAccount {
  return {
    id: 'acc-1',
    username: 'alex',
    acct: 'alex',
    display_name: 'Alex Rivera',
    locked: false,
    bot: false,
    note: '',
    url: 'https://solarium.demo/@alex',
    avatar: 'https://solarium.demo/avatars/alex.png',
    avatar_static: 'https://solarium.demo/avatars/alex.png',
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 20,
    statuses_count: 30,
    created_at: '2025-01-01T00:00:00Z',
    emojis: [],
    fields: [],
    ...overrides,
  };
}

function makeOAuthSession(instance: string, account: CredentialAccount): AuthSession {
  return {
    id: `oauth:${instance}:${account.id}`,
    instance,
    accessToken: `token-${account.id}`,
    mode: 'oauth',
    account,
  };
}

function mockMastodonFetch(accountsByInstance: Record<string, CredentialAccount | null>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(url);
    const host = parsed.host;
    const path = parsed.pathname;

    const jsonResponse = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    if (path.endsWith('/api/v2/instance')) {
      return jsonResponse({
        domain: host,
        title: host,
        version: '4.4.0',
        description: '',
        configuration: {},
      });
    }
    if (path.endsWith('/api/v1/accounts/verify_credentials')) {
      const account = accountsByInstance[host];
      return account ? jsonResponse(account) : jsonResponse({ error: 'Unauthorized' }, 401);
    }
    if (path.endsWith('/api/v2/notifications/unread_count')) {
      return jsonResponse({ count: 0 });
    }
    if (path.endsWith('/api/v1/conversations')) {
      return jsonResponse([]);
    }
    return jsonResponse([]);
  });
}

describe('Mobile bottom bar hierarchy, search label, and drawer close on account switch', () => {
  let mqControl: MockCompactController | null = null;
  let fetchSpy: ReturnType<typeof mockMastodonFetch> | null = null;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    mqControl?.restore();
    mqControl = null;
    fetchSpy?.mockRestore();
    fetchSpy = null;
    vi.restoreAllMocks();
  });

  it('renders Home, Notifs, Messages, Explore, Post in signed-in mobile bottom bar with unread Messages badge and opens MessagesView', async () => {
    mqControl = mockCompactMatchMedia(true);
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const mobileNav = screen.getByRole('navigation', { name: /Mobile navigation/i });
    const buttons = within(mobileNav).getAllByRole('button');
    expect(buttons).toHaveLength(5);

    // Exact order: Home, Notifs, Messages, Explore, Post
    expect(buttons[0]).toHaveTextContent(/^Home$/);
    expect(buttons[1]).toHaveTextContent(/Notifs/);
    expect(buttons[2]).toHaveTextContent(/Messages/);
    expect(buttons[3]).toHaveTextContent(/^Explore$/);
    expect(buttons[4]).toHaveTextContent(/^Post$/);
    expect(within(mobileNav).queryByRole('button', { name: /^Topics$/i })).not.toBeInTheDocument();

    // Unread Messages badge & SR unread count appear when unreadMessagesCount > 0 (demo has 1 unread conversation)
    const messagesBtn = buttons[2];
    await waitFor(
      () => {
        expect(messagesBtn.querySelector('.mobile-nav-dot')).toHaveTextContent('1');
      },
      { timeout: 4000 },
    );
    expect(messagesBtn).toHaveAccessibleName(/Messages \(1 unread\)/i);

    // MobileSearchButton exposes updated title and aria-label
    const mobileSearchBtn = screen.getByRole('button', { name: 'Open search and discover' });
    expect(mobileSearchBtn).toHaveAttribute('title', 'Open search and discover');
    expect(mobileSearchBtn).toHaveAttribute('aria-label', 'Open search and discover');

    // Tapping Messages opens MessagesView and marks the mobile Messages button aria-current="page"
    await user.click(messagesBtn);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Messages' })).toBeInTheDocument();
    });
    expect(messagesBtn).toHaveAttribute('aria-current', 'page');

    // Topics remains accessible inside LeftRail's collapsible Library section
    const mobileMenuBtn = screen.getByRole('button', { name: /Open navigation menu and timeline filters/i });
    await user.click(mobileMenuBtn);
    const leftDialog = screen.getByRole('dialog', { name: 'Primary navigation and timeline controls' });
    await user.click(within(leftDialog).getByRole('button', { name: /Library/i }));
    expect(within(leftDialog).getByRole('button', { name: /^Topics$/i })).toBeInTheDocument();
  });

  it('truncates mobile Messages unread badge to 9+ when unreadMessagesCount exceeds 9', async () => {
    mqControl = mockCompactMatchMedia(true);
    const manyUnread: Conversation[] = Array.from({ length: 12 }, (_, idx) => ({
      id: `conv-${idx}`,
      unread: true,
      accounts: [makeAccount({ id: `sender-${idx}`, username: `user${idx}`, acct: `user${idx}` })],
      last_status: null,
    }));
    vi.spyOn(DemoMastodonClient.prototype, 'getConversations').mockResolvedValue({
      items: manyUnread,
      nextMaxId: null,
    });

    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const mobileNav = screen.getByRole('navigation', { name: /Mobile navigation/i });
    const messagesBtn = within(mobileNav).getByRole('button', { name: /Messages/i });
    await waitFor(
      () => {
        expect(messagesBtn.querySelector('.mobile-nav-dot')).toHaveTextContent('9+');
      },
      { timeout: 4000 },
    );
    expect(messagesBtn).toHaveAccessibleName(/Messages \(12 unread\)/i);
  });

  it('preserves the three-item guest mobile bottom bar (Home, Explore, Settings)', async () => {
    mqControl = mockCompactMatchMedia(true);
    const publicSession: AuthSession = {
      id: 'public:hachyderm.io',
      instance: 'hachyderm.io',
      accessToken: null,
      mode: 'public',
      account: null,
    };
    localStorage.setItem(SESSIONS_KEY, JSON.stringify([publicSession]));
    localStorage.setItem(ACTIVE_SESSION_KEY, publicSession.id);
    fetchSpy = mockMastodonFetch({ 'hachyderm.io': null });

    render(<App />);
    const mobileNav = await screen.findByRole('navigation', { name: /Mobile navigation/i });
    const buttons = within(mobileNav).getAllByRole('button');
    expect(buttons.map((btn) => btn.textContent?.trim())).toEqual(['Home', 'Explore', 'Settings']);
  });

  it('closes the mobile LeftRail drawer on account switch and avoids focusing switcherToggleRef inside the closed drawer', async () => {
    mqControl = mockCompactMatchMedia(true);
    const sessionA = makeOAuthSession('solarium.demo', makeAccount({ id: 'acc-a', username: 'alex', acct: 'alex', display_name: 'Alex A' }));
    const sessionB = makeOAuthSession('mastodon.social', makeAccount({ id: 'acc-b', username: 'maya', acct: 'maya', display_name: 'Maya B' }));
    localStorage.setItem(SESSIONS_KEY, JSON.stringify([sessionA, sessionB]));
    localStorage.setItem(ACTIVE_SESSION_KEY, sessionA.id);
    fetchSpy = mockMastodonFetch({
      'solarium.demo': sessionA.account,
      'mastodon.social': sessionB.account,
    });

    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });
    expect(screen.getByText('solarium.demo')).toBeInTheDocument();

    const mobileMenuBtn = screen.getByRole('button', { name: /Open navigation menu and timeline filters/i });
    await user.click(mobileMenuBtn);

    const leftDialog = screen.getByRole('dialog', { name: 'Primary navigation and timeline controls' });
    expect(leftDialog).toHaveClass('left-rail', 'is-mobile-open');

    const switcherToggle = within(leftDialog).getByRole('button', { name: /Switch or add account/i });
    await user.click(switcherToggle);

    const group = within(leftDialog).getByRole('group', { name: /Connected accounts/i });
    const accountBBtn = within(group).getByText('@maya@mastodon.social').closest('button')!;
    await user.click(accountBBtn);

    // Drawer closes immediately and reveals the new account's timeline
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Primary navigation and timeline controls' })).not.toBeInTheDocument();
    });
    const leftAside = document.querySelector('aside.left-rail') as HTMLElement;
    expect(leftAside).not.toHaveClass('is-mobile-open');
    expect(await screen.findByText('mastodon.social')).toBeInTheDocument();

    // Focus must NOT land on switcherToggle inside the closed drawer; it returns safely to MobileMenuButton
    expect(switcherToggle).not.toHaveFocus();
    expect(leftAside.contains(document.activeElement)).toBe(false);
    expect(mobileMenuBtn).toHaveFocus();
  });

  it('still closes only the inline switcher and restores focus to switcherToggleRef on desktop account switch', async () => {
    mqControl = mockCompactMatchMedia(false);
    const sessionA = makeOAuthSession('solarium.demo', makeAccount({ id: 'acc-a', username: 'alex', acct: 'alex', display_name: 'Alex A' }));
    const sessionB = makeOAuthSession('mastodon.social', makeAccount({ id: 'acc-b', username: 'maya', acct: 'maya', display_name: 'Maya B' }));
    localStorage.setItem(SESSIONS_KEY, JSON.stringify([sessionA, sessionB]));
    localStorage.setItem(ACTIVE_SESSION_KEY, sessionA.id);
    fetchSpy = mockMastodonFetch({
      'solarium.demo': sessionA.account,
      'mastodon.social': sessionB.account,
    });

    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const leftRail = screen.getByRole('complementary', { name: 'Primary navigation and timeline controls' });
    const switcherToggle = within(leftRail).getByRole('button', { name: /Switch or add account/i });
    await user.click(switcherToggle);

    const group = within(leftRail).getByRole('group', { name: /Connected accounts/i });
    const accountBBtn = within(group).getByText('@maya@mastodon.social').closest('button')!;
    await user.click(accountBBtn);

    await waitFor(() => {
      expect(screen.queryByRole('group', { name: /Connected accounts/i })).not.toBeInTheDocument();
    });
    expect(await screen.findByText('mastodon.social')).toBeInTheDocument();
    expect(switcherToggle).toHaveFocus();
  });
});
