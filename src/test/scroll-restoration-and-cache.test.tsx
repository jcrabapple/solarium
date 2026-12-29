import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Account, Status } from '../api/types';
import { RestMastodonClient, type IMastodonClient, type StreamEventType } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import { App } from '../App';
import { AppProvider, useApp } from '../state/AppContext';
import {
  buildTimelineCacheKey,
  createTimelineCache,
  DEFAULT_MAX_CACHED_PAGES,
  DEFAULT_MAX_CACHED_TIMELINES,
} from '../utils/timelineCache';

function makeAccount(idx: number): Account {
  return {
    id: `acc-${idx}`,
    username: `user${idx}`,
    acct: `user${idx}@solarium.demo`,
    display_name: `User ${idx}`,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '',
    url: `https://solarium.demo/@user${idx}`,
    avatar: `https://solarium.demo/avatars/${idx}.png`,
    avatar_static: `https://solarium.demo/avatars/${idx}.png`,
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 10,
    statuses_count: 5,
    emojis: [],
    fields: [],
  };
}

function makeStatuses(count: number, prefix = 'status'): Status[] {
  return Array.from({ length: count }, (_, idx) => {
    const id = `${prefix}-${idx + 1}`;
    return {
      id,
      created_at: new Date(Date.UTC(2026, 11, 23, 12, 0, count - idx)).toISOString(),
      in_reply_to_id: null,
      in_reply_to_account_id: null,
      sensitive: false,
      spoiler_text: '',
      visibility: 'public',
      language: 'en',
      uri: `https://solarium.demo/statuses/${id}`,
      url: `https://solarium.demo/@user${idx}/${id}`,
      replies_count: 0,
      reblogs_count: 0,
      favourites_count: 0,
      favourited: false,
      reblogged: false,
      bookmarked: false,
      edited_at: null,
      content: `<p>${prefix} post #${idx + 1}</p>`,
      reblog: null,
      account: makeAccount(idx + 1),
      media_attachments: [],
      mentions: [],
      tags: [],
      emojis: [],
      card: null,
      poll: null,
    };
  });
}

function setWindowScrollY(value: number) {
  Object.defineProperty(window, 'scrollY', {
    configurable: true,
    writable: true,
    value,
  });
}

