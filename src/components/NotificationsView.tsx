import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OfflineBanner } from './OfflineBanner';
import {
  AtSign,
  BarChart2,
  Bell,
  BellRing,
  Check,
  FolderHeart,
  Pencil,
  Quote,
  Repeat2,
  Shield,
  Star,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  Account,
  Collection,
  GroupedNotificationsResults,
  NotificationGroup,
  NotificationPolicy,
  NotificationPolicyRule,
  NotificationRequest,
  NotificationType,
  Status,
} from '../api/types';
import { CardSkeleton } from './Skeleton';
import { useAppActions, useAppPrefs, useAppSession, type StatusMutationEvent } from '../state/AppContext';
import { extractErrorMessage, useAsyncViewState } from '../state/useAsyncViewState';
import { usePendingActions } from '../state/usePendingActions';
import { formatPostTimestamp, htmlToPlainText } from '../utils/html';
import { AccountName } from './RichText';
import { Avatar } from './Avatar';
import { TabBar } from './TabBar';
import { ViewErrorState } from './ViewErrorState';
import { WindowedChunk } from './WindowedChunk';
import '../styles/features/notifications-profile.css';

type NotifTab = 'all' | 'mentions' | 'quotes' | 'requests' | 'policy';

interface ResolvedNotificationRow {
  group: NotificationGroup;
  actors: Account[];
  firstActor: Account | undefined;
  status: Status | null;
  statusPreview: string | null;
  collection: Collection | null;
}

interface NotificationsFeedStore {
  pages: ResolvedNotificationRow[][];
  accountMap: Map<string, Account>;
  statusMap: Map<string, Status>;
  statusPreviewMap: Map<string, string>;
  collectionMap: Map<string, Collection>;
  seenKeys: Set<string>;
  lastGroup: NotificationGroup | null;
}

function resolveNotificationRows(
  groups: NotificationGroup[],
  accountMap: Map<string, Account>,
  statusMap: Map<string, Status>,
  statusPreviewMap: Map<string, string>,
  collectionMap: Map<string, Collection>,
): ResolvedNotificationRow[] {
  return groups.map((group) => {
    const actors: Account[] = [];
    for (const id of group.sample_account_ids) {
      const acc = accountMap.get(id);
      if (acc) actors.push(acc);
    }
    const status = group.status_id ? (statusMap.get(group.status_id) ?? null) : null;
    const statusPreview = status ? (statusPreviewMap.get(status.id) ?? null) : null;
    const collection = group.collection_id ? (collectionMap.get(group.collection_id) ?? null) : null;
    return {
      group,
      actors,
      firstActor: actors[0],
      status,
      statusPreview,
      collection,
    };
  });
}

function createNotificationsFeedStore(initial: GroupedNotificationsResults): NotificationsFeedStore {
  const accountMap = new Map(initial.accounts.map((a) => [a.id, a]));
  const statusMap = new Map(initial.statuses.map((s) => [s.id, s]));
  const collectionMap = new Map((initial.collections ?? []).map((c) => [c.id, c]));
  const statusPreviewMap = new Map<string, string>();
  for (const s of initial.statuses) {
    statusPreviewMap.set(s.id, htmlToPlainText(s.content).slice(0, 180));
  }
  const seenKeys = new Set<string>();
  const uniqueGroups: NotificationGroup[] = [];
  for (const g of initial.notification_groups) {
    if (!seenKeys.has(g.group_key)) {
      seenKeys.add(g.group_key);
      uniqueGroups.push(g);
    }
  }
  const firstPage = resolveNotificationRows(
    uniqueGroups,
    accountMap,
    statusMap,
    statusPreviewMap,
    collectionMap,
  );
  return {
    pages: firstPage.length > 0 ? [firstPage] : [],
    accountMap,
    statusMap,
    statusPreviewMap,
    collectionMap,
    seenKeys,
    lastGroup: uniqueGroups[uniqueGroups.length - 1] ?? null,
  };
}

