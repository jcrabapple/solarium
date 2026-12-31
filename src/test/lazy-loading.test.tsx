import { Suspense, lazy } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { COMPACT_VIEWPORT_QUERY } from '../utils/useCompactViewport';

describe('Lazy loading, demo session restore, and keyboard shortcuts', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('restores a persisted demo session from localStorage by dynamically importing mockClient', async () => {
    const persistedDemoSession = {
      id: 'demo:solarium.demo',
      instance: 'solarium.demo',
      accessToken: 'demo-token',
      mode: 'demo',
      account: null,
      instanceInfo: null,
    };
    localStorage.setItem('solarium:sessions:v1', JSON.stringify([persistedDemoSession]));
    localStorage.setItem('solarium:active-session:v1', persistedDemoSession.id);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
      expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
    });
    expect(screen.getByText(/3 grouped boosts/i)).toBeInTheDocument();
  });

  it('restores a persisted demo session from legacy solis:* localStorage keys', async () => {
    const legacyDemoSession = {
      id: 'demo:solarium.demo',
      instance: 'solarium.demo',
      accessToken: 'demo-token',
      mode: 'demo',
      account: null,
      instanceInfo: null,
    };
    localStorage.setItem('solis:sessions:v1', JSON.stringify([legacyDemoSession]));
    localStorage.setItem('solis:active-session:v1', legacyDemoSession.id);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
      expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
    });
    expect(screen.getByText(/3 grouped boosts/i)).toBeInTheDocument();
  });

  it('supports global keyboard shortcuts (n, ?, /, Escape) with lazy-loaded modals and inspector', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
      expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
    });

    // `n` opens lazy ComposerModal, Escape closes it
    await user.keyboard('n');
    expect(await screen.findByRole('dialog', { name: /New Post/i })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    // `?` opens lazy ShortcutsModal, Escape closes it
    await user.keyboard('?');
    expect(await screen.findByRole('dialog', { name: /Keyboard Shortcuts/i })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Keyboard Shortcuts/i })).not.toBeInTheDocument();
    });

    // `/` focuses the search input in RightRail
    await user.keyboard('/');
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByLabelText(/Search posts, people, and hashtags/i));
    });
    (document.activeElement as HTMLElement).blur();

    // Opening a post loads lazy ContextualInspector and Escape closes it
    const firstCard = screen.getAllByRole('article')[0];
    await user.click(within(firstCard).getByRole('button', { name: /^Open thread by/i }));
    expect(await screen.findByRole('region', { name: /Thread Inspector/i })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Thread Inspector/i })).not.toBeInTheDocument();
    });
  });

  it('catches lazy chunk load failures cleanly inside ErrorBoundary', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const BrokenLazyView = lazy(() =>
      Promise.reject(new Error('Failed to fetch dynamically imported module')),
    );

    render(
      <ErrorBoundary>
        <Suspense fallback={<div>Loading…</div>}>
          <BrokenLazyView />
        </Suspense>
      </ErrorBoundary>,
    );

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument();
    expect(screen.getByText(/Failed to fetch dynamically imported module/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Try again/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Return Home/i })).toBeInTheDocument();

    consoleErrorSpy.mockRestore();
  });

  it('defers mounting Quick Compose on compact viewports (<= 1180px) and in the mobile search drawer until resized to desktop', async () => {
    const origMatchMedia = window.matchMedia;
    let matches = true;
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    window.matchMedia = vi.fn().mockImplementation((query: string) => {
      const isCompactQuery = query === COMPACT_VIEWPORT_QUERY;
      return {
        get matches() {
          return isCompactQuery ? matches : false;
        },
        media: query,
        onchange: null,
        addListener: (cb: ((event: MediaQueryListEvent) => void) | null) => {
          if (isCompactQuery && cb) listeners.add(cb);
        },
        removeListener: (cb: ((event: MediaQueryListEvent) => void) | null) => {
          if (isCompactQuery && cb) listeners.delete(cb);
        },
        addEventListener: (type: string, cb: EventListenerOrEventListenerObject | null) => {
          if (isCompactQuery && type === 'change' && typeof cb === 'function') {
            listeners.add(cb as (event: MediaQueryListEvent) => void);
          }
        },
        removeEventListener: (type: string, cb: EventListenerOrEventListenerObject | null) => {
          if (isCompactQuery && type === 'change' && typeof cb === 'function') {
            listeners.delete(cb as (event: MediaQueryListEvent) => void);
          }
        },
        dispatchEvent: () => false,
      };
    });

    try {
      const user = userEvent.setup();
      render(<App />);

      await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
        expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
      });

      // Right-rail drawer is closed on compact viewport -> CompactComposer must not be mounted
      expect(screen.queryByLabelText(/Write a quick post/i)).not.toBeInTheDocument();

      // Opening the mobile Search & Discover drawer keeps Quick Compose unmounted
      const openDrawerButtons = screen.getAllByRole('button', { name: /Open search and discover/i });
      await user.click(openDrawerButtons[0]);
      expect(screen.queryByRole('region', { name: /Quick post composer/i })).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/Write a quick post/i)).not.toBeInTheDocument();

      // Resizing above 1180px mounts Quick Compose and lazy-loads CompactComposer on demand
      act(() => {
        matches = false;
        const event = { matches: false, media: COMPACT_VIEWPORT_QUERY } as MediaQueryListEvent;
        for (const listener of Array.from(listeners)) {
          listener(event);
        }
      });

      expect(await screen.findByLabelText(/Write a quick post/i)).toBeInTheDocument();
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });

  it('does not mount Quick Compose for guest (public) sessions', async () => {
    const publicSession = {
      id: 'public:mastodon.social',
      instance: 'mastodon.social',
      accessToken: null,
      mode: 'public',
      account: null,
      instanceInfo: null,
    };
    localStorage.setItem('solarium:sessions:v1', JSON.stringify([publicSession]));
    localStorage.setItem('solarium:active-session:v1', publicSession.id);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/v2/instance') || url.includes('/api/v1/instance')) {
        return new Response(
          JSON.stringify({ domain: 'mastodon.social', title: 'Mastodon', version: '4.3.0', description: '' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      render(<App />);
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: /Local Timeline/i })).toBeInTheDocument();
      });
      expect(screen.queryByRole('region', { name: /Quick post composer/i })).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/Write a quick post/i)).not.toBeInTheDocument();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
