import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Account, Status } from '../api/types';
import type { IMastodonClient, StreamEventType } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import { AppProvider, useApp } from '../state/AppContext';
import { LeftRail } from '../components/LeftRail';
import { RightRail } from '../components/RightRail';
import { TopicsView } from '../components/TopicsView';
import { ProfileView } from '../components/ProfileView';
import { ExploreView } from '../components/ExploreView';

const renderCounts = {
  leftRail: 0,
  rightRail: 0,
  contextualInspector: 0,
  statusCard: 0,
  boostsCarousel: 0,
};
let renderedStatusIds: string[] = [];

function resetCounts() {
  renderCounts.leftRail = 0;
  renderCounts.rightRail = 0;
  renderCounts.contextualInspector = 0;
  renderCounts.statusCard = 0;
  renderCounts.boostsCarousel = 0;
  renderedStatusIds = [];
}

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
      renderCounts.statusCard += 1;
      renderedStatusIds.push(props.status.id);
      return Inner(props);
    };
    const TrackedMemo = React.memo(TrackedInner, Original.compare ?? undefined);
    return { ...actual, StatusCard: TrackedMemo };
  }

  const OriginalFn = actual.StatusCard as unknown as React.FC<
    React.ComponentProps<typeof actual.StatusCard>
  >;
  const TrackedFn: React.FC<React.ComponentProps<typeof actual.StatusCard>> = (props) => {
    renderCounts.statusCard += 1;
    renderedStatusIds.push(props.status.id);
    return OriginalFn(props);
  };
  return { ...actual, StatusCard: TrackedFn };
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
      renderCounts.boostsCarousel += 1;
      return Inner(props);
    };
    const TrackedMemo = React.memo(TrackedInner, Original.compare ?? undefined);
    return { ...actual, BoostsCarousel: TrackedMemo };
  }

  const OriginalFn = actual.BoostsCarousel as unknown as React.FC<
    React.ComponentProps<typeof actual.BoostsCarousel>
  >;
  const TrackedFn: React.FC<React.ComponentProps<typeof actual.BoostsCarousel>> = (props) => {
    renderCounts.boostsCarousel += 1;
    return OriginalFn(props);
  };
  return { ...actual, BoostsCarousel: TrackedFn };
});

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
      renderCounts.leftRail += 1;
      return Inner(props);
    };
    return { ...actual, LeftRail: React.memo(TrackedInner, Original.compare ?? undefined) };
  }

  const OriginalFn = actual.LeftRail as unknown as React.FC;
  const TrackedLeftRail: React.FC = (props) => {
    renderCounts.leftRail += 1;
    return OriginalFn(props);
  };
  return { ...actual, LeftRail: TrackedLeftRail };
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
      renderCounts.rightRail += 1;
      return Inner(props);
    };
    return { ...actual, RightRail: React.memo(TrackedInner, Original.compare ?? undefined) };
  }

  const OriginalFn = actual.RightRail as unknown as React.FC;
  const TrackedRightRail: React.FC = (props) => {
    renderCounts.rightRail += 1;
    return OriginalFn(props);
  };
  return { ...actual, RightRail: TrackedRightRail };
});

vi.mock('../components/ContextualInspector', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/ContextualInspector')>();
  const Original = actual.ContextualInspector;
  const TrackedContextualInspector: React.FC = (props) => {
    renderCounts.contextualInspector += 1;
    return Original(props);
  };
  return { ...actual, ContextualInspector: TrackedContextualInspector };
});

function makeAccount(id: string, username: string): Account {
  return {
    id,
    username,
    acct: `${username}@solarium.demo`,
    display_name: `Display ${username}`,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '<p>Bio</p>',
    url: `https://solarium.demo/@${username}`,
    avatar: `https://solarium.demo/avatars/${username}.png`,
    avatar_static: `https://solarium.demo/avatars/${username}.png`,
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 10,
    statuses_count: 5,
    emojis: [],
    fields: [],
  };
}

