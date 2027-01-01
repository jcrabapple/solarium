import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { RestMastodonClient } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import type { Account, Status, Tag } from '../api/types';
import { pathToRoute, routeToPath } from '../utils/routing';
import {
  clearRecentSearches,
  loadRecentSearches,
  removeRecentSearch,
  saveRecentSearch,
} from '../utils/recentSearches';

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

describe('Dedicated /search page, routing, pagination, and RightRail upgrades', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
  });

  describe('routing utilities', () => {
    it('maps /search with q and tab query parameters cleanly', () => {
      expect(routeToPath({ view: 'search' })).toBe('/search');
      expect(routeToPath({ view: 'search', query: 'design', tab: 'all' })).toBe('/search?q=design');
      expect(routeToPath({ view: 'search', query: 'design', tab: 'posts' })).toBe(
        '/search?q=design&tab=posts',
      );
      expect(routeToPath({ view: 'search', query: 'a11y', tab: 'accounts' })).toBe(
        '/search?q=a11y&tab=accounts',
      );
      expect(routeToPath({ view: 'search', query: 'fediverse', tab: 'hashtags' })).toBe(
        '/search?q=fediverse&tab=hashtags',
      );

      expect(pathToRoute('/search', true, '?q=design&tab=posts')).toEqual({
        view: 'search',
        query: 'design',
        tab: 'posts',
      });
      expect(pathToRoute('/search?q=accessibility&tab=accounts', false)).toEqual({
        view: 'search',
        query: 'accessibility',
        tab: 'accounts',
      });
      expect(pathToRoute('/search', true, '?q=hello&tab=invalid')).toEqual({
        view: 'search',
        query: 'hello',
        tab: 'all',
      });
      expect(pathToRoute('/search', false, '')).toEqual({
        view: 'search',
        tab: 'all',
      });
    });
  });

  describe('recentSearches localStorage persistence', () => {
    it('persists up to 10 unique queries per session, supports single delete and clear all', () => {
      const s1 = 'demo:solarium.demo';
      const s2 = 'public:mastodon.social';

      for (let i = 1; i <= 12; i += 1) {
        saveRecentSearch(s1, `query-${i}`);
      }
      const list = loadRecentSearches(s1);
      expect(list).toHaveLength(10);
      expect(list[0]).toBe('query-12');
      expect(list[9]).toBe('query-3');

      // Duplicate (case-insensitive) moves to front without increasing count
      saveRecentSearch(s1, 'QUERY-5');
      expect(loadRecentSearches(s1)[0]).toBe('QUERY-5');
      expect(loadRecentSearches(s1)).toHaveLength(10);

      // Scoped per session
      saveRecentSearch(s2, 'public-query');
      expect(loadRecentSearches(s2)).toEqual(['public-query']);
      expect(loadRecentSearches(s1)).not.toContain('public-query');

      // Remove single item
      removeRecentSearch(s1, 'QUERY-5');
      expect(loadRecentSearches(s1)).not.toContain('QUERY-5');
      expect(loadRecentSearches(s1)).toHaveLength(9);

      // Clear all
      clearRecentSearches(s1);
      expect(loadRecentSearches(s1)).toEqual([]);
      expect(loadRecentSearches(s2)).toEqual(['public-query']);
    });
  });

  describe('API client search pagination', () => {
    it('RestMastodonClient.search forwards limit and offset and omits resolve for public sessions', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => JSON.stringify({ accounts: [], statuses: [], hashtags: [] }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const authedClient = new RestMastodonClient('mastodon.social', 'secret-token');
      await authedClient.search('design', { type: 'statuses', limit: 20, offset: 20 });
      const authedUrl = String(fetchMock.mock.calls[0][0]);
      expect(authedUrl).toContain('/api/v2/search?');
      expect(authedUrl).toContain('q=design');
      expect(authedUrl).toContain('type=statuses');
      expect(authedUrl).toContain('limit=20');
      expect(authedUrl).toContain('offset=20');
      expect(authedUrl).toContain('resolve=true');

      const publicClient = new RestMastodonClient('mastodon.social', null);
      await publicClient.search('design', { type: 'accounts', limit: 20, offset: 40 });
      const publicUrl = String(fetchMock.mock.calls[1][0]);
      expect(publicUrl).toContain('type=accounts');
      expect(publicUrl).toContain('limit=20');
      expect(publicUrl).toContain('offset=40');
      expect(publicUrl).not.toContain('resolve=');
    });

    it('DemoMastodonClient.search paginates with type, limit, and offset without duplicates', async () => {
      const demo = new DemoMastodonClient();
      const page1 = await demo.search('e', { type: 'statuses', limit: 2, offset: 0 });
      const page2 = await demo.search('e', { type: 'statuses', limit: 2, offset: 2 });

      expect(page1.statuses).toHaveLength(2);
      expect(page1.accounts).toHaveLength(0);
      expect(page1.hashtags).toHaveLength(0);
      expect(page2.statuses.length).toBeGreaterThan(0);

      const ids1 = new Set(page1.statuses.map((s) => s.id));
      for (const s of page2.statuses) {
        expect(ids1.has(s.id)).toBe(false);
      }
    });
  });

  describe('SearchView & RightRail end-to-end flows', () => {
    it('restores query and Posts tab from /search?q=design&tab=posts and supports Back/Forward', async () => {
      seedDemoSession();
      window.history.replaceState({}, '', '/search?q=design&tab=posts');
      const user = userEvent.setup();
      render(<App />);

      const postsTab = await screen.findByRole('tab', { name: 'Posts' });
      expect(postsTab).toHaveAttribute('aria-selected', 'true');

      const searchInput = screen.getByLabelText('Search posts, accounts, and hashtags', {
        selector: '#search-page-input',
      }) as HTMLInputElement;
      expect(searchInput.value).toBe('design');

      // Full StatusCard renders with interactive action buttons (Reply, Boost, Favorite, Bookmark)
      await waitFor(() => {
        expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
      });
      const firstCard = screen.getAllByRole('article')[0];
      const bookmarkBtn = within(firstCard).getByRole('button', { name: /bookmark/i });
      const wasPressed = bookmarkBtn.getAttribute('aria-pressed');
      await user.click(bookmarkBtn);
      await waitFor(() => {
        expect(bookmarkBtn).toHaveAttribute(
          'aria-pressed',
          wasPressed === 'true' ? 'false' : 'true',
        );
      });

      // Switch to Accounts tab via keyboard ArrowRight
      postsTab.focus();
      await user.keyboard('{ArrowRight}');
      const accountsTab = screen.getByRole('tab', { name: 'Accounts' });
      expect(accountsTab).toHaveAttribute('aria-selected', 'true');
      expect(window.location.search).toContain('tab=accounts');

      // Account rows render following, followers, and posts counts
      await waitFor(() => {
        expect(screen.getAllByText(/\bfollowing\b/i).length).toBeGreaterThan(0);
      });
      const accountsPanel = screen.getByRole('tabpanel', { name: 'Accounts' });
      expect(within(accountsPanel).getAllByText(/\bfollowing\b/i).length).toBeGreaterThan(0);
      expect(within(accountsPanel).getAllByText(/\bfollowers\b/i).length).toBeGreaterThan(0);
      expect(within(accountsPanel).getAllByText(/\bposts\b/i).length).toBeGreaterThan(0);

      // Simulate browser Back to Posts tab
      window.history.replaceState(
        {
          solarium: true,
          route: { view: 'search', query: 'design', tab: 'posts' },
          inspectorStack: [],
          lightbox: false,
        },
        '',
        '/search?q=design&tab=posts',
      );
      fireEvent(
        window,
        new PopStateEvent('popstate', {
          state: {
            solarium: true,
            route: { view: 'search', query: 'design', tab: 'posts' },
            inspectorStack: [],
            lightbox: false,
          },
        }),
      );
      await waitFor(() => {
        expect(screen.getByRole('tab', { name: 'Posts' })).toHaveAttribute('aria-selected', 'true');
      });
    }, 15_000);

    it('upgrades RightRail popover with plain-text excerpts, CW protection, Enter submit, View all results, and recent queries', async () => {
      seedDemoSession();
      const user = userEvent.setup();

      // Spy on DemoMastodonClient.prototype.search to include a CW status and a normal status
      const originalSearch = DemoMastodonClient.prototype.search;
      const cwStatus: Status = {
        id: 'cw-test-status',
        created_at: new Date(Date.now() - 120_000).toISOString(),
        edited_at: null,
        in_reply_to_id: null,
        in_reply_to_account_id: null,
        sensitive: true,
        spoiler_text: 'Plot spoiler ahead',
        visibility: 'public',
        language: 'en',
        uri: 'https://solarium.demo/statuses/cw-test',
        url: 'https://solarium.demo/statuses/cw-test',
        replies_count: 0,
        reblogs_count: 0,
        favourites_count: 0,
        content: '<p>Secret hidden body text that must not leak</p>',
        reblog: null,
        account: {
          id: 'elena',
          username: 'elena',
          acct: 'elena@typo.social',
          display_name: 'Elena',
          locked: false,
          bot: false,
          created_at: '2023-01-01T00:00:00Z',
          note: '<p>Designer</p>',
          url: 'https://typo.social/@elena',
          avatar: '',
          avatar_static: '',
          header: '',
          header_static: '',
          followers_count: 100,
          following_count: 50,
          statuses_count: 20,
          emojis: [],
          fields: [],
        },
        media_attachments: [],
        mentions: [],
        tags: [],
        emojis: [],
        card: null,
        poll: null,
      };
      const normalStatus: Status = {
        ...cwStatus,
        id: 'normal-test-status',
        sensitive: false,
        spoiler_text: '',
        content: '<p>Exploring <strong>typography</strong> and design systems today.</p>',
      };

      vi.spyOn(DemoMastodonClient.prototype, 'search').mockImplementation(async function (
        this: DemoMastodonClient,
        q,
        opts,
      ) {
        if (q.toLowerCase() === 'spoilercheck') {
          return { accounts: [], hashtags: [], statuses: [cwStatus, normalStatus] };
        }
        return originalSearch.call(this, q, opts);
      });

      render(<App />);

      const rightSearchInput = await screen.findByPlaceholderText(
        'Search people, #tags, posts (/)',
      );
      await user.type(rightSearchInput, 'spoilercheck');

      // Wait for debounced search results in RightRail popover
      const resultsRegion = await screen.findByRole('region', { name: 'Search results' });
      await waitFor(() => {
        expect(within(resultsRegion).getByText(/Content warning: Plot spoiler ahead/)).toBeInTheDocument();
      });

      // CW body text must stay hidden when autoExpandCW is false
      expect(within(resultsRegion).queryByText(/Secret hidden body text/)).not.toBeInTheDocument();
      // Normal status shows plain-text excerpt without HTML tags or titleless "Post by"
      expect(
        within(resultsRegion).getByText(/Exploring typography and design systems today\./),
      ).toBeInTheDocument();
      expect(within(resultsRegion).queryByText(/Post by @elena/)).not.toBeInTheDocument();

      // Clicking "View all results" navigates to /search?q=spoilercheck
      await user.click(within(resultsRegion).getByRole('button', { name: /view all results/i }));

      await waitFor(() => {
        expect(window.location.pathname).toBe('/search');
        expect(window.location.search).toBe('?q=spoilercheck');
      });

      // RightRail quick search is hidden on /search to avoid duplicate desktop search inputs
      expect(document.getElementById('solarium-search')).toBeNull();

      // Recent search persisted in localStorage and shown when focusing empty RightRail input on non-search routes
      expect(loadRecentSearches('demo:solarium.demo')).toContain('spoilercheck');
      window.history.replaceState(
        {
          solarium: true,
          route: { view: 'home' },
          inspectorStack: [],
          lightbox: false,
        },
        '',
        '/',
      );
      fireEvent(
        window,
        new PopStateEvent('popstate', {
          state: {
            solarium: true,
            route: { view: 'home' },
            inspectorStack: [],
            lightbox: false,
          },
        }),
      );
      const restoredRightSearchInput = await screen.findByPlaceholderText(
        'Search people, #tags, posts (/)',
      );
      await user.click(restoredRightSearchInput);
      const recentRegion = await screen.findByRole('region', { name: 'Recent searches' });
      expect(within(recentRegion).getByText('spoilercheck')).toBeInTheDocument();

      // Remove single recent item
      await user.click(
        within(recentRegion).getByRole('button', {
          name: 'Remove "spoilercheck" from recent searches',
        }),
      );
      expect(loadRecentSearches('demo:solarium.demo')).not.toContain('spoilercheck');
    }, 15_000);

    it('paginates with Load more using incremented offset and deduplicates results', async () => {
      seedDemoSession();
      window.history.replaceState({}, '', '/search?q=pagination&tab=posts');
      const user = userEvent.setup();

      const makeStatus = (n: number): Status => ({
        id: `status-${n}`,
        created_at: new Date(Date.now() - n * 60_000).toISOString(),
        edited_at: null,
        in_reply_to_id: null,
        in_reply_to_account_id: null,
        sensitive: false,
        spoiler_text: '',
        visibility: 'public',
        language: 'en',
        uri: `https://solarium.demo/statuses/${n}`,
        url: `https://solarium.demo/statuses/${n}`,
        replies_count: 0,
        reblogs_count: 0,
        favourites_count: 0,
        content: `<p>Paginated post number ${n}</p>`,
        reblog: null,
        account: {
          id: 'elena',
          username: 'elena',
          acct: 'elena@typo.social',
          display_name: 'Elena',
          locked: false,
          bot: false,
          created_at: '2023-01-01T00:00:00Z',
          note: '',
          url: 'https://typo.social/@elena',
          avatar: '',
          avatar_static: '',
          header: '',
          header_static: '',
          followers_count: 10,
          following_count: 5,
          statuses_count: 25,
          emojis: [],
          fields: [],
        },
        media_attachments: [],
        mentions: [],
        tags: [],
        emojis: [],
        card: null,
        poll: null,
      });

      const page1 = Array.from({ length: 20 }, (_, i) => makeStatus(i + 1));
      // Page 2 contains a duplicate (status-20) plus 2 unique items (status-21, status-22)
      const page2 = [makeStatus(20), makeStatus(21), makeStatus(22)];

      const searchSpy = vi
        .spyOn(DemoMastodonClient.prototype, 'search')
        .mockImplementation(async (_q, opts) => {
          if (opts?.type === 'statuses' && (opts.offset ?? 0) === 0) {
            return { accounts: [] as Account[], hashtags: [] as Tag[], statuses: page1 };
          }
          if (opts?.type === 'statuses' && opts.offset === 20) {
            return { accounts: [] as Account[], hashtags: [] as Tag[], statuses: page2 };
          }
          return { accounts: [], hashtags: [], statuses: [] };
        });

      render(<App />);

      const loadMoreBtn = await screen.findByRole('button', { name: 'Load more' });
      expect(screen.getAllByRole('article')).toHaveLength(20);

      await user.click(loadMoreBtn);

      await waitFor(() => {
        expect(screen.getAllByRole('article')).toHaveLength(22);
      });
      expect(searchSpy).toHaveBeenCalledWith('pagination', {
        type: 'statuses',
        limit: 20,
        offset: 20,
      });
      // Since page2 returned 3 < 20 items, Load more disappears
      expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    }, 15_000);

    it('shows a clear empty-state explanation when server search fails or disables full-text search', async () => {
      seedDemoSession();
      window.history.replaceState({}, '', '/search?q=unavailable&tab=posts');

      vi.spyOn(DemoMastodonClient.prototype, 'search').mockRejectedValue(
        new Error('Full-text search is disabled on this server'),
      );

      render(<App />);

      await waitFor(() => {
        const alert = screen.getByRole('alert');
        expect(alert).toHaveTextContent(/Full-text search is disabled on this server/i);
        expect(within(alert).getByRole('button', { name: /Retry/i })).toBeInTheDocument();
      });
    }, 15_000);

    it('hides #solarium-search on /search and focuses #search-page-input when pressing /', async () => {
      seedDemoSession();
      window.history.replaceState({}, '', '/search');
      const user = userEvent.setup();
      render(<App />);

      const pageSearchInput = (await screen.findByLabelText('Search posts, accounts, and hashtags', {
        selector: '#search-page-input',
      })) as HTMLInputElement;
      expect(document.getElementById('solarium-search')).toBeNull();

      // Pressing `/` on /search focuses #search-page-input
      pageSearchInput.blur();
      expect(document.activeElement).not.toBe(pageSearchInput);
      await user.keyboard('/');
      expect(document.activeElement).toBe(pageSearchInput);

      // Even on compact viewports, `/` on /search focuses #search-page-input without opening mobile search drawer
      const originalInnerWidth = window.innerWidth;
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: 900,
      });
      try {
        pageSearchInput.blur();
        await user.keyboard('/');
        expect(document.activeElement).toBe(pageSearchInput);
        expect(document.getElementById('solarium-search')).toBeNull();
      } finally {
        Object.defineProperty(window, 'innerWidth', {
          configurable: true,
          writable: true,
          value: originalInnerWidth,
        });
      }
    }, 15_000);
  });
});
