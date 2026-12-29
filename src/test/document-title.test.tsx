import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { DemoMastodonClient } from '../api/mockClient';
import type { Account } from '../api/types';
import type { RouteState } from '../state/AppContext';
import { APP_TITLE, formatDocumentTitle, routeToTitle } from '../utils/routing';

function makeAccount(id: string, overrides: Partial<Account> = {}): Account {
  return {
    id,
    username: `user_${id}`,
    acct: `user_${id}@solarium.social`,
    display_name: `User ${id}`,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '<p>Bio</p>',
    url: `https://solarium.social/@user_${id}`,
    avatar: 'https://solarium.social/avatar.png',
    avatar_static: 'https://solarium.social/avatar.png',
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 5,
    statuses_count: 2,
    emojis: [],
    fields: [],
    ...overrides,
  };
}

describe('formatDocumentTitle & routeToTitle', () => {
  it('formats labels with topic first followed by app name and handles empty input', () => {
    expect(formatDocumentTitle('Home')).toBe(`Home — ${APP_TITLE}`);
    expect(formatDocumentTitle('  Sign   in  ')).toBe(`Sign in — ${APP_TITLE}`);
    expect(formatDocumentTitle('   ')).toBe(APP_TITLE);
  });

  it('maps all 16 RouteState variants to descriptive titles', () => {
    const cases: Array<[RouteState, string]> = [
      [{ view: 'home' }, 'Home — Solarium'],
      [{ view: 'notifications' }, 'Notifications — Solarium'],
      [{ view: 'messages' }, 'Messages — Solarium'],
      [{ view: 'local' }, 'Local Timeline — Solarium'],
      [{ view: 'federated' }, 'Federated Timeline — Solarium'],
      [{ view: 'explore' }, 'Explore — Solarium'],
      [{ view: 'search' }, 'Search — Solarium'],
      [{ view: 'bookmarks' }, 'Bookmarks — Solarium'],
      [{ view: 'favourites' }, 'Favourites — Solarium'],
      [{ view: 'lists' }, 'Lists — Solarium'],
      [{ view: 'list', listId: 'list-1', title: 'Design & Craft' }, 'Design & Craft — Solarium'],
      [{ view: 'topics' }, 'Topics — Solarium'],
      [{ view: 'tag', tag: 'Accessibility' }, '#Accessibility — Solarium'],
      [{ view: 'profile', accountId: 'acc-1' }, 'Profile — Solarium'],
      [{ view: 'thread', statusId: 'st-1' }, 'Thread — Solarium'],
      [{ view: 'settings' }, 'Settings — Solarium'],
    ];

    for (const [route, expected] of cases) {
      expect(routeToTitle(route)).toBe(expected);
    }

    expect(
      routeToTitle({ view: 'thread', statusId: 'st-1' }, { threadAuthor: 'Elena Rostova' }),
    ).toBe('Thread by Elena Rostova — Solarium');
  });

  it('handles dynamic search queries, empty/whitespace queries, and long query truncation', () => {
    expect(routeToTitle({ view: 'search', query: 'mastodon 5.0' })).toBe(
      'Search: mastodon 5.0 — Solarium',
    );
    expect(routeToTitle({ view: 'search', query: '' })).toBe('Search — Solarium');
    expect(routeToTitle({ view: 'search', query: '   \t\n  ' })).toBe('Search — Solarium');

    const longQuery = 'accessibility '.repeat(10).trim();
    const title = routeToTitle({ view: 'search', query: longQuery });
    expect(title).toMatch(/^Search: .+… — Solarium$/);
    expect(title.length).toBeLessThan(longQuery.length);
  });

  it('resolves list titles from route.title, lists metadata, or List fallback', () => {
    const lists = [
      { id: 'list-1', title: 'Design & Craft' },
      { id: 'list-2', title: 'Fediverse Builders' },
    ];

    expect(
      routeToTitle({ view: 'list', listId: 'list-1', title: 'Custom Title' }, { lists }),
    ).toBe('Custom Title — Solarium');

    expect(
      routeToTitle({ view: 'list', listId: 'list-2' }, { lists }),
    ).toBe('Fediverse Builders — Solarium');

    expect(
      routeToTitle({ view: 'list', listId: 'list-2', title: '   ' }, { lists }),
    ).toBe('Fediverse Builders — Solarium');

    expect(routeToTitle({ view: 'list', listId: 'unknown' }, { lists })).toBe('List — Solarium');
    expect(routeToTitle({ view: 'list', listId: 'list-1' })).toBe('List — Solarium');
  });

  it('normalizes hashtags and trims long profile names', () => {
    expect(routeToTitle({ view: 'tag', tag: '#Fediverse' })).toBe('#Fediverse — Solarium');
    expect(routeToTitle({ view: 'tag', tag: '   ' })).toBe('Hashtag — Solarium');

    expect(
      routeToTitle({ view: 'profile', accountId: 'acc-1' }, { profileName: 'Samira Osei' }),
    ).toBe('Samira Osei — Solarium');
    expect(
      routeToTitle({ view: 'profile', accountId: 'acc-1' }, { profileName: '   ' }),
    ).toBe('Profile — Solarium');

    const longName = 'A Very Long Display Name '.repeat(6).trim();
    const profileTitle = routeToTitle(
      { view: 'profile', accountId: 'acc-1' },
      { profileName: longName },
    );
    expect(profileTitle).toMatch(/… — Solarium$/);
    expect(profileTitle.length).toBeLessThan(longName.length);
  });
});

