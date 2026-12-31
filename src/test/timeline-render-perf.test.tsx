import React from 'react';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Account, GroupedNotificationsResults, Status } from '../api/types';
import type { IMastodonClient, StreamEventType } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import { AppProvider, useApp, useAppActions, useAppDirectory } from '../state/AppContext';
import { TimelineView } from '../components/TimelineView';
import { StatusCard } from '../components/StatusCard';
import { RichText } from '../components/RichText';
import { PollCard } from '../components/PollCard';
import { BoostsCarousel } from '../components/BoostsCarousel';
import { NotificationsView } from '../components/NotificationsView';
import { WindowedChunk } from '../components/WindowedChunk';
import { App } from '../App';
import * as timelineUtils from '../utils/timeline';
import * as htmlUtils from '../utils/html';
import { FediScrobbleClient } from '../utils/fediscrobble';

let statusCardRenderCount = 0;
let renderedStatusIds: string[] = [];
let boostsCarouselRenderCount = 0;
let renderedCarouselKeys: string[] = [];
const shellRenderCounts = {
  leftRail: 0,
  rightRail: 0,
  timelineView: 0,
  compactComposer: 0,
  activeFilterBar: 0,
};
let mountedAppActions: ReturnType<typeof useAppActions> | null = null;

function resetShellRenderCounts() {
  shellRenderCounts.leftRail = 0;
  shellRenderCounts.rightRail = 0;
  shellRenderCounts.timelineView = 0;
  shellRenderCounts.compactComposer = 0;
  shellRenderCounts.activeFilterBar = 0;
}

vi.mock('../components/LeftRail', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/LeftRail')>();
  const Original = actual.LeftRail as unknown as {
    $$typeof?: symbol;
    type?: React.FC;
    compare?: ((prev: Record<string, never>, next: Record<string, never>) => boolean) | null;
  };
  const isMemo =
    Original &&
    typeof Original === 'object' &&
    Original.$$typeof === Symbol.for('react.memo') &&
    typeof Original.type === 'function';

  if (isMemo && Original.type) {
    const Inner = Original.type;
    const TrackedInner: React.FC = (props) => {
      mountedAppActions = useAppActions();
      shellRenderCounts.leftRail += 1;
      return Inner(props);
    };
    return { ...actual, LeftRail: React.memo(TrackedInner, Original.compare ?? undefined) };
  }

  const OriginalFn = actual.LeftRail as unknown as React.FC;
  const TrackedFn: React.FC = (props) => {
    mountedAppActions = useAppActions();
    shellRenderCounts.leftRail += 1;
    return OriginalFn(props);
  };
  return { ...actual, LeftRail: TrackedFn };
});

vi.mock('../components/RightRail', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/RightRail')>();
  const Original = actual.RightRail as unknown as {
    $$typeof?: symbol;
    type?: React.FC;
    compare?: ((prev: Record<string, never>, next: Record<string, never>) => boolean) | null;
  };
  const isMemo =
    Original &&
    typeof Original === 'object' &&
    Original.$$typeof === Symbol.for('react.memo') &&
    typeof Original.type === 'function';

  if (isMemo && Original.type) {
    const Inner = Original.type;
    const TrackedInner: React.FC = (props) => {
      shellRenderCounts.rightRail += 1;
      return Inner(props);
    };
    return { ...actual, RightRail: React.memo(TrackedInner, Original.compare ?? undefined) };
  }

  const OriginalFn = actual.RightRail as unknown as React.FC;
  const TrackedFn: React.FC = (props) => {
    shellRenderCounts.rightRail += 1;
    return OriginalFn(props);
  };
  return { ...actual, RightRail: TrackedFn };
});

vi.mock('../components/TimelineView', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/TimelineView')>();
  const Original = actual.TimelineView as unknown as {
    $$typeof?: symbol;
    type?: React.FC<React.ComponentProps<typeof actual.TimelineView>>;
    compare?:
      | ((
          prev: React.ComponentProps<typeof actual.TimelineView>,
          next: React.ComponentProps<typeof actual.TimelineView>,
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
    const TrackedInner: React.FC<React.ComponentProps<typeof actual.TimelineView>> = (props) => {
      shellRenderCounts.timelineView += 1;
      return Inner(props);
    };
    return { ...actual, TimelineView: React.memo(TrackedInner, Original.compare ?? undefined) };
  }

  const OriginalFn = actual.TimelineView as unknown as React.FC<
    React.ComponentProps<typeof actual.TimelineView>
  >;
  const TrackedFn: React.FC<React.ComponentProps<typeof actual.TimelineView>> = (props) => {
    shellRenderCounts.timelineView += 1;
    return OriginalFn(props);
  };
  return { ...actual, TimelineView: TrackedFn };
});

vi.mock('../components/CompactComposer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/CompactComposer')>();
  type Props = React.ComponentPropsWithoutRef<typeof actual.CompactComposer>;
  type Handle = React.ElementRef<typeof actual.CompactComposer>;
  const Original = actual.CompactComposer as unknown as {
    $$typeof?: symbol;
    type?: {
      $$typeof?: symbol;
      render?: (props: Props, ref: React.ForwardedRef<Handle>) => React.ReactNode;
    };
    compare?: ((prev: Readonly<Props>, next: Readonly<Props>) => boolean) | null;
  };

  if (
    Original &&
    typeof Original === 'object' &&
    Original.$$typeof === Symbol.for('react.memo') &&
    Original.type &&
    Original.type.$$typeof === Symbol.for('react.forward_ref') &&
    typeof Original.type.render === 'function'
  ) {
    const renderFn = Original.type.render;
    const TrackedForwardRef = React.forwardRef<Handle, Props>((props, ref) => {
      shellRenderCounts.compactComposer += 1;
      return renderFn(props, ref);
    });
    return {
      ...actual,
      CompactComposer: React.memo(TrackedForwardRef, Original.compare ?? undefined),
    };
  }

  return actual;
});

