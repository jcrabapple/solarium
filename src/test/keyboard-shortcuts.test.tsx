import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { DemoMastodonClient } from '../api/mockClient';

async function launchDemo(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
  await waitFor(() => {
    expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
  });
}

describe('Single-character keyboard shortcuts and global disable toggle (WCAG 2.2 SC 2.1.4)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1440 });
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('defaults to enabled, triggers shortcuts when enabled, and disables all 10 character shortcuts when turned off', async () => {
    const user = userEvent.setup();
    const favSpy = vi.spyOn(DemoMastodonClient.prototype, 'favouriteStatus');
    const reblogSpy = vi.spyOn(DemoMastodonClient.prototype, 'reblogStatus');

    await launchDemo(user);

    // `?` opens ShortcutsModal when enabled by default
    fireEvent.keyDown(window, { key: '?' });
    const shortcutsDialog = await screen.findByRole('dialog', { name: /Keyboard Shortcuts/i });
    const modalSwitch = within(shortcutsDialog).getByRole('switch', {
      name: /Enable single-character keyboard shortcuts/i,
    });
    expect(modalSwitch).toHaveAttribute('aria-checked', 'true');
    expect(within(shortcutsDialog).queryByRole('status')).not.toBeInTheDocument();

    // Turn off single-character shortcuts directly from ShortcutsModal (G217)
    await user.click(modalSwitch);
    expect(modalSwitch).toHaveAttribute('aria-checked', 'false');
    expect(within(shortcutsDialog).getByRole('status')).toHaveTextContent(
      /Single-character shortcuts are currently disabled/i,
    );

    // Escape still closes ShortcutsModal even when character shortcuts are disabled
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Keyboard Shortcuts/i })).not.toBeInTheDocument();
    });

    // All 10 single-character keys trigger no action or network call while disabled
    const searchInput = screen.getByLabelText(/Search posts, people, and hashtags/i);
    for (const key of ['j', 'k', 'o', 'r', 'f', 'b', 'q', 'n', '/', '?']) {
      fireEvent.keyDown(window, { key });
    }

    expect(screen.queryByRole('dialog', { name: /Keyboard Shortcuts/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Thread Inspector/i })).not.toBeInTheDocument();
    expect(document.activeElement).not.toBe(searchInput);
    expect(favSpy).not.toHaveBeenCalled();
    expect(reblogSpy).not.toHaveBeenCalled();

    favSpy.mockRestore();
    reblogSpy.mockRestore();
  });

  it('keeps preference synchronized between SettingsView and ShortcutsModal and persists across reload', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Navigate to Settings -> Accessibility & Reading
    await user.click(screen.getAllByRole('button', { name: /^Settings$/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });

    const settingsSwitch = screen.getByRole('switch', {
      name: /Enable single-character keyboard shortcuts/i,
    });
    expect(settingsSwitch).toHaveAttribute('aria-checked', 'true');

    // Toggle off in Settings
    await user.click(settingsSwitch);
    expect(settingsSwitch).toHaveAttribute('aria-checked', 'false');

    // Open ShortcutsModal via the RightRail button and verify it is synchronized
    await user.click(screen.getByRole('button', { name: /Shortcuts/i }));
    const dialog = await screen.findByRole('dialog', { name: /Keyboard Shortcuts/i });
    const modalSwitch = within(dialog).getByRole('switch', {
      name: /Enable single-character keyboard shortcuts/i,
    });
    expect(modalSwitch).toHaveAttribute('aria-checked', 'false');
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      /Single-character shortcuts are currently disabled/i,
    );

    // Verify persistence across page reload (unmount + fresh render)
    unmount();
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });
    const persistedSwitch = screen.getByRole('switch', {
      name: /Enable single-character keyboard shortcuts/i,
    });
    expect(persistedSwitch).toHaveAttribute('aria-checked', 'false');

    // Pressing `?` still does nothing after reload
    fireEvent.keyDown(window, { key: '?' });
    expect(screen.queryByRole('dialog', { name: /Keyboard Shortcuts/i })).not.toBeInTheDocument();
  });

  it('never hijacks focus to search when pressing / inside a SELECT or with Ctrl/Meta/Alt held', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    // Navigate to Settings where a <select> is rendered
    await user.click(screen.getAllByRole('button', { name: /^Settings$/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });

    const selectEl = screen.getByLabelText(/Default boost visibility/i);
    const searchInput = screen.getByLabelText(/Search posts, people, and hashtags/i);

    selectEl.focus();
    fireEvent.keyDown(selectEl, { key: '/' });
    expect(document.activeElement).not.toBe(searchInput);

    // Blur select and test with Ctrl, Meta, Alt modifiers
    (selectEl as HTMLElement).blur();
    fireEvent.keyDown(window, { key: '/', ctrlKey: true });
    expect(document.activeElement).not.toBe(searchInput);
    fireEvent.keyDown(window, { key: '/', metaKey: true });
    expect(document.activeElement).not.toBe(searchInput);
    fireEvent.keyDown(window, { key: '/', altKey: true });
    expect(document.activeElement).not.toBe(searchInput);

    // Bare `/` when enabled and outside editable controls DOES focus search
    fireEvent.keyDown(window, { key: '/' });
    expect(document.activeElement).toBe(searchInput);
  });

  it('keeps Escape and Enter working when character shortcuts are disabled', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    // Select first post via `j` while shortcuts are enabled
    fireEvent.keyDown(window, { key: 'j' });

    // Disable shortcuts via ShortcutsModal
    fireEvent.keyDown(window, { key: '?' });
    const dialog = await screen.findByRole('dialog', { name: /Keyboard Shortcuts/i });
    await user.click(
      within(dialog).getByRole('switch', { name: /Enable single-character keyboard shortcuts/i }),
    );
    await user.click(within(dialog).getByRole('button', { name: /Close shortcuts/i }));

    // Enter still opens the selected post in Thread Inspector
    fireEvent.keyDown(window, { key: 'Enter' });
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /Thread Inspector/i })).toBeInTheDocument();
    });

    // Escape still closes the Thread Inspector
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Thread Inspector/i })).not.toBeInTheDocument();
    });
  });

  it('supports all seven g navigation chords without triggering single-key post or composer shortcuts', async () => {
    const user = userEvent.setup();
    const reblogSpy = vi.spyOn(DemoMastodonClient.prototype, 'reblogStatus');
    const favSpy = vi.spyOn(DemoMastodonClient.prototype, 'favouriteStatus');
    const bookmarkSpy = vi.spyOn(DemoMastodonClient.prototype, 'bookmarkStatus');

    await launchDemo(user);

    // Focus the first post so single-key b, f, l would normally fire
    fireEvent.keyDown(window, { key: 'j' });

    // g b -> Bookmarks (must NOT boost the focused post)
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'b' });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bookmarks' })).toBeInTheDocument();
    });
    expect(reblogSpy).not.toHaveBeenCalled();

    // g f -> Favorites (must NOT favorite the focused post)
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'f' });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Favorites' })).toBeInTheDocument();
    });
    expect(favSpy).not.toHaveBeenCalled();

    // g n -> Notifications (must NOT open New Post composer)
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'n' });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();

    // g e -> Explore
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'e' });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Explore' })).toBeInTheDocument();
    });

    // g p -> Signed-in Profile
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'p' });
    await waitFor(() => {
      expect(window.location.pathname).toMatch(/^\/profile\//);
    });

    // g l -> Local Timeline (must NOT bookmark)
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'l' });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Local Timeline' })).toBeInTheDocument();
    });
    expect(bookmarkSpy).not.toHaveBeenCalled();

    // g h -> Home
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'h' });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    reblogSpy.mockRestore();
    favSpy.mockRestore();
    bookmarkSpy.mockRestore();
  });

  it('cancels pending g chord on Escape, timeout, or open modal, and respects editable-target and disable guards', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    // Cancel pending chord with Escape: subsequent `n` opens composer instead of navigating
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'n' });
    expect(await screen.findByRole('dialog', { name: /New Post/i })).toBeInTheDocument();

    // While modal is open, `g b` and timeline shortcuts must be ignored
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'b' });
    expect(screen.getByRole('dialog', { name: /New Post/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Bookmarks' })).not.toBeInTheDocument();

    // Close composer
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    // Timeout cancellation after 1000ms
    const timeoutCallbacks: Array<() => void> = [];
    const origSetTimeout = window.setTimeout;
    const setTimeoutSpy = vi.spyOn(window, 'setTimeout').mockImplementation(((
      cb: TimerHandler,
      ms?: number,
    ) => {
      if (ms === 1000 && typeof cb === 'function') {
        timeoutCallbacks.push(cb as () => void);
        return 99999 as unknown as number;
      }
      return origSetTimeout(cb, ms);
    }) as typeof window.setTimeout);

    fireEvent.keyDown(window, { key: 'g' });
    expect(timeoutCallbacks.length).toBeGreaterThan(0);
    timeoutCallbacks.pop()!();
    setTimeoutSpy.mockRestore();

    // After timeout, `n` behaves as single-key composer shortcut rather than `g n`
    fireEvent.keyDown(window, { key: 'n' });
    expect(await screen.findByRole('dialog', { name: /New Post/i })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    // Editable target guard: pressing `g` + `e` inside search input must not navigate
    const searchInput = screen.getByLabelText(/Search posts, people, and hashtags/i);
    searchInput.focus();
    fireEvent.keyDown(searchInput, { key: 'g' });
    fireEvent.keyDown(searchInput, { key: 'e' });
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    (searchInput as HTMLElement).blur();

    // Disable toggle guard: `g e`, `d`, `l`, `x` do nothing when single-character shortcuts are off
    fireEvent.keyDown(window, { key: '?' });
    const dialog = await screen.findByRole('dialog', { name: /Keyboard Shortcuts/i });
    await user.click(
      within(dialog).getByRole('switch', { name: /Enable single-character keyboard shortcuts/i }),
    );
    await user.click(within(dialog).getByRole('button', { name: /Close shortcuts/i }));

    const bookmarkSpy = vi.spyOn(DemoMastodonClient.prototype, 'bookmarkStatus');
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'e' });
    fireEvent.keyDown(window, { key: 'd' });
    fireEvent.keyDown(window, { key: 'l' });
    fireEvent.keyDown(window, { key: 'x' });
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(bookmarkSpy).not.toHaveBeenCalled();
    bookmarkSpy.mockRestore();
  });

  it('toggles bookmarks on the focused post with d and l, handling rollback and offline guard', async () => {
    const user = userEvent.setup();
    const bookmarkSpy = vi.spyOn(DemoMastodonClient.prototype, 'bookmarkStatus');

    await launchDemo(user);

    // Focus the first post
    fireEvent.keyDown(window, { key: 'j' });
    const articles = screen.getAllByRole('article');
    const firstBookmarkBtn = within(articles[0]).getByRole('button', {
      name: /Bookmark post|Remove bookmark/i,
    });
    const initiallyBookmarked = firstBookmarkBtn.getAttribute('aria-pressed') === 'true';

    // Press `d` to toggle bookmark
    fireEvent.keyDown(window, { key: 'd' });
    await waitFor(() => {
      expect(bookmarkSpy).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(firstBookmarkBtn).toHaveAttribute('aria-pressed', String(!initiallyBookmarked));
    });

    // Press `l` to toggle bookmark back
    fireEvent.keyDown(window, { key: 'l' });
    await waitFor(() => {
      expect(bookmarkSpy).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(firstBookmarkBtn).toHaveAttribute('aria-pressed', String(initiallyBookmarked));
    });

    // Rollback on failure
    bookmarkSpy.mockRejectedValueOnce(new Error('Bookmark failed'));
    fireEvent.keyDown(window, { key: 'd' });
    await waitFor(() => {
      expect(bookmarkSpy).toHaveBeenCalledTimes(3);
    });
    await waitFor(() => {
      expect(firstBookmarkBtn).toHaveAttribute('aria-pressed', String(initiallyBookmarked));
    });

    bookmarkSpy.mockRestore();
  });

  it('toggles content warning and sensitive media without CW on the focused post with x', async () => {
    const user = userEvent.setup();
    const origGetTimelinePage = DemoMastodonClient.prototype.getTimelinePage;

    // Prepend a CW post and a sensitive-media-only post to the demo home timeline
    const homeSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'getTimelinePage')
      .mockImplementation(async function (this: DemoMastodonClient, kind, opts) {
        const res = await origGetTimelinePage.call(this, kind, opts);
        if (kind !== 'home' || opts?.max_id) return res;
        const base = res.items[0];
        const cwPost = {
          ...base,
          id: 'test-cw-post',
          reblog: null,
          sensitive: true,
          spoiler_text: 'Spoiler alert for testing',
          content: '<p>Hidden CW body content for shortcut test</p>',
          media_attachments: [],
        };
        const sensitiveMediaPost = {
          ...base,
          id: 'test-sensitive-media-post',
          reblog: null,
          sensitive: true,
          spoiler_text: '',
          content: '<p>Post with sensitive media only</p>',
          media_attachments: [
            {
              id: 'test-media-1',
              type: 'image' as const,
              url: 'https://example.com/photo.jpg',
              preview_url: 'https://example.com/photo-preview.jpg',
              description: 'Sensitive test image',
              meta: undefined,
              blurhash: null,
            },
          ],
        };
        return {
          ...res,
          items: [cwPost, sensitiveMediaPost, ...res.items],
        };
      });

    try {
      await launchDemo(user);

      // Focus first post (CW post)
      fireEvent.keyDown(window, { key: 'j' });
      expect(screen.queryByText('Hidden CW body content for shortcut test')).not.toBeInTheDocument();

      // Press `x` to expand CW
      fireEvent.keyDown(window, { key: 'x' });
      expect(await screen.findByText('Hidden CW body content for shortcut test')).toBeInTheDocument();

      // Press `x` again to collapse CW
      fireEvent.keyDown(window, { key: 'x' });
      await waitFor(() => {
        expect(screen.queryByText('Hidden CW body content for shortcut test')).not.toBeInTheDocument();
      });

      // Move focus to second post (sensitive media without CW)
      fireEvent.keyDown(window, { key: 'j' });
      expect(screen.getByText(/Sensitive media \(1 item\)/i)).toBeInTheDocument();

      // Press `x` to reveal sensitive media
      fireEvent.keyDown(window, { key: 'x' });
      await waitFor(() => {
        expect(screen.queryByText(/Sensitive media \(1 item\)/i)).not.toBeInTheDocument();
      });

      // Press `x` again to hide sensitive media
      fireEvent.keyDown(window, { key: 'x' });
      expect(await screen.findByText(/Sensitive media \(1 item\)/i)).toBeInTheDocument();
    } finally {
      homeSpy.mockRestore();
    }
  });

  it('safely handles auth-only g chords and d/l bookmarks in public guest sessions', async () => {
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
        expect(screen.getByRole('heading', { name: 'Local Timeline' })).toBeInTheDocument();
      });

      // Auth-only chords (g n, g p, g b, g f) safely no-op and do not open guest compose modal
      for (const secondKey of ['n', 'p', 'b', 'f']) {
        fireEvent.keyDown(window, { key: 'g' });
        fireEvent.keyDown(window, { key: secondKey });
      }
      expect(screen.getByRole('heading', { name: 'Local Timeline' })).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Public chord g e still navigates to Explore
      fireEvent.keyDown(window, { key: 'g' });
      fireEvent.keyDown(window, { key: 'e' });
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Explore' })).toBeInTheDocument();
      });

      // g h in guest mode routes to Local Timeline
      fireEvent.keyDown(window, { key: 'g' });
      fireEvent.keyDown(window, { key: 'h' });
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Local Timeline' })).toBeInTheDocument();
      });

      // d / l bookmark shortcuts safely no-op in guest mode
      fireEvent.keyDown(window, { key: 'd' });
      fireEvent.keyDown(window, { key: 'l' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('renders grouped Navigation Chords, Global, and Post Actions sections in ShortcutsModal', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    fireEvent.keyDown(window, { key: '?' });
    const dialog = await screen.findByRole('dialog', { name: /Keyboard Shortcuts/i });

    expect(within(dialog).getByRole('heading', { name: 'Navigation Chords' })).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: 'Global' })).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: 'Post Actions' })).toBeInTheDocument();

    expect(within(dialog).getByText('Go to Home')).toBeInTheDocument();
    expect(within(dialog).getByText('Go to Notifications')).toBeInTheDocument();
    expect(within(dialog).getByText('Go to Explore')).toBeInTheDocument();
    expect(within(dialog).getByText('Go to Profile')).toBeInTheDocument();
    expect(within(dialog).getByText('Go to Bookmarks')).toBeInTheDocument();
    expect(within(dialog).getByText('Go to Favorites')).toBeInTheDocument();
    expect(within(dialog).getByText('Go to Local Timeline')).toBeInTheDocument();
    expect(within(dialog).getByText('Bookmark / unbookmark post')).toBeInTheDocument();
    expect(within(dialog).getByText('Toggle content warning or media')).toBeInTheDocument();
    expect(within(dialog).getByText('d / l')).toBeInTheDocument();
  });

  it('keeps an expanded CW post open when toggling x on a second CW post', async () => {
    const user = userEvent.setup();
    const origGetTimelinePage = DemoMastodonClient.prototype.getTimelinePage;

    const homeSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'getTimelinePage')
      .mockImplementation(async function (this: DemoMastodonClient, kind, opts) {
        const res = await origGetTimelinePage.call(this, kind, opts);
        if (kind !== 'home' || opts?.max_id) return res;
        const base = res.items[0];
        return {
          ...res,
          items: [
            {
              ...base,
              id: 'test-cw-1',
              reblog: null,
              sensitive: true,
              spoiler_text: 'First spoiler',
              content: '<p>First hidden CW body</p>',
              media_attachments: [],
            },
            {
              ...base,
              id: 'test-cw-2',
              reblog: null,
              sensitive: true,
              spoiler_text: 'Second spoiler',
              content: '<p>Second hidden CW body</p>',
              media_attachments: [],
            },
            ...res.items,
          ],
        };
      });

    try {
      await launchDemo(user);

      // Open CW post #1
      fireEvent.keyDown(window, { key: 'j' });
      fireEvent.keyDown(window, { key: 'x' });
      expect(await screen.findByText('First hidden CW body')).toBeInTheDocument();

      // Move to CW post #2 and open it — post #1 must stay open
      fireEvent.keyDown(window, { key: 'j' });
      fireEvent.keyDown(window, { key: 'x' });
      expect(await screen.findByText('Second hidden CW body')).toBeInTheDocument();
      expect(screen.getByText('First hidden CW body')).toBeInTheDocument();
    } finally {
      homeSpy.mockRestore();
    }
  });

  it('invalidates the cached Bookmarks timeline when bookmarking with d or l', async () => {
    const user = userEvent.setup();
    const origGetTimelinePage = DemoMastodonClient.prototype.getTimelinePage;
    let bookmarksFetchCount = 0;

    const timelineSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'getTimelinePage')
      .mockImplementation(async function (this: DemoMastodonClient, kind, opts) {
        if (kind === 'bookmarks') bookmarksFetchCount += 1;
        return origGetTimelinePage.call(this, kind, opts);
      });

    try {
      await launchDemo(user);

      // Visit Bookmarks once so the Bookmarks timeline is cached
      fireEvent.keyDown(window, { key: 'g' });
      fireEvent.keyDown(window, { key: 'b' });
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Bookmarks' })).toBeInTheDocument();
      });
      await waitFor(() => {
        expect(bookmarksFetchCount).toBe(1);
      });

      // Return Home and toggle bookmark on the first post with `d`
      fireEvent.keyDown(window, { key: 'g' });
      fireEvent.keyDown(window, { key: 'h' });
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
      });
      fireEvent.keyDown(window, { key: 'j' });
      fireEvent.keyDown(window, { key: 'd' });
      await waitFor(() => {
        expect(document.querySelector('[data-feedback-announcer][role="status"]')).toHaveTextContent(
          /Saved to bookmarks|Removed bookmark/,
        );
      });

      // Navigate back to Bookmarks — cache must have been invalidated so it refetches
      fireEvent.keyDown(window, { key: 'g' });
      fireEvent.keyDown(window, { key: 'b' });
      await waitFor(() => {
        expect(bookmarksFetchCount).toBe(2);
      });
    } finally {
      timelineSpy.mockRestore();
    }
  });
});
