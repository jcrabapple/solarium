import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { probeFullTextSearch } from '../api/capabilities';
import { RestMastodonClient } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import { pathToRoute, routeToPath } from '../utils/routing';
import { SEARCH_OPERATORS } from '../components/SearchView';

function seedDemoSession() {
  const session = {
    id: 'demo:solarium.demo',
    instance: 'solarium.demo',
    accessToken: 'demo-token',
    mode: 'demo',
  };
  localStorage.setItem('solarium:sessions:v1', JSON.stringify([session]));
  localStorage.setItem('solarium:active-session:v1', session.id);
}

function seedPublicSession() {
  const session = {
    id: 'public:example.social',
    instance: 'example.social',
    accessToken: null,
    mode: 'public',
    account: null,
  };
  localStorage.setItem('solarium:sessions:v1', JSON.stringify([session]));
  localStorage.setItem('solarium:active-session:v1', session.id);
}

function seedOAuthSession() {
  const session = {
    id: 'oauth:no-search.social:42',
    instance: 'no-search.social',
    accessToken: 'oauth-token',
    mode: 'oauth',
    account: null,
  };
  localStorage.setItem('solarium:sessions:v1', JSON.stringify([session]));
  localStorage.setItem('solarium:active-session:v1', session.id);
}

describe('Unified search operators & profile search handoff', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe('API client search parameters & guards', () => {
    it('forwards account_id and following when authenticated, and strips following & in:library when signed out', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => JSON.stringify({ accounts: [], statuses: [], hashtags: [] }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const authed = new RestMastodonClient('mastodon.social', 'secret-token');
      await authed.search('typography in:library', {
        type: 'statuses',
        account_id: 'acc-99',
        following: true,
        limit: 20,
      });
      const authedUrl = new URL(String(fetchMock.mock.calls[0][0]));
      expect(authedUrl.pathname).toBe('/api/v2/search');
      expect(authedUrl.searchParams.get('q')).toBe('typography in:library');
      expect(authedUrl.searchParams.get('account_id')).toBe('acc-99');
      expect(authedUrl.searchParams.get('following')).toBe('true');

      const guest = new RestMastodonClient('mastodon.social', null);
      await guest.search('typography in:library has:media', {
        type: 'statuses',
        account_id: 'acc-99',
        following: true,
      });
      const guestUrl = new URL(String(fetchMock.mock.calls[1][0]));
      expect(guestUrl.searchParams.get('q')).toBe('typography has:media');
      expect(guestUrl.searchParams.get('account_id')).toBe('acc-99');
      expect(guestUrl.searchParams.get('following')).toBeNull();
    });
  });

  describe('DemoMastodonClient operator & scope filtering', () => {
    it('filters statuses by account_id, following, from:, has:media, has:link, and has:poll', async () => {
      const demo = new DemoMastodonClient();
      const allPosts = await demo.search('e', { type: 'statuses', limit: 100 });
      expect(allPosts.statuses.length).toBeGreaterThan(0);

      // account_id filter
      const sampleAccountId = allPosts.statuses[0].account.id;
      const byAccount = await demo.search('e', {
        type: 'statuses',
        account_id: sampleAccountId,
        limit: 50,
      });
      expect(byAccount.statuses.length).toBeGreaterThan(0);
      expect(byAccount.statuses.every((s) => s.account.id === sampleAccountId)).toBe(true);

      // following filter
      const followingRes = await demo.search('e', {
        type: 'statuses',
        following: true,
        limit: 50,
      });
      expect(followingRes.statuses.length).toBeGreaterThan(0);
      const rels = await demo.getRelationships(
        Array.from(new Set(followingRes.statuses.map((s) => s.account.id))),
      );
      for (const r of rels) {
        expect(r.following).toBe(true);
      }

      // from: operator
      const sampleUsername = allPosts.statuses[0].account.username;
      const fromRes = await demo.search(`from:${sampleUsername}`, {
        type: 'statuses',
        limit: 50,
      });
      expect(fromRes.statuses.length).toBeGreaterThan(0);
      expect(
        fromRes.statuses.every((s) => s.account.username.toLowerCase() === sampleUsername.toLowerCase()),
      ).toBe(true);

      // has:media
      const mediaRes = await demo.search('has:media', { type: 'statuses', limit: 50 });
      expect(mediaRes.statuses.length).toBeGreaterThan(0);
      expect(mediaRes.statuses.every((s) => s.media_attachments.length > 0)).toBe(true);

      // has:poll
      const pollRes = await demo.search('has:poll', { type: 'statuses', limit: 50 });
      expect(pollRes.statuses.length).toBeGreaterThan(0);
      expect(pollRes.statuses.every((s) => Boolean(s.poll))).toBe(true);

      // has:link
      const linkRes = await demo.search('has:link', { type: 'statuses', limit: 50 });
      expect(linkRes.statuses.length).toBeGreaterThan(0);
      expect(
        linkRes.statuses.every(
          (s) =>
            Boolean(s.card) ||
            /<a\b(?![^>]*\b(?:mention|hashtag)\b)[^>]*href=/i.test(s.content),
        ),
      ).toBe(true);
    });
  });

  describe('URL routing serialization', () => {
    it('serializes and parses account_id, account_label, and following', () => {
      expect(
        routeToPath({
          view: 'search',
          tab: 'posts',
          accountId: 'elena',
          accountLabel: '@elena@typo.social',
          following: true,
          query: 'typography',
        }),
      ).toBe('/search?q=typography&tab=posts&account_id=elena&account_label=%40elena%40typo.social&following=true');

      expect(
        pathToRoute(
          '/search',
          true,
          '?q=typography&tab=posts&account_id=elena&account_label=%40elena%40typo.social&following=true',
        ),
      ).toEqual({
        view: 'search',
        query: 'typography',
        tab: 'posts',
        accountId: 'elena',
        accountLabel: '@elena@typo.social',
        following: true,
      });

      // Signed-out sessions ignore following=true
      expect(pathToRoute('/search', false, '?q=typography&following=true')).toEqual({
        view: 'search',
        query: 'typography',
        tab: 'all',
      });
    });
  });

  describe('probeFullTextSearch capability check', () => {
    it('returns false immediately when unauthenticated without calling search', async () => {
      const searchMock = vi.fn();
      const enabled = await probeFullTextSearch({ isAuthenticated: false, search: searchMock });
      expect(enabled).toBe(false);
      expect(searchMock).not.toHaveBeenCalled();
    });

    it('returns true when probe returns statuses and false when empty or rejected', async () => {
      const enabledClient = {
        isAuthenticated: true,
        search: vi.fn().mockResolvedValue({ accounts: [], hashtags: [], statuses: [{ id: '1' }] }),
      };
      expect(await probeFullTextSearch(enabledClient)).toBe(true);

      const disabledClient = {
        isAuthenticated: true,
        search: vi.fn().mockResolvedValue({ accounts: [], hashtags: [], statuses: [] }),
      };
      expect(await probeFullTextSearch(disabledClient)).toBe(false);

      const errorClient = {
        isAuthenticated: true,
        search: vi.fn().mockRejectedValue(new Error('403 Forbidden')),
      };
      expect(await probeFullTextSearch(errorClient)).toBe(false);
    });
  });

  describe('ProfileView & ContextualInspector handoff + SearchView operators', () => {
    it('launches account-scoped post search from ProfileView and lets user dismiss chip without losing query', async () => {
      seedDemoSession();
      const demo = new DemoMastodonClient();
      const allPosts = await demo.search('e', { type: 'statuses', limit: 5 });
      const targetAccount = allPosts.statuses[0].account;

      window.history.replaceState({}, '', `/profile/${targetAccount.id}`);
      const user = userEvent.setup();
      render(<App />);

      const searchPostsBtn = await screen.findByRole(
        'button',
        { name: /Search posts/i },
        { timeout: 5000 },
      );
      expect(searchPostsBtn).not.toBeDisabled();
      await user.click(searchPostsBtn);

      await waitFor(() => {
        expect(window.location.pathname).toBe('/search');
        expect(window.location.search).toContain('tab=posts');
        expect(window.location.search).toContain(`account_id=${targetAccount.id}`);
      });

      const chip = await screen.findByTestId('account-scope-chip');
      expect(chip).toHaveTextContent(`From @${targetAccount.acct}`);

      const searchInput = screen.getByLabelText('Search posts, accounts, and hashtags', {
        selector: '#search-page-input',
      }) as HTMLInputElement;
      await user.type(searchInput, 'design');
      expect(searchInput.value).toBe('design');

      // Dismissing account chip clears account_id while preserving input text
      await user.click(within(chip).getByRole('button', { name: 'Remove account scope' }));
      await waitFor(() => {
        expect(screen.queryByTestId('account-scope-chip')).not.toBeInTheDocument();
      });
      expect(searchInput.value).toBe('design');
      expect(window.location.search).not.toContain('account_id=');
    }, 15_000);

    it('inserts all 8 operator prefixes keeping focus in input, supports keyboard navigation, and toggles Following only', async () => {
      seedDemoSession();
      window.history.replaceState({}, '', '/search?tab=posts');
      const user = userEvent.setup();
      const searchSpy = vi.spyOn(DemoMastodonClient.prototype, 'search');

      render(<App />);

      const searchInput = (await screen.findByLabelText('Search posts, accounts, and hashtags', {
        selector: '#search-page-input',
      })) as HTMLInputElement;

      // Focusing input alone leaves Search Operators popout closed
      await user.click(searchInput);
      expect(screen.queryByRole('region', { name: 'Search operators' })).not.toBeInTheDocument();

      // Clicking Search options opens Search Operators popout
      await user.click(screen.getByRole('button', { name: /Search options/i }));
      const popout = await screen.findByRole('region', { name: 'Search operators' });

      // Clicking each of the 8 operator templates inserts its prefix and keeps focus in input
      for (const op of SEARCH_OPERATORS) {
        await user.clear(searchInput);
        const btn = within(popout).getByRole('button', { name: new RegExp(op.example, 'i') });
        await user.click(btn);
        expect(searchInput.value).toBe(op.prefix);
        expect(document.activeElement).toBe(searchInput);
      }

      // Keyboard navigation: ArrowDown from input -> operator button, ArrowRight -> next, Escape closes popout & returns focus
      await user.keyboard('{ArrowDown}');
      expect(document.activeElement?.textContent).toContain('from:user');
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement?.textContent).toContain('has:media');
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('region', { name: 'Search operators' })).not.toBeInTheDocument();
      expect(document.activeElement).toBe(searchInput);

      // Enable Following only and submit query
      await user.clear(searchInput);
      await user.type(searchInput, 'design');
      const followingBtn = screen.getByRole('button', { name: /Following only/i });
      await user.click(followingBtn);

      await waitFor(() => {
        expect(followingBtn).toHaveAttribute('aria-pressed', 'true');
        expect(window.location.search).toContain('following=true');
        expect(searchSpy).toHaveBeenCalledWith(
          'design',
          expect.objectContaining({
            type: 'statuses',
            following: true,
          }),
        );
      });
    }, 15_000);

    it('disables profile post search with tooltip and shows server-limit notice when signed out or search is disabled', async () => {
      // 1. Signed-out public session
      seedPublicSession();
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        const json = (data: unknown) =>
          new Response(JSON.stringify(data), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        if (url.pathname === '/api/v2/instance') {
          return json({
            domain: 'example.social',
            title: 'Example',
            version: '5.0.0',
            description: '',
            api_versions: { mastodon: 12 },
          });
        }
        return json([]);
      }) as typeof fetch;

      window.history.replaceState({}, '', '/search');
      const { unmount } = render(<App />);

      const notice = await screen.findByText(/only accounts and hashtags are searchable/i);
      expect(notice).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Following only/i })).toBeDisabled();

      unmount();

      // 2. Authenticated server where full-text search probe returns empty statuses
      localStorage.clear();
      seedOAuthSession();
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        const json = (data: unknown) =>
          new Response(JSON.stringify(data), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        if (url.pathname === '/api/v2/instance') {
          return json({
            domain: 'no-search.social',
            title: 'No Search',
            version: '4.5.0',
            description: '',
            api_versions: { mastodon: 7 },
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
            url: 'https://no-search.social/@jason',
            avatar: '',
            avatar_static: '',
            header: '',
            header_static: '',
            followers_count: 10,
            following_count: 10,
            statuses_count: 10,
            emojis: [],
            fields: [],
          });
        }
        if (url.pathname === '/api/v1/accounts/99') {
          return json({
            id: '99',
            username: 'elena',
            acct: 'elena@typo.social',
            display_name: 'Elena',
            locked: false,
            bot: false,
            created_at: '2024-01-01T00:00:00Z',
            note: '',
            url: 'https://typo.social/@elena',
            avatar: '',
            avatar_static: '',
            header: '',
            header_static: '',
            followers_count: 10,
            following_count: 10,
            statuses_count: 10,
            emojis: [],
            fields: [],
          });
        }
        if (url.pathname === '/api/v2/search') {
          return json({ accounts: [], statuses: [], hashtags: [] });
        }
        if (url.pathname === '/api/v2/notifications') {
          return json({ accounts: [], statuses: [], notification_groups: [] });
        }
        return json([]);
      }) as typeof fetch;

      window.history.replaceState({}, '', '/profile/99');
      render(<App />);

      const searchPostsBtn = await screen.findByRole('button', { name: /Search posts/i });
      await waitFor(() => {
        expect(searchPostsBtn).toBeDisabled();
      });
      expect(searchPostsBtn).toHaveAttribute('title', expect.stringMatching(/disabled on this server/i));
    }, 15_000);

    it('formats account-scoped subtitles as from:user@host and clears all filters in one click while preserving typed query', async () => {
      seedDemoSession();
      window.history.replaceState(
        {},
        '',
        '/search?q=typography&tab=posts&account_id=elena&account_label=%40elena%40typo.social&following=true',
      );
      const user = userEvent.setup();
      const { unmount } = render(<App />);

      expect(
        await screen.findByText('Results for “from:elena@typo.social typography” on solarium.demo'),
      ).toBeInTheDocument();
      expect(screen.queryByText(/from:@/)).not.toBeInTheDocument();
      expect(screen.getByText('2 filters active')).toBeInTheDocument();

      const searchInput = screen.getByLabelText('Search posts, accounts, and hashtags', {
        selector: '#search-page-input',
      }) as HTMLInputElement;
      await user.type(searchInput, ' draft');
      expect(searchInput.value).toBe('typography draft');

      await user.click(screen.getByRole('button', { name: 'Clear filters' }));

      await waitFor(() => {
        expect(screen.queryByTestId('account-scope-chip')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
        expect(screen.queryByText(/filters? active/i)).not.toBeInTheDocument();
      });
      expect(screen.getByRole('button', { name: /Following only/i })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      expect(window.location.search).not.toContain('account_id=');
      expect(window.location.search).not.toContain('following=true');
      expect(searchInput.value).toBe('typography draft');

      unmount();

      // Plain prose subtitle without a query keeps the leading @
      window.history.replaceState(
        {},
        '',
        '/search?tab=posts&account_id=elena&account_label=%40elena%40typo.social',
      );
      render(<App />);
      expect(
        await screen.findByText('Search posts from @elena@typo.social on solarium.demo'),
      ).toBeInTheDocument();
    }, 15_000);
  });
});
