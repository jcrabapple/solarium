import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  Account,
  GroupedNotificationsResults,
  NotificationPolicy,
  NotificationRequest,
  Status,
} from '../api/types';
import type { IMastodonClient } from '../api/client';
import { detectCapabilities } from '../api/capabilities';

const mockUseApp = vi.fn();

vi.mock('../state/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../state/AppContext')>();
  return {
    ...actual,
    useApp: () => mockUseApp(),
    useAppCore: () => mockUseApp(),
    useAppSession: () => mockUseApp(),
    useAppDirectory: () => mockUseApp(),
    useAppPrefs: () => mockUseApp(),
    useAppNavigation: () => mockUseApp(),
    useAppActions: () => mockUseApp(),
  };
});

import { NotificationsView } from '../components/NotificationsView';

const BASE_PREFS = {
  theme: 'sunroom' as const,
  accent: 'terracotta' as const,
  fontScale: 'md' as const,
  groupBoosts: true,
  hideBoosts: false,
  hideReplies: false,
  onlyMedia: false,
  reduceMotion: false,
  followSystemMotion: false,
  enableKeyboardShortcuts: true,
  requireAltReminder: true,
  alwaysShowAltText: false,
  autoExpandCW: false,
  confirmBeforeBoost: false,
  defaultBoostVisibility: 'public' as const,
  translationTargetLang: 'en',
  alwaysOfferTranslate: false,
  timeFormat: 'relative' as const,
  streamingEnabled: false,
  newPostsBehavior: 'bar' as const,
  infiniteScroll: false,
  autoplayGifs: true,
  defaultNotifTab: 'all' as const,
  defaultMuteDuration: 0,
  defaultMuteNotifications: true,
  pinTrending: true,
  fediscrobbleEnabled: false,
  fediscrobbleShowOnPosts: false,
  fediscrobbleOriginalPostsOnly: true,
  fediscrobbleShowOnProfiles: false,
  fediscrobbleShowArtwork: false,
  fediscrobbleRequireVerified: true,
  fediscrobbleFollowingOnly: false,
};

