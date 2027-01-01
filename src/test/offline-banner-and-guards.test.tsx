import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import type { IMastodonClient } from '../api/client';
import type { Account, Status } from '../api/types';
import { useOptimisticStatusActions } from '../state/useOptimisticStatusActions';
import { App } from '../App';

function setNavigatorOnLine(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value,
  });
}

function makeAccount(id: string, username: string): Account {
  return {
    id,
    username,
    acct: `${username}@example.social`,
    display_name: username,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '<p>Bio</p>',
    url: `https://example.social/@${username}`,
    avatar: 'https://example.social/avatar.png',
    avatar_static: 'https://example.social/avatar.png',
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 5,
    statuses_count: 3,
    emojis: [],
    fields: [],
  };
}

function makeStatus(id: string, overrides: Partial<Status> = {}): Status {
  return {
    id,
    created_at: '2026-01-01T12:00:00Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://example.social/users/elena/statuses/${id}`,
    url: `https://example.social/@elena/${id}`,
    replies_count: 2,
    reblogs_count: 5,
    favourites_count: 10,
    quotes_count: 0,
    favourited: false,
    reblogged: false,
    bookmarked: false,
    muted: false,
    content: '<p>Hello fediverse!</p>',
    reblog: null,
    account: makeAccount('author-1', 'elena'),
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    edited_at: null,
    ...overrides,
  };
}

describe('useOptimisticStatusActions offline guards', () => {
  beforeEach(() => {
    setNavigatorOnLine(true);
  });

  afterEach(() => {
    setNavigatorOnLine(true);
  });

  it('returns early with a clear offline notice and skips mutations/API calls for fav, boost, and bookmark when offline', async () => {
    const status = makeStatus('st-1');
    const syncUpdate = vi.fn();
    const announce = vi.fn();
    const confirmBoost = vi.fn(() => true);
    const client = {
      isAuthenticated: true,
      favouriteStatus: vi.fn(),
      reblogStatus: vi.fn(),
      bookmarkStatus: vi.fn(),
    } as unknown as IMastodonClient;

    const { result, rerender } = renderHook(
      ({ isOnline }: { isOnline: boolean }) =>
        useOptimisticStatusActions({
          status,
          client,
          syncUpdate,
          announce,
          confirmBoost,
          isOnline,
        }),
      { initialProps: { isOnline: false } },
    );

    const mouseEvent = { stopPropagation: vi.fn() } as unknown as React.MouseEvent;

    await act(async () => {
      await result.current.handleFav(mouseEvent);
      await result.current.performBoost();
      await result.current.handleBookmark(mouseEvent);
    });

    expect(syncUpdate).not.toHaveBeenCalled();
    expect(confirmBoost).not.toHaveBeenCalled();
    expect(client.favouriteStatus).not.toHaveBeenCalled();
    expect(client.reblogStatus).not.toHaveBeenCalled();
    expect(client.bookmarkStatus).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith('You are offline. Reconnect to favorite posts.');
    expect(announce).toHaveBeenCalledWith('You are offline. Reconnect to boost posts.');
    expect(announce).toHaveBeenCalledWith('You are offline. Reconnect to bookmark posts.');

    // Once online again, mutations proceed normally
    (client.favouriteStatus as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...status,
      favourited: true,
      favourites_count: 11,
    });
    rerender({ isOnline: true });

    await act(async () => {
      await result.current.handleFav(mouseEvent);
    });

    expect(client.favouriteStatus).toHaveBeenCalledWith('st-1', true);
    expect(syncUpdate).toHaveBeenCalled();
  });

  it('falls back to navigator.onLine when isOnline is omitted', async () => {
    setNavigatorOnLine(false);
    const status = makeStatus('st-2');
    const syncUpdate = vi.fn();
    const announce = vi.fn();
    const client = {
      isAuthenticated: true,
      favouriteStatus: vi.fn(),
      reblogStatus: vi.fn(),
      bookmarkStatus: vi.fn(),
    } as unknown as IMastodonClient;

    const { result } = renderHook(() =>
      useOptimisticStatusActions({
        status,
        client,
        syncUpdate,
        announce,
      }),
    );

    const mouseEvent = { stopPropagation: vi.fn() } as unknown as React.MouseEvent;
    await act(async () => {
      await result.current.handleFav(mouseEvent);
    });

    expect(syncUpdate).not.toHaveBeenCalled();
    expect(client.favouriteStatus).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith('You are offline. Reconnect to favorite posts.');
  });
});