describe('TimelineCache unit behavior', () => {
  it('enforces LRU entry limit (default 8) and keeps data strictly in memory', () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const cache = createTimelineCache();

    for (let i = 0; i < DEFAULT_MAX_CACHED_TIMELINES + 2; i += 1) {
      const key = buildTimelineCacheKey({
        sessionId: 'sess-1',
        kind: 'tag',
        tag: `tag-${i}`,
        hideBoosts: false,
        hideReplies: false,
        onlyMedia: false,
        serverExcludeReblogs: false,
        serverExcludeReplies: false,
      });
      cache.set(key, {
        pages: [makeStatuses(2, `t${i}`)],
        nextMaxId: `next-${i}`,
        queuedNew: [],
        kbdSelectedId: null,
        timelineVersion: 0,
        savedAt: Date.now(),
      });
    }

    expect(cache.size).toBe(DEFAULT_MAX_CACHED_TIMELINES);
    // Oldest two (tag-0, tag-1) were evicted
    const key0 = buildTimelineCacheKey({
      sessionId: 'sess-1',
      kind: 'tag',
      tag: 'tag-0',
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
      serverExcludeReblogs: false,
      serverExcludeReplies: false,
    });
    const key9 = buildTimelineCacheKey({
      sessionId: 'sess-1',
      kind: 'tag',
      tag: 'tag-9',
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
      serverExcludeReblogs: false,
      serverExcludeReplies: false,
    });
    expect(cache.get(key0, 0)).toBeUndefined();
    expect(cache.get(key9, 0)).toBeDefined();
    expect(setItemSpy).not.toHaveBeenCalled();
    setItemSpy.mockRestore();
  });

  it('caps cached page depth and updates nextMaxId to the last kept status ID', () => {
    const cache = createTimelineCache();
    const pages = Array.from({ length: DEFAULT_MAX_CACHED_PAGES + 3 }, (_, pageIdx) =>
      makeStatuses(3, `p${pageIdx + 1}`),
    );
    const key = buildTimelineCacheKey({
      sessionId: 'sess-1',
      kind: 'home',
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
      serverExcludeReblogs: false,
      serverExcludeReplies: false,
    });

    cache.set(key, {
      pages,
      nextMaxId: 'cursor-end',
      queuedNew: [],
      kbdSelectedId: 'p1-2',
      timelineVersion: 1,
      savedAt: Date.now(),
    });

    const entry = cache.get(key, 1);
    expect(entry?.pages).toHaveLength(DEFAULT_MAX_CACHED_PAGES);
    expect(entry?.nextMaxId).toBe(`p${DEFAULT_MAX_CACHED_PAGES}-3`);
    expect(entry?.kbdSelectedId).toBe('p1-2');

    // Mismatched timelineVersion invalidates the entry
    expect(cache.get(key, 2)).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('clears entries scoped to a single session via clearSession', () => {
    const cache = createTimelineCache();
    const k1 = buildTimelineCacheKey({
      sessionId: 'sess-a',
      kind: 'home',
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
      serverExcludeReblogs: false,
      serverExcludeReplies: false,
    });
    const k2 = buildTimelineCacheKey({
      sessionId: 'sess-b',
      kind: 'home',
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
      serverExcludeReblogs: false,
      serverExcludeReplies: false,
    });

    cache.set(k1, {
      pages: [makeStatuses(1, 'a')],
      nextMaxId: null,
      queuedNew: [],
      kbdSelectedId: null,
      timelineVersion: 0,
      savedAt: Date.now(),
    });
    cache.set(k2, {
      pages: [makeStatuses(1, 'b')],
      nextMaxId: null,
      queuedNew: [],
      kbdSelectedId: null,
      timelineVersion: 0,
      savedAt: Date.now(),
    });

    cache.clearSession('sess-a');
    expect(cache.get(k1, 0)).toBeUndefined();
    expect(cache.get(k2, 0)).toBeDefined();
  });
});

type StreamAwareDemoClient = DemoMastodonClient & {
  connectStream?: IMastodonClient['connectStream'];
};

describe('History-keyed scroll restoration and timeline cache integration', () => {
  let homeStatuses: Status[];
  let localStatuses: Status[];
  let originalConnectStream: IMastodonClient['connectStream'];
  let scrollToSpy: ReturnType<typeof vi.spyOn>;
  let getTimelinePageSpy: MockInstance<DemoMastodonClient['getTimelinePage']>;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    setWindowScrollY(0);

    scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation((arg1?: ScrollToOptions | number, arg2?: number) => {
      if (typeof arg1 === 'object' && arg1 !== null && typeof arg1.top === 'number') {
        setWindowScrollY(arg1.top);
      } else if (typeof arg2 === 'number') {
        setWindowScrollY(arg2);
      }
    });

    homeStatuses = makeStatuses(60, 'home');
    localStatuses = makeStatuses(30, 'local');

    const proto = DemoMastodonClient.prototype as StreamAwareDemoClient;
    originalConnectStream = proto.connectStream;
    proto.connectStream = function () {
      return () => {};
    };

    getTimelinePageSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'getTimelinePage')
      .mockImplementation(async (kind, opts) => {
        const list = kind === 'local' ? localStatuses : homeStatuses;
        const start = opts?.max_id ? Number(opts.max_id) : 0;
        const pageSize = 30;
        const items = list.slice(start, start + pageSize);
        const nextOffset = start + pageSize;
        return {
          items,
          nextMaxId: nextOffset < list.length ? String(nextOffset) : null,
        };
      });
  });

  afterEach(() => {
    const proto = DemoMastodonClient.prototype as StreamAwareDemoClient;
    proto.connectStream = originalConnectStream;
    vi.restoreAllMocks();
  });

  it('resets scroll to 0 when launching demo or public session from a scrolled mobile AuthScreen', async () => {
    // 1. Demo session launch from scrolled AuthScreen
    setWindowScrollY(420);
    const { unmount } = render(<App />);

    const demoBtn = await screen.findByRole('button', {
      name: /Launch Interactive Mastodon 5.0 Demo/i,
    });
    await act(async () => {
      fireEvent.click(demoBtn);
    });

    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(30);
    });
    expect(window.scrollY).toBe(0);
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });

    unmount();

    // 2. Public session launch from scrolled AuthScreen
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    setWindowScrollY(510);
    scrollToSpy.mockClear();

    vi.spyOn(RestMastodonClient.prototype, 'getInstance').mockResolvedValue({
      domain: 'mastodon.social',
      title: 'Mastodon',
      version: '4.3.0',
      description: 'Public instance',
    });
    vi.spyOn(RestMastodonClient.prototype, 'getTimelinePage').mockResolvedValue({
      items: makeStatuses(5, 'pub'),
      nextMaxId: null,
    });

    render(<App />);
    const input = await screen.findByLabelText(/Mastodon server domain/i);
    fireEvent.change(input, { target: { value: 'mastodon.social' } });
    const publicBtn = screen.getByRole('button', {
      name: /Browse public timeline without signing in/i,
    });
    await act(async () => {
      fireEvent.click(publicBtn);
    });

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Local Timeline' })).toBeInTheDocument();
    });
    expect(window.scrollY).toBe(0);
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });

  it('hydrates paginated timeline from cache without StatusSkeleton flash and restores scroll on return and active-nav re-click', async () => {
    render(<App />);
    const demoBtn = await screen.findByRole('button', {
      name: /Launch Interactive Mastodon 5.0 Demo/i,
    });
    await act(async () => {
      fireEvent.click(demoBtn);
    });

    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(30);
    });

    // Load page 2 (total 60 posts)
    const loadMoreBtn = screen.getByRole('button', { name: /Load older posts/i });
    await act(async () => {
      fireEvent.click(loadMoreBtn);
    });
    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(60);
    });

    const homeCallsBeforeSwitch = getTimelinePageSpy.mock.calls.filter((c) => c[0] === 'home').length;
    expect(homeCallsBeforeSwitch).toBe(2);

    // Simulate user scrolling down Home to 920px
    setWindowScrollY(920);

    // Navigate to Local Timeline (fresh unvisited route -> scroll resets to 0)
    const localNav = screen.getByRole('button', { name: /^Local$/i });
    await act(async () => {
      fireEvent.click(localNav);
    });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Local Timeline' })).toBeInTheDocument();
    });
    expect(window.scrollY).toBe(0);

    // Navigate back to Home via LeftRail -> all 60 posts hydrated immediately, no skeleton, no refetch, scroll restored to 920
    const mainNav = screen.getByRole('navigation', { name: 'Main sections' });
    const homeNav = within(mainNav).getByRole('button', { name: /^Home$/i });
    await act(async () => {
      fireEvent.click(homeNav);
    });

    expect(screen.queryByLabelText('Loading posts')).not.toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(60);
    expect(window.scrollY).toBe(920);
    const homeCallsAfterReturn = getTimelinePageSpy.mock.calls.filter((c) => c[0] === 'home').length;
    expect(homeCallsAfterReturn).toBe(homeCallsBeforeSwitch);

    // Clicking active Home nav item again resets scroll to 0
    await act(async () => {
      fireEvent.click(homeNav);
    });
    expect(window.scrollY).toBe(0);
  });

  it('saves outgoing scroll on history entries and restores scroll across browser Back and Forward', async () => {
    let appApi: ReturnType<typeof useApp> | null = null;
    const Controller: React.FC = () => {
      appApi = useApp();
      return <div data-testid="route">{appApi.route.view}</div>;
    };

    const historyStates: Array<{ state: unknown; url: string }> = [];
    const origReplace = window.history.replaceState.bind(window.history);
    const origPush = window.history.pushState.bind(window.history);
    let cursor = 0;

    vi.spyOn(window.history, 'replaceState').mockImplementation((state, title, url) => {
      origReplace(state, title, url);
      historyStates[cursor] = { state, url: String(url ?? window.location.pathname) };
    });
    vi.spyOn(window.history, 'pushState').mockImplementation((state, title, url) => {
      origPush(state, title, url);
      cursor += 1;
      historyStates.splice(cursor, historyStates.length - cursor, {
        state,
        url: String(url ?? window.location.pathname),
      });
    });

    render(
      <AppProvider>
        <Controller />
      </AppProvider>,
    );

    await act(async () => {
      await appApi!.startDemoSession();
    });

    // Home scrolled to 740
    setWindowScrollY(740);
    act(() => {
      appApi!.navigate({ view: 'notifications' });
    });
    expect(screen.getByTestId('route').textContent).toBe('notifications');
    expect(window.scrollY).toBe(0);
    expect((historyStates[0].state as { scrollY: number }).scrollY).toBe(740);

    // Notifications scrolled to 320
    setWindowScrollY(320);
    act(() => {
      appApi!.navigate({ view: 'search', query: 'fediverse' });
    });
    expect(screen.getByTestId('route').textContent).toBe('search');
    expect(window.scrollY).toBe(0);
    expect((historyStates[1].state as { scrollY: number }).scrollY).toBe(320);

    // Search scrolled to 180 (without calling navigate again)
    setWindowScrollY(180);

    // Browser Back -> Notifications (restores 320)
    cursor -= 1;
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: historyStates[cursor].state }));
    });
    expect(screen.getByTestId('route').textContent).toBe('notifications');
    expect(window.scrollY).toBe(320);

    // Browser Back -> Home (restores 740)
    cursor -= 1;
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: historyStates[cursor].state }));
    });
    expect(screen.getByTestId('route').textContent).toBe('home');
    expect(window.scrollY).toBe(740);

    // Browser Forward -> Notifications (restores 320)
    cursor += 1;
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: historyStates[cursor].state }));
    });
    expect(screen.getByTestId('route').textContent).toBe('notifications');
    expect(window.scrollY).toBe(320);

    // Browser Forward -> Search (restores 180)
    cursor += 1;
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: historyStates[cursor].state }));
    });
    expect(screen.getByTestId('route').textContent).toBe('search');
    expect(window.scrollY).toBe(180);
  });
});

