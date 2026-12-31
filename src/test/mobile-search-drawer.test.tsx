import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { COMPACT_VIEWPORT_QUERY } from '../utils/useCompactViewport';

interface ControlledMediaQuery {
  setCompact: (compact: boolean) => void;
  restore: () => void;
}

function mockCompactMatchMedia(initialCompact: boolean): ControlledMediaQuery {
  const originalMatchMedia = window.matchMedia;
  let matches = initialCompact;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();

  window.matchMedia = ((query: string) => {
    const isCompactQuery = query === COMPACT_VIEWPORT_QUERY;
    const mql: MediaQueryList = {
      get matches() {
        return isCompactQuery ? matches : false;
      },
      media: query,
      onchange: null,
      addListener: (cb) => {
        if (isCompactQuery && cb) listeners.add(cb);
      },
      removeListener: (cb) => {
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
    return mql;
  }) as typeof window.matchMedia;

  return {
    setCompact(nextCompact: boolean) {
      if (matches === nextCompact) return;
      matches = nextCompact;
      const event = { matches: nextCompact, media: COMPACT_VIEWPORT_QUERY } as MediaQueryListEvent;
      for (const listener of Array.from(listeners)) {
        listener(event);
      }
    },
    restore() {
      window.matchMedia = originalMatchMedia;
    },
  };
}

async function launchDemo(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  const demoBtn = await screen.findByRole('button', { name: /Try interactive demo/i });
  await user.click(demoBtn);
  await waitFor(() => {
    expect(document.getElementById('main-timeline')).toBeInTheDocument();
  });
}

describe('Mobile Search & Discover drawer focus', () => {
  let mqControl: ControlledMediaQuery | null = null;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    mqControl?.restore();
    mqControl = null;
  });

  it('hides Quick Compose and Shortcuts (?) in the mobile Search & Discover drawer and surfaces expanded Trending beneath Search', async () => {
    mqControl = mockCompactMatchMedia(true);
    const user = userEvent.setup();
    await launchDemo(user);

    const mobileSearchBtn = screen.getByRole('button', { name: /Open search and discover/i });
    await user.click(mobileSearchBtn);

    const drawer = screen.getByRole('dialog', { name: 'Companion dashboard' });
    expect(within(drawer).getByText('Search & Discover')).toBeInTheDocument();

    const searchInput = within(drawer).getByRole('searchbox', {
      name: /Search posts, people, and hashtags/i,
    });
    expect(searchInput).toHaveAttribute('placeholder', 'Search people, #tags, posts');

    // Quick Compose and desktop Shortcuts (?) must not render inside the mobile drawer
    expect(within(drawer).queryByRole('region', { name: 'Quick post composer' })).not.toBeInTheDocument();
    expect(within(drawer).queryByText('Quick Compose')).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: /Full editor/i })).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: /Shortcuts \(\?\)/i })).not.toBeInTheDocument();

    // Trending is expanded directly beneath Search and the theme switcher remains accessible
    const trendingRegion = within(drawer).getByRole('region', { name: 'Trending topics' });
    const trendingToggle = within(trendingRegion).getByRole('button', { name: /Trending/i });
    expect(trendingToggle).toHaveAttribute('aria-expanded', 'true');

    // Verify Trending directly follows the search area wrapper
    const searchRegionWrapper = searchInput.closest('form')?.parentElement;
    expect(searchRegionWrapper?.nextElementSibling).toBe(trendingRegion);

    // Wait for mock trending tags to populate
    expect(await within(trendingRegion).findByRole('button', { name: /Photography/i })).toBeInTheDocument();

    // Appearance theme switcher stays in the drawer footer
    const themeTrigger = within(drawer).getByRole('button', { name: /Sunroom/i });
    expect(themeTrigger).toHaveAttribute('aria-haspopup', 'menu');

    // Resizing above 1180px restores the full desktop right rail
    act(() => {
      mqControl!.setCompact(false);
    });

    const rightRail = document.querySelector('aside.right-rail') as HTMLElement;
    expect(within(rightRail).getByRole('region', { name: 'Quick post composer' })).toBeInTheDocument();
    expect(within(rightRail).getByRole('button', { name: /Scheduled/i })).toBeInTheDocument();
    expect(within(rightRail).getByRole('button', { name: /Drafts/i })).toBeInTheDocument();
    expect(within(rightRail).getByRole('button', { name: /Full editor/i })).toBeInTheDocument();
    expect(within(rightRail).getByRole('button', { name: /Shortcuts \(\?\)/i })).toBeInTheDocument();
    expect(
      within(rightRail).getByRole('searchbox', { name: /Search posts, people, and hashtags/i }),
    ).toHaveAttribute('placeholder', 'Search people, #tags, posts (/)');
  });

  it('preserves Quick Compose and Shortcuts (?) on desktop viewports and keeps mobile bottom bar Post button opening full composer with Drafts and Scheduled', async () => {
    mqControl = mockCompactMatchMedia(false);
    const user = userEvent.setup();
    await launchDemo(user);

    const rightRail = document.querySelector('aside.right-rail') as HTMLElement;
    expect(within(rightRail).getByRole('region', { name: 'Quick post composer' })).toBeInTheDocument();
    expect(within(rightRail).getByRole('button', { name: /Scheduled/i })).toBeInTheDocument();
    expect(within(rightRail).getByRole('button', { name: /Drafts/i })).toBeInTheDocument();
    expect(within(rightRail).getByRole('button', { name: /Full editor/i })).toBeInTheDocument();
    expect(within(rightRail).getByRole('button', { name: /Shortcuts \(\?\)/i })).toBeInTheDocument();

    // Switch to compact viewport and verify the persistent bottom bar Post button opens the full composer modal
    act(() => {
      mqControl!.setCompact(true);
    });

    const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    const postBtn = within(mobileNav).getByRole('button', { name: 'Compose new post' });
    await user.click(postBtn);

    const composerDialog = await screen.findByRole('dialog', { name: /New Post/i });
    expect(within(composerDialog).getByRole('button', { name: /Drafts/i })).toBeInTheDocument();
    expect(within(composerDialog).getByRole('button', { name: /Scheduled/i })).toBeInTheDocument();
  });
});