vi.mock('../components/ActiveFilterBar', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/ActiveFilterBar')>();
  const Original = actual.ActiveFilterBar as unknown as {
    $$typeof?: symbol;
    type?: React.FC<React.ComponentProps<typeof actual.ActiveFilterBar>>;
    compare?:
      | ((
          prev: React.ComponentProps<typeof actual.ActiveFilterBar>,
          next: React.ComponentProps<typeof actual.ActiveFilterBar>,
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
    const TrackedInner: React.FC<React.ComponentProps<typeof actual.ActiveFilterBar>> = (props) => {
      shellRenderCounts.activeFilterBar += 1;
      return Inner(props);
    };
    return { ...actual, ActiveFilterBar: React.memo(TrackedInner, Original.compare ?? undefined) };
  }

  const OriginalFn = actual.ActiveFilterBar as unknown as React.FC<
    React.ComponentProps<typeof actual.ActiveFilterBar>
  >;
  const TrackedFn: React.FC<React.ComponentProps<typeof actual.ActiveFilterBar>> = (props) => {
    shellRenderCounts.activeFilterBar += 1;
    return OriginalFn(props);
  };
  return { ...actual, ActiveFilterBar: TrackedFn };
});

vi.mock('../components/BoostsCarousel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/BoostsCarousel')>();
  const Original = actual.BoostsCarousel as unknown as {
    $$typeof?: symbol;
    type?: React.FC<React.ComponentProps<typeof actual.BoostsCarousel>>;
    compare?:
      | ((
          prev: React.ComponentProps<typeof actual.BoostsCarousel>,
          next: React.ComponentProps<typeof actual.BoostsCarousel>,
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
    const TrackedInner: React.FC<React.ComponentProps<typeof actual.BoostsCarousel>> = (props) => {
      boostsCarouselRenderCount += 1;
      renderedCarouselKeys.push(props.items[0]?.id ?? 'empty');
      return Inner(props);
    };
    return {
      ...actual,
      BoostsCarousel: React.memo(TrackedInner, Original.compare ?? undefined),
    };
  }

  return actual;
});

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
      const warmPromise = appApi!.ensureMentionDirectory();
      resolveFollowing(Array.from({ length: 80 }, (_, idx) => makeAccount(1000 + idx)));
      resolveFollowers(Array.from({ length: 80 }, (_, idx) => makeAccount(2000 + idx)));
      await Promise.resolve();
      await Promise.resolve();
      await warmPromise;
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

    await act(async () => {
      await appApi!.ensureMentionDirectory();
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

interface MockIOInstance {
  callback: IntersectionObserverCallback;
  options?: IntersectionObserverInit;
  elements: Set<Element>;
  trigger: (target: Element, isIntersecting: boolean) => void;
}

function installMockIntersectionObserver() {
  const OriginalIO = globalThis.IntersectionObserver;
  const instances: MockIOInstance[] = [];

  class ControllableIntersectionObserver implements IntersectionObserver {
    readonly root: Element | Document | null;
    readonly rootMargin: string;
    readonly thresholds: ReadonlyArray<number>;
    private readonly record: MockIOInstance;

    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      this.root = options?.root ?? null;
      this.rootMargin = options?.rootMargin ?? '0px';
      this.thresholds = Array.isArray(options?.threshold)
        ? options.threshold
        : [options?.threshold ?? 0];
      const elements = new Set<Element>();
      this.record = {
        callback,
        options,
        elements,
        trigger: (target, isIntersecting) => {
          const entry = {
            target,
            isIntersecting,
            intersectionRatio: isIntersecting ? 1 : 0,
            boundingClientRect: target.getBoundingClientRect(),
            intersectionRect: target.getBoundingClientRect(),
            rootBounds: null,
            time: performance.now(),
          } as IntersectionObserverEntry;
          callback([entry], this);
        },
      };
      instances.push(this.record);
    }

    observe(target: Element): void {
      this.record.elements.add(target);
    }

    unobserve(target: Element): void {
      this.record.elements.delete(target);
    }

    disconnect(): void {
      this.record.elements.clear();
    }

    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }

  globalThis.IntersectionObserver =
    ControllableIntersectionObserver as unknown as typeof IntersectionObserver;

  return {
    instances,
    setWindow: (visibleIndices: Set<number>) => {
      const windowObserver = instances.find((inst) => inst.options?.rootMargin === '1200px 0px');
      if (!windowObserver) return;
      const chunkEls = Array.from(windowObserver.elements).filter((el) =>
        el.hasAttribute('data-windowed-chunk'),
      );
      chunkEls.forEach((el, idx) => {
        windowObserver.trigger(el, visibleIndices.has(idx));
      });
    },
    restore: () => {
      globalThis.IntersectionObserver = OriginalIO;
    },
  };
}

function makeBoostHeavyPages(pageCount: number, pageSize = 30): Status[][] {
  return Array.from({ length: pageCount }, (_, pIdx) => {
    const page: Status[] = [];
    for (let i = 0; i < pageSize; i += 1) {
      const globalIdx = pIdx * pageSize + i + 1;
      const isBoost = i >= 6 && i < 16; // 10 boosts per 30-post page (>25% => triggers BoostsCarousel)
      const base = makeStatuses(1)[0];
      const id = `p${pIdx + 1}-s${i + 1}`;
      const account = makeAccount(globalIdx);
      if (isBoost) {
        const origId = `p${pIdx + 1}-orig-${i + 1}`;
        page.push({
          ...base,
          id,
          uri: `https://solarium.demo/statuses/${id}`,
          url: `https://solarium.demo/@user${globalIdx}/${id}`,
          account,
          content: '',
          reblog: {
            ...base,
            id: origId,
            uri: `https://solarium.demo/statuses/${origId}`,
            url: `https://solarium.demo/@orig/${origId}`,
            account: makeAccount(globalIdx + 10000),
            content: `<p>Boosted post p${pIdx + 1} #${i + 1}</p>`,
            reblog: null,
          },
        });
      } else {
        page.push({
          ...base,
          id,
          uri: `https://solarium.demo/statuses/${id}`,
          url: `https://solarium.demo/@user${globalIdx}/${id}`,
          account,
          content: `<p>Timeline page ${pIdx + 1} post #${i + 1}</p>`,
          reblog: null,
        });
      }
    }
    return page;
  });
}

function makeNotificationPages(pageCount: number, pageSize = 30): GroupedNotificationsResults[] {
  return Array.from({ length: pageCount }, (_, pIdx) => {
    const accounts: Account[] = [];
    const statuses: Status[] = [];
    const groups: GroupedNotificationsResults['notification_groups'] = [];
    for (let i = 0; i < pageSize; i += 1) {
      const globalIdx = pIdx * pageSize + i + 1;
      const acc = makeAccount(globalIdx);
      const status: Status = {
        ...makeStatuses(1)[0],
        id: `notif-st-${globalIdx}`,
        account: acc,
        content: `<p>Notification status #${globalIdx} with <strong>HTML</strong> &amp; entities</p>`,
      };
      accounts.push(acc);
      statuses.push(status);
      groups.push({
        group_key: `notif-grp-${globalIdx}`,
        notifications_count: 1,
        type: i % 3 === 0 ? 'mention' : 'favourite',
        most_recent_notification_id: `notif-${globalIdx}`,
        page_min_id: `notif-${globalIdx}`,
        page_max_id: `notif-${globalIdx}`,
        latest_page_notification_at: new Date(Date.UTC(2026, 11, 23, 12, 0, 1000 - globalIdx)).toISOString(),
        sample_account_ids: [acc.id],
        status_id: status.id,
      });
    }
    return {
      accounts,
      statuses,
      collections: [],
      notification_groups: groups,
    };
  });
}

describe('Incremental page caching, memoized rows, and bounded DOM windowing benchmarks', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    statusCardRenderCount = 0;
    renderedStatusIds = [];
    boostsCarouselRenderCount = 0;
    renderedCarouselKeys = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('benchmarks 10 timeline pages (300 statuses with boost carousels): zero historical BoostsCarousel/StatusCard re-renders on append or single-post update, and splits auto-streamed pages[0] at 35', async () => {
    const pages10 = makeBoostHeavyPages(10, 30);
    const opts = {
      groupBoosts: true,
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
    };

    // Benchmark buildTimelineEntriesFromPages on appending page 10 and updating 1 status
    timelineUtils.buildTimelineEntriesFromPages(pages10.slice(0, 9), opts);
    const tAppend0 = performance.now();
    const afterAppendEntries = timelineUtils.buildTimelineEntriesFromPages(pages10, opts);
    const appendBuildMs = performance.now() - tAppend0;

    const updatedPages10 = timelineUtils.mapStatusPages(pages10, (s) =>
      s.id === 'p1-s1' ? { ...s, favourited: true, favourites_count: 1 } : s,
    );
    const tUpdate0 = performance.now();
    timelineUtils.buildTimelineEntriesFromPages(updatedPages10, opts);
    const updateBuildMs = performance.now() - tUpdate0;

    expect(afterAppendEntries.filter((e) => e.type === 'boosts-carousel')).toHaveLength(10);

    let emitStream: ((ev: { type: StreamEventType; payload: unknown }) => void) | null = null;
    const proto = DemoMastodonClient.prototype as StreamAwareDemoClient;
    const origConnect = proto.connectStream;
    proto.connectStream = function (_stream, onEvent) {
      emitStream = onEvent;
      return () => {
        emitStream = null;
      };
    };

    vi.spyOn(DemoMastodonClient.prototype, 'getTimelinePage').mockImplementation(async (_kind, reqOpts) => {
      const pageIdx = reqOpts?.max_id ? Number(reqOpts.max_id) : 0;
      const items = pages10[pageIdx] ?? [];
      return {
        items,
        nextMaxId: pageIdx + 1 < pages10.length ? String(pageIdx + 1) : null,
      };
    });

    vi.spyOn(DemoMastodonClient.prototype, 'favouriteStatus').mockImplementation(async (id, active) => {
      const found = pages10.flat().find((s) => s.id === id);
      if (!found) throw new Error(`Not found: ${id}`);
      return {
        ...found,
        favourited: active,
        favourites_count: found.favourites_count + (active ? 1 : -1),
      };
    });

    let appApi: ReturnType<typeof useApp> | null = null;
    const AppController: React.FC = () => {
      appApi = useApp();
      return null;
    };

    try {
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
        expect(container.querySelectorAll('.boosts-carousel')).toHaveLength(1);
      });

      const findLoadMoreButton = (label: string) =>
        Array.from(container.querySelectorAll('button')).find((b) =>
          b.textContent?.includes(label),
        ) as HTMLButtonElement | undefined;

      // Load pages 2..9
      for (let pageNum = 2; pageNum <= 9; pageNum += 1) {
        const btn = findLoadMoreButton('Load older posts');
        expect(btn).toBeDefined();
        await act(async () => {
          fireEvent.click(btn!);
        });
        await waitFor(() => {
          expect(container.querySelectorAll('.boosts-carousel')).toHaveLength(pageNum);
        });
      }

      // Measure appending page 10: zero historical BoostsCarousel or StatusCard re-renders
      statusCardRenderCount = 0;
      renderedStatusIds = [];
      boostsCarouselRenderCount = 0;
      renderedCarouselKeys = [];

      const loadPage10Btn = findLoadMoreButton('Load older posts');
      expect(loadPage10Btn).toBeDefined();
      await act(async () => {
        fireEvent.click(loadPage10Btn!);
      });
      await waitFor(() => {
        expect(container.querySelectorAll('.boosts-carousel')).toHaveLength(10);
      });

      const carouselRendersOnAppend10 = boostsCarouselRenderCount;
      const statusRendersOnAppend10 = statusCardRenderCount;
      expect(carouselRendersOnAppend10).toBe(1); // Only page 10's new BoostsCarousel rendered
      expect(renderedCarouselKeys).toEqual(['p10-s7']);
      expect(statusRendersOnAppend10).toBe(20); // Only page 10's 20 non-boost cards rendered
      expect(renderedStatusIds.every((id) => id.startsWith('p10-'))).toBe(true);

      // Update a single status on page 1: 0 BoostsCarousel re-renders, only p1-s1 StatusCard re-renders
      statusCardRenderCount = 0;
      renderedStatusIds = [];
      boostsCarouselRenderCount = 0;
      renderedCarouselKeys = [];

      const firstArticle = container.querySelector('article')!;
      const favBtn = within(firstArticle).getByRole('button', { name: /^Favorite 0$/i });
      await act(async () => {
        fireEvent.click(favBtn);
      });
      await waitFor(() => {
        expect(within(firstArticle).getByRole('button', { name: /^Favorite 1$/i })).toBeInTheDocument();
      });

      const carouselRendersOnUpdate = boostsCarouselRenderCount;
      expect(carouselRendersOnUpdate).toBe(0);
      expect(Array.from(new Set(renderedStatusIds))).toEqual(['p1-s1']);

      // Auto-stream 10 posts onto page 1 (30 items) -> splits at 35 into 11 chunks total
      act(() => {
        appApi!.updatePrefs({ newPostsBehavior: 'auto' });
      });
      expect(emitStream).not.toBeNull();
      for (let i = 0; i < 10; i += 1) {
        const incoming: Status = {
          ...pages10[0][0],
          id: `auto-stream-${i + 1}`,
          uri: `https://solarium.demo/statuses/auto-stream-${i + 1}`,
          url: `https://solarium.demo/@auto/auto-stream-${i + 1}`,
          content: `<p>Auto stream post #${i + 1}</p>`,
          reblog: null,
        };
        act(() => {
          emitStream!({ type: 'update', payload: incoming });
        });
      }
      expect(container.querySelectorAll('[data-windowed-chunk]')).toHaveLength(11);

      console.log(
        `[timeline-10page-bench] buildAppend=${appendBuildMs.toFixed(2)}ms buildUpdate=${updateBuildMs.toFixed(2)}ms carouselRendersOnAppend10=${carouselRendersOnAppend10} carouselRendersOnUpdate=${carouselRendersOnUpdate} statusRendersOnAppend10=${statusRendersOnAppend10}`,
      );
    } finally {
      proto.connectStream = origConnect;
    }
  }, 30000);

  it('bounds live mounted DOM nodes with IntersectionObserver windowing and mounts collapsed chunks on demand for j/k navigation', async () => {
    const io = installMockIntersectionObserver();
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    const pages10 = makeBoostHeavyPages(10, 30);
    vi.spyOn(DemoMastodonClient.prototype, 'getTimelinePage').mockImplementation(async (_kind, reqOpts) => {
      const pageIdx = reqOpts?.max_id ? Number(reqOpts.max_id) : 0;
      return {
        items: pages10[pageIdx] ?? [],
        nextMaxId: pageIdx + 1 < pages10.length ? String(pageIdx + 1) : null,
      };
    });

    let appApi: ReturnType<typeof useApp> | null = null;
    const AppController: React.FC = () => {
      appApi = useApp();
      return null;
    };

    try {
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
        expect(container.querySelectorAll('[data-windowed-chunk]')).toHaveLength(1);
      });

      const findLoadMoreButton = () =>
        Array.from(container.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Load older posts'),
        ) as HTMLButtonElement | undefined;

      // Load all 10 pages
      for (let pageNum = 2; pageNum <= 10; pageNum += 1) {
        const btn = findLoadMoreButton();
        expect(btn).toBeDefined();
        await act(async () => {
          fireEvent.click(btn!);
        });
        await waitFor(() => {
          expect(container.querySelectorAll('[data-windowed-chunk]')).toHaveLength(pageNum);
        });
      }

      const totalDomNodesUnwindowed = container.querySelectorAll('*').length;

      // Simulate scrolling so only chunks 0 and 1 are in the viewport margin (chunks 2..9 collapsed)
      act(() => {
        io.setWindow(new Set([0, 1]));
      });

      const collapsedAfterScroll = container.querySelectorAll('[data-windowed-chunk="collapsed"]');
      const mountedAfterScroll = container.querySelectorAll('[data-windowed-chunk="mounted"]');
      const mountedDomNodesWindowed = container.querySelectorAll('*').length;

      expect(mountedAfterScroll).toHaveLength(2);
      expect(collapsedAfterScroll).toHaveLength(8);
      expect(mountedDomNodesWindowed).toBeLessThan(totalDomNodesUnwindowed / 3);

      // Now simulate scrolling down so chunk 0 is mounted and chunks 1..9 are collapsed
      act(() => {
        io.setWindow(new Set([0]));
      });
      expect(container.querySelectorAll('[data-windowed-chunk="collapsed"]')).toHaveLength(9);

      // Press 'j' 21 times to cross from page 1 (20 non-boost posts) into collapsed page 2 (post #1 of page 2)
      scrollIntoViewMock.mockClear();
      for (let step = 0; step < 21; step += 1) {
        act(() => {
          fireEvent.keyDown(window, { key: 'j' });
        });
      }

      // Page 2 chunk should now be force-mounted on demand, highlighted, and scrolled into view
      const chunksAfterJ = container.querySelectorAll('[data-windowed-chunk]');
      expect(chunksAfterJ[1].getAttribute('data-windowed-chunk')).toBe('mounted');
      expect(container.textContent).toContain('Timeline page 2 post #1');
      expect(scrollIntoViewMock).toHaveBeenCalled();

      // Collapse page 1 (chunk 0) while page 2 is visible, then press 'k' to navigate back into collapsed page 1
      act(() => {
        io.setWindow(new Set([1]));
      });
      expect(chunksAfterJ[0].getAttribute('data-windowed-chunk')).toBe('collapsed');

      scrollIntoViewMock.mockClear();
      act(() => {
        fireEvent.keyDown(window, { key: 'k' });
      });

      expect(chunksAfterJ[0].getAttribute('data-windowed-chunk')).toBe('mounted');
      expect(scrollIntoViewMock).toHaveBeenCalled();

      console.log(
        `[timeline-windowing-bench] unwindowedNodes=${totalDomNodesUnwindowed} windowedNodes(2/10 pages)=${mountedDomNodesWindowed}`,
      );
    } finally {
      io.restore();
    }
  }, 30000);

  it('benchmarks 10 notification pages (300 groups): single-pass incremental merge, zero htmlToPlainText on prior rows, and bounded DOM windowing', async () => {
    const io = installMockIntersectionObserver();
    const notifPages = makeNotificationPages(10, 30);
    const htmlSpy = vi.spyOn(htmlUtils, 'htmlToPlainText');

    vi.spyOn(DemoMastodonClient.prototype, 'getGroupedNotifications').mockImplementation(
      async (rawOpts) => {
        const opts = rawOpts as { types?: string[]; max_id?: string; limit?: number } | undefined;
        if (!opts?.max_id) return notifPages[0];
        const lastNum = Number(opts.max_id.replace('notif-', ''));
        const nextPageIdx = Math.floor(lastNum / 30);
        return notifPages[nextPageIdx] ?? { accounts: [], statuses: [], notification_groups: [] };
      },
    );
    vi.spyOn(DemoMastodonClient.prototype, 'getNotificationRequests').mockResolvedValue([]);
    vi.spyOn(DemoMastodonClient.prototype, 'getFollowRequests').mockResolvedValue({
      items: [],
      nextMaxId: null,
    });

    let appApi: ReturnType<typeof useApp> | null = null;
    const AppController: React.FC = () => {
      appApi = useApp();
      return null;
    };

    try {
      const { container } = render(
        <AppProvider>
          <AppController />
          <NotificationsView />
        </AppProvider>,
      );

      await act(async () => {
        await appApi!.startDemoSession();
      });

      await waitFor(() => {
        expect(container.querySelectorAll('.notif-row')).toHaveLength(30);
      });
      // Initial load: 30 statuses parsed once
      expect(htmlSpy).toHaveBeenCalledTimes(30);

      const findLoadOlderNotifsBtn = () =>
        Array.from(container.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Load older notifications'),
        ) as HTMLButtonElement | undefined;

      // Load pages 2..9
      for (let pageNum = 2; pageNum <= 9; pageNum += 1) {
        const btn = findLoadOlderNotifsBtn();
        expect(btn).toBeDefined();
        await act(async () => {
          fireEvent.click(btn!);
        });
        await waitFor(() => {
          expect(container.querySelectorAll('[data-windowed-chunk]')).toHaveLength(pageNum);
        });
      }

      // Measure appending page 10: only 30 new htmlToPlainText calls and 0 array-rebuilt Map allocations
      htmlSpy.mockClear();
      const OriginalMap = globalThis.Map;
      let rebuiltMapAllocations = 0;
      class TrackedMap<K, V> extends OriginalMap<K, V> {
        constructor(entries?: readonly (readonly [K, V])[] | null) {
          super(entries);
          if (Array.isArray(entries)) {
            rebuiltMapAllocations += 1;
          }
        }
      }
      globalThis.Map = TrackedMap as unknown as MapConstructor;

      try {
        const loadPage10Btn = findLoadOlderNotifsBtn();
        expect(loadPage10Btn).toBeDefined();
        await act(async () => {
          fireEvent.click(loadPage10Btn!);
        });
        await waitFor(() => {
          expect(container.querySelectorAll('[data-windowed-chunk]')).toHaveLength(10);
        });
      } finally {
        globalThis.Map = OriginalMap;
      }

      const htmlCallsOnAppend10 = htmlSpy.mock.calls.length;
      expect(htmlCallsOnAppend10).toBe(30); // Only page 10's 30 new statuses, NOT all 300
      expect(rebuiltMapAllocations).toBe(0); // Merged incrementally in one pass

      const totalNotifRowsUnwindowed = container.querySelectorAll('.notif-row').length;
      expect(totalNotifRowsUnwindowed).toBe(300);

      // Simulate scrolling past window margin: only pages 8 & 9 mounted, pages 0..7 collapsed
      act(() => {
        io.setWindow(new Set([8, 9]));
      });

      const mountedNotifRowsWindowed = container.querySelectorAll('.notif-row').length;
      expect(mountedNotifRowsWindowed).toBe(60);
      expect(container.querySelectorAll('[data-windowed-chunk="collapsed"]')).toHaveLength(8);

      console.log(
        `[notifications-10page-bench] htmlToPlainTextOnAppend10=${htmlCallsOnAppend10} rebuiltMapsOnAppend10=${rebuiltMapAllocations} rowsUnwindowed=${totalNotifRowsUnwindowed} rowsWindowed=${mountedNotifRowsWindowed}`,
      );
    } finally {
      io.restore();
    }
  }, 30000);

  it('exposes an accessible expand control for collapsed chunks and moves focus into static fallback container', async () => {
    const io = installMockIntersectionObserver();
    try {
      const { container } = render(
        <WindowedChunk itemCount={3} chunkId="a11y-chunk">
          <div>Hidden chunk content</div>
        </WindowedChunk>,
      );

      act(() => {
        io.setWindow(new Set([]));
      });
      const chunkEl = container.querySelector('[data-windowed-chunk="collapsed"]') as HTMLElement | null;
      expect(chunkEl).not.toBeNull();
      expect(container.textContent).not.toContain('Hidden chunk content');
      expect(container.querySelector('[aria-hidden="true"]')).toBeNull();

      const expandButton = screen.getByRole('button', { name: /Show 3 collapsed posts/i });
      // Focusing the expand button alone should not prematurely expand the collapsed chunk
      act(() => {
        expandButton.focus();
      });
      expect(container.querySelector('[data-windowed-chunk="collapsed"]')).not.toBeNull();
      expect(document.activeElement).toBe(expandButton);

      await act(async () => {
        fireEvent.click(expandButton);
      });

      const mountedChunkEl = container.querySelector('[data-windowed-chunk="mounted"]') as HTMLElement | null;
      expect(mountedChunkEl).not.toBeNull();
      expect(container.textContent).toContain('Hidden chunk content');
      expect(document.activeElement).toBe(mountedChunkEl);
      expect(document.activeElement).not.toBe(document.body);
    } finally {
      io.restore();
    }
  });

  it('transfers focus to the first focusable descendant when manually expanding a collapsed chunk', async () => {
    const io = installMockIntersectionObserver();
    try {
      const { container } = render(
        <WindowedChunk itemCount={2} chunkId="focus-expand-chunk">
          <div>
            <button type="button">First revealed action</button>
            <button type="button">Second revealed action</button>
          </div>
        </WindowedChunk>,
      );

      act(() => {
        io.setWindow(new Set([]));
      });
      expect(container.querySelector('[data-windowed-chunk="collapsed"]')).not.toBeNull();

      const expandButton = screen.getByRole('button', { name: /Show 2 collapsed posts/i });
      act(() => {
        expandButton.focus();
      });

      await act(async () => {
        fireEvent.click(expandButton);
      });

      expect(container.querySelector('[data-windowed-chunk="mounted"]')).not.toBeNull();
      const firstAction = screen.getByRole('button', { name: 'First revealed action' });
      expect(document.activeElement).toBe(firstAction);
      expect(document.activeElement).not.toBe(document.body);
    } finally {
      io.restore();
    }
  });

  it('keeps an off-screen chunk mounted while focused and collapses cleanly when focus leaves', () => {
    const io = installMockIntersectionObserver();
    try {
      const { container } = render(
        <div>
          <WindowedChunk itemCount={2} chunkId="focus-guard-chunk">
            <div>
              <button type="button">Inside action 1</button>
              <button type="button">Inside action 2</button>
            </div>
          </WindowedChunk>
          <button type="button">Outside control</button>
        </div>,
      );

      const chunkEl = container.querySelector('[data-chunk-id="focus-guard-chunk"]') as HTMLElement;
      let mockHeight = 420;
      vi.spyOn(chunkEl, 'getBoundingClientRect').mockImplementation(
        () =>
          ({
            height: mockHeight,
            width: 600,
            top: 0,
            left: 0,
            bottom: mockHeight,
            right: 600,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          }) as DOMRect,
      );

      const inside1 = screen.getByRole('button', { name: 'Inside action 1' });
      const inside2 = screen.getByRole('button', { name: 'Inside action 2' });
      const outside = screen.getByRole('button', { name: 'Outside control' });

      act(() => {
        inside1.focus();
      });
      expect(document.activeElement).toBe(inside1);

      // Chunk leaves the viewport window while focused: must remain mounted and retain focus
      act(() => {
        io.setWindow(new Set([]));
      });
      expect(chunkEl.getAttribute('data-windowed-chunk')).toBe('mounted');
      expect(document.activeElement).toBe(inside1);

      // Moving focus to another control inside the same off-screen chunk must keep it mounted
      act(() => {
        inside2.focus();
      });
      expect(chunkEl.getAttribute('data-windowed-chunk')).toBe('mounted');
      expect(document.activeElement).toBe(inside2);

      // Simulate height change while focused off-screen, then move focus outside
      mockHeight = 560;
      act(() => {
        outside.focus();
      });
      expect(document.activeElement).toBe(outside);
      expect(chunkEl.getAttribute('data-windowed-chunk')).toBe('collapsed');
      expect(chunkEl.style.height).toBe('560px');
    } finally {
      io.restore();
    }
  });

  it('refreshes already-resolved notification rows when a later page updates the same status', async () => {
    const originalStatus = makeStatuses(1)[0];
    const acc1 = makeAccount(1);
    const acc2 = makeAccount(2);
    const firstStatus: Status = {
      ...originalStatus,
      id: 'shared-status-1',
      account: acc1,
      content: '<p>Original preview text</p>',
    };
    const secondStatus: Status = {
      ...originalStatus,
      id: 'new-status-2',
      account: acc2,
      content: '<p>Second notification preview</p>',
    };
    const firstGroup = {
      group_key: 'shared-group-1',
      notifications_count: 1,
      type: 'mention' as const,
      most_recent_notification_id: 'notif-1',
      page_min_id: 'notif-1',
      page_max_id: 'notif-1',
      latest_page_notification_at: '2026-12-23T12:00:00.000Z',
      sample_account_ids: [acc1.id],
      status_id: firstStatus.id,
    };
    const secondGroup = {
      group_key: 'group-2',
      notifications_count: 1,
      type: 'favourite' as const,
      most_recent_notification_id: 'notif-2',
      page_min_id: 'notif-2',
      page_max_id: 'notif-2',
      latest_page_notification_at: '2026-12-23T11:59:00.000Z',
      sample_account_ids: [acc2.id],
      status_id: secondStatus.id,
    };

    const fillerGroups = Array.from({ length: 24 }, (_, i) => ({
      group_key: `filler-group-${i}`,
      notifications_count: 1,
      type: 'favourite' as const,
      most_recent_notification_id: `filler-notif-${i}`,
      page_min_id: `filler-notif-${i}`,
      page_max_id: `filler-notif-${i}`,
      latest_page_notification_at: '2026-12-23T11:58:00.000Z',
      sample_account_ids: [acc1.id],
    }));

    vi.spyOn(DemoMastodonClient.prototype, 'getGroupedNotifications').mockImplementation(async (rawOpts) => {
      const opts = rawOpts as { max_id?: string } | undefined;
      if (!opts?.max_id) {
        return {
          accounts: [acc1],
          statuses: [firstStatus],
          collections: [],
          notification_groups: [firstGroup, ...fillerGroups],
        };
      }
      return {
        accounts: [acc2, { ...acc1, display_name: 'Updated User 1' }],
        statuses: [
          { ...firstStatus, content: '<p>Updated preview text</p>' },
          secondStatus,
        ],
        collections: [],
        notification_groups: [secondGroup],
      };
    });
    vi.spyOn(DemoMastodonClient.prototype, 'getNotificationRequests').mockResolvedValue([]);
    vi.spyOn(DemoMastodonClient.prototype, 'getFollowRequests').mockResolvedValue({
      items: [],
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
        <NotificationsView />
      </AppProvider>,
    );

    await act(async () => {
      await appApi!.startDemoSession();
    });

    await waitFor(() => {
      expect(container.textContent).toContain('Original preview text');
    });

    const loadOlderBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Load older notifications'),
    ) as HTMLButtonElement | undefined;
    expect(loadOlderBtn).toBeDefined();
    await act(async () => {
      fireEvent.click(loadOlderBtn!);
    });

    await waitFor(() => {
      expect(container.textContent).toContain('Updated preview text');
    });
    expect(container.textContent).toContain('Updated User 1');
    expect(container.textContent).toContain('Second notification preview');
    expect(container.textContent).not.toContain('Original preview text');
  }, 30000);
});

