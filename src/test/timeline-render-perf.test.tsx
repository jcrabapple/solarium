import React from 'react';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Account, Status } from '../api/types';
import type { IMastodonClient, StreamEventType } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import { AppProvider, useApp, useAppActions, useAppDirectory } from '../state/AppContext';
import { TimelineView } from '../components/TimelineView';
import { StatusCard } from '../components/StatusCard';
import { RichText } from '../components/RichText';
import { PollCard } from '../components/PollCard';
import { BoostsCarousel } from '../components/BoostsCarousel';
import { App } from '../App';
import * as timelineUtils from '../utils/timeline';
import { FediScrobbleClient } from '../utils/fediscrobble';

let statusCardRenderCount = 0;
let renderedStatusIds: string[] = [];

vi.mock('../components/StatusCard', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/StatusCard')>();
  const Original = actual.StatusCard as unknown as {
    $$typeof?: symbol;
    type?: React.FC<React.ComponentProps<typeof actual.StatusCard>>;
    compare?:
      | ((
          prev: React.ComponentProps<typeof actual.StatusCard>,
          next: React.ComponentProps<typeof actual.StatusCard>,
        ) => boolean)
      | null;
  };
  const isMemo =
    Original &&
    typeof Original === 'object' &&
    Original.$$typeof === Symbol.for('react.memo') &&
    typeof Original.type === 'function';

  if (isMemo && Original.type) {
    const Inner = Original.type;
    const TrackedInner: React.FC<React.ComponentProps<typeof actual.StatusCard>> = (props) => {
      statusCardRenderCount += 1;
      renderedStatusIds.push(props.status.id);
      return Inner(props);
    };
    const TrackedMemo = React.memo(TrackedInner, Original.compare ?? undefined);
    return {
      ...actual,
      StatusCard: TrackedMemo,
    };
  }

  const OriginalFn = actual.StatusCard as unknown as React.FC<
    React.ComponentProps<typeof actual.StatusCard>
  >;
  const TrackedFn: React.FC<React.ComponentProps<typeof actual.StatusCard>> = (props) => {
    statusCardRenderCount += 1;
    renderedStatusIds.push(props.status.id);
    return OriginalFn(props);
  };
  return {
    ...actual,
    StatusCard: TrackedFn,
  };
});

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