describe('Cache invalidation on filters, stream events, manual refresh, and session changes', () => {
  let homeStatuses: Status[];
  let emitUserStream: ((ev: { type: StreamEventType; payload: unknown }) => void) | null;
  let originalConnectStream: IMastodonClient['connectStream'];
  let getTimelinePageSpy: MockInstance<DemoMastodonClient['getTimelinePage']>;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    setWindowScrollY(0);
    vi.spyOn(window, 'scrollTo').mockImplementation((arg1?: ScrollToOptions | number, arg2?: number) => {
      if (typeof arg1 === 'object' && arg1 !== null && typeof arg1.top === 'number') {
        setWindowScrollY(arg1.top);
      } else if (typeof arg2 === 'number') {
        setWindowScrollY(arg2);
      }
    });

    homeStatuses = makeStatuses(40, 'inv');
    emitUserStream = null;
    const proto = DemoMastodonClient.prototype as StreamAwareDemoClient;
    originalConnectStream = proto.connectStream;
    proto.connectStream = function (_stream, onEvent) {
      emitUserStream = onEvent;
      return () => {
        emitUserStream = null;
      };
    };

    getTimelinePageSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'getTimelinePage')
      .mockImplementation(async (_kind, opts) => {
        const start = opts?.max_id ? Number(opts.max_id) : 0;
        const items = homeStatuses.slice(start, start + 30);
        return {
          items,
          nextMaxId: start + 30 < homeStatuses.length ? String(start + 30) : null,
        };
      });
  });

  afterEach(() => {
    const proto = DemoMastodonClient.prototype as StreamAwareDemoClient;
    proto.connectStream = originalConnectStream;
    vi.restoreAllMocks();
  });

  it('invalidates cache on manual refresh (resetting scroll to 0), filter toggle, filters_changed event, and sign-out', async () => {
    render(<App />);
    const demoBtn = await screen.findByRole('button', {
      name: /Launch Interactive Mastodon 5.0 Demo/i,
    });
    await act(async () => {
      fireEvent.click(demoBtn);
    });

    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(30);
    });
    expect(getTimelinePageSpy).toHaveBeenCalledTimes(1);

    // 1. Manual refresh fetches page 1 and resets scroll to 0
    setWindowScrollY(650);
    const refreshBtn = screen.getByRole('button', { name: /Refresh timeline/i });
    await act(async () => {
      fireEvent.click(refreshBtn);
    });
    await waitFor(() => {
      expect(getTimelinePageSpy).toHaveBeenCalledTimes(2);
    });
    expect(window.scrollY).toBe(0);

    // 2. Toggling a timeline filter (Hide boosts) bypasses cache and fetches fresh results
    const lensToggle = screen.getByRole('button', { name: /Timeline Lens/i });
    fireEvent.click(lensToggle);
    const hideBoostsSwitch = screen.getByRole('switch', { name: /Hide boosts/i });
    await act(async () => {
      fireEvent.click(hideBoostsSwitch);
    });
    await waitFor(() => {
      expect(getTimelinePageSpy).toHaveBeenCalledTimes(3);
    });

    // 3. Receiving filters_changed stream event clears cache and refetches
    expect(emitUserStream).not.toBeNull();
    await act(async () => {
      emitUserStream!({ type: 'filters_changed', payload: null });
    });
    await waitFor(() => {
      expect(getTimelinePageSpy).toHaveBeenCalledTimes(4);
    });

    // 4. Signing out clears cached timeline entries and resets scroll to 0
    setWindowScrollY(480);
    const switcherBtn = screen.getByRole('button', { name: /Switch or add account/i });
    fireEvent.click(switcherBtn);
    const signOutBtn = screen.getByRole('button', { name: /Sign out of solarium\.demo/i });
    await act(async () => {
      fireEvent.click(signOutBtn);
    });
    const confirmDialog = await screen.findByRole('alertdialog');
    await act(async () => {
      fireEvent.click(within(confirmDialog).getByRole('button', { name: /^Sign out$/i }));
    });
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }),
      ).toBeInTheDocument();
    });
    expect(window.scrollY).toBe(0);
  });

  it('switches route to local, resets scroll and cache, and unmounts stale demo posts when signing out with a guest session remaining', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/v2/instance')) {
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

    const publicSession = {
      id: 'public:mastodon.social',
      mode: 'public',
      instance: 'mastodon.social',
      accessToken: null,
      account: null,
    };
    const demoSession = {
      id: 'demo:solarium.demo',
      mode: 'demo',
      instance: 'solarium.demo',
      accessToken: 'demo-token',
      account: null,
    };
    window.localStorage.setItem('solarium:sessions:v1', JSON.stringify([publicSession, demoSession]));
    window.localStorage.setItem('solarium:active-session:v1', demoSession.id);

    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(30);
    });
    expect(screen.getByText('inv post #1')).toBeInTheDocument();

    setWindowScrollY(520);
    const switcherBtn = screen.getByRole('button', { name: /Switch or add account/i });
    fireEvent.click(switcherBtn);
    const signOutBtn = screen.getByRole('button', { name: /Sign out of solarium\.demo/i });
    await act(async () => {
      fireEvent.click(signOutBtn);
    });
    const confirmDialog = await screen.findByRole('alertdialog');
    await act(async () => {
      fireEvent.click(within(confirmDialog).getByRole('button', { name: /^Sign out$/i }));
    });

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Local Timeline' })).toBeInTheDocument();
      expect(window.location.pathname).toBe('/local');
    });
    expect(window.scrollY).toBe(0);
    expect(screen.queryByText('inv post #1')).not.toBeInTheDocument();

    fetchMock.mockRestore();
  });
});
