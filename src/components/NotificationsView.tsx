import React, { useCallback, useEffect, useState } from 'react';
import {
  AtSign,
  Bell,
  Check,
  FolderHeart,
  Quote,
  Repeat2,
  Shield,
  Star,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  GroupedNotificationsResults,
  NotificationPolicy,
  NotificationPolicyRule,
  NotificationRequest,
} from '../api/types';
import { useApp } from '../state/AppContext';
import { formatRelativeTime, htmlToPlainText } from '../utils/html';

type NotifTab = 'all' | 'mentions' | 'quotes' | 'requests' | 'policy';

export const NotificationsView: React.FC = () => {
  const { client, capabilities, openInspector, markNotificationsRead, announce } = useApp();
  const [tab, setTab] = useState<NotifTab>('all');
  const [grouped, setGrouped] = useState<GroupedNotificationsResults | null>(null);
  const [requests, setRequests] = useState<NotificationRequest[]>([]);
  const [policy, setPolicy] = useState<NotificationPolicy | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!client?.isAuthenticated) return;
    setLoading(true);
    try {
      const types =
        tab === 'mentions' ? ['mention'] : tab === 'quotes' ? ['quote', 'quoted_update'] : undefined;
      const [g, reqs, pol] = await Promise.all([
        client.getGroupedNotifications({ types, limit: 30 }),
        capabilities.notificationRequests ? client.getNotificationRequests() : Promise.resolve([]),
        capabilities.notificationRequests ? client.getNotificationPolicy().catch(() => null) : Promise.resolve(null),
      ]);
      setGrouped(g);
      setRequests(reqs);
      setPolicy(pol);

      // Mark notifications as read as soon as user visits Notifications
      const newestId = g.notification_groups[0]?.most_recent_notification_id;
      markNotificationsRead(newestId);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, [client, tab, capabilities.notificationRequests, markNotificationsRead, announce]);

  useEffect(() => {
    void load();
  }, [load]);

  const accountMap = new Map(grouped?.accounts.map((a) => [a.id, a]) ?? []);
  const statusMap = new Map(grouped?.statuses.map((s) => [s.id, s]) ?? []);
  const collectionMap = new Map(grouped?.collections?.map((c) => [c.id, c]) ?? []);

  const handlePolicyChange = async (key: keyof NotificationPolicy, val: NotificationPolicyRule) => {
    if (!client || !policy) return;
    try {
      const updated = await client.updateNotificationPolicy({ [key]: val });
      setPolicy(updated);
      announce('Notification policy updated');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not update policy');
    }
  };

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 className="center-header-title">Notifications</h1>
          <div className="center-header-subtitle">
            {capabilities.groupedNotifications ? 'Grouped Notifications v2' : 'Standard Notifications'}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={async () => {
            if (!client) return;
            await client.clearNotifications();
            await load();
            announce('Cleared notifications');
          }}
        >
          <Trash2 size={14} aria-hidden="true" />
          Clear
        </button>
      </header>

      <div className="tabs-bar" role="tablist" aria-label="Notification filters">
        {(
          [
            ['all', 'All'],
            ['mentions', 'Mentions'],
            ['quotes', 'Quotes'],
            ['requests', `Requests (${requests.length})`],
            ['policy', 'Filter Policy'],
          ] as Array<[NotifTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className="tab-btn"
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="empty-state" role="status">
          Loading notifications…
        </div>
      ) : tab === 'requests' ? (
        requests.length === 0 ? (
          <div className="empty-state">No pending notification requests.</div>
        ) : (
          <div>
            {requests.map((req) => (
              <div key={req.id} className="notif-row" style={{ alignItems: 'center' }}>
                <img src={req.account.avatar_static || req.account.avatar} alt="" className="avatar" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>{req.account.display_name || req.account.username}</div>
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
                    className="btn btn-primary btn-sm"
                    onClick={async () => {
                      await client?.acceptNotificationRequest(req.id);
                      setRequests((prev) => prev.filter((r) => r.id !== req.id));
                      announce(`Accepted notifications from @${req.account.username}`);
                    }}
                  >
                    <Check size={14} aria-hidden="true" />
                    Accept
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={async () => {
                      await client?.dismissNotificationRequest(req.id);
                      setRequests((prev) => prev.filter((r) => r.id !== req.id));
                      announce('Dismissed notification request');
                    }}
                  >
                    <X size={14} aria-hidden="true" />
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : tab === 'policy' ? (
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
            <Shield size={18} color="var(--accent)" aria-hidden="true" />
            Notification Filtering Policy (/api/v2/notifications/policy)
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
                  className="select"
                  style={{ width: 'auto' }}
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
      ) : !grouped || grouped.notification_groups.length === 0 ? (
        <div className="empty-state">You’re all caught up.</div>
      ) : (
        <div>
          {grouped.notification_groups.map((grp) => {
            const actors = grp.sample_account_ids
              .map((id) => accountMap.get(id))
              .filter((a): a is NonNullable<typeof a> => Boolean(a));
            const firstActor = actors[0];
            const status = grp.status_id ? statusMap.get(grp.status_id) : null;
            const col = grp.collection_id ? collectionMap.get(grp.collection_id) : null;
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
                        : grp.type === 'mention'
                          ? AtSign
                          : Bell;

            const verb =
              grp.type === 'favourite'
                ? 'favourited your post'
                : grp.type === 'reblog'
                  ? 'boosted your post'
                  : grp.type === 'follow'
                    ? 'followed you'
                    : grp.type === 'quote'
                      ? 'quoted your post'
                      : grp.type === 'added_to_collection'
                        ? `added you to collection${col ? ` “${col.name}”` : ''}`
                        : grp.type === 'collection_update'
                          ? 'updated a collection you follow'
                          : grp.type === 'mention'
                            ? 'mentioned you'
                            : grp.type;

            return (
              <div
                key={grp.group_key}
                className="notif-row"
                style={{ cursor: status || col || firstActor ? 'pointer' : 'default' }}
                onClick={() => {
                  if (status) openInspector({ kind: 'thread', statusId: status.id });
                  else if (col) openInspector({ kind: 'collection', collectionId: col.id });
                  else if (firstActor) openInspector({ kind: 'profile', accountId: firstActor.id });
                }}
              >
                <div style={{ paddingTop: 2, color: 'var(--accent)' }}>
                  <Icon size={18} aria-hidden="true" />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="notif-avatars">
                    {actors.slice(0, 4).map((a) => (
                      <img
                        key={a.id}
                        src={a.avatar_static || a.avatar}
                        alt=""
                        className="avatar avatar-sm"
                        style={{ width: 28, height: 28 }}
                      />
                    ))}
                    <span style={{ marginLeft: 'auto', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {formatRelativeTime(grp.latest_page_notification_at)}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.92rem' }}>
                    <strong>{firstActor?.display_name || firstActor?.username || 'Someone'}</strong>
                    {others > 0 && ` and ${others} other${others > 1 ? 's' : ''}`} {verb}
                  </div>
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
                      {htmlToPlainText(status.content).slice(0, 180)}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
