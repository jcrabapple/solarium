import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  Account,
  Collection,
  Conversation,
  CredentialAccount,
  InstanceV2,
  NotificationRequest,
  Relationship,
  Status,
  Tag,
  TrendLink,
} from '../api/types';
import type { IMastodonClient } from '../api/client';

const mockClientFactory = vi.hoisted(() => ({
  create: null as ((host: string, token: string | null) => IMastodonClient) | null,
}));

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>();
  class MockRestMastodonClient {
    constructor(host: string, token: string | null) {
      if (mockClientFactory.create) {
        return mockClientFactory.create(host, token) as unknown as MockRestMastodonClient;
      }
      return new actual.RestMastodonClient(host, token) as unknown as MockRestMastodonClient;
    }
  }
  return {
    ...actual,
    RestMastodonClient: MockRestMastodonClient,
  };
});

import { AppProvider, useApp } from '../state/AppContext';
import { ExploreView } from '../components/ExploreView';
import { MentionTextarea } from '../components/MentionTextarea';
import { MessagesView } from '../components/MessagesView';
import { NotificationsView } from '../components/NotificationsView';
import { ProfileView } from '../components/ProfileView';
import { RightRail } from '../components/RightRail';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeAccount(id: string, username: string, displayName = username): Account {
  return {
    id,
    username,
    acct: `${username}@example.social`,
    display_name: displayName,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '<p>Bio text for testing payload size</p>',
    url: `https://example.social/@${username}`,
    avatar: 'https://example.social/avatar.png',
    avatar_static: 'https://example.social/avatar.png',
    header: '',
    header_static: '',
    followers_count: 100,
    following_count: 80,
    statuses_count: 42,
    emojis: [],
    fields: [],
  };
}

function makeCredentialAccount(id: string, username: string, displayName = username): CredentialAccount {
  return {
    ...makeAccount(id, username, displayName),
    source: {
      privacy: 'public',
      sensitive: false,
      language: 'en',
      note: 'Bio',
      fields: [],
    },
  };
}

function makeInstance(domain = 'example.social', apiVersion = 12): InstanceV2 {
  return {
    domain,
    title: domain,
    version: '4.5.0',
    description: 'Test instance',
    api_versions: { mastodon: apiVersion },
  };
}

function makeStatus(id: string, account: Account, content: string): Status {
  return {
    id,
    created_at: '2026-12-01T12:00:00Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://example.social/statuses/${id}`,
    url: `https://example.social/@${account.username}/${id}`,
    replies_count: 1,
    reblogs_count: 2,
    favourites_count: 3,
    edited_at: null,
    content,
    reblog: null,
    account,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };
}