function appendNotificationsPage(
  prev: NotificationsFeedStore,
  more: GroupedNotificationsResults,
): NotificationsFeedStore {
  const { accountMap, statusMap, statusPreviewMap, collectionMap, seenKeys } = prev;
  const changedAccountIds = new Set<string>();
  const changedStatusIds = new Set<string>();
  const changedCollectionIds = new Set<string>();
  for (const a of more.accounts) {
    const existing = accountMap.get(a.id);
    if (existing !== a) changedAccountIds.add(a.id);
    accountMap.set(a.id, a);
  }
  for (const s of more.statuses) {
    const existing = statusMap.get(s.id);
    if (existing !== s) changedStatusIds.add(s.id);
    statusMap.set(s.id, s);
    if (!existing || existing.content !== s.content || !statusPreviewMap.has(s.id)) {
      statusPreviewMap.set(s.id, htmlToPlainText(s.content).slice(0, 180));
    }
  }
  for (const c of more.collections ?? []) {
    const existing = collectionMap.get(c.id);
    if (existing !== c) changedCollectionIds.add(c.id);
    collectionMap.set(c.id, c);
  }
  const freshGroups: NotificationGroup[] = [];
  for (const g of more.notification_groups) {
    if (!seenKeys.has(g.group_key)) {
      seenKeys.add(g.group_key);
      freshGroups.push(g);
    }
  }
  const nextPage = resolveNotificationRows(
    freshGroups,
    accountMap,
    statusMap,
    statusPreviewMap,
    collectionMap,
  );

  const hasChanges =
    changedAccountIds.size > 0 || changedStatusIds.size > 0 || changedCollectionIds.size > 0;
  let refreshedPages = prev.pages;
  if (hasChanges && prev.pages.length > 0) {
    let anyPageChanged = false;
    refreshedPages = prev.pages.map((page) => {
      let pageChanged = false;
      const nextRows = page.map((row) => {
        const group = row.group;
        const affected =
          (group.status_id != null && changedStatusIds.has(group.status_id)) ||
          (group.collection_id != null && changedCollectionIds.has(group.collection_id)) ||
          group.sample_account_ids.some((id) => changedAccountIds.has(id));
        if (!affected) return row;
        pageChanged = true;
        return resolveNotificationRows(
          [group],
          accountMap,
          statusMap,
          statusPreviewMap,
          collectionMap,
        )[0];
      });
      if (!pageChanged) return page;
      anyPageChanged = true;
      return nextRows;
    });
    if (!anyPageChanged) refreshedPages = prev.pages;
  }

  return {
    pages: nextPage.length > 0 ? [...refreshedPages, nextPage] : refreshedPages,
    accountMap,
    statusMap,
    statusPreviewMap,
    collectionMap,
    seenKeys,
    lastGroup: freshGroups[freshGroups.length - 1] ?? prev.lastGroup,
  };
}