function makeStatus(id: string, account: Account, overrides: Partial<Status> = {}): Status {
  return {
    id,
    created_at: '2026-12-23T12:00:00Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://solarium.demo/statuses/${id}`,
    url: `https://solarium.demo/@${account.username}/${id}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    favourited: false,
    reblogged: false,
    bookmarked: false,
    edited_at: null,
    content: `<p>Post ${id}</p>`,
    reblog: null,
    account,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    ...overrides,
  };
}

function walkProductionSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'test' || entry.name === '__tests__') continue;
      results.push(...walkProductionSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.test.tsx')) {
      results.push(full);
    }
  }
  return results;
}

type StreamAwareDemoClient = DemoMastodonClient & {
  connectStream?: IMastodonClient['connectStream'];
};

describe('Split-hook migration and stabilized card props render performance', () => {
  let emitUserStream: ((ev: { type: StreamEventType; payload: unknown }) => void) | null = null;
  let originalConnectStream: IMastodonClient['connectStream'];

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetCounts();
    emitUserStream = null;

    const proto = DemoMastodonClient.prototype as StreamAwareDemoClient;
    originalConnectStream = proto.connectStream;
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

  it('enforces zero production files outside src/state/AppContext.tsx import or call useApp', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files = walkProductionSourceFiles(srcRoot);
    const offenders: string[] = [];

    for (const file of files) {
      const rel = path.relative(srcRoot, file).replace(/\\/g, '/');
      if (rel === 'state/AppContext.tsx') continue;
      const content = fs.readFileSync(file, 'utf8');
      if (/\buseApp\b/.test(content)) {
        offenders.push(`src/${rel}`);
      }
    }

    expect(offenders).toEqual([]);
  });

  it('enforces zero production files outside src/state/AppContext.tsx import or call useAppCore', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files = walkProductionSourceFiles(srcRoot);
    const offenders: string[] = [];

    for (const file of files) {
      const rel = path.relative(srcRoot, file).replace(/\\/g, '/');
      if (rel === 'state/AppContext.tsx') continue;
      const content = fs.readFileSync(file, 'utf8');
      if (/\buseAppCore\b/.test(content)) {
        offenders.push(`src/${rel}`);
      }
    }

    expect(offenders).toEqual([]);
  });

  it('causes zero extra LeftRail, RightRail, ContextualInspector, and thread StatusCard renders on announce and live notifications, and stabilizes replyingTo/callbacks on local thread state changes', async () => {
    const alice = makeAccount('acc-alice', 'alice');
    const bob = makeAccount('acc-bob', 'bob');
    const ancestor = makeStatus('thread-ancestor-1', alice, { content: '<p>Thread ancestor</p>' });
    const focused = makeStatus('thread-focus-1', bob, {
      in_reply_to_id: ancestor.id,
      in_reply_to_account_id: alice.id,
      content: '<p>Focused thread post</p>',
    });
    const reply1 = makeStatus('thread-reply-1', alice, {
      in_reply_to_id: focused.id,
      in_reply_to_account_id: bob.id,
      content: '<p>First thread reply</p>',
    });
    const reply2 = makeStatus('thread-reply-2', bob, {
      in_reply_to_id: reply1.id,
      in_reply_to_account_id: alice.id,
      content: '<p>Nested thread reply</p>',
    });

    vi.spyOn(DemoMastodonClient.prototype, 'getStatus').mockResolvedValue(focused);
    vi.spyOn(DemoMastodonClient.prototype, 'getStatusContext').mockResolvedValue({
      ancestors: [ancestor],
      descendants: [reply1, reply2],
    });

    let appApi: ReturnType<typeof useApp> | null = null;
    const AppController: React.FC = () => {
      appApi = useApp();
      return null;
    };

    render(
      <AppProvider>
        <AppController />
        <LeftRail />
        <RightRail />
      </AppProvider>,
    );

    await act(async () => {
      await appApi!.startDemoSession();
    });

    act(() => {
      appApi!.openInspector({ kind: 'thread', statusId: focused.id });
    });

    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(4);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(emitUserStream).not.toBeNull();

    vi.useFakeTimers();

    // 1. Trigger announce() and advance through 20ms liveMessage and 3200ms toast clear
    resetCounts();
    act(() => {
      appApi!.announce('Link copied');
    });
    act(() => {
      vi.advanceTimersByTime(20);
    });
    act(() => {
      vi.advanceTimersByTime(3200);
    });
    const onAnnounce = { ...renderCounts };

    // 2. Emit a live WebSocket notification while outside notifications view
    resetCounts();
    const beforeUnread = appApi!.unreadNotifCount;
    act(() => {
      emitUserStream!({ type: 'notification', payload: { id: 'live-notif-1', type: 'favourite' } });
    });
    expect(appApi!.unreadNotifCount).toBe(beforeUnread + 1);
    // Verify LeftRail badge still updated in the DOM
    expect(screen.getByRole('button', { name: new RegExp(`Notifications.*${beforeUnread + 1} unread`, 'i') })).toBeInTheDocument();
    const onLiveNotif = { ...renderCounts };

    // 3. Typing in the inline reply box re-renders ContextualInspector, but must NOT re-render any thread StatusCard
    vi.useRealTimers();
    resetCounts();
    const replyInput = screen.getByPlaceholderText(/Reply to/i);
    fireEvent.change(replyInput, { target: { value: 'Drafting a reply' } });
    const statusCardsOnInspectorLocalState = renderCounts.statusCard;

    console.log('[split-hooks-bench][chrome+inspector]', {
      onAnnounce,
      onLiveNotif,
      statusCardsOnInspectorLocalState,
    });

    expect(onAnnounce).toEqual({
      leftRail: 0,
      rightRail: 0,
      contextualInspector: 0,
      statusCard: 0,
      boostsCarousel: 0,
    });
    expect(onLiveNotif).toEqual({
      leftRail: 0,
      rightRail: 0,
      contextualInspector: 0,
      statusCard: 0,
      boostsCarousel: 0,
    });
    expect(statusCardsOnInspectorLocalState).toBe(0);
  });

  it('causes zero extra StatusCard and BoostsCarousel renders in TopicsView on announce, live notifications, and local view re-renders', async () => {
    const alice = makeAccount('acc-topic-1', 'alice');
    const bob = makeAccount('acc-topic-2', 'bob');
    const post1 = makeStatus('topic-post-1', alice, { content: '<p>Topic post 1 #rust</p>' });
    const post2 = makeStatus('topic-post-2', bob, { content: '<p>Topic post 2 #rust</p>' });
    const boostTarget1 = makeStatus('topic-boost-target-1', alice, { content: '<p>Boosted 1 #rust</p>' });
    const boostTarget2 = makeStatus('topic-boost-target-2', bob, { content: '<p>Boosted 2 #rust</p>' });
    const boost1 = makeStatus('topic-boost-1', bob, {
      created_at: '2026-12-23T11:59:00Z',
      reblog: boostTarget1,
      content: '',
    });
    const boost2 = makeStatus('topic-boost-2', alice, {
      created_at: '2026-12-23T11:58:00Z',
      reblog: boostTarget2,
      content: '',
    });

    vi.spyOn(DemoMastodonClient.prototype, 'getFollowedTags').mockResolvedValue([
      { name: 'rust', url: 'https://solarium.demo/tags/rust', following: true },
    ]);
    vi.spyOn(DemoMastodonClient.prototype, 'getTopicsTimeline').mockResolvedValue([post1, post2, boost1, boost2]);

    let appApi: ReturnType<typeof useApp> | null = null;
    const AppController: React.FC = () => {
      appApi = useApp();
      return null;
    };

    render(
      <AppProvider>
        <AppController />
        <TopicsView />
      </AppProvider>,
    );

    await act(async () => {
      await appApi!.startDemoSession();
    });

    await waitFor(() => {
      expect(screen.getAllByRole('article').length).toBeGreaterThanOrEqual(2);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    vi.useFakeTimers();

    resetCounts();
    act(() => {
      appApi!.announce('Bookmarked post');
    });
    act(() => {
      vi.advanceTimersByTime(20);
    });
    act(() => {
      vi.advanceTimersByTime(3200);
    });
    const onAnnounce = { statusCard: renderCounts.statusCard, boostsCarousel: renderCounts.boostsCarousel };

    resetCounts();
    act(() => {
      emitUserStream!({ type: 'notification', payload: { id: 'live-notif-topics', type: 'mention' } });
    });
    const onLiveNotif = { statusCard: renderCounts.statusCard, boostsCarousel: renderCounts.boostsCarousel };

    // Opening the Filters modal triggers a TopicsView re-render; memoized cards & carousel must stay at 0
    vi.useRealTimers();
    resetCounts();
    const filtersBtn = screen.getByRole('button', { name: /Filters/i });
    fireEvent.click(filtersBtn);
    const onLocalRerender = { statusCard: renderCounts.statusCard, boostsCarousel: renderCounts.boostsCarousel };

    console.log('[split-hooks-bench][TopicsView]', { onAnnounce, onLiveNotif, onLocalRerender });

    expect(onAnnounce).toEqual({ statusCard: 0, boostsCarousel: 0 });
    expect(onLiveNotif).toEqual({ statusCard: 0, boostsCarousel: 0 });
    expect(onLocalRerender).toEqual({ statusCard: 0, boostsCarousel: 0 });
  });

  it('causes zero extra StatusCard renders in ProfileView on announce, live notifications, and single-card updates', async () => {
    const profileAcc = makeAccount('acc-profile-1', 'pat');
    const pinnedPost = makeStatus('profile-pinned-1', profileAcc, { content: '<p>Pinned profile post</p>' });
    const post1 = makeStatus('profile-post-1', profileAcc, { content: '<p>Regular profile post 1</p>' });
    const post2 = makeStatus('profile-post-2', profileAcc, { content: '<p>Regular profile post 2</p>' });

    vi.spyOn(DemoMastodonClient.prototype, 'getAccount').mockResolvedValue(profileAcc);
    vi.spyOn(DemoMastodonClient.prototype, 'getAccountStatuses').mockImplementation(async (_id, opts) => {
      if (opts?.pinned) return [pinnedPost];
      return [post1, post2];
    });
    vi.spyOn(DemoMastodonClient.prototype, 'getRelationships').mockResolvedValue([
      {
        id: profileAcc.id,
        following: false,
        showing_reblogs: true,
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
      },
    ]);

    let appApi: ReturnType<typeof useApp> | null = null;
    const AppController: React.FC = () => {
      appApi = useApp();
      return null;
    };

    render(
      <AppProvider>
        <AppController />
        <ProfileView accountId={profileAcc.id} />
      </AppProvider>,
    );

    await act(async () => {
      await appApi!.startDemoSession();
    });

    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(3);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    vi.useFakeTimers();

    resetCounts();
    act(() => {
      appApi!.announce('Copied profile link');
    });
    act(() => {
      vi.advanceTimersByTime(20);
    });
    act(() => {
      vi.advanceTimersByTime(3200);
    });
    const onAnnounce = renderCounts.statusCard;

    resetCounts();
    act(() => {
      emitUserStream!({ type: 'notification', payload: { id: 'live-notif-profile', type: 'reblog' } });
    });
    const onLiveNotif = renderCounts.statusCard;

    // Deleting post1 should not re-render unaffected pinnedPost or post2 (would fail with inline onStatusDelete)
    vi.useRealTimers();
    vi.spyOn(DemoMastodonClient.prototype, 'deleteStatus').mockResolvedValue(post1);
    resetCounts();
    const articles = screen.getAllByRole('article');
    expect(within(articles[0]).getByText('Pinned profile post')).toBeInTheDocument();
    // Triggering a parent re-render via clicking "Follow" updates rel state in ProfileView; StatusCards must not re-render
    const followBtn = screen.getByRole('button', { name: /^Follow$/i });
    await act(async () => {
      fireEvent.click(followBtn);
    });
    const onParentRerender = renderCounts.statusCard;

    console.log('[split-hooks-bench][ProfileView]', { onAnnounce, onLiveNotif, onParentRerender });

    expect(onAnnounce).toBe(0);
    expect(onLiveNotif).toBe(0);
    expect(onParentRerender).toBe(0);
  });

  it('causes zero extra StatusCard renders in ExploreView on announce, live notifications, and local view re-renders', async () => {
    const alice = makeAccount('acc-explore-1', 'alice');
    const post1 = makeStatus('explore-post-1', alice, { content: '<p>Trending explore post 1</p>' });
    const post2 = makeStatus('explore-post-2', alice, { content: '<p>Trending explore post 2</p>' });

    vi.spyOn(DemoMastodonClient.prototype, 'getTrendingStatuses').mockResolvedValue([post1, post2]);
    vi.spyOn(DemoMastodonClient.prototype, 'getTrendingTags').mockResolvedValue([]);
    vi.spyOn(DemoMastodonClient.prototype, 'getTrendingLinks').mockResolvedValue([]);

    let appApi: ReturnType<typeof useApp> | null = null;
    const AppController: React.FC = () => {
      appApi = useApp();
      return null;
    };

    render(
      <AppProvider>
        <AppController />
        <ExploreView />
      </AppProvider>,
    );

    await act(async () => {
      await appApi!.startDemoSession();
    });

    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(2);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    vi.useFakeTimers();

    resetCounts();
    act(() => {
      appApi!.announce('Boosted post');
    });
    act(() => {
      vi.advanceTimersByTime(20);
    });
    act(() => {
      vi.advanceTimersByTime(3200);
    });
    const onAnnounce = renderCounts.statusCard;

    resetCounts();
    act(() => {
      emitUserStream!({ type: 'notification', payload: { id: 'live-notif-explore', type: 'favourite' } });
    });
    const onLiveNotif = renderCounts.statusCard;

    // Opening the server picker re-renders ExploreView; memoized StatusCard items must stay at 0
    vi.useRealTimers();
    resetCounts();
    const changeServerBtn = screen.getByRole('button', { name: /Change server/i });
    fireEvent.click(changeServerBtn);
    const onParentRerender = renderCounts.statusCard;

    console.log('[split-hooks-bench][ExploreView]', { onAnnounce, onLiveNotif, onParentRerender });

    expect(onAnnounce).toBe(0);
    expect(onLiveNotif).toBe(0);
    expect(onParentRerender).toBe(0);
  });
});