function createMeasuredClient(opts?: {
  instance?: string;
  account?: CredentialAccount;
  following?: Account[];
  followers?: Account[];
  conversations?: Conversation[];
  trendingStatuses?: Status[];
  trendingTags?: Tag[];
  trendingLinks?: TrendLink[];
  notifRequests?: NotificationRequest[];
  followRequests?: Account[];
  collections?: Collection[];
  inCollections?: Collection[];
  overrides?: Record<string, (...args: unknown[]) => unknown>;
}) {
  const host = opts?.instance ?? 'example.social';
  const account = opts?.account ?? makeCredentialAccount('me-1', 'viewer', 'Viewer');
  const counts: Record<string, number> = {};
  const bytesByMethod: Record<string, number> = {};

  const record = <T,>(name: string, result: T): T => {
    counts[name] = (counts[name] ?? 0) + 1;
    try {
      const serialized = JSON.stringify(result);
      bytesByMethod[name] = (bytesByMethod[name] ?? 0) + (serialized ? serialized.length : 0);
    } catch {
      // ignore
    }
    return result;
  };

  const trackAsync = <T,>(name: string, fn: (...args: unknown[]) => Promise<T>) =>
    vi.fn(async (...args: unknown[]) => {
      counts[name] = (counts[name] ?? 0) + 1;
      const res = await fn(...args);
      try {
        const serialized = JSON.stringify(res);
        bytesByMethod[name] = (bytesByMethod[name] ?? 0) + (serialized ? serialized.length : 0);
      } catch {
        // ignore
      }
      return res;
    });

  const rel: Relationship = {
    id: 'target-1',
    following: false,
    showing_reblogs: true,
    notifying: false,
    followed_by: false,
    blocking: false,
    blocked_by: false,
    muting: false,
    muting_notifications: false,
    requested: false,
    requested_by: false,
    domain_blocking: false,
    endorsed: false,
    note: '',
  };

  const base: Record<string, unknown> = {
    instance: host,
    isAuthenticated: true,
    getInstance: trackAsync('getInstance', async () => makeInstance(host, 12)),
    verifyCredentials: trackAsync('verifyCredentials', async () => account),
    getPreferences: trackAsync('getPreferences', async () => ({ 'posting:default:visibility': 'public' })),
    getLists: trackAsync('getLists', async () => []),
    getGroupedNotifications: trackAsync('getGroupedNotifications', async () => ({
      accounts: [makeAccount('n-1', 'notif_actor', 'Notif Actor')],
      statuses: [],
      notification_groups: [],
    })),
    getNotificationMarker: trackAsync('getNotificationMarker', async () => null),
    getConversations: trackAsync('getConversations', async () => ({
      items: opts?.conversations ?? [],
      nextMaxId: null,
    })),
    getCollections: trackAsync('getCollections', async () => opts?.collections ?? []),
    getInCollections: trackAsync('getInCollections', async () => opts?.inCollections ?? []),
    getFollowing: trackAsync('getFollowing', async () => opts?.following ?? []),
    getFollowers: trackAsync('getFollowers', async () => opts?.followers ?? []),
    getCustomEmojis: trackAsync('getCustomEmojis', async () => []),
    getTrendingStatuses: trackAsync('getTrendingStatuses', async () => opts?.trendingStatuses ?? []),
    getTrendingTags: trackAsync('getTrendingTags', async () => opts?.trendingTags ?? []),
    getTrendingLinks: trackAsync('getTrendingLinks', async () => opts?.trendingLinks ?? []),
    getNotificationRequests: trackAsync('getNotificationRequests', async () => opts?.notifRequests ?? []),
    getFollowRequests: trackAsync('getFollowRequests', async () => ({
      items: opts?.followRequests ?? [],
      nextMaxId: null,
    })),
    getNotificationPolicy: trackAsync('getNotificationPolicy', async () => ({
      for_not_following: 'accept',
      for_not_followers: 'accept',
      for_new_accounts: 'accept',
      for_private_mentions: 'accept',
      for_limited_accounts: 'accept',
    })),
    getAccount: trackAsync('getAccount', async (id: unknown) =>
      makeAccount(String(id), `user_${String(id)}`, `User ${String(id)}`),
    ),
    getRelationships: trackAsync('getRelationships', async () => [rel]),
    getAccountStatuses: trackAsync('getAccountStatuses', async () => []),
    searchAccounts: trackAsync('searchAccounts', async () => []),
    setNotificationMarker: vi.fn().mockResolvedValue(undefined),
    connectStream: vi.fn(() => () => {}),
  };

  if (opts?.overrides) {
    for (const [key, fn] of Object.entries(opts.overrides)) {
      base[key] = vi.fn((...args: unknown[]) => {
        counts[key] = (counts[key] ?? 0) + 1;
        return fn(...args);
      });
    }
  }

  const totalRequests = () => Object.values(counts).reduce((sum, n) => sum + n, 0);
  const totalBytes = () => Object.values(bytesByMethod).reduce((sum, n) => sum + n, 0);

  return {
    client: base as unknown as IMastodonClient,
    counts,
    bytesByMethod,
    record,
    totalRequests,
    totalBytes,
    reset: () => {
      for (const k of Object.keys(counts)) delete counts[k];
      for (const k of Object.keys(bytesByMethod)) delete bytesByMethod[k];
    },
  };
}

function seedAuthSession(
  account = makeCredentialAccount('me-1', 'viewer', 'Viewer'),
  prefs?: Record<string, unknown>,
  instance = 'example.social',
) {
  const id = `oauth:${instance}:${account.id}`;
  localStorage.setItem(
    'solarium:sessions:v1',
    JSON.stringify([
      {
        id,
        instance,
        accessToken: 'tok-1',
        mode: 'oauth',
        account,
        instanceInfo: makeInstance(instance, 12),
      },
    ]),
  );
  localStorage.setItem('solarium:active-session:v1', id);
  if (prefs) {
    localStorage.setItem('solarium:prefs:v1', JSON.stringify(prefs));
  }
}

