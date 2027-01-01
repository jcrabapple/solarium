import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RestMastodonClient } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import type { Account, Status } from '../api/types';
import {
  homeReadStorageKey,
  isNewerStatusId,
  mergeHomeMarkerIds,
  resolveHomeResumeTarget,
} from '../utils/homeMarker';
import { HOME_MARKER_DEBOUNCE_MS, MAX_HOME_JUMP_PAGES } from '../components/TimelineView';
import { buildTimelinePageChunks } from '../utils/timeline';
import { App } from '../App';

function makeAccount(id = 'acct-1', acct = 'alice@example.social'): Account {
  return {
    id,
    username: acct.split('@')[0],
    acct,
    display_name: 'Alice',
    locked: false,
    bot: false,
    created_at: '2024-01-01T00:00:00Z',
    note: '',
    url: `https://example.social/@${acct.split('@')[0]}`,
    avatar: '',
    avatar_static: '',
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 10,
    statuses_count: 10,
    emojis: [],
    fields: [],
  };
}

function makeStatus(id: string, text = `Post ${id}`): Status {
  return {
    id,
    created_at: '2026-12-30T12:00:00Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://example.social/statuses/${id}`,
    url: `https://example.social/@alice/${id}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    content: `<p>${text}</p>`,
    reblog: null,
    account: makeAccount(),
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };
}

describe('Home marker utilities', () => {
  it('merges server and local numeric IDs via BigInt comparison, selecting the higher ID', () => {
    expect(mergeHomeMarkerIds('113000000000000001', '113000000000000005')).toBe(
      '113000000000000005',
    );
    expect(mergeHomeMarkerIds('113000000000000010', '113000000000000005')).toBe(
      '113000000000000010',
    );
    expect(mergeHomeMarkerIds(null, '113000000000000005')).toBe('113000000000000005');
    expect(mergeHomeMarkerIds('113000000000000010', null)).toBe('113000000000000010');
    expect(mergeHomeMarkerIds(null, null)).toBeNull();
  });

  it('enforces monotonic comparison for numeric snowflake IDs and ordered non-numeric IDs', () => {
    expect(isNewerStatusId('200', '100')).toBe(true);
    expect(isNewerStatusId('100', '200')).toBe(false);
    expect(isNewerStatusId('100', '100')).toBe(false);
    expect(isNewerStatusId('100', null)).toBe(true);

    const demoOrder = ['st-1', 'st-media', 'st-poll', 'st-card'];
    expect(isNewerStatusId('st-1', 'st-media', demoOrder)).toBe(true);
    expect(isNewerStatusId('st-poll', 'st-media', demoOrder)).toBe(false);
  });

  it('resolves unread count, exact divider anchor, deleted status fallback, and older-than-page state', () => {
    const statuses = [makeStatus('105'), makeStatus('104'), makeStatus('102'), makeStatus('100')];

    const exact = resolveHomeResumeTarget(statuses, '102');
    expect(exact).toEqual({
      unreadCount: 2,
      dividerAnchorId: '102',
      exactMatch: true,
      isMarkerOlderThanLoaded: false,
      oldestUnreadId: '104',
    });

    const deleted = resolveHomeResumeTarget(statuses, '103');
    expect(deleted).toEqual({
      unreadCount: 2,
      dividerAnchorId: '102',
      exactMatch: false,
      isMarkerOlderThanLoaded: false,
      oldestUnreadId: '104',
    });

    const older = resolveHomeResumeTarget(statuses, '50');
    expect(older).toEqual({
      unreadCount: 4,
      dividerAnchorId: null,
      exactMatch: false,
      isMarkerOlderThanLoaded: true,
      oldestUnreadId: '100',
    });

    const caughtUp = resolveHomeResumeTarget(statuses, '105');
    expect(caughtUp.unreadCount).toBe(0);
    expect(caughtUp.dividerAnchorId).toBeNull();
  });
});

describe('RestMastodonClient and DemoMastodonClient Home marker API', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('queries GET /api/v1/markers?timeline[]=home and submits POST /api/v1/markers with home.last_read_id', async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });
      if (method === 'GET') {
        return new Response(JSON.stringify({ home: { last_read_id: '9876543210' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ home: { last_read_id: '9876543299' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const client = new RestMastodonClient('example.social', 'tok-123');
    const marker = await client.getHomeMarker();
    expect(marker).toBe('9876543210');

    await client.setHomeMarker('9876543299');
    expect(calls[0]).toEqual({
      url: 'https://example.social/api/v1/markers?timeline[]=home',
      method: 'GET',
      body: undefined,
    });
    expect(calls[1]).toEqual({
      url: 'https://example.social/api/v1/markers',
      method: 'POST',
      body: JSON.stringify({ home: { last_read_id: '9876543299' } }),
    });
  });

  it('silently ignores 404 and 501 responses from /api/v1/markers', async () => {
    globalThis.fetch = vi.fn(async () => new Response('Not Found', { status: 404 })) as typeof fetch;
    const client = new RestMastodonClient('gotosocial.example', 'tok-123');
    await expect(client.getHomeMarker()).resolves.toBeNull();
    await expect(client.setHomeMarker('12345')).resolves.toBeUndefined();

    globalThis.fetch = vi.fn(async () => new Response('Not Implemented', { status: 501 })) as typeof fetch;
    await expect(client.getHomeMarker()).resolves.toBeNull();
    await expect(client.setHomeMarker('12345')).resolves.toBeUndefined();
  });

  it('does not call /api/v1/markers when unauthenticated', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as typeof fetch;
    const guestClient = new RestMastodonClient('example.social', null);
    await expect(guestClient.getHomeMarker()).resolves.toBeNull();
    await expect(guestClient.setHomeMarker('12345')).resolves.toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('supports getHomeMarker and setHomeMarker on DemoMastodonClient', async () => {
    const demo = new DemoMastodonClient();
    await expect(demo.getHomeMarker()).resolves.toBeNull();
    await demo.setHomeMarker('st-media');
    await expect(demo.getHomeMarker()).resolves.toBe('st-media');
  });
});

describe('Home marker sync, resume banner, unread divider, and scroll tracking', () => {
  const originalFetch = globalThis.fetch;
  const originalIO = globalThis.IntersectionObserver;
  const originalScrollIntoView = Element.prototype.scrollIntoView;
  const originalScrollTo = window.scrollTo;

  let ioCallbacks: Array<{
    callback: IntersectionObserverCallback;
    elements: Set<Element>;
  }> = [];

  class MockIntersectionObserver implements IntersectionObserver {
    readonly root = null;
    readonly rootMargin = '0px';
    readonly thresholds = [0.1];
    private record: { callback: IntersectionObserverCallback; elements: Set<Element> };

    constructor(callback: IntersectionObserverCallback) {
      this.record = { callback, elements: new Set() };
      ioCallbacks.push(this.record);
    }

    observe(target: Element) {
      this.record.elements.add(target);
    }
    unobserve(target: Element) {
      this.record.elements.delete(target);
    }
    disconnect() {
      this.record.elements.clear();
    }
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }

  function triggerIntersection(target: Element, isIntersecting: boolean) {
    for (const rec of ioCallbacks) {
      if (rec.elements.has(target)) {
        rec.callback(
          [{ target, isIntersecting } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      }
    }
  }

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    ioCallbacks = [];
    globalThis.IntersectionObserver = MockIntersectionObserver as unknown as typeof IntersectionObserver;
    Element.prototype.scrollIntoView = vi.fn();
    window.scrollTo = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
    globalThis.IntersectionObserver = originalIO;
    Element.prototype.scrollIntoView = originalScrollIntoView;
    window.scrollTo = originalScrollTo;
    vi.restoreAllMocks();
  });

  function setupOAuthSession(
    sessionId = 'oauth:example.social:42',
    opts: { homeMarkerEnabled?: boolean } = {},
  ) {
    localStorage.setItem(
      'solarium:sessions:v1',
      JSON.stringify([
        {
          id: sessionId,
          mode: 'oauth',
          instance: 'example.social',
          accessToken: 'token-123',
        },
      ]),
    );
    localStorage.setItem('solarium:active-session:v1', sessionId);
    if (opts.homeMarkerEnabled !== undefined) {
      localStorage.setItem(
        'solarium:prefs:v1',
        JSON.stringify({ homeMarkerEnabled: opts.homeMarkerEnabled }),
      );
    } else {
      localStorage.setItem('solarium:prefs:v1', JSON.stringify({ homeMarkerEnabled: true }));
    }
  }

  function createOAuthFetchMock(opts: {
    pages: Array<{ items: Status[]; nextMaxId?: string | null }>;
    serverHomeMarker?: string | null;
    markersErrorStatus?: number;
    onMarkerPost?: (body: unknown) => void;
  }) {
    const timelineCalls: string[] = [];
    const markerPosts: unknown[] = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      const json = (data: unknown, headers: Record<string, string> = {}) =>
        new Response(JSON.stringify(data), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ...headers },
        });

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
          ...makeAccount('42', 'jason@example.social'),
          state: { functional: true, confirmed: true, approved: true },
        });
      }
      if (url.pathname === '/api/v1/markers') {
        if (opts.markersErrorStatus) {
          return new Response('Unsupported', { status: opts.markersErrorStatus });
        }
        if (method === 'POST') {
          const parsed = init?.body ? JSON.parse(String(init.body)) : {};
          markerPosts.push(parsed);
          opts.onMarkerPost?.(parsed);
          return json(parsed);
        }
        if (url.searchParams.getAll('timeline[]').includes('home')) {
          return json(
            opts.serverHomeMarker ? { home: { last_read_id: opts.serverHomeMarker } } : {},
          );
        }
        return json({});
      }
      if (url.pathname === '/api/v1/timelines/home') {
        timelineCalls.push(url.search);
        const maxId = url.searchParams.get('max_id');
        let pageIdx = 0;
        if (maxId) {
          const foundIdx = opts.pages.findIndex((p) => p.nextMaxId === maxId);
          pageIdx = foundIdx !== -1 ? foundIdx + 1 : opts.pages.length;
        }
        const page = opts.pages[pageIdx];
        if (!page) return json([]);
        const headers: Record<string, string> = {};
        if (page.nextMaxId) {
          headers.Link = `<https://example.social/api/v1/timelines/home?max_id=${page.nextMaxId}>; rel="next"`;
        }
        return json(page.items, headers);
      }
      if (url.pathname === '/api/v2/notifications') {
        return json({ accounts: [], statuses: [], notification_groups: [] });
      }
      return json([]);
    });

    return { mockFetch, timelineCalls, markerPosts };
  }

  it('merges server and local markers via BigInt, renders resume banner + unread divider, jumps smoothly, and marks all read', async () => {
    const sessionId = 'oauth:example.social:42';
    setupOAuthSession(sessionId);
    // Local marker is older (101), server marker from another device is newer (103)
    localStorage.setItem(homeReadStorageKey(sessionId), '101');

    const statuses = [
      makeStatus('105', 'Newest post 105'),
      makeStatus('104', 'Second post 104'),
      makeStatus('103', 'Last read post 103'),
      makeStatus('102', 'Older post 102'),
      makeStatus('101', 'Oldest post 101'),
    ];
    const { mockFetch, markerPosts } = createOAuthFetchMock({
      pages: [{ items: statuses, nextMaxId: null }],
      serverHomeMarker: '103',
    });
    globalThis.fetch = mockFetch as typeof fetch;

    render(<App />);

    // Should merge to 103 -> 2 unread posts above 103 (105 and 104)
    expect(await screen.findByText(/2 unread posts since your last visit/i)).toBeInTheDocument();
    const divider = screen.getByRole('separator', { name: /New posts above, last read/i });
    expect(divider).toBeInTheDocument();
    expect(divider).toHaveTextContent('New posts above · Last read');

    // No automatic scroll jump on initial load
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();

    // Clicking "Jump to last read" scrolls the unread divider smoothly into view and dismisses banner
    fireEvent.click(screen.getByRole('button', { name: /Jump to last read/i }));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
      block: 'center',
      behavior: 'smooth',
    });
    await waitFor(() => {
      expect(screen.queryByText(/unread posts since your last visit/i)).not.toBeInTheDocument();
    });
    // Inline divider remains as visual landmark
    expect(screen.getByRole('separator', { name: /New posts above, last read/i })).toBeInTheDocument();

    // Test "Mark all read" on a fresh render
    const { unmount } = render(<App />);
    const markAllButtons = await screen.findAllByRole('button', { name: /Mark all read/i });
    fireEvent.click(markAllButtons[0]);

    await waitFor(() => {
      expect(localStorage.getItem(homeReadStorageKey(sessionId))).toBe('105');
      expect(markerPosts).toContainEqual({ home: { last_read_id: '105' } });
    });
    unmount();
  });

  it('restores Home reading position from localStorage without error when /api/v1/markers returns 404', async () => {
    const sessionId = 'oauth:example.social:42';
    setupOAuthSession(sessionId);
    localStorage.setItem(homeReadStorageKey(sessionId), '102');

    const statuses = [
      makeStatus('104', 'Fresh post 104'),
      makeStatus('103', 'Fresh post 103'),
      makeStatus('102', 'Saved post 102'),
    ];
    const { mockFetch } = createOAuthFetchMock({
      pages: [{ items: statuses, nextMaxId: null }],
      markersErrorStatus: 404,
    });
    globalThis.fetch = mockFetch as typeof fetch;

    render(<App />);

    expect(await screen.findByText(/2 unread posts since your last visit/i)).toBeInTheDocument();
    expect(screen.getByRole('separator', { name: /New posts above, last read/i })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('debounces scroll-driven marker updates by 2000ms, never regresses, and flushes on visibilitychange hidden', async () => {
    const sessionId = 'oauth:example.social:42';
    setupOAuthSession(sessionId);
    localStorage.setItem(homeReadStorageKey(sessionId), '100');

    const statuses = [
      makeStatus('103', 'Post 103'),
      makeStatus('102', 'Post 102'),
      makeStatus('101', 'Post 101'),
      makeStatus('100', 'Post 100'),
    ];
    const { mockFetch, markerPosts } = createOAuthFetchMock({
      pages: [{ items: statuses, nextMaxId: null }],
      serverHomeMarker: '100',
    });
    globalThis.fetch = mockFetch as typeof fetch;

    render(<App />);
    expect(await screen.findByText('Post 103')).toBeInTheDocument();
    expect(await screen.findByText(/3 unread posts since your last visit/i)).toBeInTheDocument();

    vi.useFakeTimers();

    // User scrolls -> enables automatic monotonic tracking
    fireEvent.scroll(window);

    const card101 = screen.getByText('Post 101').closest('article')!.parentElement!;
    const card102 = screen.getByText('Post 102').closest('article')!.parentElement!;
    const card100 = screen.getByText('Post 100').closest('article')!.parentElement!;

    act(() => {
      triggerIntersection(card101, true);
    });
    act(() => {
      vi.advanceTimersByTime(500);
      triggerIntersection(card102, true);
    });
    // Still within 2000ms debounce window -> no POST yet
    expect(markerPosts).toHaveLength(0);

    // Advance past 2000ms debounce -> exactly one POST for 102
    act(() => {
      vi.advanceTimersByTime(HOME_MARKER_DEBOUNCE_MS);
    });
    expect(markerPosts).toEqual([{ home: { last_read_id: '102' } }]);
    expect(localStorage.getItem(homeReadStorageKey(sessionId))).toBe('102');

    // Scrolling back down to older card 100 must NOT regress marker
    act(() => {
      triggerIntersection(card102, false);
      triggerIntersection(card101, false);
      triggerIntersection(card100, true);
      vi.advanceTimersByTime(HOME_MARKER_DEBOUNCE_MS + 100);
    });
    expect(markerPosts).toHaveLength(1);
    expect(localStorage.getItem(homeReadStorageKey(sessionId))).toBe('102');

    // Now view 103 and immediately switch tab (visibilitychange hidden) -> flushes without waiting 2000ms
    const card103 = screen.getByText('Post 103').closest('article')!.parentElement!;
    act(() => {
      triggerIntersection(card103, true);
    });
    expect(markerPosts).toHaveLength(1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(markerPosts).toEqual([
      { home: { last_read_id: '102' } },
      { home: { last_read_id: '103' } },
    ]);
    expect(localStorage.getItem(homeReadStorageKey(sessionId))).toBe('103');
  });

  it('caps Jump to last read intermediate page fetches at 5 pages and falls back cleanly', async () => {
    const sessionId = 'oauth:example.social:42';
    setupOAuthSession(sessionId);
    // Saved marker is far older than all 7 pages
    localStorage.setItem(homeReadStorageKey(sessionId), '1');

    const pages = Array.from({ length: 7 }, (_, idx) => {
      const id = String(100 - idx);
      return {
        items: [makeStatus(id, `Paged post ${id}`)],
        nextMaxId: idx < 6 ? id : null,
      };
    });

    const { mockFetch, timelineCalls } = createOAuthFetchMock({
      pages,
      serverHomeMarker: '1',
    });
    globalThis.fetch = mockFetch as typeof fetch;

    render(<App />);
    expect(await screen.findByText(/1\+ unread posts since your last visit/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Jump to last read/i }));

    await waitFor(() => {
      // 1 initial page + 5 capped intermediate pages = 6 total timeline fetches
      expect(timelineCalls).toHaveLength(1 + MAX_HOME_JUMP_PAGES);
    });

    // Stale banner is cleared and oldest loaded post (95) is scrolled into view
    await waitFor(() => {
      expect(screen.queryByText(/unread posts since your last visit/i)).not.toBeInTheDocument();
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
        block: 'center',
        behavior: 'smooth',
      });
    });
  });

  it('persists and restores Home reading position in Demo mode across reloads', async () => {
    // Seed a saved Home marker for Demo mode (simulating previous session before reload)
    localStorage.setItem(
      'solarium:sessions:v1',
      JSON.stringify([{ id: 'demo', mode: 'demo', instance: 'solarium.demo' }]),
    );
    localStorage.setItem('solarium:active-session:v1', 'demo');
    localStorage.setItem('solarium:prefs:v1', JSON.stringify({ homeMarkerEnabled: true }));
    localStorage.setItem(homeReadStorageKey('demo'), 'st-media');

    render(<App />);

    expect(await screen.findByText(/unread posts since your last visit/i)).toBeInTheDocument();
    expect(screen.getByRole('separator', { name: /New posts above, last read/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Mark all read/i }));
    await waitFor(() => {
      expect(localStorage.getItem(homeReadStorageKey('demo'))).toBe('st-1');
      expect(screen.queryByText(/unread posts since your last visit/i)).not.toBeInTheDocument();
    });
  });

  it('does not show resume banner or unread divider on Local timeline and flushes pending marker on Refresh', async () => {
    const sessionId = 'oauth:example.social:42';
    setupOAuthSession(sessionId);
    localStorage.setItem(homeReadStorageKey(sessionId), '100');

    const statuses = [
      makeStatus('102', 'Home post 102'),
      makeStatus('101', 'Home post 101'),
      makeStatus('100', 'Home post 100'),
    ];
    const { mockFetch, markerPosts } = createOAuthFetchMock({
      pages: [{ items: statuses, nextMaxId: null }],
      serverHomeMarker: '100',
    });
    globalThis.fetch = mockFetch as typeof fetch;

    render(<App />);
    expect(await screen.findByText(/2 unread posts since your last visit/i)).toBeInTheDocument();

    // Switch to Local timeline -> no resume banner or unread divider
    fireEvent.click(screen.getByRole('button', { name: /^Local$/i }));
    await waitFor(() => {
      expect(screen.queryByText(/unread posts since your last visit/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('separator', { name: /New posts above, last read/i })).not.toBeInTheDocument();
    });

    // Switch back to Home, scroll past 101, and click Refresh -> flushes pending marker immediately
    fireEvent.click(screen.getAllByRole('button', { name: /^Home$/i })[0]);
    expect(await screen.findByText('Home post 101')).toBeInTheDocument();

    vi.useFakeTimers();
    fireEvent.scroll(window);
    const card101 = screen.getByText('Home post 101').closest('article')!.parentElement!;
    act(() => {
      triggerIntersection(card101, true);
    });
    expect(markerPosts).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: /Refresh timeline/i }));
    expect(markerPosts).toEqual([{ home: { last_read_id: '101' } }]);
    expect(localStorage.getItem(homeReadStorageKey(sessionId))).toBe('101');
  });

  it('includes boosts-carousel item IDs in chunk statusIds so unread dividers render for carousel items', () => {
    const alice = makeAccount('alice', 'alice@example.social');
    const bob = makeAccount('bob', 'bob@example.social');
    const carol = makeAccount('carol', 'carol@example.social');
    const orig1: Status = { ...makeStatus('201', 'Orig 1'), account: bob };
    const orig2: Status = { ...makeStatus('202', 'Orig 2'), account: carol };
    const boost1: Status = { ...makeStatus('301', ''), account: alice, reblog: orig1 };
    const boost2: Status = { ...makeStatus('302', ''), account: bob, reblog: orig2 };
    const regular: Status = { ...makeStatus('303', 'Regular post'), account: alice };

    const chunks = buildTimelinePageChunks([[boost1, boost2, regular]], {
      groupBoosts: true,
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
    });

    expect(chunks).toHaveLength(1);
    expect(chunks[0].statusIds.has('301')).toBe(true);
    expect(chunks[0].statusIds.has('302')).toBe(true);
    expect(chunks[0].statusIds.has('303')).toBe(true);
    expect(chunks[0].actualStatusIds.has('201')).toBe(true);
    expect(chunks[0].actualStatusIds.has('202')).toBe(true);
  });

  it('disables the unread Home banner, divider, and home marker API calls by default', async () => {
    const sessionId = 'oauth:example.social:42';
    localStorage.setItem(
      'solarium:sessions:v1',
      JSON.stringify([
        {
          id: sessionId,
          mode: 'oauth',
          instance: 'example.social',
          accessToken: 'token-123',
        },
      ]),
    );
    localStorage.setItem('solarium:active-session:v1', sessionId);
    // Even with a pre-existing saved local marker and server marker, default is disabled
    localStorage.setItem(homeReadStorageKey(sessionId), '101');

    const statuses = [
      makeStatus('104', 'Fresh post 104'),
      makeStatus('103', 'Fresh post 103'),
      makeStatus('102', 'Older post 102'),
      makeStatus('101', 'Saved post 101'),
    ];
    const { mockFetch, markerPosts } = createOAuthFetchMock({
      pages: [{ items: statuses, nextMaxId: null }],
      serverHomeMarker: '102',
    });
    globalThis.fetch = mockFetch as typeof fetch;

    render(<App />);

    expect(await screen.findByText('Fresh post 104')).toBeInTheDocument();
    expect(screen.queryByText(/unread posts? since your last visit/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('separator', { name: /New posts above, last read/i }),
    ).not.toBeInTheDocument();

    const homeMarkerGetCalls = mockFetch.mock.calls.filter(([input]) =>
      String(input).includes('/api/v1/markers?timeline[]=home'),
    );
    expect(homeMarkerGetCalls).toHaveLength(0);

    // Scrolling and refreshing should not post Home markers while disabled
    fireEvent.scroll(window);
    fireEvent.click(screen.getByRole('button', { name: /Refresh timeline/i }));
    await waitFor(() => {
      expect(markerPosts).toHaveLength(0);
    });
    expect(localStorage.getItem(homeReadStorageKey(sessionId))).toBe('101');
  });

  it('allows enabling and disabling the unread Home posts banner in Settings', async () => {
    const sessionId = 'oauth:example.social:42';
    localStorage.setItem(
      'solarium:sessions:v1',
      JSON.stringify([
        {
          id: sessionId,
          mode: 'oauth',
          instance: 'example.social',
          accessToken: 'token-123',
        },
      ]),
    );
    localStorage.setItem('solarium:active-session:v1', sessionId);

    const statuses = [
      makeStatus('105', 'Newest post 105'),
      makeStatus('104', 'Second post 104'),
      makeStatus('103', 'Last read post 103'),
    ];
    const { mockFetch } = createOAuthFetchMock({
      pages: [{ items: statuses, nextMaxId: null }],
      serverHomeMarker: '103',
    });
    globalThis.fetch = mockFetch as typeof fetch;

    render(<App />);
    expect(await screen.findByText('Newest post 105')).toBeInTheDocument();
    expect(screen.queryByText(/unread posts? since your last visit/i)).not.toBeInTheDocument();

    // Open Settings -> General -> toggle Track unread Home posts since last visit ON
    fireEvent.click(screen.getAllByRole('button', { name: /^Settings$/i })[0]);
    const markerSwitch = await screen.findByRole('switch', {
      name: /Track unread Home posts since last visit/i,
    });
    expect(markerSwitch).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(markerSwitch);
    expect(markerSwitch).toHaveAttribute('aria-checked', 'true');

    // Return to Home -> banner and divider now appear using hydrated server marker
    fireEvent.click(screen.getAllByRole('button', { name: /^Home$/i })[0]);
    expect(await screen.findByText(/2 unread posts since your last visit/i)).toBeInTheDocument();
    expect(screen.getByRole('separator', { name: /New posts above, last read/i })).toBeInTheDocument();

    // Turn it back OFF in Settings -> banner and divider disappear
    fireEvent.click(screen.getAllByRole('button', { name: /^Settings$/i })[0]);
    const toggleAgain = await screen.findByRole('switch', {
      name: /Track unread Home posts since last visit/i,
    });
    expect(toggleAgain).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggleAgain);
    expect(toggleAgain).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(screen.getAllByRole('button', { name: /^Home$/i })[0]);
    expect(await screen.findByText('Newest post 105')).toBeInTheDocument();
    expect(screen.queryByText(/unread posts? since your last visit/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('separator', { name: /New posts above, last read/i }),
    ).not.toBeInTheDocument();
  });

  it('transfers keyboard focus to #last-read-divider when Jump to last read dismisses the banner', async () => {
    const sessionId = 'oauth:example.social:42';
    setupOAuthSession(sessionId);
    localStorage.setItem(homeReadStorageKey(sessionId), '103');

    const statuses = [
      makeStatus('105', 'Newest post 105'),
      makeStatus('104', 'Second post 104'),
      makeStatus('103', 'Last read post 103'),
      makeStatus('102', 'Older post 102'),
    ];
    const { mockFetch } = createOAuthFetchMock({
      pages: [{ items: statuses, nextMaxId: null }],
      serverHomeMarker: '103',
    });
    globalThis.fetch = mockFetch as typeof fetch;

    render(<App />);

    const jumpBtn = await screen.findByRole('button', { name: /Jump to last read/i });
    const divider = screen.getByRole('separator', { name: /New posts above, last read/i });
    expect(divider).toHaveAttribute('id', 'last-read-divider');
    expect(divider).toHaveAttribute('tabindex', '-1');

    jumpBtn.focus();
    expect(document.activeElement).toBe(jumpBtn);
    fireEvent.click(jumpBtn);

    await waitFor(() => {
      expect(screen.queryByText(/unread posts? since your last visit/i)).not.toBeInTheDocument();
      expect(document.activeElement).toBe(divider);
    });
  });

  it('transfers keyboard focus to the Home heading when Mark all read dismisses the banner', async () => {
    const sessionId = 'oauth:example.social:42';
    setupOAuthSession(sessionId);
    localStorage.setItem(homeReadStorageKey(sessionId), '103');

    const statuses = [
      makeStatus('105', 'Newest post 105'),
      makeStatus('104', 'Second post 104'),
      makeStatus('103', 'Last read post 103'),
    ];
    const { mockFetch } = createOAuthFetchMock({
      pages: [{ items: statuses, nextMaxId: null }],
      serverHomeMarker: '103',
    });
    globalThis.fetch = mockFetch as typeof fetch;

    render(<App />);

    const markAllBtn = await screen.findByRole('button', { name: /Mark all read/i });
    const homeHeading = screen.getByRole('heading', { level: 1, name: /^Home$/i });
    expect(homeHeading).toHaveAttribute('tabindex', '-1');

    markAllBtn.focus();
    expect(document.activeElement).toBe(markAllBtn);
    fireEvent.click(markAllBtn);

    await waitFor(() => {
      expect(screen.queryByText(/unread posts? since your last visit/i)).not.toBeInTheDocument();
      expect(document.activeElement).toBe(homeHeading);
      expect(document.activeElement).not.toBe(document.body);
    });
  });

  it('transfers keyboard focus to the oldest unread post after multi-page Jump to last read fallback', async () => {
    const sessionId = 'oauth:example.social:42';
    setupOAuthSession(sessionId);
    localStorage.setItem(homeReadStorageKey(sessionId), '1');

    const pages = Array.from({ length: 7 }, (_, idx) => {
      const id = String(100 - idx);
      return {
        items: [makeStatus(id, `Paged post ${id}`)],
        nextMaxId: idx < 6 ? id : null,
      };
    });

    const { mockFetch } = createOAuthFetchMock({
      pages,
      serverHomeMarker: '1',
    });
    globalThis.fetch = mockFetch as typeof fetch;

    render(<App />);

    const jumpBtn = await screen.findByRole('button', { name: /Jump to last read/i });
    jumpBtn.focus();
    fireEvent.click(jumpBtn);

    await waitFor(() => {
      expect(screen.queryByText(/unread posts? since your last visit/i)).not.toBeInTheDocument();
    });

    const oldestLoadedCardWrapper = screen.getByText('Paged post 95').closest('article')!.parentElement!;
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
      expect(oldestLoadedCardWrapper.contains(document.activeElement)).toBe(true);
    });
  });

  it('does not steal focus if the user tabs to another control during an async multi-page jump', async () => {
    const sessionId = 'oauth:example.social:42';
    setupOAuthSession(sessionId);
    localStorage.setItem(homeReadStorageKey(sessionId), '1');

    let resolveSecondPage!: (res: Response) => void;
    const secondPagePromise = new Promise<Response>((resolve) => {
      resolveSecondPage = resolve;
    });

    const baseMock = createOAuthFetchMock({
      pages: [
        { items: [makeStatus('100', 'Initial post 100')], nextMaxId: '100' },
        { items: [makeStatus('99', 'Second page post 99')], nextMaxId: null },
      ],
      serverHomeMarker: '1',
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'https://example.social');
      if (url.pathname === '/api/v1/timelines/home' && url.searchParams.get('max_id') === '100') {
        return secondPagePromise;
      }
      return baseMock.mockFetch(input, init);
    }) as typeof fetch;

    render(<App />);

    const jumpBtn = await screen.findByRole('button', { name: /Jump to last read/i });
    const refreshBtn = screen.getByRole('button', { name: /Refresh timeline/i });

    jumpBtn.focus();
    fireEvent.click(jumpBtn);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Finding last read/i })).toBeDisabled();
    });

    // User tabs away to Refresh while the multi-page fetch is still in flight
    refreshBtn.focus();
    expect(document.activeElement).toBe(refreshBtn);

    resolveSecondPage(
      new Response(JSON.stringify([makeStatus('99', 'Second page post 99')]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await waitFor(() => {
      expect(screen.queryByText(/unread posts? since your last visit/i)).not.toBeInTheDocument();
      expect(screen.getByText('Second page post 99')).toBeInTheDocument();
    });

    // Focus must remain on the control the user tabbed to
    expect(document.activeElement).toBe(refreshBtn);
  });
});
