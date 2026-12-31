import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { resolveRouteForSessionSwitch } from '../state/AppContext';
import type { Account, Status } from '../api/types';
import {
  CATCHUP_CATEGORY_OPTIONS,
  CATCHUP_SORT_OPTIONS,
  CATCHUP_WINDOW_OPTIONS,
  computeCategoryCounts,
  deduplicateCatchupStatuses,
  fetchCatchupDigest,
  filterCatchupStatuses,
  formatCatchupError,
  groupCatchupByAuthor,
  isAbortError,
  sortCatchupStatuses,
} from '../utils/catchup';
import {
  MAX_CATCHUP_SNAPSHOTS,
  clearCatchupMemoryStore,
  deleteCatchupSnapshotsForSession,
  listCatchupSnapshots,
  saveCatchupSnapshot,
  updateCatchupSnapshot,
} from '../utils/catchupStorage';
import { pathToRoute, routeToPath, routeToTitle } from '../utils/routing';

function makeAccount(id: string, acct: string, displayName: string): Account {
  return {
    id,
    username: id,
    acct,
    display_name: displayName,
    locked: false,
    bot: false,
    created_at: '2024-01-01T00:00:00Z',
    note: '',
    url: `https://example.social/@${id}`,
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

function makeStatus(overrides: Partial<Status> & { id: string }): Status {
  const account = overrides.account ?? makeAccount('alice', 'alice@example.social', 'Alice');
  return {
    id: overrides.id,
    created_at: overrides.created_at ?? new Date().toISOString(),
    edited_at: overrides.edited_at ?? null,
    in_reply_to_id: overrides.in_reply_to_id ?? null,
    in_reply_to_account_id: overrides.in_reply_to_account_id ?? null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://example.social/statuses/${overrides.id}`,
    url: `https://example.social/@${account.username}/${overrides.id}`,
    replies_count: overrides.replies_count ?? 0,
    reblogs_count: overrides.reblogs_count ?? 0,
    favourites_count: overrides.favourites_count ?? 0,
    content: overrides.content ?? `<p>Post ${overrides.id}</p>`,
    reblog: overrides.reblog ?? null,
    account,
    media_attachments: overrides.media_attachments ?? [],
    mentions: [],
    tags: [],
    emojis: [],
    card: overrides.card ?? null,
    poll: overrides.poll ?? null,
  };
}

describe('Catch-up routing & guest guard', () => {
  it('maps /catchup route, title, and redirects public guest sessions to local', () => {
    expect(routeToPath({ view: 'catchup' })).toBe('/catchup');
    expect(routeToTitle({ view: 'catchup' })).toBe('Catch-up — Solarium');
    expect(pathToRoute('/catchup', true)).toEqual({ view: 'catchup' });
    expect(pathToRoute('/catchup', false)).toEqual({ view: 'local' });
    expect(resolveRouteForSessionSwitch({ view: 'catchup' }, 'public')).toEqual({
      view: 'local',
    });
    expect(resolveRouteForSessionSwitch({ view: 'catchup' }, 'oauth')).toEqual({
      view: 'catchup',
    });
    expect(resolveRouteForSessionSwitch({ view: 'catchup' }, 'demo')).toEqual({
      view: 'catchup',
    });
  });
});

describe('Catch-up paced fetcher, deduplication, filtering, sorting, and grouping', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('defines 13 time windows, 7 category buckets, and 5 sort modes', () => {
    expect(CATCHUP_WINDOW_OPTIONS).toHaveLength(13);
    expect(CATCHUP_WINDOW_OPTIONS[0].value).toBe(1);
    expect(CATCHUP_WINDOW_OPTIONS[11].value).toBe(12);
    expect(CATCHUP_WINDOW_OPTIONS[12].value).toBe('beyond');
    expect(CATCHUP_CATEGORY_OPTIONS.map((c) => c.value)).toEqual([
      'all',
      'posts',
      'boosts',
      'replies',
      'media',
      'links',
      'polls',
    ]);
    expect(CATCHUP_SORT_OPTIONS.map((s) => s.value)).toEqual([
      'chronological',
      'replies',
      'favourites',
      'boosts',
      'density',
    ]);
  });

  it('paginates with a 1-second delay between pages, stops at window cutoff, and deduplicates boosts', async () => {
    vi.useFakeTimers();
    const nowMs = Date.parse('2026-06-01T12:00:00Z');
    const hoursAgo = (h: number) => new Date(nowMs - h * 3_600_000).toISOString();

    const alice = makeAccount('alice', 'alice@example.social', 'Alice');
    const bob = makeAccount('bob', 'bob@example.social', 'Bob');
    const carol = makeAccount('carol', 'carol@example.social', 'Carol');

    const origTarget = makeStatus({ id: 'orig-1', account: alice, created_at: hoursAgo(2) });
    const boost1 = makeStatus({
      id: 'boost-1',
      account: bob,
      created_at: hoursAgo(1),
      reblog: origTarget,
    });
    const boost2 = makeStatus({
      id: 'boost-2',
      account: carol,
      created_at: hoursAgo(1.5),
      reblog: origTarget,
    });
    const withinWindow = makeStatus({ id: 'post-2', account: bob, created_at: hoursAgo(3) });
    const outsideWindow = makeStatus({ id: 'post-old', account: carol, created_at: hoursAgo(5) });

    const getTimelinePage = vi
      .fn()
      .mockResolvedValueOnce({
        items: [boost1, boost2],
        nextMaxId: 'cursor-1',
      })
      .mockResolvedValueOnce({
        items: [origTarget, withinWindow, outsideWindow],
        nextMaxId: 'cursor-2',
      });

    const progressEvents: number[] = [];
    const promise = fetchCatchupDigest(
      { getTimelinePage },
      {
        window: 4,
        nowMs,
        onProgress: (p) => progressEvents.push(p.page),
      },
    );

    // First page fires immediately; second page must wait 1000ms
    await vi.advanceTimersByTimeAsync(0);
    expect(getTimelinePage).toHaveBeenCalledTimes(1);
    expect(getTimelinePage).toHaveBeenNthCalledWith(
      1,
      'home',
      expect.objectContaining({ max_id: undefined, limit: 40 }),
    );

    await vi.advanceTimersByTimeAsync(999);
    expect(getTimelinePage).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    const result = await promise;

    expect(getTimelinePage).toHaveBeenCalledTimes(2);
    expect(getTimelinePage).toHaveBeenNthCalledWith(
      2,
      'home',
      expect.objectContaining({ max_id: 'cursor-1', limit: 40 }),
    );
    expect(result.pagesFetched).toBe(2);
    expect(result.truncated).toBe(false);
    // boost1 + boost2 + origTarget deduplicate to origTarget; outsideWindow excluded
    expect(result.statuses.map((s) => s.id)).toEqual(['orig-1', 'post-2']);
    expect(progressEvents.length).toBeGreaterThan(0);
  });

  it('enforces hard maxPages cap and supports cancellation during inter-page delay', async () => {
    vi.useFakeTimers();
    const nowMs = Date.parse('2026-06-01T12:00:00Z');
    const getTimelinePage = vi.fn().mockImplementation(async (_kind, opts) => ({
      items: [
        makeStatus({
          id: `st-${opts?.max_id ?? '0'}`,
          created_at: new Date(nowMs - 60_000).toISOString(),
        }),
      ],
      nextMaxId: `next-${Math.random().toString(36).slice(2)}`,
    }));

    // Hard page cap test
    const cappedPromise = fetchCatchupDigest(
      { getTimelinePage },
      { window: 'beyond', maxPages: 3, delayMs: 1000, nowMs },
    );
    await vi.advanceTimersByTimeAsync(2500);
    const capped = await cappedPromise;
    expect(capped.pagesFetched).toBe(3);
    expect(capped.truncated).toBe(true);

    // Abort during 1s delay test
    const controller = new AbortController();
    const abortPromise = fetchCatchupDigest(
      { getTimelinePage },
      { window: 'beyond', signal: controller.signal, delayMs: 1000, nowMs },
    );
    const handledAbort = abortPromise.catch((e) => e);
    await vi.advanceTimersByTimeAsync(500);
    controller.abort();
    const err = await handledAbort;
    expect(isAbortError(err)).toBe(true);
  });

  it('formats 429 rate-limit errors clearly', () => {
    expect(formatCatchupError(new Error('HTTP 429 Too Many Requests'))).toMatch(
      /rate-limited/i,
    );
  });

  it('computes category counts, filters categories, sorts by all 5 modes, and groups by author', () => {
    const nowMs = Date.parse('2026-06-01T12:00:00Z');
    const alice = makeAccount('alice', 'alice@example.social', 'Alice');
    const bob = makeAccount('bob', 'bob@example.social', 'Bob');

    const postWithMedia = makeStatus({
      id: 'p1',
      account: alice,
      created_at: '2026-06-01T11:30:00Z',
      replies_count: 2,
      favourites_count: 50,
      reblogs_count: 5,
      media_attachments: [
        {
          id: 'm1',
          type: 'image',
          url: 'https://example.social/img.jpg',
          preview_url: '',
          description: null,
        },
      ],
    });
    const replyWithLink = makeStatus({
      id: 'p2',
      account: bob,
      in_reply_to_id: 'other-1',
      in_reply_to_account_id: 'alice',
      created_at: '2026-06-01T11:50:00Z',
      replies_count: 15,
      favourites_count: 10,
      reblogs_count: 2,
      card: {
        url: 'https://example.org/article',
        title: 'Article',
        description: 'Desc',
        type: 'link',
        image: null,
      },
    });
    const pollPost = makeStatus({
      id: 'p3',
      account: alice,
      created_at: '2026-06-01T10:00:00Z',
      replies_count: 1,
      favourites_count: 4,
      reblogs_count: 30,
      poll: {
        id: 'poll-1',
        expires_at: null,
        expired: false,
        multiple: false,
        votes_count: 12,
        voters_count: 12,
        emojis: [],
        options: [
          { title: 'Yes', votes_count: 8 },
          { title: 'No', votes_count: 4 },
        ],
      },
    });
    const boostPost = makeStatus({
      id: 'p4',
      account: bob,
      created_at: '2026-06-01T11:00:00Z',
      reblog: makeStatus({
        id: 'orig-99',
        account: makeAccount('carol', 'carol@example.social', 'Carol'),
        created_at: '2026-06-01T09:00:00Z',
        replies_count: 0,
        favourites_count: 1,
        reblogs_count: 1,
      }),
    });

    const list = deduplicateCatchupStatuses([postWithMedia, replyWithLink, pollPost, boostPost]);
    const counts = computeCategoryCounts(list);
    expect(counts).toEqual({
      all: 4,
      posts: 2,
      boosts: 1,
      replies: 1,
      media: 1,
      links: 1,
      polls: 1,
    });

    expect(filterCatchupStatuses(list, 'media').map((s) => s.id)).toEqual(['p1']);
    expect(filterCatchupStatuses(list, 'replies').map((s) => s.id)).toEqual(['p2']);
    expect(filterCatchupStatuses(list, 'links').map((s) => s.id)).toEqual(['p2']);
    expect(filterCatchupStatuses(list, 'polls').map((s) => s.id)).toEqual(['p3']);
    expect(filterCatchupStatuses(list, 'boosts').map((s) => s.id)).toEqual(['p4']);

    expect(sortCatchupStatuses(list, 'chronological', nowMs).map((s) => s.id)).toEqual([
      'p2',
      'p1',
      'p4',
      'p3',
    ]);
    expect(sortCatchupStatuses(list, 'replies', nowMs)[0].id).toBe('p2');
    expect(sortCatchupStatuses(list, 'favourites', nowMs)[0].id).toBe('p1');
    expect(sortCatchupStatuses(list, 'boosts', nowMs)[0].id).toBe('p3');
    // p2 is 10m old with high engagement -> highest density
    expect(sortCatchupStatuses(list, 'density', nowMs)[0].id).toBe('p2');

    const grouped = groupCatchupByAuthor(sortCatchupStatuses(list, 'chronological', nowMs));
    expect(grouped).toHaveLength(2);
    expect(grouped[0].account.id).toBe('bob');
    expect(grouped[0].statuses.map((s) => s.id)).toEqual(['p2', 'p4']);
    expect(grouped[1].account.id).toBe('alice');
    expect(grouped[1].statuses.map((s) => s.id)).toEqual(['p1', 'p3']);
  });
});

describe('Catch-up snapshot storage (3-snapshot cap per account)', () => {
  beforeEach(() => {
    clearCatchupMemoryStore();
  });

  it('persists up to 3 recent snapshots per session and isolates sessions', async () => {
    for (let i = 1; i <= 4; i += 1) {
      await saveCatchupSnapshot({
        id: `snap-${i}`,
        sessionId: 'sess-a',
        instance: 'solarium.demo',
        window: 12,
        fetchedAt: 1000 * i,
        statuses: [makeStatus({ id: `s-${i}` })],
        pagesFetched: 1,
        truncated: false,
      });
    }
    await saveCatchupSnapshot({
      id: 'snap-b1',
      sessionId: 'sess-b',
      instance: 'other.social',
      window: 6,
      fetchedAt: 5000,
      statuses: [],
      pagesFetched: 1,
      truncated: false,
    });

    const listA = await listCatchupSnapshots('sess-a');
    expect(listA).toHaveLength(MAX_CATCHUP_SNAPSHOTS);
    expect(listA.map((s) => s.id)).toEqual(['snap-4', 'snap-3', 'snap-2']);

    const updated = { ...listA[0], statuses: [] };
    await updateCatchupSnapshot(updated);
    const listAAfterUpdate = await listCatchupSnapshots('sess-a');
    expect(listAAfterUpdate[0].statuses).toEqual([]);

    await deleteCatchupSnapshotsForSession('sess-a');
    expect(await listCatchupSnapshots('sess-a')).toEqual([]);
    expect(await listCatchupSnapshots('sess-b')).toHaveLength(1);
  });
});

describe('Catch-up UI integration in Solarium', () => {
  beforeEach(() => {
    localStorage.clear();
    clearCatchupMemoryStore();
    window.history.replaceState(null, '', '/');
  });

  it('exposes Catch-up in LeftRail below Home and in Home header, renders digest, restores snapshots, and opens threads in right rail', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Enter Demo mode
    const demoBtn = await screen.findByRole('button', { name: /Try interactive demo/i });
    await user.click(demoBtn);

    // Wait for Home timeline to render
    await screen.findByRole('heading', { name: 'Home' });

    // Left rail has Catch-up directly below Home
    const nav = screen.getByRole('navigation', { name: /Main sections/i });
    const navButtons = within(nav).getAllByRole('button');
    const navLabels = navButtons.map((b) => b.textContent?.trim());
    const homeIdx = navLabels.findIndex((l) => l === 'Home');
    expect(homeIdx).toBeGreaterThanOrEqual(0);
    expect(navLabels[homeIdx + 1]).toBe('Catch-up');

    // Home header has Catch-up shortcut button next to Refresh
    const homeCatchupBtn = screen.getByRole('button', { name: /Open Catch-up digest/i });
    expect(homeCatchupBtn).toBeInTheDocument();

    // Navigate to Catch-up
    await user.click(homeCatchupBtn);

    // CatchupView renders heading, window selector, category chips, sort, author toggle, and snapshot selector
    await screen.findByRole('heading', { name: 'Catch-up' });
    const windowSelect = screen.getByRole('combobox', { name: /Catch-up time window/i });
    expect(within(windowSelect).getAllByRole('option')).toHaveLength(13);

    // Wait for initial digest snapshot to finish loading
    const snapshotSelect = await screen.findByRole('combobox', { name: /Saved snapshots/i });
    expect(within(snapshotSelect).getAllByRole('option')).toHaveLength(1);

    // Category chips show counts
    const categoriesGroup = screen.getByRole('group', { name: /Filter posts by category/i });
    expect(within(categoriesGroup).getAllByRole('button')).toHaveLength(7);

    // Toggle Group by author off and back on
    const groupSwitch = screen.getByRole('switch', { name: /Group by author/i });
    expect(groupSwitch).toHaveAttribute('aria-checked', 'true');
    await user.click(groupSwitch);
    expect(groupSwitch).toHaveAttribute('aria-checked', 'false');
    await user.click(groupSwitch);
    expect(groupSwitch).toHaveAttribute('aria-checked', 'true');

    // Change sort mode
    const sortSelect = screen.getByRole('combobox', { name: /Sort posts/i });
    await user.selectOptions(sortSelect, 'replies');
    expect(sortSelect).toHaveValue('replies');

    // Fetch a second snapshot with a different window
    await user.selectOptions(windowSelect, '6');
    await waitFor(() => {
      expect(within(snapshotSelect).getAllByRole('option')).toHaveLength(2);
    });

    // Navigate away to Notifications and return to Catch-up -> restores cached snapshots without refetching
    await user.click(within(nav).getByRole('button', { name: /Notifications/i }));
    await screen.findByRole('heading', { name: 'Notifications' });

    await user.click(within(nav).getByRole('button', { name: /^Catch-up$/i }));
    await screen.findByRole('heading', { name: 'Catch-up' });
    const restoredSnapshotSelect = await screen.findByRole('combobox', {
      name: /Saved snapshots/i,
    });
    expect(within(restoredSnapshotSelect).getAllByRole('option')).toHaveLength(2);

    // Clicking a post opens thread inspector in the right rail without navigating away or resetting scroll
    const scrollToSpy = vi.spyOn(window, 'scrollTo');
    const openThreadButtons = screen.getAllByRole('button', { name: /Open thread/i });
    await user.click(openThreadButtons[0]);
    expect(screen.getByRole('heading', { name: 'Catch-up' })).toBeInTheDocument();
    await screen.findByRole('button', { name: /Close inspector/i }, { timeout: 4000 });
    expect(scrollToSpy).not.toHaveBeenCalled();
    scrollToSpy.mockRestore();
  }, 15000);

  it('allows completely disabling Catch-up in Settings, hiding UI entry points, clearing snapshots, and blocking /catchup', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Enter Demo mode
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await screen.findByRole('heading', { name: 'Home' });

    // Generate a Catch-up snapshot first so we can verify cleanup on disable
    await user.click(screen.getByRole('button', { name: /Open Catch-up digest/i }));
    await screen.findByRole('heading', { name: 'Catch-up' });
    await screen.findByRole('combobox', { name: /Saved snapshots/i });
    expect(await listCatchupSnapshots('demo:solarium.demo')).toHaveLength(1);

    // Open Settings -> General -> disable Catch-up digest
    const settingsBtn = screen.getAllByRole('button', { name: /^Settings$/i })[0];
    await user.click(settingsBtn);
    await screen.findByRole('heading', { level: 1, name: /Settings & Accessibility/i });

    const catchupSwitch = await screen.findByRole('switch', { name: /Enable Catch-up digest/i });
    expect(catchupSwitch).toHaveAttribute('aria-checked', 'true');
    await user.click(catchupSwitch);
    expect(catchupSwitch).toHaveAttribute('aria-checked', 'false');

    // Left rail no longer lists Catch-up
    const nav = screen.getByRole('navigation', { name: /Main sections/i });
    expect(within(nav).queryByRole('button', { name: /^Catch-up$/i })).not.toBeInTheDocument();

    // Saved snapshots were cleared
    await waitFor(async () => {
      expect(await listCatchupSnapshots('demo:solarium.demo')).toEqual([]);
    });

    // Return to Home -> Catch-up header button is hidden
    await user.click(within(nav).getByRole('button', { name: /^Home$/i }));
    await screen.findByRole('heading', { name: 'Home' });
    expect(screen.queryByRole('button', { name: /Open Catch-up digest/i })).not.toBeInTheDocument();

    // Browser history popstate to /catchup redirects back to Home and normalizes the URL
    act(() => {
      window.history.pushState(null, '', '/catchup');
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    await waitFor(() => {
      expect(window.location.pathname).toBe('/');
    });
    expect(screen.queryByRole('heading', { name: 'Catch-up' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();

    // Re-enabling Catch-up restores LeftRail and Home shortcut
    await user.click(screen.getAllByRole('button', { name: /^Settings$/i })[0]);
    const restoredSwitch = await screen.findByRole('switch', { name: /Enable Catch-up digest/i });
    expect(restoredSwitch).toHaveAttribute('aria-checked', 'false');
    await user.click(restoredSwitch);
    expect(restoredSwitch).toHaveAttribute('aria-checked', 'true');

    expect(within(nav).getByRole('button', { name: /^Catch-up$/i })).toBeInTheDocument();
    await user.click(within(nav).getByRole('button', { name: /^Home$/i }));
    await screen.findByRole('heading', { name: 'Home' });
    expect(screen.getByRole('button', { name: /Open Catch-up digest/i })).toBeInTheDocument();
  }, 15000);

  it('redirects direct /catchup visits to Home when Catch-up is disabled in persisted preferences', async () => {
    const demoSession = {
      id: 'demo:solarium.demo',
      instance: 'solarium.demo',
      accessToken: 'demo-token',
      mode: 'demo',
      account: null,
      instanceInfo: null,
    };
    localStorage.setItem('solarium:sessions:v1', JSON.stringify([demoSession]));
    localStorage.setItem('solarium:active-session:v1', demoSession.id);
    localStorage.setItem('solarium:prefs:v1', JSON.stringify({ catchupEnabled: false }));
    window.history.replaceState(null, '', '/catchup');

    render(<App />);

    await screen.findByRole('heading', { name: 'Home' });
    await waitFor(() => {
      expect(window.location.pathname).toBe('/');
      expect(document.title).toBe('Home — Solarium');
    });
    expect(screen.queryByRole('heading', { name: 'Catch-up' })).not.toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: /Main sections/i });
    expect(within(nav).queryByRole('button', { name: /^Catch-up$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Open Catch-up digest/i })).not.toBeInTheDocument();
  }, 15000);
});