function makeStatuses(count: number): Status[] {
  return Array.from({ length: count }, (_, idx) => {
    const id = `bench-status-${idx + 1}`;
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
      content: `<p>Benchmark post #${idx + 1}</p>`,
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

type StreamAwareDemoClient = DemoMastodonClient & {
  connectStream?: IMastodonClient['connectStream'];
};

describe('TimelineView / StatusCard render performance', () => {
  const POST_COUNT = 90;
  let allStatuses: Status[] = [];
  let emitUserStream: ((ev: { type: StreamEventType; payload: unknown }) => void) | null = null;
  let originalConnectStream: IMastodonClient['connectStream'];

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    statusCardRenderCount = 0;
    renderedStatusIds = [];
    emitUserStream = null;
    allStatuses = makeStatuses(POST_COUNT);

    const proto = DemoMastodonClient.prototype as StreamAwareDemoClient;
    originalConnectStream = proto.connectStream;

    vi.spyOn(DemoMastodonClient.prototype, 'getTimelinePage').mockImplementation(async (_kind, opts) => {
      const start = opts?.max_id ? Number(opts.max_id) : 0;
      const pageSize = 30;
      const items = allStatuses.slice(start, start + pageSize);
      const nextOffset = start + pageSize;
      return {
        items,
        nextMaxId: nextOffset < allStatuses.length ? String(nextOffset) : null,
      };
    });

    vi.spyOn(DemoMastodonClient.prototype, 'favouriteStatus').mockImplementation(async (id, active) => {
      const found = allStatuses.find((s) => s.id === id);
      if (!found) throw new Error(`Status not found: ${id}`);
      const updated: Status = {
        ...found,
        favourited: active,
        favourites_count: found.favourites_count + (active ? 1 : -1),
      };
      allStatuses = allStatuses.map((s) => (s.id === id ? updated : s));
      return updated;
    });

    proto.connectStream = function (_stream, onEvent) {
      emitUserStream = onEvent;
      return () => {
        emitUserStream = null;
      };
    };
  });

  afterEach(() => {
    const proto = DemoMastodonClient.prototype as StreamAwareDemoClient;
    proto.connectStream = originalConnectStream;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('causes zero extra StatusCard renders across 90 posts on announce, live notification, and overlay toggles', async () => {
    let appApi: ReturnType<typeof useApp> | null = null;

    const AppController: React.FC = () => {
      appApi = useApp();
      return null;
    };

    render(
      <AppProvider>
        <AppController />
        <TimelineView kind="home" title="Home" subtitle="solarium.demo" />
      </AppProvider>,
    );

    await act(async () => {
      await appApi!.startDemoSession();
    });

    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(30);
    });

    for (const expectedCount of [60, 90]) {
      const loadMoreBtn = screen.getByRole('button', { name: /Load older posts/i });
      await act(async () => {
        loadMoreBtn.click();
      });
      await waitFor(() => {
        expect(screen.getAllByRole('article')).toHaveLength(expectedCount);
      });
    }

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(screen.getAllByRole('article')).toHaveLength(POST_COUNT);
    expect(emitUserStream).not.toBeNull();

    vi.useFakeTimers();

    // 1. Trigger announce() and advance through both 20ms liveMessage and 3200ms toast timers
    statusCardRenderCount = 0;
    renderedStatusIds = [];
    act(() => {
      appApi!.announce('Favorited post');
    });
    expect(appApi!.toast).toBe('Favorited post');
    expect(appApi!.liveMessage).toBe('');
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(appApi!.liveMessage).toBe('Favorited post');
    act(() => {
      vi.advanceTimersByTime(3200);
    });
    expect(appApi!.toast).toBeNull();
    const rendersOnAnnounce = statusCardRenderCount;

    // 2. Emit a live notification WebSocket event outside the notifications view
    statusCardRenderCount = 0;
    renderedStatusIds = [];
    const beforeUnread = appApi!.unreadNotifCount;
    act(() => {
      emitUserStream!({ type: 'notification', payload: { id: 'live-notif-1', type: 'favourite' } });
    });
    expect(appApi!.unreadNotifCount).toBe(beforeUnread + 1);
    const rendersOnLiveNotif = statusCardRenderCount;

    // 3. Toggle modals, lightbox, and mobile drawers
    statusCardRenderCount = 0;
    renderedStatusIds = [];
    act(() => {
      appApi!.setShortcutsOpen(true);
    });
    act(() => {
      appApi!.setShortcutsOpen(false);
    });
    act(() => {
      appApi!.openComposer();
    });
    act(() => {
      appApi!.closeComposer();
    });
    act(() => {
      appApi!.openLightbox(
        [
          {
            id: 'm1',
            type: 'image',
            url: 'https://solarium.demo/img.png',
            preview_url: 'https://solarium.demo/img.png',
            description: 'Test image',
          },
        ],
        0,
      );
    });
    act(() => {
      appApi!.closeLightbox();
    });
    act(() => {
      appApi!.setMobileMenuOpen(true);
    });
    act(() => {
      appApi!.setMobileMenuOpen(false);
    });
    act(() => {
      appApi!.setMobileSearchOpen(true);
    });
    act(() => {
      appApi!.setMobileSearchOpen(false);
    });
    act(() => {
      appApi!.openReportModal({ account: allStatuses[0].account, status: allStatuses[0] });
    });
    act(() => {
      appApi!.closeReportModal();
    });
    act(() => {
      appApi!.setEditProfileOpen(true);
    });
    act(() => {
      appApi!.setEditProfileOpen(false);
    });
    act(() => {
      appApi!.setScheduledModalOpen(true);
    });
    act(() => {
      appApi!.setScheduledModalOpen(false);
    });
    const rendersOnOverlays = statusCardRenderCount;

    expect({
      rendersOnAnnounce,
      rendersOnLiveNotif,
      rendersOnOverlays,
    }).toEqual({
      rendersOnAnnounce: 0,
      rendersOnLiveNotif: 0,
      rendersOnOverlays: 0,
    });
  });

  it('favoriting a single post in SolariumWorkspace re-renders only the target card and keeps keyboard shortcuts working', async () => {
    render(<App />);

    const demoBtn = await screen.findByRole('button', { name: /Try interactive demo/i });
    await act(async () => {
      fireEvent.click(demoBtn);
    });

    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(30);
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    // Favoriting post #1 should only re-render bench-status-1, not the other 29 cards
    statusCardRenderCount = 0;
    renderedStatusIds = [];
    const firstCard = screen.getAllByRole('article')[0];
    const favBtn = within(firstCard).getByRole('button', { name: /^Favorite 0$/i });

    await act(async () => {
      fireEvent.click(favBtn);
    });

    await waitFor(() => {
      expect(within(firstCard).getByRole('button', { name: /^Favorite 1$/i })).toBeInTheDocument();
    });

    const uniqueRenderedIds = Array.from(new Set(renderedStatusIds));
    expect(uniqueRenderedIds).toEqual(['bench-status-1']);

    // Pressing '?' opens shortcuts modal and 'Escape' closes it without re-rendering any StatusCard
    statusCardRenderCount = 0;
    renderedStatusIds = [];
    act(() => {
      fireEvent.keyDown(window, { key: '?' });
    });
    expect(await screen.findByRole('dialog', { name: /Keyboard shortcuts/i })).toBeInTheDocument();

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog', { name: /Keyboard shortcuts/i })).not.toBeInTheDocument();
    expect(statusCardRenderCount).toBe(0);
  });

  it('deduplicates 220+ stream updates over 330 loaded posts, handles deletes, avoids extra scans on unrelated prefs, and flushes newest-first', async () => {
    const LOADED_COUNT = 330;
    const STREAM_COUNT = 220;
    const loadedStatuses = makeStatuses(LOADED_COUNT);
    const loadedBoostTarget = loadedStatuses[10];
    loadedStatuses[11] = {
      ...loadedStatuses[11],
      reblog: makeStatuses(1)[0],
    };
    loadedStatuses[11].reblog!.id = 'loaded-boost-target-1';

    vi.spyOn(DemoMastodonClient.prototype, 'getTimelinePage').mockResolvedValueOnce({
      items: loadedStatuses,
      nextMaxId: null,
    });

    let appApi: ReturnType<typeof useApp> | null = null;
    const AppController: React.FC = () => {
      appApi = useApp();
      return null;
    };

    const { container } = render(
      <AppProvider>
        <AppController />
        <TimelineView kind="home" title="Home" subtitle="solarium.demo" />
      </AppProvider>,
    );

    await act(async () => {
      await appApi!.startDemoSession();
    });

    await waitFor(() => {
      expect(container.querySelectorAll('article')).toHaveLength(LOADED_COUNT);
    });
    expect(emitUserStream).not.toBeNull();

    const streamStatuses: Status[] = Array.from({ length: STREAM_COUNT }, (_, idx) => {
      const id = `stream-status-${idx + 1}`;
      return {
        ...loadedStatuses[0],
        id,
        uri: `https://solarium.demo/statuses/${id}`,
        url: `https://solarium.demo/@stream/${id}`,
        content: `<p>Stream post #${idx + 1}</p>`,
        reblog: null,
      };
    });

    // Duplicate of a loaded status, duplicate boost of a loaded original, duplicate boost of a loaded boost target, and duplicate queued post
    const duplicateLoaded: Status = { ...loadedStatuses[0] };
    const duplicateBoostOfLoaded: Status = {
      ...streamStatuses[0],
      id: 'stream-dup-boost-loaded',
      reblog: loadedBoostTarget,
    };
    const duplicateBoostOfLoadedTarget: Status = {
      ...streamStatuses[0],
      id: 'stream-dup-boost-target',
      reblog: loadedStatuses[11].reblog,
    };

    const t0 = performance.now();
    for (let i = 0; i < streamStatuses.length; i++) {
      act(() => {
        emitUserStream!({ type: 'update', payload: streamStatuses[i] });
      });
    }
    act(() => {
      emitUserStream!({ type: 'update', payload: duplicateLoaded });
      emitUserStream!({ type: 'update', payload: duplicateBoostOfLoaded });
      emitUserStream!({ type: 'update', payload: duplicateBoostOfLoadedTarget });
      emitUserStream!({ type: 'update', payload: streamStatuses[0] });
    });
    const streamElapsedMs = performance.now() - t0;
    console.log(
      `[stream-queue-bench] ${STREAM_COUNT} queued arrivals + 4 duplicates over ${LOADED_COUNT} loaded posts: ${streamElapsedMs.toFixed(2)}ms`,
    );

    const getBannerButton = () => container.querySelector('.new-posts-bar button') as HTMLButtonElement | null;
    expect(getBannerButton()).toHaveTextContent(`Show ${STREAM_COUNT} new posts`);

    // Unrelated preference updates must not trigger extra queue scans
    const filterSpy = vi.spyOn(timelineUtils, 'matchesTimelineFilters');
    const visibleQueuedSpy = vi.spyOn(timelineUtils, 'filterVisibleQueuedStatuses');
    filterSpy.mockClear();
    visibleQueuedSpy.mockClear();
    act(() => {
      appApi!.updatePrefs({ theme: 'dark', fontScale: 'lg' });
    });
    expect(filterSpy).not.toHaveBeenCalled();
    expect(visibleQueuedSpy).not.toHaveBeenCalled();

    // Delete a non-queued ID: banner count stays unchanged and no extra queue scan runs
    filterSpy.mockClear();
    visibleQueuedSpy.mockClear();
    act(() => {
      emitUserStream!({ type: 'delete', payload: 'non-existent-queued-id' });
    });
    expect(getBannerButton()).toHaveTextContent(`Show ${STREAM_COUNT} new posts`);
    expect(filterSpy).not.toHaveBeenCalled();
    expect(visibleQueuedSpy).not.toHaveBeenCalled();

    // Delete a queued ID: decrements banner count, and re-emitting it is allowed again
    act(() => {
      emitUserStream!({ type: 'delete', payload: 'stream-status-10' });
    });
    expect(getBannerButton()).toHaveTextContent(`Show ${STREAM_COUNT - 1} new posts`);

    act(() => {
      emitUserStream!({ type: 'update', payload: streamStatuses[9] });
    });
    expect(getBannerButton()).toHaveTextContent(`Show ${STREAM_COUNT} new posts`);

    // Flush queued posts and verify newest-first order
    const flushBtn = getBannerButton();
    expect(flushBtn).not.toBeNull();
    await act(async () => {
      fireEvent.click(flushBtn!);
    });

    expect(getBannerButton()).toBeNull();
    const articles = container.querySelectorAll('article');
    expect(articles).toHaveLength(LOADED_COUNT + STREAM_COUNT);
    // Most recently emitted (re-emitted stream-status-10) is first, followed by stream-status-220, stream-status-219
    expect(articles[0]).toHaveTextContent('Stream post #10');
    expect(articles[1]).toHaveTextContent('Stream post #220');
    expect(articles[2]).toHaveTextContent('Stream post #219');
  }, 30000);

  it('causes zero extra StatusCard renders across 90 posts on refreshLists, refreshCollections, ensureCustomEmojis, and mentionDirectory warming, and keeps actionsValue stable across updatePrefs', async () => {
    let resolveFollowing!: (accounts: Account[]) => void;
    let resolveFollowers!: (accounts: Account[]) => void;
    const followingPromise = new Promise<Account[]>((res) => {
      resolveFollowing = res;
    });
    const followersPromise = new Promise<Account[]>((res) => {
      resolveFollowers = res;
    });

    vi.spyOn(DemoMastodonClient.prototype, 'getFollowing').mockReturnValue(followingPromise);
    vi.spyOn(DemoMastodonClient.prototype, 'getFollowers').mockReturnValue(followersPromise);
    vi.spyOn(DemoMastodonClient.prototype, 'getLists').mockImplementation(async () => [
      { id: `list-${Math.random()}`, title: 'Designers', replies_policy: 'list' },
    ]);
    vi.spyOn(DemoMastodonClient.prototype, 'getCollections').mockImplementation(async () => [
      { id: `col-${Math.random()}`, name: 'Starter Pack', item_count: 3, created_at: '2026-01-01T00:00:00Z' },
    ]);
    vi.spyOn(DemoMastodonClient.prototype, 'getCustomEmojis').mockResolvedValue([
      {
        shortcode: 'sun',
        url: 'https://solarium.demo/emoji/sun.png',
        static_url: 'https://solarium.demo/emoji/sun.png',
        visible_in_picker: true,
      },
    ]);

    let appApi: ReturnType<typeof useApp> | null = null;
    let latestActions: ReturnType<typeof useAppActions> | null = null;
    let latestDirectory: ReturnType<typeof useAppDirectory> | null = null;

    const AppController: React.FC = () => {
      appApi = useApp();
      latestActions = useAppActions();
      latestDirectory = useAppDirectory();
      return null;
    };

    render(
      <AppProvider>
        <AppController />
        <TimelineView kind="home" title="Home" subtitle="solarium.demo" />
      </AppProvider>,
    );

    await act(async () => {
      await appApi!.startDemoSession();
    });

    // Explicitly test with FediScrobble enabled and fediscrobbleFollowingOnly = false
    act(() => {
      appApi!.updatePrefs({
        fediscrobbleEnabled: true,
        fediscrobbleShowOnPosts: true,
        fediscrobbleFollowingOnly: false,
      });
    });

    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(30);
    });

    for (const expectedCount of [60, 90]) {
      const loadMoreBtn = screen.getByRole('button', { name: /Load older posts/i });
      await act(async () => {
        loadMoreBtn.click();
      });
      await waitFor(() => {
        expect(screen.getAllByRole('article')).toHaveLength(expectedCount);
      });
    }

    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(screen.getAllByRole('article')).toHaveLength(POST_COUNT);

    // 1. refreshLists
    statusCardRenderCount = 0;
    const tLists = performance.now();
    await act(async () => {
      await appApi!.refreshLists();
    });
    const msLists = performance.now() - tLists;
    const rendersOnLists = statusCardRenderCount;

    // 2. refreshCollections
    statusCardRenderCount = 0;
    const tCollections = performance.now();
    await act(async () => {
      await appApi!.refreshCollections();
    });
    const msCollections = performance.now() - tCollections;
    const rendersOnCollections = statusCardRenderCount;

    // 3. ensureCustomEmojis
    statusCardRenderCount = 0;
    const tEmojis = performance.now();
    await act(async () => {
      await appApi!.ensureCustomEmojis();
    });
    const msEmojis = performance.now() - tEmojis;
    const rendersOnEmojis = statusCardRenderCount;

    // 4. mentionDirectory warming (80 following + 80 followers)
    statusCardRenderCount = 0;
    const tMentions = performance.now();
    await act(async () => {
      resolveFollowing(Array.from({ length: 80 }, (_, idx) => makeAccount(1000 + idx)));
      resolveFollowers(Array.from({ length: 80 }, (_, idx) => makeAccount(2000 + idx)));
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(latestDirectory!.mentionDirectory.length).toBeGreaterThanOrEqual(160);
    });
    const msMentions = performance.now() - tMentions;
    const rendersOnMentions = statusCardRenderCount;

    console.log(
      `[core-split-bench] 90 StatusCards | lists=${rendersOnLists} (${msLists.toFixed(2)}ms) | collections=${rendersOnCollections} (${msCollections.toFixed(2)}ms) | customEmojis=${rendersOnEmojis} (${msEmojis.toFixed(2)}ms) | mentionDirectory=${rendersOnMentions} (${msMentions.toFixed(2)}ms)`,
    );

    expect(latestDirectory!.followingAccountIds.size).toBe(80);
    expect({
      rendersOnLists,
      rendersOnCollections,
      rendersOnEmojis,
      rendersOnMentions,
    }).toEqual({
      rendersOnLists: 0,
      rendersOnCollections: 0,
      rendersOnEmojis: 0,
      rendersOnMentions: 0,
    });

    // Verify actionsValue keeps reference identity across updatePrefs calls
    const actionsBefore = latestActions;
    act(() => {
      appApi!.updatePrefs({ theme: 'dark' });
    });
    expect(latestActions).toBe(actionsBefore);

    act(() => {
      appApi!.updatePrefs({ fontScale: 'lg', confirmBeforeBoost: true });
    });
    expect(latestActions).toBe(actionsBefore);
  }, 20000);

  it('causes zero extra RichText, PollCard, and BoostSlide renders when updatePrefs changes preferences', async () => {
    let appApi: ReturnType<typeof useApp> | null = null;
    const AppController: React.FC = () => {
      appApi = useApp();
      return null;
    };

    const sampleStatus = makeStatuses(1)[0];
    const boostedWrapper: Status = {
      ...makeStatuses(1)[0],
      id: 'boost-wrapper-1',
      reblog: sampleStatus,
    };
    const samplePoll = {
      id: 'poll-1',
      expires_at: '2099-01-01T00:00:00Z',
      expired: false,
      multiple: false,
      votes_count: 5,
      voters_count: 5,
      voted: false,
      options: [
        { title: 'Option A', votes_count: 3 },
        { title: 'Option B', votes_count: 2 },
      ],
      emojis: [],
    };
    const boostItems = [boostedWrapper];
    const noopPollUpdate = () => {};

    let richTextUpdates = 0;
    let pollCardUpdates = 0;
    let boostCarouselUpdates = 0;

    const MemoSubtree = React.memo(() => (
      <>
        <React.Profiler
          id="RichText"
          onRender={(_id, phase) => {
            if (phase === 'update') richTextUpdates += 1;
          }}
        >
          <RichText html="<p>Hello #solarium</p>" />
        </React.Profiler>
        <React.Profiler
          id="PollCard"
          onRender={(_id, phase) => {
            if (phase === 'update') pollCardUpdates += 1;
          }}
        >
          <PollCard poll={samplePoll} onUpdated={noopPollUpdate} />
        </React.Profiler>
        <React.Profiler
          id="BoostsCarousel"
          onRender={(_id, phase) => {
            if (phase === 'update') boostCarouselUpdates += 1;
          }}
        >
          <BoostsCarousel items={boostItems} />
        </React.Profiler>
      </>
    ));

    render(
      <AppProvider>
        <AppController />
        <MemoSubtree />
      </AppProvider>,
    );

    await act(async () => {
      await appApi!.startDemoSession();
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    richTextUpdates = 0;
    pollCardUpdates = 0;
    boostCarouselUpdates = 0;

    act(() => {
      appApi!.updatePrefs({ theme: 'dark', fontScale: 'lg' });
    });
    act(() => {
      appApi!.updatePrefs({ autoplayGifs: false, confirmBeforeBoost: true });
    });
    act(() => {
      appApi!.updatePrefs({ defaultBoostVisibility: 'unlisted' });
    });

    expect({
      richTextUpdates,
      pollCardUpdates,
      boostCarouselUpdates,
    }).toEqual({
      richTextUpdates: 0,
      pollCardUpdates: 0,
      boostCarouselUpdates: 0,
    });
  });

  it('uses O(1) followingAccountIds.has without mentionDirectory.some when fediscrobbleFollowingOnly is true and preserves ListeningPill parity', async () => {
    const followedAccount: Account = {
      ...makeAccount(501),
      id: 'followed-acc-1',
      fields: [
        {
          name: 'FediScrobble',
          value: '<a href="https://scrobble.example/@followed" rel="me">scrobble.example/@followed</a>',
          verified_at: '2026-01-01T00:00:00Z',
        },
      ],
    };
    const unfollowedAccount: Account = {
      ...makeAccount(502),
      id: 'unfollowed-acc-1',
      fields: [
        {
          name: 'FediScrobble',
          value: '<a href="https://scrobble.example/@stranger" rel="me">scrobble.example/@stranger</a>',
          verified_at: '2026-01-01T00:00:00Z',
        },
      ],
    };

    vi.spyOn(DemoMastodonClient.prototype, 'getFollowing').mockResolvedValue([followedAccount]);
    vi.spyOn(DemoMastodonClient.prototype, 'getFollowers').mockResolvedValue([]);
    const getRelationshipsSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'getRelationships')
      .mockImplementation(async (ids) =>
        ids.map((id) => ({
          id,
          following: false,
          showing_reblogs: false,
          notifying: false,
          followed_by: false,
          blocking: false,
          blocked_by: false,
          muting: false,
          muting_notifications: false,
          requested: false,
          domain_blocking: false,
          endorsed: false,
          note: '',
        })),
      );
    vi.spyOn(FediScrobbleClient.prototype, 'getListeningAt').mockImplementation(async (profile) => ({
      matched: true,
      live: false,
      track: `Track for ${profile.handle}`,
      artist: 'Test Artist',
      album: null,
      cover_url: null,
      listened_at: '2026-12-23T12:00:00Z',
      delta_seconds: 0,
      url: `${profile.origin}/@${profile.handle}`,
    }));

    let appApi: ReturnType<typeof useApp> | null = null;
    let latestDirectory: ReturnType<typeof useAppDirectory> | null = null;

    const AppController: React.FC = () => {
      appApi = useApp();
      latestDirectory = useAppDirectory();
      return null;
    };

    const Harness: React.FC = () => {
      const { currentAccount } = useApp();
      if (!currentAccount) return null;
      const ownAccount: Account = {
        ...currentAccount,
        fields: [
          {
            name: 'FediScrobble',
            value: '<a href="https://scrobble.example/@me" rel="me">scrobble.example/@me</a>',
            verified_at: '2026-01-01T00:00:00Z',
          },
        ],
      };
      const base = makeStatuses(1)[0];
      return (
        <>
          <StatusCard status={{ ...base, id: 'own-post', account: ownAccount }} />
          <StatusCard status={{ ...base, id: 'followed-post', account: followedAccount }} />
          <StatusCard status={{ ...base, id: 'unfollowed-post', account: unfollowedAccount }} />
        </>
      );
    };

    render(
      <AppProvider>
        <AppController />
        <Harness />
      </AppProvider>,
    );

    await act(async () => {
      await appApi!.startDemoSession();
    });

    await waitFor(() => {
      expect(latestDirectory!.followingAccountIds.has('followed-acc-1')).toBe(true);
    });

    const mentionSomeSpy = vi.spyOn(latestDirectory!.mentionDirectory, 'some');
    const setHasSpy = vi.spyOn(latestDirectory!.followingAccountIds, 'has');

    act(() => {
      appApi!.updatePrefs({
        fediscrobbleEnabled: true,
        fediscrobbleShowOnPosts: true,
        fediscrobbleFollowingOnly: true,
        fediscrobbleRequireVerified: true,
      });
    });

    // Own post and followed account should render listening pills without calling getRelationships
    await waitFor(() => {
      expect(screen.getByText(/Track for me/i)).toBeInTheDocument();
      expect(screen.getByText(/Track for followed/i)).toBeInTheDocument();
    });

    // Unfollowed account falls back to resolveIsFollowing (getRelationships) and does not render a pill
    await waitFor(() => {
      expect(getRelationshipsSpy).toHaveBeenCalledWith(['unfollowed-acc-1']);
    });
    expect(screen.queryByText(/Track for stranger/i)).not.toBeInTheDocument();

    // Verify O(1) Set.has was used and mentionDirectory.some was never called
    expect(setHasSpy).toHaveBeenCalledWith('followed-acc-1');
    expect(setHasSpy).toHaveBeenCalledWith('unfollowed-acc-1');
    expect(mentionSomeSpy).not.toHaveBeenCalled();
  });
});