function applyStatusMutationToFeedStore(
  prev: NotificationsFeedStore,
  ev: StatusMutationEvent,
): NotificationsFeedStore {
  if (ev.type === 'updated') {
    const unwrapped = ev.status.reblog ?? ev.status;
    const matchedUpdates: Array<[string, Status]> = [];
    for (const [statusId, existing] of prev.statusMap.entries()) {
      if (existing.id === unwrapped.id) {
        matchedUpdates.push([statusId, unwrapped]);
      } else if (existing.reblog?.id === unwrapped.id) {
        matchedUpdates.push([statusId, { ...existing, reblog: unwrapped }]);
      }
    }
    if (matchedUpdates.length === 0) return prev;

    const nextStatusMap = new Map(prev.statusMap);
    const nextStatusPreviewMap = new Map(prev.statusPreviewMap);
    const changedStatusIds = new Set<string>();
    for (const [statusId, nextStatus] of matchedUpdates) {
      nextStatusMap.set(statusId, nextStatus);
      const previewSource = nextStatus.content || nextStatus.reblog?.content || '';
      nextStatusPreviewMap.set(statusId, htmlToPlainText(previewSource).slice(0, 180));
      changedStatusIds.add(statusId);
    }

    let anyPageChanged = false;
    const nextPages = prev.pages.map((page) => {
      let pageChanged = false;
      let nextRows: ResolvedNotificationRow[] | null = null;
      for (let i = 0; i < page.length; i += 1) {
        const row = page[i];
        const sid = row.group.status_id;
        if (sid != null && changedStatusIds.has(sid)) {
          const nextStatus = nextStatusMap.get(sid) ?? null;
          const nextPreview = nextStatus ? (nextStatusPreviewMap.get(nextStatus.id) ?? null) : null;
          if (!nextRows) nextRows = page.slice(0, i);
          nextRows.push({
            ...row,
            status: nextStatus,
            statusPreview: nextPreview,
          });
          pageChanged = true;
        } else if (nextRows) {
          nextRows.push(row);
        }
      }
      if (pageChanged && nextRows) {
        anyPageChanged = true;
        return nextRows;
      }
      return page;
    });

    return {
      ...prev,
      pages: anyPageChanged ? nextPages : prev.pages,
      statusMap: nextStatusMap,
      statusPreviewMap: nextStatusPreviewMap,
    };
  }

  if (ev.type === 'deleted') {
    const deletedId = ev.statusId;
    const removedStatusIds = new Set<string>();
    for (const [statusId, existing] of prev.statusMap.entries()) {
      if (existing.id === deletedId || existing.reblog?.id === deletedId) {
        removedStatusIds.add(statusId);
      }
    }

    let pagesChanged = false;
    const nextPages: ResolvedNotificationRow[][] = [];
    for (const page of prev.pages) {
      let pageChanged = false;
      let nextRows: ResolvedNotificationRow[] | null = null;
      for (let i = 0; i < page.length; i += 1) {
        const row = page[i];
        const matchesDeleted =
          row.group.status_id === deletedId ||
          (row.group.status_id != null && removedStatusIds.has(row.group.status_id)) ||
          row.status?.id === deletedId ||
          row.status?.reblog?.id === deletedId;
        if (matchesDeleted) {
          if (!nextRows) nextRows = page.slice(0, i);
          pageChanged = true;
        } else if (nextRows) {
          nextRows.push(row);
        }
      }
      if (pageChanged) {
        pagesChanged = true;
        if (nextRows && nextRows.length > 0) {
          nextPages.push(nextRows);
        }
      } else if (page.length > 0) {
        nextPages.push(page);
      }
    }

    if (!pagesChanged && removedStatusIds.size === 0) return prev;

    const nextStatusMap = removedStatusIds.size > 0 ? new Map(prev.statusMap) : prev.statusMap;
    const nextStatusPreviewMap =
      removedStatusIds.size > 0 ? new Map(prev.statusPreviewMap) : prev.statusPreviewMap;
    for (const statusId of removedStatusIds) {
      nextStatusMap.delete(statusId);
      nextStatusPreviewMap.delete(statusId);
    }

    return {
      ...prev,
      pages: pagesChanged ? nextPages : prev.pages,
      statusMap: nextStatusMap,
      statusPreviewMap: nextStatusPreviewMap,
    };
  }

  // ev.type === 'accountHidden'
  const hiddenAccountId = ev.accountId;
  const hiddenStatusIds = new Set<string>();
  for (const [statusId, existing] of prev.statusMap.entries()) {
    if (existing.account.id === hiddenAccountId || existing.reblog?.account.id === hiddenAccountId) {
      hiddenStatusIds.add(statusId);
    }
  }
  const hasHiddenAccount = prev.accountMap.has(hiddenAccountId);

  let pagesChanged = false;
  const nextPages: ResolvedNotificationRow[][] = [];
  for (const page of prev.pages) {
    let pageChanged = false;
    let nextRows: ResolvedNotificationRow[] | null = null;
    for (let i = 0; i < page.length; i += 1) {
      const row = page[i];
      const statusHidden =
        (row.group.status_id != null && hiddenStatusIds.has(row.group.status_id)) ||
        row.status?.account.id === hiddenAccountId ||
        row.status?.reblog?.account.id === hiddenAccountId;
      const actorHidden =
        row.group.sample_account_ids.includes(hiddenAccountId) ||
        row.actors.some((a) => a.id === hiddenAccountId);

      if (statusHidden) {
        if (!nextRows) nextRows = page.slice(0, i);
        pageChanged = true;
      } else if (actorHidden) {
        if (!nextRows) nextRows = page.slice(0, i);
        pageChanged = true;
        const remainingIds = row.group.sample_account_ids.filter((id) => id !== hiddenAccountId);
        const remainingActors = row.actors.filter((a) => a.id !== hiddenAccountId);
        const nextCount = Math.max(0, row.group.notifications_count - 1);
        if (remainingIds.length > 0 && nextCount > 0) {
          nextRows.push({
            ...row,
            group: {
              ...row.group,
              sample_account_ids: remainingIds,
              notifications_count: nextCount,
            },
            actors: remainingActors,
            firstActor: remainingActors[0],
          });
        }
      } else if (nextRows) {
        nextRows.push(row);
      }
    }
    if (pageChanged) {
      pagesChanged = true;
      if (nextRows && nextRows.length > 0) {
        nextPages.push(nextRows);
      }
    } else if (page.length > 0) {
      nextPages.push(page);
    }
  }

  if (!pagesChanged && !hasHiddenAccount && hiddenStatusIds.size === 0) return prev;

  const nextAccountMap = hasHiddenAccount ? new Map(prev.accountMap) : prev.accountMap;
  if (hasHiddenAccount) nextAccountMap.delete(hiddenAccountId);

  const nextStatusMap = hiddenStatusIds.size > 0 ? new Map(prev.statusMap) : prev.statusMap;
  const nextStatusPreviewMap =
    hiddenStatusIds.size > 0 ? new Map(prev.statusPreviewMap) : prev.statusPreviewMap;
  for (const statusId of hiddenStatusIds) {
    nextStatusMap.delete(statusId);
    nextStatusPreviewMap.delete(statusId);
  }

  return {
    ...prev,
    pages: pagesChanged ? nextPages : prev.pages,
    accountMap: nextAccountMap,
    statusMap: nextStatusMap,
    statusPreviewMap: nextStatusPreviewMap,
  };
}

function describeNotificationVerb(type: NotificationType, collectionName?: string | null): string {
  switch (type) {
    case 'favourite':
      return 'favorited your post';
    case 'reblog':
      return 'boosted your post';
    case 'follow':
      return 'followed you';
    case 'follow_request':
      return 'requested to follow you';
    case 'quote':
      return 'quoted your post';
    case 'quoted_update':
      return 'edited a post you quoted';
    case 'poll':
      return 'a poll you participated in has ended';
    case 'status':
      return 'published a new post';
    case 'update':
      return 'edited a post you boosted';
    case 'added_to_collection':
      return `added you to collection${collectionName ? ` “${collectionName}”` : ''}`;
    case 'collection_update':
      return 'updated a collection you follow';
    case 'mention':
      return 'mentioned you';
    case 'moderation_warning':
      return 'sent a moderation notice';
    case 'severed_relationships':
      return 'updated federation relationships';
    default:
      return type.replace(/_/g, ' ');
  }
}

interface NotificationRowProps {
  row: ResolvedNotificationRow;
  timeFormat: 'relative' | '24h' | '12h';
  hasPendingFollowRequest: boolean;
  isFollowReqPending: boolean;
  onOpenThread: (statusId: string) => void;
  onOpenCollection: (collectionId: string) => void;
  onOpenProfile: (accountId: string) => void;
  onAuthorizeFollow: (acc: Account) => void;
  onRejectFollow: (acc: Account) => void;
}

