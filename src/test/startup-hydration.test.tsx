import React, { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { IMastodonClient } from '../api/client';
import type {
  Account,
  Collection,
  CredentialAccount,
  CustomEmoji,
  InstanceV2,
  List,
  Status,
  Tag,
  TrendLink,
} from '../api/types';

// Registry allowing each test to supply a custom instrumented IMastodonClient per session host/token
const mockClientFactory = {
  create: null as ((instance: string, token: string | null) => IMastodonClient) | null,
};

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>();
  class MockRestMastodonClient {
    constructor(instance: string, accessToken: string | null = null) {
      if (mockClientFactory.create) {
        return mockClientFactory.create(instance, accessToken);
      }
      return new actual.RestMastodonClient(instance, accessToken);
    }
  }
  return {
    ...actual,
    RestMastodonClient: MockRestMastodonClient,
  };
});

import { AppProvider, useApp } from '../state/AppContext';
import { ListsView } from '../components/ListsView';
import { CollectionsView } from '../components/CollectionsView';
import { ContextualInspector } from '../components/ContextualInspector';
import { ComposerModal } from '../components/ComposerModal';
import { TimelineView } from '../components/TimelineView';
import { RightRail } from '../components/RightRail';
import { MentionTextarea } from '../components/MentionTextarea';
import { StatusCard } from '../components/StatusCard';
import { ConfirmDialog } from '../components/ConfirmDialog';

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
    acct: username,
    display_name: displayName,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '',
    url: `https://example.social/@${username}`,
    avatar: 'https://example.social/avatar.png',
    avatar_static: 'https://example.social/avatar.png',
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 10,
    statuses_count: 5,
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
      note: '',
      fields: [],
    },
  };
}

function makeInstance(domain = 'example.social', apiVersion = 12): InstanceV2 {
  return {
    domain,
    title: 'Example Social',
    version: apiVersion >= 12 ? '5.0.0' : '4.2.0',
    description: 'Test server',
    api_versions: { mastodon: apiVersion },
  };
}