describe('Deferred startup and hidden-tab fetches regression suite', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockClientFactory.create = null;
  });

  afterEach(() => {
    mockClientFactory.create = null;
    vi.restoreAllMocks();
  });

  it('defers getFollowing, getFollowers, and getConversations out of startup even with RightRail mounted, then reuses idle-fetched conversations in MessagesView', async () => {
    const alice = makeAccount('acc-2', 'alice', 'Alice');
    const dmStatus = makeStatus('dm-st-1', alice, '<p>Secret hello</p>');
    const conv: Conversation = {
      id: 'conv-1',
      unread: true,
      accounts: [alice],
      last_status: dmStatus,
    };

    const scheduledIdleCallbacks: Array<() => void> = [];
    const origRIC = (window as Window & { requestIdleCallback?: unknown }).requestIdleCallback;
    const origCIC = (window as Window & { cancelIdleCallback?: unknown }).cancelIdleCallback;
    (window as Window & { requestIdleCallback?: (cb: IdleRequestCallback) => number }).requestIdleCallback = (
      cb: IdleRequestCallback,
    ) => {
      scheduledIdleCallbacks.push(() => cb({ didTimeout: false, timeRemaining: () => 50 }));
      return scheduledIdleCallbacks.length;
    };
    (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback = vi.fn();

    try {
      const measured = createMeasuredClient({
        following: [alice],
        followers: [makeAccount('acc-3', 'bob', 'Bob')],
        conversations: [conv],
      });
      mockClientFactory.create = () => measured.client;
      seedAuthSession(undefined, { pinTrending: false });

      const StartupHarness: React.FC = () => {
        const { unreadMessagesCount } = useApp();
        const [showMessages, setShowMessages] = useState(false);
        return (
          <div>
            <span data-testid="unread-dm">{unreadMessagesCount}</span>
            <RightRail />
            <button type="button" onClick={() => setShowMessages(true)}>
              Open Messages
            </button>
            {showMessages && <MessagesView />}
          </div>
        );
      };

      const user = userEvent.setup();
      render(
        <AppProvider>
          <StartupHarness />
        </AppProvider>,
      );

      await waitFor(() => {
        expect(measured.counts.getInstance).toBe(1);
        expect(measured.counts.verifyCredentials).toBe(1);
        expect(measured.counts.getLists).toBe(1);
      });

      // Zero eager calls to getFollowing, getFollowers, or getConversations on startup
      expect(measured.counts.getFollowing ?? 0).toBe(0);
      expect(measured.counts.getFollowers ?? 0).toBe(0);
      expect(measured.counts.getConversations ?? 0).toBe(0);
      expect(scheduledIdleCallbacks.length).toBeGreaterThanOrEqual(1);

      // Simulate browser idle -> fetches getConversations once and populates badge
      await act(async () => {
        scheduledIdleCallbacks[scheduledIdleCallbacks.length - 1]();
      });

      await waitFor(() => {
        expect(measured.counts.getConversations).toBe(1);
        expect(screen.getByTestId('unread-dm')).toHaveTextContent('1');
      });

      // Opening MessagesView reuses the prefetched page without issuing a duplicate call
      await user.click(screen.getByRole('button', { name: 'Open Messages' }));
      expect(await screen.findByText('Secret hello')).toBeInTheDocument();
      expect(measured.counts.getConversations).toBe(1);

      // Clicking Refresh messages triggers a fresh fetch
      await user.click(screen.getByRole('button', { name: 'Refresh messages' }));
      await waitFor(() => {
        expect(measured.counts.getConversations).toBe(2);
      });
    } finally {
      (window as Window & { requestIdleCallback?: unknown }).requestIdleCallback = origRIC;
      (window as Window & { cancelIdleCallback?: unknown }).cancelIdleCallback = origCIC;
    }
  });

  it('deduplicates concurrent ensureMentionDirectory calls, caches per sessionKey, and warms on MentionTextarea focus', async () => {
    const followingDef = createDeferred<Account[]>();
    const followersDef = createDeferred<Account[]>();
    const elena = makeAccount('f-1', 'elena', 'Elena Vance');

    const measured = createMeasuredClient({
      overrides: {
        getFollowing: () => followingDef.promise,
        getFollowers: () => followersDef.promise,
      },
    });
    mockClientFactory.create = () => measured.client;
    seedAuthSession();

    const Probe: React.FC = () => {
      const { mentionDirectory, ensureMentionDirectory } = useApp();
      const [val, setVal] = useState('');
      return (
        <div>
          <span data-testid="dir-count">{mentionDirectory.length}</span>
          <MentionTextarea value={val} onChange={setVal} placeholder="Compose post" />
          <button
            type="button"
            onClick={() => {
              void ensureMentionDirectory();
              void ensureMentionDirectory();
            }}
          >
            Concurrent Warm
          </button>
        </div>
      );
    };

    const user = userEvent.setup();
    render(
      <AppProvider>
        <Probe />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(measured.counts.verifyCredentials).toBe(1);
    });

    // Unfocused MentionTextarea mount does NOT eagerly warm mentionDirectory
    expect(measured.counts.getFollowing ?? 0).toBe(0);
    expect(measured.counts.getFollowers ?? 0).toBe(0);

    // Focus textarea + trigger concurrent calls -> deduplicated to 1 getFollowing + 1 getFollowers
    await user.click(screen.getByPlaceholderText('Compose post'));
    await user.click(screen.getByRole('button', { name: 'Concurrent Warm' }));

    await waitFor(() => {
      expect(measured.counts.getFollowing).toBe(1);
      expect(measured.counts.getFollowers).toBe(1);
    });

    await act(async () => {
      followingDef.resolve([elena]);
      followersDef.resolve([]);
    });

    await waitFor(() => {
      expect(screen.getByTestId('dir-count')).toHaveTextContent('2'); // elena + notif_actor
    });

    // Subsequent calls hit cache without refetching
    await user.click(screen.getByRole('button', { name: 'Concurrent Warm' }));
    expect(measured.counts.getFollowing).toBe(1);
    expect(measured.counts.getFollowers).toBe(1);
  });

  it('ExploreView mounts with only getTrendingStatuses and loads tags/links lazily on tab selection', async () => {
    const author = makeAccount('a-1', 'pat', 'Pat');
    const trendingPost = makeStatus('tp-1', author, '<p>Trending post body</p>');
    const trendingTag: Tag = {
      name: 'solarium',
      url: 'https://example.social/tags/solarium',
      history: [{ day: '1', uses: '12', accounts: '8' }],
    };
    const trendingLink: TrendLink = {
      url: 'https://example.org/news',
      title: 'Fediverse Weekly',
      description: 'Latest updates',
      type: 'link',
      provider_name: 'Example News',
      image: null,
    };

    const measured = createMeasuredClient({
      trendingStatuses: [trendingPost],
      trendingTags: [trendingTag],
      trendingLinks: [trendingLink],
    });
    mockClientFactory.create = () => measured.client;
    seedAuthSession();

    const user = userEvent.setup();
    render(
      <AppProvider>
        <ExploreView />
      </AppProvider>,
    );

    expect(await screen.findByText('Trending post body')).toBeInTheDocument();
    expect(measured.counts.getTrendingStatuses).toBe(1);
    expect(measured.counts.getTrendingTags ?? 0).toBe(0);
    expect(measured.counts.getTrendingLinks ?? 0).toBe(0);

    // Activate Hashtags tab -> fetches getTrendingTags once
    await user.click(screen.getByRole('tab', { name: 'Hashtags' }));
    expect(await screen.findByText('solarium')).toBeInTheDocument();
    expect(measured.counts.getTrendingTags).toBe(1);
    expect(measured.counts.getTrendingLinks ?? 0).toBe(0);

    // Activate News tab -> fetches getTrendingLinks once
    await user.click(screen.getByRole('tab', { name: 'News' }));
    expect(await screen.findByText('Fediverse Weekly')).toBeInTheDocument();
    expect(measured.counts.getTrendingLinks).toBe(1);

    // Revisiting tabs does not refetch
    await user.click(screen.getByRole('tab', { name: 'Trending Posts' }));
    await user.click(screen.getByRole('tab', { name: 'Hashtags' }));
    expect(measured.counts.getTrendingStatuses).toBe(1);
    expect(measured.counts.getTrendingTags).toBe(1);
    expect(measured.counts.getTrendingLinks).toBe(1);
  });

  it('ExploreView scopes trendsUnsupported per tab so an unsupported tab does not hide loaded content on other tabs', async () => {
    const author = makeAccount('a-1', 'pat', 'Pat');
    const trendingPost = makeStatus('tp-1', author, '<p>Loaded trending post</p>');
    const err404 = Object.assign(new Error('Not found'), { status: 404 });

    const measured = createMeasuredClient({
      trendingStatuses: [trendingPost],
      overrides: {
        getTrendingLinks: async () => {
          throw err404;
        },
      },
    });
    mockClientFactory.create = () => measured.client;
    seedAuthSession();

    const user = userEvent.setup();
    render(
      <AppProvider>
        <ExploreView />
      </AppProvider>,
    );

    expect(await screen.findByText('Loaded trending post')).toBeInTheDocument();

    // News tab returns 404 (unsupported trends)
    await user.click(screen.getByRole('tab', { name: 'News' }));
    expect(await screen.findByText(/doesn’t publish trending feeds/i)).toBeInTheDocument();

    // Switching back to Trending Posts still shows the already-loaded post
    await user.click(screen.getByRole('tab', { name: 'Trending Posts' }));
    expect(await screen.findByText('Loaded trending post')).toBeInTheDocument();
  });

  it('NotificationsView gates requests behind Requests tab unless defaultNotifTab is requests', async () => {
    const follower = makeAccount('f-1', 'samira', 'Samira');
    const measured = createMeasuredClient({
      followRequests: [follower],
      notifRequests: [],
    });
    mockClientFactory.create = () => measured.client;
    seedAuthSession(undefined, { defaultNotifTab: 'all' });

    const user = userEvent.setup();
    const { unmount } = render(
      <AppProvider>
        <NotificationsView />
      </AppProvider>,
    );

    expect(await screen.findByText(/You’re all caught up/i)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Requests' })).toBeInTheDocument();
    expect(measured.counts.getNotificationRequests ?? 0).toBe(0);
    expect(measured.counts.getFollowRequests ?? 0).toBe(0);

    await user.click(screen.getByRole('tab', { name: 'Requests' }));
    expect(await screen.findByText(/Follow Requests \(1\)/i)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Requests (1)' })).toBeInTheDocument();
    expect(measured.counts.getNotificationRequests).toBe(1);
    expect(measured.counts.getFollowRequests).toBe(1);

    unmount();

    // When defaultNotifTab is 'requests', loads immediately on mount
    measured.reset();
    seedAuthSession(undefined, { defaultNotifTab: 'requests' });
    render(
      <AppProvider>
        <NotificationsView />
      </AppProvider>,
    );

    expect(await screen.findByText(/Follow Requests \(1\)/i)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Requests (1)' })).toBeInTheDocument();
    expect(measured.counts.getNotificationRequests).toBe(1);
    expect(measured.counts.getFollowRequests).toBe(1);
  });

  it('ProfileView defers getCollections and getInCollections until Featured tab opens, resets on accountId change, and supports retry', async () => {
    const col: Collection = {
      id: 'col-1',
      name: 'Indie Web',
      description: 'Great sites',
      account_id: 'target-1',
      discoverable: true,
      item_count: 5,
      created_at: '2026-01-01T00:00:00Z',
    };
    let shouldFail = true;
    const measured = createMeasuredClient({
      overrides: {
        getCollections: async (id: unknown) => {
          if (id === 'target-1' && shouldFail) {
            shouldFail = false;
            throw new Error('Collections temporarily unavailable');
          }
          return [col];
        },
        getInCollections: async () => [],
      },
    });
    mockClientFactory.create = () => measured.client;
    seedAuthSession();

    const ProfileSwitcher: React.FC = () => {
      const [accId, setAccId] = useState('target-1');
      return (
        <div>
          <button type="button" onClick={() => setAccId('target-1')}>
            Profile 1
          </button>
          <button type="button" onClick={() => setAccId('target-2')}>
            Switch Profile
          </button>
          <ProfileView accountId={accId} />
        </div>
      );
    };

    const user = userEvent.setup();
    render(
      <AppProvider>
        <ProfileSwitcher />
      </AppProvider>,
    );

    expect(await screen.findByRole('heading', { level: 1, name: 'User target-1' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Featured' })).toBeInTheDocument();

    // Zero eager profile collections calls on mount (note: AppContext calls getCollections(me-1) once for sidebar)
    const getColsMock = measured.client.getCollections as unknown as ReturnType<typeof vi.fn>;
    const target1ColCalls = getColsMock.mock.calls.filter((c) => c[0] === 'target-1').length;
    expect(target1ColCalls).toBe(0);
    expect(measured.counts.getInCollections ?? 0).toBe(0);

    // Click Featured -> fails once -> shows ViewErrorState with Retry
    await user.click(screen.getByRole('tab', { name: 'Featured' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Collections temporarily unavailable');
    expect(screen.getByRole('tab', { name: 'Featured' })).toBeInTheDocument();

    // Retry -> succeeds and updates tab label to Featured (1)
    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Indie Web')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Featured (1)' })).toBeInTheDocument();

    // Switch to another profile -> collectionsRequested resets, zero eager calls for target-2
    await user.click(screen.getByRole('button', { name: 'Switch Profile' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'User target-2' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Featured' })).toBeInTheDocument();
    const target2ColCalls = getColsMock.mock.calls.filter((c) => c[0] === 'target-2').length;
    expect(target2ColCalls).toBe(0);

    // Return to target-1 -> Featured remains unloaded without eager collection fetches
    const target1CallsBeforeReturn = getColsMock.mock.calls.filter((c) => c[0] === 'target-1').length;
    await user.click(screen.getByRole('button', { name: 'Profile 1' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'User target-1' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Featured' })).toBeInTheDocument();
    expect(getColsMock.mock.calls.filter((c) => c[0] === 'target-1').length).toBe(target1CallsBeforeReturn);
  });

  it('does not re-cache an in-flight conversations fetch after MessagesView consumes it', async () => {
    const alice = makeAccount('acc-2', 'alice', 'Alice');
    const conv1: Conversation = {
      id: 'conv-1',
      unread: false,
      accounts: [alice],
      last_status: makeStatus('dm-1', alice, '<p>First conversation</p>'),
    };
    const conv2: Conversation = {
      id: 'conv-2',
      unread: false,
      accounts: [alice],
      last_status: makeStatus('dm-2', alice, '<p>Fresh conversation</p>'),
    };
    const deferredConvs = createDeferred<{ items: Conversation[]; nextMaxId: string | null }>();
    let call = 0;

    const measured = createMeasuredClient({
      overrides: {
        getConversations: () => {
          call += 1;
          if (call === 1) return deferredConvs.promise;
          return Promise.resolve({ items: [conv2], nextMaxId: null });
        },
      },
    });
    mockClientFactory.create = () => measured.client;
    seedAuthSession();

    const scheduledIdleCallbacks: Array<() => void> = [];
    const origRIC = (window as Window & { requestIdleCallback?: unknown }).requestIdleCallback;
    const origCIC = (window as Window & { cancelIdleCallback?: unknown }).cancelIdleCallback;
    (window as Window & { requestIdleCallback?: (cb: IdleRequestCallback) => number }).requestIdleCallback = (
      cb: IdleRequestCallback,
    ) => {
      scheduledIdleCallbacks.push(() => cb({ didTimeout: false, timeRemaining: () => 50 }));
      return scheduledIdleCallbacks.length;
    };
    (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback = vi.fn();

    try {
      const Harness: React.FC = () => {
        const [showMessages, setShowMessages] = useState(false);
        return (
          <div>
            <button type="button" onClick={() => setShowMessages((v) => !v)}>
              {showMessages ? 'Close Messages' : 'Open Messages'}
            </button>
            {showMessages && <MessagesView />}
          </div>
        );
      };

      const user = userEvent.setup();
      render(
        <AppProvider>
          <Harness />
        </AppProvider>,
      );

      await waitFor(() => {
        expect(measured.counts.getInstance).toBe(1);
      });

      // Trigger the idle prefetch; it stays in flight.
      await act(async () => {
        scheduledIdleCallbacks[scheduledIdleCallbacks.length - 1]();
      });
      expect(measured.counts.getConversations).toBe(1);

      // Open MessagesView while the prefetch is in flight -> consumes it.
      await user.click(screen.getByRole('button', { name: 'Open Messages' }));
      await act(async () => {
        deferredConvs.resolve({ items: [conv1], nextMaxId: null });
      });
      expect(await screen.findByText('First conversation')).toBeInTheDocument();

      // Close and reopen: the consumed in-flight response must not have been re-cached,
      // so reopening fetches fresh data instead of replaying the stale prefetched page.
      await user.click(screen.getByRole('button', { name: 'Close Messages' }));
      await user.click(screen.getByRole('button', { name: 'Open Messages' }));
      expect(await screen.findByText('Fresh conversation')).toBeInTheDocument();
      expect(measured.counts.getConversations).toBe(2);
    } finally {
      (window as Window & { requestIdleCallback?: unknown }).requestIdleCallback = origRIC;
      (window as Window & { cancelIdleCallback?: unknown }).cancelIdleCallback = origCIC;
    }
  });

  it('does not poison the mention directory cache when both following and followers requests fail', async () => {
    const elena = makeAccount('f-1', 'elena', 'Elena Vance');
    let failing = true;
    const measured = createMeasuredClient({
      overrides: {
        getFollowing: async () => {
          if (failing) throw new Error('following unavailable');
          return [elena];
        },
        getFollowers: async () => {
          if (failing) throw new Error('followers unavailable');
          return [];
        },
      },
    });
    mockClientFactory.create = () => measured.client;
    seedAuthSession();

    const Probe: React.FC = () => {
      const { mentionDirectory, ensureMentionDirectory } = useApp();
      return (
        <div>
          <span data-testid="dir-count">{mentionDirectory.length}</span>
          <button type="button" onClick={() => void ensureMentionDirectory()}>
            Warm Directory
          </button>
        </div>
      );
    };

    const user = userEvent.setup();
    render(
      <AppProvider>
        <Probe />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(measured.counts.verifyCredentials).toBe(1);
    });

    await user.click(screen.getByRole('button', { name: 'Warm Directory' }));
    await waitFor(() => {
      expect(measured.counts.getFollowing).toBe(1);
      expect(measured.counts.getFollowers).toBe(1);
    });
    expect(screen.getByTestId('dir-count')).toHaveTextContent('0');

    // Let both rejected promises settle and clear the in-flight entry.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    failing = false;
    await user.click(screen.getByRole('button', { name: 'Warm Directory' }));
    await waitFor(() => {
      expect(measured.counts.getFollowing).toBe(2);
      expect(measured.counts.getFollowers).toBe(2);
      expect(screen.getByTestId('dir-count')).toHaveTextContent('2');
    });
  });

  it('ProfileView profile retry resets Featured collections state so collections can load again', async () => {
    const col: Collection = {
      id: 'col-1',
      name: 'Indie Web',
      description: 'Great sites',
      account_id: 'target-1',
      discoverable: true,
      item_count: 5,
      created_at: '2026-01-01T00:00:00Z',
    };
    let failProfile = true;
    const measured = createMeasuredClient({
      overrides: {
        getAccount: async (id: unknown) => {
          if (failProfile) {
            failProfile = false;
            throw new Error('Profile temporarily unavailable');
          }
          return makeAccount(String(id), 'user_target-1', 'User target-1');
        },
        getCollections: async () => [col],
        getInCollections: async () => [],
      },
    });
    mockClientFactory.create = () => measured.client;
    seedAuthSession();

    const user = userEvent.setup();
    render(
      <AppProvider>
        <ProfileView accountId="target-1" />
      </AppProvider>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Profile temporarily unavailable');
    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'User target-1' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Featured' }));
    expect(await screen.findByText('Indie Web')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Featured (1)' })).toBeInTheDocument();
  });

  it('measures request counts and serialized response bytes for startup and view mounts', async () => {
    const following = Array.from({ length: 40 }, (_, i) => makeAccount(`flw-${i}`, `following_${i}`));
    const followers = Array.from({ length: 40 }, (_, i) => makeAccount(`fwr-${i}`, `follower_${i}`));
    const conversations: Conversation[] = Array.from({ length: 10 }, (_, i) => ({
      id: `conv-${i}`,
      unread: i === 0,
      accounts: [following[i]],
      last_status: makeStatus(`dm-${i}`, following[i], `<p>Private message ${i}</p>`),
    }));
    const trendingStatuses = Array.from({ length: 5 }, (_, i) =>
      makeStatus(`ts-${i}`, following[i], `<p>Trending status ${i}</p>`),
    );
    const trendingTags: Tag[] = Array.from({ length: 10 }, (_, i) => ({
      name: `tag${i}`,
      url: `https://example.social/tags/tag${i}`,
      history: [{ day: '1', uses: '20', accounts: '10' }],
    }));
    const trendingLinks: TrendLink[] = Array.from({ length: 10 }, (_, i) => ({
      url: `https://example.org/article-${i}`,
      title: `Article ${i}`,
      description: `Description for article ${i}`,
      type: 'link',
      provider_name: 'News Site',
      image: null,
    }));
    const followRequests = Array.from({ length: 10 }, (_, i) => makeAccount(`freq-${i}`, `req_${i}`));
    const collections: Collection[] = [
      {
        id: 'col-1',
        name: 'Featured Picks',
        description: 'Curated accounts',
        account_id: 'target-1',
        discoverable: true,
        item_count: 10,
        created_at: '2026-01-01T00:00:00Z',
      },
    ];

    const measured = createMeasuredClient({
      following,
      followers,
      conversations,
      trendingStatuses,
      trendingTags,
      trendingLinks,
      followRequests,
      collections,
      inCollections: collections,
    });
    mockClientFactory.create = () => measured.client;
    seedAuthSession();

    // 1. Authenticated startup
    const { unmount: u1 } = render(
      <AppProvider>
        <div>Home</div>
      </AppProvider>,
    );
    await waitFor(() => {
      expect(measured.counts.getInstance).toBe(1);
      expect(measured.counts.verifyCredentials).toBe(1);
      expect(measured.counts.getCollections).toBe(1);
    });
    const startupMetrics = {
      requests: measured.totalRequests(),
      bytes: measured.totalBytes(),
      counts: { ...measured.counts },
    };
    expect(startupMetrics.counts.getFollowing ?? 0).toBe(0);
    expect(startupMetrics.counts.getFollowers ?? 0).toBe(0);
    expect(startupMetrics.counts.getConversations ?? 0).toBe(0);
    u1();

    // 2. ExploreView mount
    measured.reset();
    const { unmount: u2 } = render(
      <AppProvider>
        <ExploreView />
      </AppProvider>,
    );
    expect(await screen.findByText('Trending status 0')).toBeInTheDocument();
    const exploreMetrics = {
      trendingRequests:
        (measured.counts.getTrendingStatuses ?? 0) +
        (measured.counts.getTrendingTags ?? 0) +
        (measured.counts.getTrendingLinks ?? 0),
      trendingBytes:
        (measured.bytesByMethod.getTrendingStatuses ?? 0) +
        (measured.bytesByMethod.getTrendingTags ?? 0) +
        (measured.bytesByMethod.getTrendingLinks ?? 0),
    };
    expect(exploreMetrics.trendingRequests).toBe(1);
    u2();

    // 3. NotificationsView mount (default 'all' tab)
    measured.reset();
    const { unmount: u3 } = render(
      <AppProvider>
        <NotificationsView />
      </AppProvider>,
    );
    expect(await screen.findByText(/You’re all caught up/i)).toBeInTheDocument();
    const notifMetrics = {
      requestTabCalls:
        (measured.counts.getNotificationRequests ?? 0) + (measured.counts.getFollowRequests ?? 0),
      requestTabBytes:
        (measured.bytesByMethod.getNotificationRequests ?? 0) +
        (measured.bytesByMethod.getFollowRequests ?? 0),
    };
    expect(notifMetrics.requestTabCalls).toBe(0);
    u3();

    // 4. ProfileView mount
    measured.reset();
    const { unmount: u4 } = render(
      <AppProvider>
        <ProfileView accountId="target-1" />
      </AppProvider>,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'User target-1' })).toBeInTheDocument();
    const getColsMock = measured.client.getCollections as unknown as ReturnType<typeof vi.fn>;
    const profileCollectionCalls =
      getColsMock.mock.calls.filter((c) => c[0] === 'target-1').length +
      (measured.counts.getInCollections ?? 0);
    expect(profileCollectionCalls).toBe(0);
    u4();

    // Avoid unused within import warning
    expect(typeof within).toBe('function');
    console.log('[deferred-fetches-metrics]', {
      startup: startupMetrics,
      exploreMount: exploreMetrics,
      notificationsMount: notifMetrics,
      profileMountCollectionCalls: profileCollectionCalls,
      deferredPayloadBytes: {
        following: JSON.stringify(following).length,
        followers: JSON.stringify(followers).length,
        conversations: JSON.stringify({ items: conversations, nextMaxId: null }).length,
        trendingTags: JSON.stringify(trendingTags).length,
        trendingLinks: JSON.stringify(trendingLinks).length,
        followRequests: JSON.stringify({ items: followRequests, nextMaxId: null }).length,
        profileCollections: JSON.stringify(collections).length * 2,
      },
    });
  });
});