const NotificationRow: React.FC<NotificationRowProps> = React.memo(
  ({
    row,
    timeFormat,
    hasPendingFollowRequest,
    isFollowReqPending,
    onOpenThread,
    onOpenCollection,
    onOpenProfile,
    onAuthorizeFollow,
    onRejectFollow,
  }) => {
    const { group: grp, actors, firstActor, status, statusPreview, collection: col } = row;
    const others = Math.max(0, grp.notifications_count - 1);

    const Icon =
      grp.type === 'favourite'
        ? Star
        : grp.type === 'reblog'
          ? Repeat2
          : grp.type === 'follow' || grp.type === 'follow_request'
            ? UserPlus
            : grp.type === 'quote' || grp.type === 'quoted_update'
              ? Quote
              : grp.type === 'added_to_collection' || grp.type === 'collection_update'
                ? FolderHeart
                : grp.type === 'poll'
                  ? BarChart2
                  : grp.type === 'update'
                    ? Pencil
                    : grp.type === 'mention'
                      ? AtSign
                      : Bell;

    const verb = describeNotificationVerb(grp.type, col?.name);
    const clickable = Boolean(status || col || firstActor);

    const openTarget = () => {
      if (status) onOpenThread((status.reblog ?? status).id);
      else if (col) onOpenCollection(col.id);
      else if (firstActor) onOpenProfile(firstActor.id);
    };

    const actorName = firstActor ? firstActor.display_name || firstActor.username : 'Someone';
    const summaryText =
      grp.type === 'poll'
        ? verb.charAt(0).toUpperCase() + verb.slice(1)
        : `${actorName}${others > 0 ? ` and ${others} other${others > 1 ? 's' : ''}` : ''} ${verb}`;
    const openTargetLabel = status
      ? `${summaryText} — open thread`
      : col
        ? `${summaryText} — open collection`
        : `${summaryText} — view profile`;

    return (
      <div className={`notif-row ${clickable ? 'stretched-card' : ''}`.trim()}>
        {clickable && (
          <button
            type="button"
            className="stretched-card-trigger"
            aria-label={openTargetLabel}
            onClick={openTarget}
          />
        )}
        <div style={{ paddingTop: 2, color: 'var(--accent-text)' }}>
          <Icon size={18} aria-hidden="true" />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="notif-avatars">
            {actors.slice(0, 4).map((a) => (
              <Avatar
                key={a.id}
                src={a.avatar_static || a.avatar}
                alt=""
                className="avatar avatar-sm"
                style={{ width: 28, height: 28 }}
              />
            ))}
            <span style={{ marginLeft: 'auto', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {formatPostTimestamp(grp.latest_page_notification_at, timeFormat)}
            </span>
          </div>
          <div style={{ fontSize: '0.92rem' }}>
            {grp.type === 'poll' ? (
              <span>{verb.charAt(0).toUpperCase() + verb.slice(1)}</span>
            ) : (
              <>
                <strong>
                  {firstActor ? (
                    <AccountName
                      name={firstActor.display_name || firstActor.username}
                      emojis={firstActor.emojis}
                    />
                  ) : (
                    'Someone'
                  )}
                </strong>
                {others > 0 && ` and ${others} other${others > 1 ? 's' : ''}`} {verb}
              </>
            )}
          </div>
          {hasPendingFollowRequest && firstActor && (
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              <button
                type="button"
                className={`btn btn-primary btn-sm stretched-card-interactive ${isFollowReqPending ? 'is-pending' : ''}`.trim()}
                disabled={isFollowReqPending}
                aria-busy={isFollowReqPending || undefined}
                onClick={() => onAuthorizeFollow(firstActor)}
              >
                <Check size={13} aria-hidden="true" />
                Accept
              </button>
              <button
                type="button"
                className={`btn btn-sm stretched-card-interactive ${isFollowReqPending ? 'is-pending' : ''}`.trim()}
                disabled={isFollowReqPending}
                aria-busy={isFollowReqPending || undefined}
                onClick={() => onRejectFollow(firstActor)}
              >
                <X size={13} aria-hidden="true" />
                Reject
              </button>
            </div>
          )}
          {status && (
            <div
              style={{
                marginTop: 6,
                padding: '8px 10px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                fontSize: '0.84rem',
                color: 'var(--text-secondary)',
              }}
            >
              {statusPreview}
            </div>
          )}
        </div>
      </div>
    );
  },
);
NotificationRow.displayName = 'NotificationRow';

interface NotificationPageSectionProps {
  rows: ResolvedNotificationRow[];
  timeFormat: 'relative' | '24h' | '12h';
  followRequestIds: Set<string>;
  isPending: (key: string) => boolean;
  onOpenThread: (statusId: string) => void;
  onOpenCollection: (collectionId: string) => void;
  onOpenProfile: (accountId: string) => void;
  onAuthorizeFollow: (acc: Account) => void;
  onRejectFollow: (acc: Account) => void;
}

const NotificationPageSection: React.FC<NotificationPageSectionProps> = React.memo(
  ({
    rows,
    timeFormat,
    followRequestIds,
    isPending,
    onOpenThread,
    onOpenCollection,
    onOpenProfile,
    onAuthorizeFollow,
    onRejectFollow,
  }) => (
    <>
      {rows.map((row) => {
        const hasPendingFollowRequest =
          row.group.type === 'follow_request' &&
          Boolean(row.firstActor) &&
          followRequestIds.has(row.firstActor!.id);
        const isFollowReqPending =
          hasPendingFollowRequest && row.firstActor
            ? isPending(`follow-req:${row.firstActor.id}`)
            : false;
        return (
          <NotificationRow
            key={row.group.group_key}
            row={row}
            timeFormat={timeFormat}
            hasPendingFollowRequest={hasPendingFollowRequest}
            isFollowReqPending={isFollowReqPending}
            onOpenThread={onOpenThread}
            onOpenCollection={onOpenCollection}
            onOpenProfile={onOpenProfile}
            onAuthorizeFollow={onAuthorizeFollow}
            onRejectFollow={onRejectFollow}
          />
        );
      })}
    </>
  ),
);
NotificationPageSection.displayName = 'NotificationPageSection';

export const NotificationsView: React.FC = () => {
  const { client, capabilities } = useAppSession();
  const { prefs } = useAppPrefs();
  const {
    navigate,
    openInspector,
    markNotificationsRead,
    subscribeStatusMutation,
    announce,
    confirm,
  } = useAppActions();
  const initialTab: NotifTab = prefs.defaultNotifTab ?? 'all';
  const [tab, setTab] = useState<NotifTab>(initialTab);
  const [requestsRequested, setRequestsRequested] = useState(initialTab === 'requests');
  const [requestsLoaded, setRequestsLoaded] = useState(false);
  const [followRequestsLoaded, setFollowRequestsLoaded] = useState(false);
  const [policyRequested, setPolicyRequested] = useState(false);
  const [feedStore, setFeedStore] = useState<NotificationsFeedStore | null>(null);
  const feedStoreRef = useRef<NotificationsFeedStore | null>(null);
  const activeTabRef = useRef<NotifTab>(tab);
  activeTabRef.current = tab;
  const [requests, setRequests] = useState<NotificationRequest[]>([]);
  const [followRequests, setFollowRequests] = useState<Account[]>([]);
  const [policy, setPolicy] = useState<NotificationPolicy | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const pending = usePendingActions();

  useEffect(() => {
    if (!subscribeStatusMutation) return;
    return subscribeStatusMutation((ev) => {
      setFeedStore((prev) => {
        if (!prev) return prev;
        const next = applyStatusMutationToFeedStore(prev, ev);
        if (next !== prev) {
          feedStoreRef.current = next;
        }
        return next;
      });

      if (ev.type === 'updated') {
        const unwrapped = ev.status.reblog ?? ev.status;
        setRequests((prev) => {
          let changed = false;
          const next = prev.map((req) => {
            if (req.last_status?.id === unwrapped.id) {
              changed = true;
              return { ...req, last_status: unwrapped };
            }
            if (req.last_status?.reblog?.id === unwrapped.id) {
              changed = true;
              return { ...req, last_status: { ...req.last_status, reblog: unwrapped } };
            }
            return req;
          });
          return changed ? next : prev;
        });
      } else if (ev.type === 'deleted') {
        setRequests((prev) => {
          const next = prev.filter(
            (req) =>
              req.last_status?.id !== ev.statusId && req.last_status?.reblog?.id !== ev.statusId,
          );
          return next.length === prev.length ? prev : next;
        });
      } else if (ev.type === 'accountHidden') {
        setRequests((prev) => {
          const next = prev.filter(
            (req) =>
              req.account.id !== ev.accountId &&
              req.last_status?.account.id !== ev.accountId &&
              req.last_status?.reblog?.account.id !== ev.accountId,
          );
          return next.length === prev.length ? prev : next;
        });
        setFollowRequests((prev) => {
          const next = prev.filter((acc) => acc.id !== ev.accountId);
          return next.length === prev.length ? prev : next;
        });
      }
    });
  }, [subscribeStatusMutation]);

  const isFeedTab = tab === 'all' || tab === 'mentions' || tab === 'quotes';

  const selectTab = (nextTab: NotifTab) => {
    setTab(nextTab);
    if (nextTab === 'requests') {
      setRequestsRequested(true);
    } else if (nextTab === 'policy') {
      setPolicyRequested(true);
    }
  };

  const feedState = useAsyncViewState(
    async () => {
      if (!client?.isAuthenticated) throw new Error('Not authenticated');
      const types =
        tab === 'mentions' ? ['mention'] : tab === 'quotes' ? ['quote', 'quoted_update'] : undefined;
      return client.getGroupedNotifications({ types, limit: 30 });
    },
    [client, tab],
    {
      enabled: Boolean(client?.isAuthenticated && isFeedTab),
      fallbackError: 'Failed to load notifications',
      onSuccess: (g) => {
        const nextStore = createNotificationsFeedStore(g);
        feedStoreRef.current = nextStore;
        setFeedStore(nextStore);
        setHasMore(g.notification_groups.length >= 25);

        if (isFeedTab) {
          const newestId = g.notification_groups[0]?.most_recent_notification_id;
          markNotificationsRead(newestId);
        }
      },
    },
  );

  const requestsState = useAsyncViewState(
    async () => {
      if (!client?.isAuthenticated) throw new Error('Not authenticated');
      return capabilities.notificationRequests
        ? client.getNotificationRequests()
        : Promise.resolve<NotificationRequest[]>([]);
    },
    [client, capabilities.notificationRequests],
    {
      enabled: Boolean(client?.isAuthenticated && requestsRequested),
      fallbackError: 'Failed to load notification requests',
      onStart: () => {
        setRequestsLoaded(false);
      },
      onSuccess: (reqs) => {
        setRequests(reqs);
        setRequestsLoaded(true);
      },
    },
  );

  const hasFollowRequestGroup = Boolean(
    feedStore?.pages.some((page) => page.some((row) => row.group.type === 'follow_request')),
  );

  const followRequestsState = useAsyncViewState(
    async () => {
      if (!client?.isAuthenticated) throw new Error('Not authenticated');
      return client.getFollowRequests({ limit: 40 }).catch(() => ({ items: [], nextMaxId: null }));
    },
    [client],
    {
      enabled: Boolean(client?.isAuthenticated && (requestsRequested || hasFollowRequestGroup)),
      fallbackError: 'Failed to load follow requests',
      onStart: () => {
        setFollowRequestsLoaded(false);
      },
      onSuccess: ({ items }) => {
        setFollowRequests(items);
        setFollowRequestsLoaded(true);
      },
    },
  );

  const policyState = useAsyncViewState(
    async () => {
      if (!client?.isAuthenticated) throw new Error('Not authenticated');
      return client.getNotificationPolicy();
    },
    [client, capabilities.notificationRequests],
    {
      enabled: Boolean(client?.isAuthenticated && capabilities.notificationRequests && policyRequested),
      fallbackError: 'Failed to load notification policy',
      onSuccess: (pol) => {
        setPolicy(pol);
      },
    },
  );

  const activeLoader =
    tab === 'requests'
      ? {
          loading: requestsState.loading || followRequestsState.loading,
          error: requestsState.error ?? followRequestsState.error,
          retry: () => {
            if (requestsState.error) requestsState.retry();
            if (followRequestsState.error) followRequestsState.retry();
          },
        }
      : tab === 'policy'
        ? policyState
        : feedState;
  const loading = activeLoader.loading;

  const loadOlder = async () => {
    const currentStore = feedStoreRef.current;
    if (!client?.isAuthenticated || !currentStore || loadingMore) return;
    const last = currentStore.lastGroup;
    const maxId = last?.page_max_id || last?.most_recent_notification_id;
    if (!maxId) return;
    const reqTab = tab;
    setLoadingMore(true);
    try {
      const types =
        reqTab === 'mentions' ? ['mention'] : reqTab === 'quotes' ? ['quote', 'quoted_update'] : undefined;
      const more = await client.getGroupedNotifications({ types, max_id: maxId, limit: 30 });
      if (activeTabRef.current !== reqTab) return;
      const latestStore = feedStoreRef.current;
      const nextStore = latestStore
        ? appendNotificationsPage(latestStore, more)
        : createNotificationsFeedStore(more);
      feedStoreRef.current = nextStore;
      setFeedStore(nextStore);
      setHasMore(more.notification_groups.length >= 25);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not load older notifications');
    } finally {
      setLoadingMore(false);
    }
  };

  const followRequestIds = useMemo(
    () => new Set(followRequests.map((r) => r.id)),
    [followRequests],
  );

  const handleOpenThread = useCallback(
    (statusId: string) => openInspector({ kind: 'thread', statusId }),
    [openInspector],
  );
  const handleOpenCollection = useCallback(
    (collectionId: string) => openInspector({ kind: 'collection', collectionId }),
    [openInspector],
  );
  const handleOpenProfile = useCallback(
    (accountId: string) => openInspector({ kind: 'profile', accountId }),
    [openInspector],
  );

  const handlePolicyChange = async (key: keyof NotificationPolicy, val: NotificationPolicyRule) => {
    if (!client || !policy) return;
    await pending.run(`policy:${key}`, async () => {
      try {
        const updated = await client.updateNotificationPolicy({ [key]: val });
        setPolicy(updated);
        announce('Notification policy updated');
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Could not update policy');
      }
    });
  };

  const { run: runPending } = pending;

  const handleAuthorizeFollow = useCallback(
    (acc: Account) => {
      if (!client) return;
      void runPending(`follow-req:${acc.id}`, async () => {
        try {
          await client.authorizeFollowRequest(acc.id);
          setFollowRequests((prev) => prev.filter((a) => a.id !== acc.id));
          announce(`Accepted follow request from @${acc.username}`);
        } catch (err) {
          announce(err instanceof Error ? err.message : 'Could not accept follow request');
        }
      });
    },
    [client, runPending, announce],
  );

  const handleRejectFollow = useCallback(
    (acc: Account) => {
      if (!client) return;
      void runPending(`follow-req:${acc.id}`, async () => {
        try {
          await client.rejectFollowRequest(acc.id);
          setFollowRequests((prev) => prev.filter((a) => a.id !== acc.id));
          announce(`Declined follow request from @${acc.username}`);
        } catch (err) {
          announce(err instanceof Error ? err.message : 'Could not reject follow request');
        }
      });
    },
    [client, runPending, announce],
  );

  const handleAcceptNotificationRequest = async (req: NotificationRequest) => {
    if (!client) return;
    await pending.run(`notif-req:${req.id}`, async () => {
      try {
        await client.acceptNotificationRequest(req.id);
        setRequests((prev) => prev.filter((r) => r.id !== req.id));
        announce(`Accepted notifications from @${req.account.username}`);
      } catch (err) {
        announce(extractErrorMessage(err, 'Could not accept notification request'));
      }
    });
  };

  const handleDismissNotificationRequest = async (req: NotificationRequest) => {
    if (!client) return;
    await pending.run(`notif-req:${req.id}`, async () => {
      try {
        await client.dismissNotificationRequest(req.id);
        setRequests((prev) => prev.filter((r) => r.id !== req.id));
        announce('Dismissed notification request');
      } catch (err) {
        announce(extractErrorMessage(err, 'Could not dismiss notification request'));
      }
    });
  };

  const handleClearNotifications = async () => {
    if (!client) return;
    await pending.run('clear-notifications', async () => {
      const confirmed = await confirm({
        title: 'Clear all notifications?',
        description: 'This will permanently clear your notification history and cannot be undone.',
        confirmLabel: 'Clear notifications',
        tone: 'danger',
      });
      if (!confirmed) return;
      try {
        await client.clearNotifications();
        feedStoreRef.current = null;
        setFeedStore(null);
        setHasMore(false);
        if (isFeedTab) {
          feedState.retry();
        }
        announce('Cleared notifications');
      } catch (err) {
        announce(extractErrorMessage(err, 'Could not clear notifications'));
      }
    });
  };

  const totalRequestCount = requests.length + followRequests.length;
  const tabItems: Array<[NotifTab, string]> = [
    ['all', 'All'],
    ['mentions', 'Mentions'],
    ['quotes', 'Quotes'],
    ['requests', requestsLoaded && followRequestsLoaded ? `Requests (${totalRequestCount})` : 'Requests'],
    ['policy', 'Filter Policy'],
  ];

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 className="center-header-title">Notifications</h1>
          <div className="center-header-subtitle">
            {capabilities.groupedNotifications ? 'Grouped notifications' : 'All notifications'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => navigate({ view: 'settings', tab: 'notifications' })}
          >
            <BellRing size={14} aria-hidden="true" />
            Push settings
          </button>
          <button
            type="button"
            className={`btn btn-sm ${pending.isPending('clear-notifications') ? 'is-pending' : ''}`.trim()}
            disabled={pending.isPending('clear-notifications')}
            aria-busy={pending.isPending('clear-notifications') || undefined}
            onClick={() => void handleClearNotifications()}
          >
            <Trash2 size={14} aria-hidden="true" />
            Clear
          </button>
        </div>
      </header>

      <OfflineBanner />

      <TabBar
        items={tabItems.map(([id, label]) => ({ id, label }))}
        activeId={tab}
        onSelect={selectTab}
        ariaLabel="Notification filters"
        idPrefix="notif"
      />

      <div id={`notif-panel-${tab}`} role="tabpanel" aria-labelledby={`notif-tab-${tab}`}>
        {loading ? (
          <CardSkeleton count={5} variant="row" showAvatar lines={2} label="Loading notifications" />
        ) : activeLoader.error ? (
          <ViewErrorState
            message={activeLoader.error}
            onRetry={activeLoader.retry}
          />
        ) : tab === 'requests' ? (
          totalRequestCount === 0 ? (
            <div className="empty-state">No pending follow or notification requests.</div>
          ) : (
            <div>
              {followRequests.length > 0 && (
                <div>
                  <div
                    style={{
                      padding: '10px 20px 6px',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em',
                      color: 'var(--text-muted)',
                      borderBottom: '1px solid var(--border-subtle)',
                    }}
                  >
                    Follow Requests ({followRequests.length})
                  </div>
                  {followRequests.map((acc) => (
                    <div key={`freq-${acc.id}`} className="notif-row" style={{ alignItems: 'center' }}>
                      <button
                        type="button"
                        style={{ padding: 0, flexShrink: 0 }}
                        onClick={() => openInspector({ kind: 'profile', accountId: acc.id })}
                        aria-label={`View profile of @${acc.username}`}
                      >
                        <Avatar src={acc.avatar_static || acc.avatar} alt="" className="avatar" />
                      </button>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700 }}>
                          <AccountName name={acc.display_name || acc.username} emojis={acc.emojis} />
                        </div>
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                          @{acc.acct} requested to follow you
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className={`btn btn-primary btn-sm ${pending.isPending(`follow-req:${acc.id}`) ? 'is-pending' : ''}`.trim()}
                          disabled={pending.isPending(`follow-req:${acc.id}`)}
                          aria-busy={pending.isPending(`follow-req:${acc.id}`) || undefined}
                          onClick={() => void handleAuthorizeFollow(acc)}
                        >
                          <Check size={14} aria-hidden="true" />
                          Accept
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${pending.isPending(`follow-req:${acc.id}`) ? 'is-pending' : ''}`.trim()}
                          disabled={pending.isPending(`follow-req:${acc.id}`)}
                          aria-busy={pending.isPending(`follow-req:${acc.id}`) || undefined}
                          onClick={() => void handleRejectFollow(acc)}
                        >
                          <X size={14} aria-hidden="true" />
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {requests.length > 0 && (
                <div>
                  {followRequests.length > 0 && (
                    <div
                      style={{
                        padding: '10px 20px 6px',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        color: 'var(--text-muted)',
                        borderBottom: '1px solid var(--border-subtle)',
                      }}
                    >
                      Filtered Notification Requests ({requests.length})
                    </div>
                  )}
                  {requests.map((req) => (
                    <div key={req.id} className="notif-row" style={{ alignItems: 'center' }}>
                      <Avatar src={req.account.avatar_static || req.account.avatar} alt="" className="avatar" />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700 }}>
                          <AccountName name={req.account.display_name || req.account.username} emojis={req.account.emojis} />
                        </div>
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                          @{req.account.acct} • {req.notifications_count} filtered notification{req.notifications_count > 1 ? 's' : ''}
                        </div>
                        {req.last_status && (
                          <div style={{ marginTop: 4, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                            {htmlToPlainText(req.last_status.content).slice(0, 140)}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className={`btn btn-primary btn-sm ${pending.isPending(`notif-req:${req.id}`) ? 'is-pending' : ''}`.trim()}
                          disabled={pending.isPending(`notif-req:${req.id}`)}
                          aria-busy={pending.isPending(`notif-req:${req.id}`) || undefined}
                          onClick={() => void handleAcceptNotificationRequest(req)}
                        >
                          <Check size={14} aria-hidden="true" />
                          Accept
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${pending.isPending(`notif-req:${req.id}`) ? 'is-pending' : ''}`.trim()}
                          disabled={pending.isPending(`notif-req:${req.id}`)}
                          aria-busy={pending.isPending(`notif-req:${req.id}`) || undefined}
                          onClick={() => void handleDismissNotificationRequest(req)}
                        >
                          <X size={14} aria-hidden="true" />
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        ) : tab === 'policy' ? (
          <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
              <Shield size={18} color="var(--accent-text)" aria-hidden="true" />
              Notification Filtering Policy
            </div>
            {policy ? (
              (
                [
                  ['for_not_following', 'People you don’t follow'],
                  ['for_not_followers', 'People who don’t follow you'],
                  ['for_new_accounts', 'Accounts created recently'],
                  ['for_private_mentions', 'Unsolicited private mentions'],
                  ['for_limited_accounts', 'Accounts moderated by admins'],
                ] as Array<[keyof NotificationPolicy, string]>
              ).map(([key, label]) => (
                <div key={key} className="profile-field-row">
                  <label htmlFor={`pol-${key}`} style={{ fontWeight: 600 }}>
                    {label}
                  </label>
                  <select
                    id={`pol-${key}`}
                    className={`select ${pending.isPending(`policy:${key}`) ? 'is-pending' : ''}`.trim()}
                    style={{ width: 'auto' }}
                    disabled={pending.isPending(`policy:${key}`)}
                    aria-busy={pending.isPending(`policy:${key}`) || undefined}
                    value={String(policy[key] ?? 'accept')}
                    onChange={(e) => void handlePolicyChange(key, e.target.value as NotificationPolicyRule)}
                  >
                    <option value="accept">Accept</option>
                    <option value="filter">Send to Requests</option>
                    <option value="drop">Ignore</option>
                  </select>
                </div>
              ))
            ) : (
              <p style={{ color: 'var(--text-muted)' }}>Server does not expose notification policy controls.</p>
            )}
          </div>
        ) : !feedStore || feedStore.pages.length === 0 ? (
          <div className="empty-state">You’re all caught up.</div>
        ) : (
          <div>
            {feedStore.pages.map((pageRows, pageIdx) => {
              const chunkKey = `notif-page-${pageRows[pageRows.length - 1]?.group.group_key ?? pageIdx}`;
              return (
                <WindowedChunk
                  key={chunkKey}
                  chunkId={chunkKey}
                  itemCount={pageRows.length}
                  estimatedItemHeight={96}
                >
                  <NotificationPageSection
                    rows={pageRows}
                    timeFormat={prefs.timeFormat}
                    followRequestIds={followRequestIds}
                    isPending={pending.isPending}
                    onOpenThread={handleOpenThread}
                    onOpenCollection={handleOpenCollection}
                    onOpenProfile={handleOpenProfile}
                    onAuthorizeFollow={handleAuthorizeFollow}
                    onRejectFollow={handleRejectFollow}
                  />
                </WindowedChunk>
              );
            })}

            {hasMore && (
              <div style={{ padding: 20, textAlign: 'center' }}>
                <button
                  type="button"
                  className={`btn ${loadingMore ? 'is-pending' : ''}`.trim()}
                  disabled={loadingMore}
                  aria-busy={loadingMore || undefined}
                  onClick={() => void loadOlder()}
                >
                  {loadingMore ? 'Loading older notifications…' : 'Load older notifications'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