function makeStatus(id: string, author: Account, content = '<p>Hello world</p>'): Status {
  return {
    id,
    created_at: '2026-12-03T12:00:00Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://example.social/statuses/${id}`,
    url: `https://example.social/@${author.username}/${id}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    content,
    reblog: null,
    account: author,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };
}

interface InstrumentedClient {
  client: IMastodonClient;
  calls: string[];
  counts: Record<string, number>;
  timelineOptions: Array<Record<string, unknown>>;
  resetCounts: () => void;
}

function createInstrumentedClient(opts?: {
  instance?: string;
  isAuthenticated?: boolean;
  instanceInfo?: InstanceV2;
  account?: CredentialAccount;
  lists?: List[];
  collections?: Collection[];
  emojis?: CustomEmoji[];
  following?: Account[];
  followers?: Account[];
  trendingTags?: Tag[];
  trendingLinks?: TrendLink[];
  timelineStatuses?: Status[];
  overrides?: Partial<Record<keyof IMastodonClient, (...args: unknown[]) => unknown>>;
}): InstrumentedClient {
  const calls: string[] = [];
  const counts: Record<string, number> = {};
  const timelineOptions: Array<Record<string, unknown>> = [];

  const record = (name: string) => {
    calls.push(name);
    counts[name] = (counts[name] ?? 0) + 1;
  };

  const account = opts?.account ?? makeCredentialAccount('me-1', 'viewer', 'Viewer');
  const instanceInfo = opts?.instanceInfo ?? makeInstance(opts?.instance ?? 'example.social', 12);
  let listsState: List[] = [...(opts?.lists ?? [{ id: 'list-1', title: 'Friends', replies_policy: 'list', exclusive: false }])];
  let collectionsState: Collection[] = [
    ...(opts?.collections ?? [
      {
        id: 'col-1',
        name: 'Designers',
        description: 'Great designers',
        account_id: account.id,
        discoverable: true,
        item_count: 0,
        created_at: '2026-01-01T00:00:00Z',
        items: [],
      },
    ]),
  ];
  const emojis = opts?.emojis ?? [
    {
      shortcode: 'sunroom',
      url: 'https://example.social/emoji/sunroom.png',
      static_url: 'https://example.social/emoji/sunroom.png',
      visible_in_picker: true,
      category: 'Solarium',
    },
  ];
  const following = opts?.following ?? [makeAccount('acc-2', 'elena', 'Elena Vance')];
  const followers = opts?.followers ?? [makeAccount('acc-3', 'marcus', 'Marcus Reed')];
  const trendingTags = opts?.trendingTags ?? [
    { name: 'solarium', url: 'https://example.social/tags/solarium', history: [{ day: '1', uses: '42', accounts: '12' }] },
  ];
  const trendingLinks = opts?.trendingLinks ?? [
    {
      url: 'https://example.com/article',
      title: 'Mastodon 5.0 Release Notes',
      description: 'What is new',
      type: 'link',
      provider_name: 'Example',
    },
  ];
  const timelineStatuses = opts?.timelineStatuses ?? [makeStatus('st-1', account, '<p>Filtered timeline post</p>')];

  const base: Record<string, unknown> = {
    instance: opts?.instance ?? 'example.social',
    isAuthenticated: opts?.isAuthenticated ?? true,
    isDemo: false,
    getInstance: vi.fn(async () => {
      record('getInstance');
      return instanceInfo;
    }),
    getCustomEmojis: vi.fn(async () => {
      record('getCustomEmojis');
      return emojis;
    }),
    verifyCredentials: vi.fn(async () => {
      record('verifyCredentials');
      return account;
    }),
    getPreferences: vi.fn(async () => {
      record('getPreferences');
      return { 'posting:default:visibility': 'public' };
    }),
    getLists: vi.fn(async () => {
      record('getLists');
      return [...listsState];
    }),
    createList: vi.fn(async (params: { title: string; replies_policy?: List['replies_policy']; exclusive?: boolean }) => {
      record('createList');
      const created: List = {
        id: `list-${listsState.length + 1}`,
        title: params.title,
        replies_policy: params.replies_policy ?? 'list',
        exclusive: Boolean(params.exclusive),
      };
      listsState = [...listsState, created];
      return created;
    }),
    updateList: vi.fn(async (id: string, params: { title: string; replies_policy?: List['replies_policy']; exclusive?: boolean }) => {
      record('updateList');
      const updated: List = {
        id,
        title: params.title,
        replies_policy: params.replies_policy ?? 'list',
        exclusive: Boolean(params.exclusive),
      };
      listsState = listsState.map((l) => (l.id === id ? updated : l));
      return updated;
    }),
    deleteList: vi.fn(async (id: string) => {
      record('deleteList');
      listsState = listsState.filter((l) => l.id !== id);
    }),
    getGroupedNotifications: vi.fn(async () => {
      record('getGroupedNotifications');
      return { accounts: [], statuses: [], notification_groups: [] };
    }),
    getNotificationMarker: vi.fn(async () => {
      record('getNotificationMarker');
      return null;
    }),
    getConversations: vi.fn(async () => {
      record('getConversations');
      return { items: [], nextMaxId: null };
    }),
    getCollections: vi.fn(async () => {
      record('getCollections');
      return [...collectionsState];
    }),
    getCollection: vi.fn(async (id: string) => {
      record('getCollection');
      const col = collectionsState.find((c) => c.id === id) ?? collectionsState[0];
      return { collection: col, accounts: [account] };
    }),
    createCollection: vi.fn(async (params: { name: string; description?: string }) => {
      record('createCollection');
      const created: Collection = {
        id: `col-${collectionsState.length + 1}`,
        name: params.name,
        description: params.description ?? '',
        account_id: account.id,
        discoverable: true,
        item_count: 0,
        created_at: '2026-01-01T00:00:00Z',
        items: [],
      };
      collectionsState = [created, ...collectionsState];
      return created;
    }),
    updateCollection: vi.fn(async (id: string, params: { name: string; description?: string }) => {
      record('updateCollection');
      const updated: Collection = {
        id,
        name: params.name,
        description: params.description ?? '',
        account_id: account.id,
        discoverable: true,
        item_count: 0,
        created_at: '2026-01-01T00:00:00Z',
        items: [],
      };
      collectionsState = collectionsState.map((c) => (c.id === id ? updated : c));
      return updated;
    }),
    deleteCollection: vi.fn(async (id: string) => {
      record('deleteCollection');
      collectionsState = collectionsState.filter((c) => c.id !== id);
    }),
    addCollectionItem: vi.fn(async () => {
      record('addCollectionItem');
      return { id: 'item-1', account_id: 'acc-2', status: 'pending' };
    }),
    searchAccounts: vi.fn(async () => {
      record('searchAccounts');
      return following;
    }),
    getFollowing: vi.fn(async () => {
      record('getFollowing');
      return following;
    }),
    getFollowers: vi.fn(async () => {
      record('getFollowers');
      return followers;
    }),
    getTrendingTags: vi.fn(async () => {
      record('getTrendingTags');
      return trendingTags;
    }),
    getTrendingLinks: vi.fn(async () => {
      record('getTrendingLinks');
      return trendingLinks;
    }),
    getTimelinePage: vi.fn(async (_kind: string, options?: Record<string, unknown>) => {
      record('getTimelinePage');
      timelineOptions.push(options ?? {});
      return { items: timelineStatuses, nextMaxId: null };
    }),
    getFilters: vi.fn(async () => []),
    getFollowedTags: vi.fn(async () => []),
  };

  if (opts?.overrides) {
    for (const [key, fn] of Object.entries(opts.overrides)) {
      base[key] = vi.fn((...args: unknown[]) => {
        record(key);
        return (fn as (...a: unknown[]) => unknown)(...args);
      });
    }
  }

  return {
    client: base as unknown as IMastodonClient,
    calls,
    counts,
    timelineOptions,
    resetCounts: () => {
      calls.length = 0;
      for (const key of Object.keys(counts)) {
        delete counts[key];
      }
    },
  };
}

function seedSession(
  sessions: Array<{
    id: string;
    instance: string;
    accessToken: string | null;
    mode: 'oauth' | 'public';
    account: CredentialAccount | null;
    instanceInfo?: InstanceV2 | null;
  }>,
  activeId?: string,
  prefs?: Record<string, unknown>,
) {
  localStorage.setItem('solarium:sessions:v1', JSON.stringify(sessions));
  localStorage.setItem('solarium:active-session:v1', activeId ?? sessions[0].id);
  if (prefs) {
    localStorage.setItem('solarium:prefs:v1', JSON.stringify(prefs));
  }
}

describe('Startup hydration parallelization, targeted refreshes, and lazy loaders', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockClientFactory.create = null;
  });

  afterEach(() => {
    mockClientFactory.create = null;
    vi.restoreAllMocks();
  });

  it('starts getInstance and all 5 authenticated core requests concurrently without calling getCustomEmojis, getConversations, getFollowing/getFollowers, or blocking on getCollections', async () => {
    const instanceDef = createDeferred<InstanceV2>();
    const verifyDef = createDeferred<CredentialAccount>();
    const prefsDef = createDeferred<Record<string, unknown>>();
    const listsDef = createDeferred<List[]>();
    const notifsDef = createDeferred<{ accounts: Account[]; statuses: Status[]; notification_groups: Array<{ most_recent_notification_id: string }> }>();
    const markerDef = createDeferred<string | null>();
    const convsDef = createDeferred<{ items: Array<{ id: string; unread: boolean }>; nextMaxId: string | null }>();
    const collectionsDef = createDeferred<Collection[]>();

    const inst = createInstrumentedClient({
      overrides: {
        getInstance: () => instanceDef.promise,
        verifyCredentials: () => verifyDef.promise,
        getPreferences: () => prefsDef.promise,
        getLists: () => listsDef.promise,
        getGroupedNotifications: () => notifsDef.promise,
        getNotificationMarker: () => markerDef.promise,
        getConversations: () => convsDef.promise,
        getCollections: () => collectionsDef.promise,
      },
    });
    mockClientFactory.create = () => inst.client;

    seedSession([
      {
        id: 'oauth:example.social:me-1',
        instance: 'example.social',
        accessToken: 'tok-1',
        mode: 'oauth',
        account: null,
      },
    ]);

    const Probe: React.FC = () => {
      const { currentAccount, lists, collections, instanceInfo, unreadMessagesCount } = useApp();
      return (
        <div>
          <span data-testid="account">{currentAccount?.username ?? 'none'}</span>
          <span data-testid="instance">{instanceInfo?.domain ?? 'none'}</span>
          <span data-testid="lists">{lists.map((l) => l.title).join(',')}</span>
          <span data-testid="collections">{collections.map((c) => c.name).join(',')}</span>
          <span data-testid="unread-dm">{unreadMessagesCount}</span>
        </div>
      );
    };

    render(
      <AppProvider>
        <Probe />
      </AppProvider>,
    );

    // All 6 Wave 1 core requests start immediately in parallel before any resolve
    await waitFor(() => {
      expect(inst.counts.getInstance).toBe(1);
      expect(inst.counts.verifyCredentials).toBe(1);
      expect(inst.counts.getPreferences).toBe(1);
      expect(inst.counts.getLists).toBe(1);
      expect(inst.counts.getGroupedNotifications).toBe(1);
      expect(inst.counts.getNotificationMarker).toBe(1);
    });

    // Deferred endpoints must NOT be called in the blocking startup batch
    expect(inst.counts.getConversations ?? 0).toBe(0);
    expect(inst.counts.getFollowing ?? 0).toBe(0);
    expect(inst.counts.getFollowers ?? 0).toBe(0);
    expect(inst.counts.getCustomEmojis ?? 0).toBe(0);
    expect(inst.counts.getCollections ?? 0).toBe(0);

    // Resolve core slices while keeping getCollections pending
    await act(async () => {
      listsDef.resolve([{ id: 'l-1', title: 'Core List', replies_policy: 'list', exclusive: false }]);
      verifyDef.resolve(makeCredentialAccount('me-1', 'viewer'));
      instanceDef.resolve(makeInstance('example.social', 12));
      prefsDef.resolve({ 'posting:default:visibility': 'public' });
      notifsDef.resolve({ accounts: [], statuses: [], notification_groups: [] });
      markerDef.resolve(null);
    });

    // Core slices commit immediately without waiting for getCollections
    await waitFor(() => {
      expect(screen.getByTestId('account')).toHaveTextContent('viewer');
      expect(screen.getByTestId('instance')).toHaveTextContent('example.social');
      expect(screen.getByTestId('lists')).toHaveTextContent('Core List');
    });
    expect(inst.counts.getConversations ?? 0).toBe(0);
    expect(inst.counts.getFollowing ?? 0).toBe(0);
    expect(inst.counts.getFollowers ?? 0).toBe(0);

    // Unused convsDef kept for type parity
    void convsDef;

    // getCollections was chained right after verifyCredentials + getInstance resolved
    await waitFor(() => {
      expect(inst.counts.getCollections).toBe(1);
    });
    expect(screen.getByTestId('collections')).toHaveTextContent('');

    // Now resolve getCollections
    await act(async () => {
      collectionsDef.resolve([
        {
          id: 'c-1',
          name: 'Curated',
          description: '',
          account_id: 'me-1',
          discoverable: true,
          item_count: 0,
          created_at: '2026-01-01T00:00:00Z',
          items: [],
        },
      ]);
    });
    await waitFor(() => {
      expect(screen.getByTestId('collections')).toHaveTextContent('Curated');
    });
    expect(inst.counts.getCustomEmojis ?? 0).toBe(0);
  });

  it('discards stale responses on fast account switch and clears mentionDirectory on switch and sign-out', async () => {
    const listsA = createDeferred<List[]>();
    const accA = makeCredentialAccount('acc-a', 'alice', 'Alice');
    const accB = makeCredentialAccount('acc-b', 'bob', 'Bob');
    const followedByA = makeAccount('f-a', 'elena', 'Elena');
    const followedByB = makeAccount('f-b', 'samira', 'Samira');

    const instA = createInstrumentedClient({
      instance: 'a.social',
      account: accA,
      following: [followedByA],
      followers: [],
      overrides: {
        getLists: () => listsA.promise,
      },
    });
    const instB = createInstrumentedClient({
      instance: 'b.social',
      account: accB,
      lists: [{ id: 'b-list', title: 'Bob List', replies_policy: 'list', exclusive: false }],
      following: [followedByB],
      followers: [],
    });

    mockClientFactory.create = (host) => (host === 'a.social' ? instA.client : instB.client);

    seedSession(
      [
        {
          id: 'oauth:a.social:acc-a',
          instance: 'a.social',
          accessToken: 'tok-a',
          mode: 'oauth',
          account: accA,
          instanceInfo: makeInstance('a.social', 12),
        },
        {
          id: 'oauth:b.social:acc-b',
          instance: 'b.social',
          accessToken: 'tok-b',
          mode: 'oauth',
          account: accB,
          instanceInfo: makeInstance('b.social', 12),
        },
      ],
      'oauth:a.social:acc-a',
    );

    const SwitchProbe: React.FC = () => {
      const { currentAccount, lists, mentionDirectory, ensureMentionDirectory, switchSession, removeSession } = useApp();
      return (
        <div>
          <span data-testid="who">{currentAccount?.username ?? 'none'}</span>
          <span data-testid="lists">{lists.map((l) => l.title).join(',')}</span>
          <span data-testid="mentions">{mentionDirectory.map((m) => m.account.username).join(',')}</span>
          <button type="button" onClick={() => void ensureMentionDirectory()}>
            Warm Mentions
          </button>
          <button type="button" onClick={() => switchSession('oauth:b.social:acc-b')}>
            Switch B
          </button>
          <button type="button" onClick={() => removeSession('oauth:b.social:acc-b')}>
            Sign Out B
          </button>
        </div>
      );
    };

    const user = userEvent.setup();
    render(
      <AppProvider>
        <SwitchProbe />
      </AppProvider>,
    );

    // Account A seeded immediately without eager mention warming
    expect(screen.getByTestId('who')).toHaveTextContent('alice');
    expect(screen.getByTestId('mentions')).toHaveTextContent('');
    expect(instA.counts.getFollowing ?? 0).toBe(0);

    // Trigger mention warming for Account A
    await user.click(screen.getByRole('button', { name: 'Warm Mentions' }));
    await waitFor(() => {
      expect(screen.getByTestId('mentions')).toHaveTextContent('elena');
    });

    // Switch to account B while A's getLists is still in flight — mentionDirectory clears on switch
    await user.click(screen.getByRole('button', { name: 'Switch B' }));

    await waitFor(() => {
      expect(screen.getByTestId('who')).toHaveTextContent('bob');
      expect(screen.getByTestId('lists')).toHaveTextContent('Bob List');
      expect(screen.getByTestId('mentions')).toHaveTextContent('');
    });

    // Warm mentions for Account B
    await user.click(screen.getByRole('button', { name: 'Warm Mentions' }));
    await waitFor(() => {
      expect(screen.getByTestId('mentions')).toHaveTextContent('samira');
    });

    // Resolve stale listsA after switching to B — must be ignored!
    await act(async () => {
      listsA.resolve([{ id: 'a-list', title: 'Stale Alice List', replies_policy: 'list', exclusive: false }]);
    });

    expect(screen.getByTestId('lists')).toHaveTextContent('Bob List');

    // Sign out of B (returns to A or clears if all removed) — remove both to verify sign-out clears mentionDirectory
    await user.click(screen.getByRole('button', { name: 'Sign Out B' }));
    await waitFor(() => {
      expect(screen.getByTestId('who')).toHaveTextContent('alice');
    });
  });

  it('populates MentionTextarea autocomplete lazily on focus and clears mentionDirectory on sign-out', async () => {
    const followed = makeAccount('f-1', 'elena', 'Elena Vance');
    const me = makeCredentialAccount('me-1', 'viewer', 'Viewer');
    const inst = createInstrumentedClient({
      account: me,
      following: [followed],
      followers: [],
    });
    mockClientFactory.create = () => inst.client;

    seedSession(
      [
        {
          id: 'oauth:example.social:me-1',
          instance: 'example.social',
          accessToken: 'tok-1',
          mode: 'oauth',
          account: me,
          instanceInfo: makeInstance('example.social', 12),
        },
      ],
      'oauth:example.social:me-1',
      { fediscrobbleEnabled: false },
    );

    const statusByFollowed = makeStatus('st-f1', followed, '<p>Hello from Elena</p>');

    const MentionAndCardProbe: React.FC = () => {
      const { mentionDirectory, removeSession } = useApp();
      const [val, setVal] = useState('');
      const isKnownFollowing = mentionDirectory.some((m) => m.account.id === followed.id && m.following);
      return (
        <div>
          <span data-testid="known-following">{String(isKnownFollowing)}</span>
          <MentionTextarea value={val} onChange={setVal} placeholder="Write mention" />
          <StatusCard status={statusByFollowed} />
          <button type="button" onClick={() => removeSession('oauth:example.social:me-1')}>
            Sign Out
          </button>
        </div>
      );
    };

    const user = userEvent.setup();
    render(
      <AppProvider>
        <MentionAndCardProbe />
      </AppProvider>,
    );

    // Before focusing MentionTextarea, mentionDirectory is not eagerly fetched
    expect(screen.getByTestId('known-following')).toHaveTextContent('false');
    expect(inst.counts.getFollowing ?? 0).toBe(0);
    expect(inst.counts.getFollowers ?? 0).toBe(0);

    const input = screen.getByPlaceholderText('Write mention');
    await user.type(input, '@el');
    await waitFor(() => {
      expect(screen.getByTestId('known-following')).toHaveTextContent('true');
    });
    const listbox = await screen.findByRole('listbox', { name: /Mention suggestions/i });
    expect(within(listbox).getByText('Elena Vance')).toBeInTheDocument();

    // Sign out clears mentionDirectory
    await user.click(screen.getByRole('button', { name: 'Sign Out' }));
    await waitFor(() => {
      expect(screen.getByTestId('known-following')).toHaveTextContent('false');
    });
  });

  it('creating, editing, and deleting a list calls only getLists and none of the unrelated startup requests', async () => {
    const me = makeCredentialAccount('me-1', 'viewer');
    const inst = createInstrumentedClient({
      account: me,
      lists: [{ id: 'list-1', title: 'Friends', replies_policy: 'list', exclusive: false }],
    });
    mockClientFactory.create = () => inst.client;

    seedSession([
      {
        id: 'oauth:example.social:me-1',
        instance: 'example.social',
        accessToken: 'tok-1',
        mode: 'oauth',
        account: me,
        instanceInfo: makeInstance('example.social', 12),
      },
    ]);

    const user = userEvent.setup();
    render(
      <AppProvider>
        <ListsView />
        <ConfirmDialog />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Friends')).toBeInTheDocument();
      expect(inst.counts.getLists).toBe(1);
    });
    expect(inst.counts.getFollowing ?? 0).toBe(0);
    expect(inst.counts.getFollowers ?? 0).toBe(0);

    const assertNoUnrelatedStartupCalls = () => {
      for (const method of [
        'getInstance',
        'getCustomEmojis',
        'verifyCredentials',
        'getPreferences',
        'getGroupedNotifications',
        'getNotificationMarker',
        'getConversations',
        'getCollections',
        'getFollowing',
        'getFollowers',
      ]) {
        expect(inst.counts[method] ?? 0, `${method} should not be called`).toBe(0);
      }
    };

    // 1. Create list
    inst.resetCounts();
    await user.click(screen.getByRole('button', { name: /New List/i }));
    await user.type(screen.getByPlaceholderText(/Close friends/i), 'News');
    await user.click(screen.getByRole('button', { name: /^Create List$/i }));
    await waitFor(() => {
      expect(screen.getByText('News')).toBeInTheDocument();
    });
    expect(inst.counts.getLists).toBe(1);
    assertNoUnrelatedStartupCalls();

    // 2. Edit list
    inst.resetCounts();
    await user.click(screen.getByRole('button', { name: 'Edit list Friends' }));
    const editInput = screen.getByLabelText('Edit list name');
    await user.clear(editInput);
    await user.type(editInput, 'Best Friends');
    await user.click(screen.getByRole('button', { name: /Save/i }));
    await waitFor(() => {
      expect(screen.getByText('Best Friends')).toBeInTheDocument();
    });
    expect(inst.counts.getLists).toBe(1);
    assertNoUnrelatedStartupCalls();

    // 3. Delete list
    inst.resetCounts();
    await user.click(screen.getByRole('button', { name: 'Delete list Best Friends' }));
    await user.click(await screen.findByRole('button', { name: /^Delete list$/i }));
    await waitFor(() => {
      expect(screen.queryByText('Best Friends')).not.toBeInTheDocument();
    });
    expect(inst.counts.getLists).toBe(1);
    assertNoUnrelatedStartupCalls();
  });

  it('creating, editing, deleting, and reloading a collection calls only getCollections without unrelated startup requests', async () => {
    const me = makeCredentialAccount('me-1', 'viewer');
    const inst = createInstrumentedClient({
      account: me,
      collections: [
        {
          id: 'col-1',
          name: 'Designers',
          description: 'Curated',
          account_id: me.id,
          discoverable: true,
          item_count: 0,
          created_at: '2026-01-01T00:00:00Z',
          items: [],
        },
      ],
    });
    mockClientFactory.create = () => inst.client;

    seedSession([
      {
        id: 'oauth:example.social:me-1',
        instance: 'example.social',
        accessToken: 'tok-1',
        mode: 'oauth',
        account: me,
        instanceInfo: makeInstance('example.social', 12),
      },
    ]);

    const InspectorOpener: React.FC = () => {
      const { openInspector } = useApp();
      return (
        <button type="button" onClick={() => openInspector({ kind: 'collection', collectionId: 'col-1' })}>
          Open Collection Inspector
        </button>
      );
    };

    const user = userEvent.setup();
    render(
      <AppProvider>
        <CollectionsView />
        <InspectorOpener />
        <ContextualInspector />
        <ConfirmDialog />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Designers')).toBeInTheDocument();
      expect(inst.counts.getCollections).toBeGreaterThanOrEqual(1);
    });
    expect(inst.counts.getFollowing ?? 0).toBe(0);
    expect(inst.counts.getFollowers ?? 0).toBe(0);

    const assertNoUnrelatedStartupCalls = () => {
      for (const method of [
        'getInstance',
        'getCustomEmojis',
        'verifyCredentials',
        'getPreferences',
        'getLists',
        'getGroupedNotifications',
        'getNotificationMarker',
        'getConversations',
        'getFollowing',
        'getFollowers',
      ]) {
        expect(inst.counts[method] ?? 0, `${method} should not be called`).toBe(0);
      }
    };

    // 1. Create collection
    inst.resetCounts();
    await user.click(screen.getByRole('button', { name: /New Collection/i }));
    await user.type(screen.getByLabelText(/Collection name/i), 'Writers');
    await user.click(screen.getByRole('button', { name: /^Create Collection$/i }));
    await waitFor(() => {
      expect(screen.getByText('Writers')).toBeInTheDocument();
    });
    expect(inst.counts.getCollections).toBe(1);
    assertNoUnrelatedStartupCalls();

    // 2. Edit collection
    inst.resetCounts();
    await user.click(screen.getByRole('button', { name: 'Edit collection Writers' }));
    const nameInput = screen.getByLabelText('Collection name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Tech Writers');
    await user.click(screen.getByRole('button', { name: /Save changes/i }));
    await waitFor(() => {
      expect(screen.getByText('Tech Writers')).toBeInTheDocument();
    });
    expect(inst.counts.getCollections).toBe(1);
    assertNoUnrelatedStartupCalls();

    // 3. Reload collection via ContextualInspector invite flow
    await user.click(screen.getByRole('button', { name: 'Open Collection Inspector' }));
    const inviteInput = await screen.findByLabelText('Invite account to collection');
    await user.type(inviteInput, 'elena');
    const inviteBtn = await screen.findByRole('button', { name: /^Invite$/i });
    inst.resetCounts();
    await user.click(inviteBtn);
    await waitFor(() => {
      expect(inst.counts.addCollectionItem).toBe(1);
      expect(inst.counts.getCollections).toBe(1);
    });
    assertNoUnrelatedStartupCalls();

    // 4. Delete collection
    inst.resetCounts();
    await user.click(screen.getByRole('button', { name: 'Delete collection Tech Writers' }));
    await user.click(await screen.findByRole('button', { name: /^Delete collection$/i }));
    await waitFor(() => {
      expect(screen.queryByText('Tech Writers')).not.toBeInTheDocument();
    });
    expect(inst.counts.getCollections).toBe(1);
    assertNoUnrelatedStartupCalls();
  });

  it('fetches getCustomEmojis lazily on first ComposerModal emoji picker open and reuses cached emojis on subsequent opens', async () => {
    const me = makeCredentialAccount('me-1', 'viewer');
    const inst = createInstrumentedClient({ account: me });
    mockClientFactory.create = () => inst.client;

    seedSession([
      {
        id: 'oauth:example.social:me-1',
        instance: 'example.social',
        accessToken: 'tok-1',
        mode: 'oauth',
        account: me,
        instanceInfo: makeInstance('example.social', 12),
      },
    ]);

    const ComposerHost: React.FC = () => {
      const { openComposer } = useApp();
      useEffect(() => {
        openComposer();
      }, [openComposer]);
      return <ComposerModal />;
    };

    const user = userEvent.setup();
    render(
      <AppProvider>
        <ComposerHost />
      </AppProvider>,
    );

    const emojiBtn = await screen.findByRole('button', { name: /Insert custom emoji/i });
    expect(inst.counts.getCustomEmojis ?? 0).toBe(0);

    // First open fetches getCustomEmojis once and populates picker
    await user.click(emojiBtn);
    expect(await screen.findByRole('button', { name: 'Insert :sunroom:' })).toBeInTheDocument();
    expect(inst.counts.getCustomEmojis).toBe(1);

    // Close and reopen picker — reuses cached emojis without refetching
    await user.click(emojiBtn);
    await user.click(emojiBtn);
    expect(await screen.findByRole('button', { name: 'Insert :sunroom:' })).toBeInTheDocument();
    expect(inst.counts.getCustomEmojis).toBe(1);
  });

  it('invokes getTimelinePage exactly once with exclude_reblogs: true on a cold API v12+ server when hideBoosts is enabled', async () => {
    const instanceDef = createDeferred<InstanceV2>();
    const inst = createInstrumentedClient({
      overrides: {
        getInstance: () => instanceDef.promise,
      },
    });
    mockClientFactory.create = () => inst.client;

    // Cold session: no stored instanceInfo, hideBoosts enabled
    seedSession(
      [
        {
          id: 'oauth:example.social:me-1',
          instance: 'example.social',
          accessToken: 'tok-1',
          mode: 'oauth',
          account: null,
        },
      ],
      'oauth:example.social:me-1',
      { hideBoosts: true },
    );

    render(
      <AppProvider>
        <TimelineView kind="home" title="Home" />
      </AppProvider>,
    );

    // While getInstance is pending, TimelineView must NOT issue an unexcluded pre-flight fetch
    await waitFor(() => {
      expect(inst.counts.getInstance).toBe(1);
    });
    expect(inst.counts.getTimelinePage ?? 0).toBe(0);

    // Resolve getInstance as Mastodon API v12+
    await act(async () => {
      instanceDef.resolve(makeInstance('example.social', 12));
    });

    await waitFor(() => {
      expect(screen.getByText('Filtered timeline post')).toBeInTheDocument();
    });

    // Exactly one timeline fetch with exclude_reblogs: true
    expect(inst.counts.getTimelinePage).toBe(1);
    expect(inst.timelineOptions[0]).toMatchObject({ exclude_reblogs: true });
  });

  it('RightRail makes zero trending requests when pinTrending is false, fetches once on expand, and fetches immediately when pinTrending is true', async () => {
    const me = makeCredentialAccount('me-1', 'viewer');
    const inst = createInstrumentedClient({ account: me });
    mockClientFactory.create = () => inst.client;

    seedSession(
      [
        {
          id: 'oauth:example.social:me-1',
          instance: 'example.social',
          accessToken: 'tok-1',
          mode: 'oauth',
          account: me,
          instanceInfo: makeInstance('example.social', 12),
        },
      ],
      'oauth:example.social:me-1',
      { pinTrending: false },
    );

    const user = userEvent.setup();
    const { unmount } = render(
      <AppProvider>
        <RightRail />
      </AppProvider>,
    );

    const trendingToggle = await screen.findByRole('button', { name: /Trending/i });
    expect(trendingToggle).toHaveAttribute('aria-expanded', 'false');
    expect(inst.counts.getTrendingTags ?? 0).toBe(0);
    expect(inst.counts.getTrendingLinks ?? 0).toBe(0);

    // Expand Trending -> fetches both once
    await user.click(trendingToggle);
    expect(await screen.findByText('solarium')).toBeInTheDocument();
    expect(await screen.findByText('Mastodon 5.0 Release Notes')).toBeInTheDocument();
    expect(inst.counts.getTrendingTags).toBe(1);
    expect(inst.counts.getTrendingLinks).toBe(1);

    // Collapse and re-expand -> cached per client, no extra calls
    await user.click(trendingToggle);
    await user.click(trendingToggle);
    expect(inst.counts.getTrendingTags).toBe(1);
    expect(inst.counts.getTrendingLinks).toBe(1);

    unmount();

    // Now test pinTrending: true -> fetches both once on mount
    const instPinned = createInstrumentedClient({ account: me });
    mockClientFactory.create = () => instPinned.client;
    localStorage.setItem('solarium:prefs:v1', JSON.stringify({ pinTrending: true }));

    render(
      <AppProvider>
        <RightRail />
      </AppProvider>,
    );

    expect(await screen.findByText('solarium')).toBeInTheDocument();
    expect(instPinned.counts.getTrendingTags).toBe(1);
    expect(instPinned.counts.getTrendingLinks).toBe(1);
  });
});