function makeAccount(id: string, username: string, displayName: string): Account {
  return {
    id,
    username,
    acct: `${username}@example.social`,
    display_name: displayName,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '<p>Bio text</p>',
    url: `https://example.social/@${username}`,
    avatar: 'https://example.social/avatar.png',
    avatar_static: 'https://example.social/avatar.png',
    header: '',
    header_static: '',
    followers_count: 42,
    following_count: 15,
    statuses_count: 7,
    emojis: [],
    fields: [],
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
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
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

function makeGroupedResult(
  id: string,
  actor: Account,
  status: Status,
  type: 'favourite' | 'mention' | 'quote' = 'favourite',
): GroupedNotificationsResults {
  return {
    accounts: [actor],
    statuses: [status],
    notification_groups: [
      {
        group_key: `grp-${id}`,
        notifications_count: 1,
        type,
        most_recent_notification_id: id,
        page_min_id: id,
        page_max_id: id,
        latest_page_notification_at: '2026-12-01T12:00:00Z',
        sample_account_ids: [actor.id],
        status_id: status.id,
      },
    ],
  };
}

const DEFAULT_POLICY: NotificationPolicy = {
  for_not_following: 'accept',
  for_not_followers: 'filter',
  for_new_accounts: 'filter',
  for_private_mentions: 'drop',
  for_limited_accounts: 'drop',
};

function setupApp(
  client: IMastodonClient,
  options: {
    notificationRequests?: boolean;
    defaultNotifTab?: 'all' | 'mentions' | 'quotes' | 'requests' | 'policy';
  } = {},
) {
  const announce = vi.fn();
  const markNotificationsRead = vi.fn();
  const confirm = vi.fn().mockResolvedValue(true);
  const capabilities = {
    ...detectCapabilities(null),
    notificationRequests: options.notificationRequests ?? true,
  };

  mockUseApp.mockReturnValue({
    client,
    capabilities,
    prefs: {
      ...BASE_PREFS,
      defaultNotifTab: options.defaultNotifTab ?? 'all',
    },
    navigate: vi.fn(),
    openInspector: vi.fn(),
    markNotificationsRead,
    announce,
    confirm,
  });

  return { announce, markNotificationsRead, confirm };
}

describe('NotificationsView domain-scoped loaders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fetches feed on mount without requests or policy, and isolates per-tab network calls and markNotificationsRead', async () => {
    const user = userEvent.setup();
    const actor = makeAccount('acc-1', 'elena', 'Elena Rostova');
    const follower = makeAccount('acc-2', 'samira', 'Samira Osei');
    const status = makeStatus('st-1', actor, '<p>Great post!</p>');
    const mentionStatus = makeStatus('st-2', actor, '<p>@viewer hi there</p>');
    const quoteStatus = makeStatus('st-3', actor, '<p>Quoting this!</p>');

    const notifRequest: NotificationRequest = {
      id: 'nreq-1',
      created_at: '2026-12-01T12:00:00Z',
      updated_at: '2026-12-01T12:00:00Z',
      account: follower,
      notifications_count: 1,
    };

    const getGroupedNotifications = vi.fn().mockImplementation(async (params?: { types?: string[] }) => {
      if (params?.types?.includes('mention')) {
        return makeGroupedResult('notif-mention-1', actor, mentionStatus, 'mention');
      }
      if (params?.types?.includes('quote')) {
        return makeGroupedResult('notif-quote-1', actor, quoteStatus, 'quote');
      }
      return makeGroupedResult('notif-all-1', actor, status, 'favourite');
    });
    const getNotificationRequests = vi.fn().mockResolvedValue([notifRequest]);
    const getFollowRequests = vi.fn().mockResolvedValue({ items: [follower], nextMaxId: null });
    const getNotificationPolicy = vi.fn().mockResolvedValue(DEFAULT_POLICY);

    const client = {
      isAuthenticated: true,
      getGroupedNotifications,
      getNotificationRequests,
      getFollowRequests,
      getNotificationPolicy,
    } as unknown as IMastodonClient;

    const { markNotificationsRead } = setupApp(client);

    render(<NotificationsView />);

    // Initial mount on 'all': fetches feed only, NOT requests, followRequests, or policy
    expect(await screen.findByText(/Great post!/i)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Requests' })).toBeInTheDocument();

    expect(getGroupedNotifications).toHaveBeenCalledTimes(1);
    expect(getGroupedNotifications).toHaveBeenLastCalledWith({ types: undefined, limit: 30 });
    expect(getNotificationRequests).toHaveBeenCalledTimes(0);
    expect(getFollowRequests).toHaveBeenCalledTimes(0);
    expect(getNotificationPolicy).toHaveBeenCalledTimes(0);
    expect(markNotificationsRead).toHaveBeenCalledTimes(1);
    expect(markNotificationsRead).toHaveBeenLastCalledWith('notif-all-1');

    // Switch to 'mentions': only 1 getGroupedNotifications call, 0 requests/followRequests/policy
    await user.click(screen.getByRole('tab', { name: 'Mentions' }));
    expect(await screen.findByText(/@viewer hi there/i)).toBeInTheDocument();
    expect(getGroupedNotifications).toHaveBeenCalledTimes(2);
    expect(getGroupedNotifications).toHaveBeenLastCalledWith({ types: ['mention'], limit: 30 });
    expect(getNotificationRequests).toHaveBeenCalledTimes(0);
    expect(getFollowRequests).toHaveBeenCalledTimes(0);
    expect(getNotificationPolicy).toHaveBeenCalledTimes(0);
    expect(markNotificationsRead).toHaveBeenCalledTimes(2);
    expect(markNotificationsRead).toHaveBeenLastCalledWith('notif-mention-1');

    // Switch to 'quotes': only 1 getGroupedNotifications call, 0 requests/followRequests/policy
    await user.click(screen.getByRole('tab', { name: 'Quotes' }));
    expect(await screen.findByText(/Quoting this!/i)).toBeInTheDocument();
    expect(getGroupedNotifications).toHaveBeenCalledTimes(3);
    expect(getGroupedNotifications).toHaveBeenLastCalledWith({
      types: ['quote', 'quoted_update'],
      limit: 30,
    });
    expect(getNotificationRequests).toHaveBeenCalledTimes(0);
    expect(getFollowRequests).toHaveBeenCalledTimes(0);
    expect(getNotificationPolicy).toHaveBeenCalledTimes(0);
    expect(markNotificationsRead).toHaveBeenCalledTimes(3);
    expect(markNotificationsRead).toHaveBeenLastCalledWith('notif-quote-1');

    // First visit to 'requests': fetches requests + followRequests once and updates label to Requests (2)
    await user.click(screen.getByRole('tab', { name: 'Requests' }));
    expect(await screen.findByText(/Follow Requests \(1\)/i)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Requests (2)' })).toBeInTheDocument();
    expect(getGroupedNotifications).toHaveBeenCalledTimes(3);
    expect(getNotificationRequests).toHaveBeenCalledTimes(1);
    expect(getFollowRequests).toHaveBeenCalledTimes(1);
    expect(getFollowRequests).toHaveBeenCalledWith({ limit: 40 });
    expect(getNotificationPolicy).toHaveBeenCalledTimes(0);
    expect(markNotificationsRead).toHaveBeenCalledTimes(3);

    // First visit to 'policy': calls getNotificationPolicy once, never calls getGroupedNotifications or markNotificationsRead
    await user.click(screen.getByRole('tab', { name: 'Filter Policy' }));
    expect(await screen.findByLabelText(/People you don’t follow/i)).toBeInTheDocument();
    expect(getNotificationPolicy).toHaveBeenCalledTimes(1);
    expect(getGroupedNotifications).toHaveBeenCalledTimes(3);
    expect(getNotificationRequests).toHaveBeenCalledTimes(1);
    expect(getFollowRequests).toHaveBeenCalledTimes(1);
    expect(markNotificationsRead).toHaveBeenCalledTimes(3);

    // Repeat visits to 'requests' and 'policy' after switching away: 0 additional API calls
    await user.click(screen.getByRole('tab', { name: 'Requests (2)' }));
    expect(await screen.findByText(/Follow Requests \(1\)/i)).toBeInTheDocument();
    expect(getNotificationRequests).toHaveBeenCalledTimes(1);
    expect(getFollowRequests).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('tab', { name: 'Filter Policy' }));
    expect(await screen.findByLabelText(/People you don’t follow/i)).toBeInTheDocument();
    expect(getNotificationPolicy).toHaveBeenCalledTimes(1);
    expect(getGroupedNotifications).toHaveBeenCalledTimes(3);
    expect(markNotificationsRead).toHaveBeenCalledTimes(3);
  });

  it('lazily loads follow requests when a follow_request notification is present and never shows Accept/Reject for already-accepted requests', async () => {
    const user = userEvent.setup();
    const requester = makeAccount('acc-3', 'requester', 'Requestor');

    const followRequestGrouped: GroupedNotificationsResults = {
      accounts: [requester],
      statuses: [],
      notification_groups: [
        {
          group_key: 'follow_request:grp-1',
          notifications_count: 1,
          type: 'follow_request',
          most_recent_notification_id: 'nf-1',
          page_min_id: 'nf-1',
          page_max_id: 'nf-1',
          latest_page_notification_at: '2026-12-01T12:00:00Z',
          sample_account_ids: [requester.id],
          status_id: null,
        },
      ],
    };

    let liveFollowRequests: Account[] = [requester];
    const authorizeFollowRequest = vi.fn().mockResolvedValue(undefined);
    const rejectFollowRequest = vi.fn().mockResolvedValue(undefined);
    const getGroupedNotifications = vi.fn().mockResolvedValue(followRequestGrouped);
    const getNotificationRequests = vi.fn().mockResolvedValue([]);
    const getFollowRequests = vi
      .fn()
      .mockImplementation(async () => ({ items: liveFollowRequests, nextMaxId: null }));
    const client = {
      isAuthenticated: true,
      getGroupedNotifications,
      getNotificationRequests,
      getFollowRequests,
      authorizeFollowRequest,
      rejectFollowRequest,
    } as unknown as IMastodonClient;

    setupApp(client);

    const { unmount } = render(<NotificationsView />);
    expect(await screen.findByText(/requested to follow you/i)).toBeInTheDocument();

    // A follow_request notification triggers only the follow-requests lookup; the
    // filtered-notification requests endpoint stays deferred on the normal tab.
    await waitFor(() => {
      expect(getFollowRequests).toHaveBeenCalledTimes(1);
      expect(getFollowRequests).toHaveBeenCalledWith({ limit: 40 });
    });
    expect(getNotificationRequests).toHaveBeenCalledTimes(0);

    const acceptBtn = await screen.findByRole('button', { name: /^Accept$/i });
    expect(screen.getByRole('button', { name: /^Reject$/i })).toBeInTheDocument();

    await user.click(acceptBtn);
    await waitFor(() => {
      expect(authorizeFollowRequest).toHaveBeenCalledWith(requester.id);
    });
    expect(screen.queryByRole('button', { name: /^Accept$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Reject$/i })).toBeNull();

    // Revisit after the request was accepted elsewhere: the follow_request
    // notification remains, but the live request list no longer includes them,
    // so stale Accept/Reject buttons must not come back.
    liveFollowRequests = [];
    unmount();
    render(<NotificationsView />);
    expect(await screen.findByText(/requested to follow you/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(getFollowRequests).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByRole('button', { name: /^Accept$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Reject$/i })).toBeNull();
    expect(getNotificationRequests).toHaveBeenCalledTimes(0);
  });

  it('isolates feed errors from requests and policy tabs and retries only the failed loader', async () => {
    const user = userEvent.setup();
    const follower = makeAccount('acc-2', 'samira', 'Samira Osei');
    const getGroupedNotifications = vi
      .fn()
      .mockRejectedValueOnce(new Error('Feed offline'))
      .mockResolvedValue({ accounts: [], statuses: [], notification_groups: [] });
    const getNotificationRequests = vi.fn().mockResolvedValue([]);
    const getFollowRequests = vi.fn().mockResolvedValue({ items: [follower], nextMaxId: null });
    const getNotificationPolicy = vi.fn().mockResolvedValue(DEFAULT_POLICY);

    const client = {
      isAuthenticated: true,
      getGroupedNotifications,
      getNotificationRequests,
      getFollowRequests,
      getNotificationPolicy,
    } as unknown as IMastodonClient;

    setupApp(client);

    render(<NotificationsView />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Feed offline');

    // Switching to Requests is not blocked by the feed error and loads requests lazily
    await user.click(screen.getByRole('tab', { name: 'Requests' }));
    expect(await screen.findByText(/Follow Requests \(1\)/i)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Requests (1)' })).toBeInTheDocument();

    // Switching to Filter Policy loads policy without being blocked by the feed error
    await user.click(screen.getByRole('tab', { name: 'Filter Policy' }));
    expect(await screen.findByLabelText(/People you don’t follow/i)).toBeInTheDocument();
    expect(getNotificationPolicy).toHaveBeenCalledTimes(1);

    // Switching back to All re-runs feed loader and recovers without refetching requests or policy
    await user.click(screen.getByRole('tab', { name: 'All' }));
    expect(await screen.findByText(/You’re all caught up/i)).toBeInTheDocument();
    expect(getGroupedNotifications).toHaveBeenCalledTimes(2);
    expect(getNotificationRequests).toHaveBeenCalledTimes(1);
    expect(getFollowRequests).toHaveBeenCalledTimes(1);
    expect(getNotificationPolicy).toHaveBeenCalledTimes(1);
  });

  it('isolates policy errors to the policy tab and retries only getNotificationPolicy', async () => {
    const user = userEvent.setup();
    const getGroupedNotifications = vi
      .fn()
      .mockResolvedValue({ accounts: [], statuses: [], notification_groups: [] });
    const getNotificationRequests = vi.fn().mockResolvedValue([]);
    const getFollowRequests = vi.fn().mockResolvedValue({ items: [], nextMaxId: null });
    const getNotificationPolicy = vi
      .fn()
      .mockRejectedValueOnce(new Error('Policy unavailable'))
      .mockResolvedValue(DEFAULT_POLICY);

    const client = {
      isAuthenticated: true,
      getGroupedNotifications,
      getNotificationRequests,
      getFollowRequests,
      getNotificationPolicy,
    } as unknown as IMastodonClient;

    setupApp(client);

    render(<NotificationsView />);
    expect(await screen.findByText(/You’re all caught up/i)).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Filter Policy' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Policy unavailable');
    expect(getNotificationPolicy).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByLabelText(/People you don’t follow/i)).toBeInTheDocument();
    expect(getNotificationPolicy).toHaveBeenCalledTimes(2);
    expect(getGroupedNotifications).toHaveBeenCalledTimes(1);
    expect(getNotificationRequests).toHaveBeenCalledTimes(0);
    expect(getFollowRequests).toHaveBeenCalledTimes(0);
  });

  it('Clear resets grouped notifications and retries only feed loader when on a feed tab', async () => {
    const user = userEvent.setup();
    const actor = makeAccount('acc-1', 'elena', 'Elena Rostova');
    const status = makeStatus('st-1', actor, '<p>Initial notification</p>');

    const getGroupedNotifications = vi
      .fn()
      .mockResolvedValueOnce(makeGroupedResult('notif-1', actor, status))
      .mockResolvedValue({ accounts: [], statuses: [], notification_groups: [] });
    const getNotificationRequests = vi.fn().mockResolvedValue([]);
    const getFollowRequests = vi.fn().mockResolvedValue({ items: [], nextMaxId: null });
    const getNotificationPolicy = vi.fn().mockResolvedValue(DEFAULT_POLICY);
    const clearNotifications = vi.fn().mockResolvedValue(undefined);

    const client = {
      isAuthenticated: true,
      getGroupedNotifications,
      getNotificationRequests,
      getFollowRequests,
      getNotificationPolicy,
      clearNotifications,
    } as unknown as IMastodonClient;

    const { announce } = setupApp(client);

    render(<NotificationsView />);
    expect(await screen.findByText(/Initial notification/i)).toBeInTheDocument();

    // Clear while on 'all' feed tab -> retries feed loader only
    await user.click(screen.getByRole('button', { name: /Clear/i }));
    expect(await screen.findByText(/You’re all caught up/i)).toBeInTheDocument();
    expect(clearNotifications).toHaveBeenCalledTimes(1);
    expect(getGroupedNotifications).toHaveBeenCalledTimes(2);
    expect(getNotificationRequests).toHaveBeenCalledTimes(0);
    expect(getFollowRequests).toHaveBeenCalledTimes(0);
    expect(getNotificationPolicy).toHaveBeenCalledTimes(0);
    expect(announce).toHaveBeenCalledWith('Cleared notifications');

    // Clear while on 'requests' tab -> does NOT refetch feed loader
    await user.click(screen.getByRole('tab', { name: 'Requests' }));
    expect(await screen.findByRole('tab', { name: 'Requests (0)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Clear/i }));
    await waitFor(() => {
      expect(clearNotifications).toHaveBeenCalledTimes(2);
    });
    expect(getGroupedNotifications).toHaveBeenCalledTimes(2);
  });

  it('does not call notification request or policy endpoints when capabilities.notificationRequests is false', async () => {
    const user = userEvent.setup();
    const getGroupedNotifications = vi
      .fn()
      .mockResolvedValue({ accounts: [], statuses: [], notification_groups: [] });
    const getNotificationRequests = vi.fn().mockResolvedValue([]);
    const getFollowRequests = vi.fn().mockResolvedValue({ items: [], nextMaxId: null });
    const getNotificationPolicy = vi.fn().mockResolvedValue(DEFAULT_POLICY);

    const client = {
      isAuthenticated: true,
      getGroupedNotifications,
      getNotificationRequests,
      getFollowRequests,
      getNotificationPolicy,
    } as unknown as IMastodonClient;

    setupApp(client, { notificationRequests: false });

    render(<NotificationsView />);
    expect(await screen.findByText(/You’re all caught up/i)).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Filter Policy' }));
    expect(
      await screen.findByText(/Server does not expose notification policy controls/i),
    ).toBeInTheDocument();

    expect(getGroupedNotifications).toHaveBeenCalledTimes(1);
    expect(getFollowRequests).toHaveBeenCalledTimes(0);
    expect(getNotificationRequests).toHaveBeenCalledTimes(0);
    expect(getNotificationPolicy).toHaveBeenCalledTimes(0);

    // Selecting Requests calls only getFollowRequests when notificationRequests capability is false
    await user.click(screen.getByRole('tab', { name: 'Requests' }));
    await waitFor(() => {
      expect(getFollowRequests).toHaveBeenCalledTimes(1);
    });
    expect(getNotificationRequests).toHaveBeenCalledTimes(0);
  });

  it('does not rebuild lookup maps on re-renders when grouped data has not changed', async () => {
    const actor = makeAccount('acc-1', 'elena', 'Elena Rostova');
    const status = makeStatus('st-1', actor, '<p>Memoized notification</p>');
    const getGroupedNotifications = vi
      .fn()
      .mockResolvedValue(makeGroupedResult('notif-1', actor, status));
    const getNotificationRequests = vi.fn().mockResolvedValue([]);
    const getFollowRequests = vi.fn().mockResolvedValue({ items: [], nextMaxId: null });
    const getNotificationPolicy = vi.fn().mockResolvedValue(DEFAULT_POLICY);

    const client = {
      isAuthenticated: true,
      getGroupedNotifications,
      getNotificationRequests,
      getFollowRequests,
      getNotificationPolicy,
    } as unknown as IMastodonClient;

    setupApp(client);

    const OriginalMap = globalThis.Map;
    let lookupMapAllocations = 0;
    class TrackedMap<K, V> extends OriginalMap<K, V> {
      constructor(entries?: readonly (readonly [K, V])[] | null) {
        super(entries);
        if (Array.isArray(entries)) {
          lookupMapAllocations += 1;
        }
      }
    }
    globalThis.Map = TrackedMap as unknown as MapConstructor;

    try {
      const { rerender } = render(<NotificationsView />);
      expect(await screen.findByText(/Memoized notification/i)).toBeInTheDocument();
      expect(lookupMapAllocations).toBeGreaterThanOrEqual(3);

      lookupMapAllocations = 0;
      rerender(<NotificationsView />);
      expect(lookupMapAllocations).toBe(0);
    } finally {
      globalThis.Map = OriginalMap;
    }
  });
});