describe('OfflineBanner and connectivity transitions in App', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    setNavigatorOnLine(true);
  });

  afterEach(() => {
    setNavigatorOnLine(true);
  });

  it('shows non-dismissible offline banner on the sign-in screen and announces offline/online transitions via aria-live', async () => {
    render(<App />);

    await screen.findByRole('button', { name: /Try interactive demo/i });
    expect(screen.queryByTestId('offline-banner')).not.toBeInTheDocument();

    act(() => {
      setNavigatorOnLine(false);
      window.dispatchEvent(new Event('offline'));
    });

    const banner = await screen.findByTestId('offline-banner');
    expect(banner).toHaveTextContent(/You are offline/i);
    expect(banner).toHaveTextContent(/Check your network connection/i);
    expect(within(banner).getByRole('button', { name: /Retry/i })).toBeInTheDocument();
    expect(within(banner).queryByRole('button', { name: /Dismiss|Close/i })).not.toBeInTheDocument();

    // Polite live region announces offline transition
    await waitFor(() => {
      const liveRegion = document.querySelector('.sr-only[aria-live="polite"][aria-atomic="true"]');
      expect(liveRegion?.textContent).toMatch(/You are offline/i);
    });

    // Online event hides the banner and announces recovery
    act(() => {
      setNavigatorOnLine(true);
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => {
      expect(screen.queryByTestId('offline-banner')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      const liveRegion = document.querySelector('.sr-only[aria-live="polite"][aria-atomic="true"]');
      expect(liveRegion?.textContent).toMatch(/Back online/i);
    });
  });

  it('keeps the offline banner visible across Home, Local, Notifications, Explore, and Settings, guards post actions, and recovers via Retry', async () => {
    render(<App />);

    const demoBtn = await screen.findByRole('button', { name: /Try interactive demo/i });
    fireEvent.click(demoBtn);

    // Wait for Home timeline to load
    await screen.findByRole('heading', { name: 'Home' });
    const main = document.getElementById('main-timeline')!;
    await waitFor(() => {
      expect(within(main).getAllByRole('article').length).toBeGreaterThan(0);
    });

    // Switch offline
    act(() => {
      setNavigatorOnLine(false);
      window.dispatchEvent(new Event('offline'));
    });

    // Banner appears inside .center-column directly below .center-header
    const banner = await within(main).findByTestId('offline-banner');
    const centerHeader = main.querySelector('.center-header')!;
    expect(
      centerHeader.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Guard post actions on the first post: counts and aria-pressed must not mutate
    const firstPost = within(main).getAllByRole('article')[0];
    const favBtn = within(firstPost).getByRole('button', { name: /Favorite/i });
    const boostBtn = within(firstPost).getByRole('button', { name: /Boost/i });
    const bookmarkBtn = within(firstPost).getByRole('button', { name: /Bookmark post|Remove bookmark/i });

    expect(favBtn).toHaveAttribute('aria-disabled', 'true');
    expect(boostBtn).toHaveAttribute('aria-disabled', 'true');
    expect(bookmarkBtn).toHaveAttribute('aria-disabled', 'true');

    const initialFavText = favBtn.textContent;
    const initialFavPressed = favBtn.getAttribute('aria-pressed');
    const initialBoostText = boostBtn.textContent;
    const initialBoostPressed = boostBtn.getAttribute('aria-pressed');
    const initialBookmarkPressed = bookmarkBtn.getAttribute('aria-pressed');

    fireEvent.click(favBtn);
    expect(favBtn.textContent).toBe(initialFavText);
    expect(favBtn.getAttribute('aria-pressed')).toBe(initialFavPressed);
    await screen.findByText(/You are offline\. Reconnect to favorite posts\./i);

    fireEvent.click(boostBtn);
    expect(boostBtn.textContent).toBe(initialBoostText);
    expect(boostBtn.getAttribute('aria-pressed')).toBe(initialBoostPressed);
    await screen.findByText(/You are offline\. Reconnect to boost posts\./i);

    fireEvent.click(bookmarkBtn);
    expect(bookmarkBtn.getAttribute('aria-pressed')).toBe(initialBookmarkPressed);
    await screen.findByText(/You are offline\. Reconnect to bookmark posts\./i);

    // Navigate across Local, Notifications, Explore, and Settings while offline
    const nav = screen.getByRole('navigation', { name: /Main sections/i });

    fireEvent.click(within(nav).getByRole('button', { name: /^Local$/i }));
    await screen.findByRole('heading', { name: 'Local Timeline' });
    expect(within(main).getByTestId('offline-banner')).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /Notifications/i }));
    await screen.findByRole('heading', { name: 'Notifications' });
    expect(within(main).getByTestId('offline-banner')).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /^Explore$/i }));
    await screen.findByRole('heading', { name: 'Explore' });
    expect(within(main).getByTestId('offline-banner')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Settings$/i }));
    await screen.findByRole('heading', { name: /Settings & Accessibility/i });
    expect(within(main).getByTestId('offline-banner')).toBeInTheDocument();

    // Return to Home
    fireEvent.click(within(nav).getByRole('button', { name: /^Home$/i }));
    await screen.findByRole('heading', { name: 'Home' });

    // Retry while still offline keeps banner visible and announces still offline
    fireEvent.click(within(main).getByRole('button', { name: /Retry/i }));
    expect(within(main).getByTestId('offline-banner')).toBeInTheDocument();
    await screen.findByText(/Still offline\. Check your network connection\./i);

    // Restore navigator.onLine and click Retry -> hides banner and announces recovery
    setNavigatorOnLine(true);
    fireEvent.click(within(main).getByRole('button', { name: /Retry/i }));

    await waitFor(() => {
      expect(within(main).queryByTestId('offline-banner')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      const liveRegion = document.querySelector(
        '[data-feedback-announcer].sr-only[role="status"][aria-live="polite"][aria-atomic="true"]',
      );
      expect(liveRegion?.textContent).toMatch(/Back online/i);
    });
  }, 15000);
});