describe('Mounted App shell render isolation (narrow hooks and split overlay context)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetShellRenderCounts();
    mountedAppActions = null;
    document.title = 'Solarium';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function mountDemoApp() {
    localStorage.setItem(
      'solarium:sessions:v1',
      JSON.stringify([
        {
          id: 'demo-session',
          mode: 'demo',
          instance: 'solarium.demo',
          accessToken: 'demo-token',
          account: null,
        },
      ]),
    );
    localStorage.setItem('solarium:active-session:v1', 'demo-session');

    const result = render(<App />);

    await waitFor(
      () => {
        expect(mountedAppActions).not.toBeNull();
        expect(result.container.querySelector('.status-card')).not.toBeNull();
        expect(result.container.querySelector('#quick-compose-input')).not.toBeNull();
      },
      { timeout: 10000 },
    );

    // Allow initial hydration effects to settle before capturing baseline counts.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });

    return result;
  }

  it('causes zero extra renders of RightRail, TimelineView, CompactComposer, and ActiveFilterBar on ensureMentionDirectory, ensureCustomEmojis, and refreshLists', async () => {
    await mountDemoApp();
    expect(mountedAppActions).not.toBeNull();

    // 1. ensureMentionDirectory()
    resetShellRenderCounts();
    await act(async () => {
      await mountedAppActions!.ensureMentionDirectory();
    });
    expect(shellRenderCounts.leftRail).toBe(0);
    expect(shellRenderCounts.rightRail).toBe(0);
    expect(shellRenderCounts.timelineView).toBe(0);
    expect(shellRenderCounts.compactComposer).toBe(0);
    expect(shellRenderCounts.activeFilterBar).toBe(0);

    // 2. ensureCustomEmojis()
    resetShellRenderCounts();
    await act(async () => {
      await mountedAppActions!.ensureCustomEmojis();
    });
    expect(shellRenderCounts.leftRail).toBe(0);
    expect(shellRenderCounts.rightRail).toBe(0);
    expect(shellRenderCounts.timelineView).toBe(0);
    expect(shellRenderCounts.compactComposer).toBe(0);
    expect(shellRenderCounts.activeFilterBar).toBe(0);

    // 3. refreshLists()
    resetShellRenderCounts();
    await act(async () => {
      await mountedAppActions!.refreshLists();
    });
    expect(shellRenderCounts.leftRail).toBe(0);
    expect(shellRenderCounts.rightRail).toBe(0);
    expect(shellRenderCounts.timelineView).toBe(0);
    expect(shellRenderCounts.compactComposer).toBe(0);
    expect(shellRenderCounts.activeFilterBar).toBe(0);
  }, 20000);

  it('causes zero extra renders of LeftRail, RightRail, TimelineView, CompactComposer, and ActiveFilterBar on setShortcutsOpen(true)', async () => {
    await mountDemoApp();
    expect(mountedAppActions).not.toBeNull();

    resetShellRenderCounts();
    await act(async () => {
      mountedAppActions!.setShortcutsOpen(true);
    });
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /Keyboard shortcuts/i })).toBeInTheDocument();
    });

    expect(shellRenderCounts.leftRail).toBe(0);
    expect(shellRenderCounts.rightRail).toBe(0);
    expect(shellRenderCounts.timelineView).toBe(0);
    expect(shellRenderCounts.compactComposer).toBe(0);
    expect(shellRenderCounts.activeFilterBar).toBe(0);
  }, 20000);

  it('causes zero extra renders of CompactComposer on updatePrefs and bumpTimeline, and updates document.title accurately for list routes', async () => {
    await mountDemoApp();
    expect(mountedAppActions).not.toBeNull();

    // 1. updatePrefs()
    resetShellRenderCounts();
    await act(async () => {
      mountedAppActions!.updatePrefs({ hideBoosts: true });
    });
    expect(shellRenderCounts.compactComposer).toBe(0);

    // 2. bumpTimeline()
    resetShellRenderCounts();
    await act(async () => {
      mountedAppActions!.bumpTimeline();
    });
    expect(shellRenderCounts.rightRail).toBe(0);
    expect(shellRenderCounts.compactComposer).toBe(0);

    // 3. document.title updates accurately for list routes (via DocumentTitleSync)
    await act(async () => {
      await mountedAppActions!.refreshLists();
    });
    const demoClient = new DemoMastodonClient();
    const demoLists = await demoClient.getLists();
    expect(demoLists.length).toBeGreaterThan(0);
    const firstList = demoLists[0];

    await act(async () => {
      mountedAppActions!.navigate({ view: 'list', listId: firstList.id });
    });
    await waitFor(() => {
      expect(document.title).toContain(firstList.title);
    });
  }, 20000);
});