describe('App document.title synchronization', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
    document.title = 'Solarium — Mastodon 5.0 Client';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('syncs document.title across AuthScreen, route clicks, and browser popstate transitions', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Initial unauthenticated AuthScreen
    expect(await screen.findByText(/A calm, sunlit room for the Fediverse/i)).toBeInTheDocument();
    expect(document.title).toBe('Sign in — Solarium');

    // Launch Demo mode -> Home
    await user.click(screen.getByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });
    expect(document.title).toBe('Home — Solarium');

    // Navigate via LeftRail clicks
    await user.click(screen.getAllByRole('button', { name: /^Explore$/i })[0]);
    await waitFor(() => {
      expect(document.title).toBe('Explore — Solarium');
    });

    await user.click(screen.getAllByRole('button', { name: /^Settings$/i })[0]);
    await waitFor(() => {
      expect(document.title).toBe('Settings — Solarium');
    });

    // Browser history popstate transitions (search, hashtag, list, profile)
    act(() => {
      window.history.pushState({}, '', '/search?q=accessibility');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => {
      expect(document.title).toBe('Search: accessibility — Solarium');
    });

    act(() => {
      window.history.pushState({}, '', '/tags/Design');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => {
      expect(document.title).toBe('#Design — Solarium');
    });

    act(() => {
      window.history.pushState({}, '', '/lists/list-design');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => {
      expect(document.title).toBe('Design & Craft — Solarium');
    });
  }, 15000);

  it('refines profile title with display_name, falls back to @acct, and ignores stale async account responses', async () => {
    const user = userEvent.setup();

    let resolveFirst!: (acc: Account) => void;
    const firstPromise = new Promise<Account>((resolve) => {
      resolveFirst = resolve;
    });

    const getAccountSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'getAccount')
      .mockImplementation((id: string) => {
        if (id === 'acc-slow') return firstPromise;
        if (id === 'acc-handle-only') {
          return Promise.resolve(
            makeAccount('acc-handle-only', {
              display_name: '   ',
              acct: 'lin@typo.social',
            }),
          );
        }
        return Promise.resolve(
          makeAccount(id, {
            display_name: 'Samira Osei',
            acct: 'samira@solarium.social',
          }),
        );
      });

    render(<App />);
    await screen.findByText(/A calm, sunlit room for the Fediverse/i);
    await user.click(screen.getByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await waitFor(() => {
      expect(document.title).toBe('Home — Solarium');
    });

    // Navigate to a profile with a display_name
    act(() => {
      window.history.pushState({}, '', '/profile/acc-samira');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => {
      expect(document.title).toBe('Samira Osei — Solarium');
    });

    // Navigate to a slow profile, then immediately switch to a handle-only profile before slow resolves
    act(() => {
      window.history.pushState({}, '', '/profile/acc-slow');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => {
      expect(document.title).toBe('Profile — Solarium');
    });
    expect(getAccountSpy).toHaveBeenCalledWith('acc-slow');

    act(() => {
      window.history.pushState({}, '', '/profile/acc-handle-only');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => {
      expect(document.title).toBe('@lin@typo.social — Solarium');
    });

    // Resolve the stale acc-slow request and verify it does not overwrite the active profile title
    await act(async () => {
      resolveFirst(
        makeAccount('acc-slow', {
          display_name: 'Stale User',
          acct: 'stale@example.com',
        }),
      );
      await firstPromise;
    });
    expect(document.title).toBe('@lin@typo.social — Solarium');
  }, 15000);
});
