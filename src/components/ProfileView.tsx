import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Flag,
  FolderHeart,
  Mail,
  Pencil,
  Pin,
  ShieldBan,
  UserCheck,
  UserPlus,
  VolumeX,
} from 'lucide-react';
import type { Account, Collection, Relationship, Status } from '../api/types';
import { useApp } from '../state/AppContext';
import { extractErrorMessage, useAsyncViewState } from '../state/useAsyncViewState';
import { AccountName, RichText } from './RichText';
import { ProfileFollowingActions, ProfilePrivateNote } from './ProfileRelationshipExtras';
import { StatusCard } from './StatusCard';
import { ListeningPill } from './ListeningPill';
import { ViewErrorState } from './ViewErrorState';

interface ProfileViewProps {
  accountId: string;
}

type ProfileTab = 'posts' | 'replies' | 'media' | 'collections';

export const ProfileView: React.FC<ProfileViewProps> = ({ accountId }) => {
  const {
    client,
    capabilities,
    currentAccount,
    prefs,
    openInspector,
    openComposer,
    openReportModal,
    setEditProfileOpen,
    announce,
    confirm,
  } = useApp();
  const [account, setAccount] = useState<Account | null>(null);
  const [rel, setRel] = useState<Relationship | null>(null);
  const [tab, setTab] = useState<ProfileTab>('posts');
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [pinnedStatuses, setPinnedStatuses] = useState<Status[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [inCollections, setInCollections] = useState<Collection[]>([]);
  const [actionBusy, setActionBusy] = useState(false);
  const pollTimersRef = useRef<number[]>([]);

  const clearPollTimers = () => {
    for (const id of pollTimersRef.current) window.clearTimeout(id);
    pollTimersRef.current = [];
  };

  useEffect(() => clearPollTimers, [accountId]);

  const profileState = useAsyncViewState(
    async () => {
      if (!client) throw new Error('Not connected');
      const [acc, rels, cols, featuredIn, pinned] = await Promise.all([
        client.getAccount(accountId),
        client.getRelationships([accountId]),
        capabilities.collections ? client.getCollections(accountId).catch(() => []) : Promise.resolve([]),
        capabilities.collections ? client.getInCollections(accountId).catch(() => []) : Promise.resolve([]),
        client.getAccountStatuses(accountId, { pinned: true }).catch(() => []),
      ]);
      return { acc, rel: rels[0] ?? null, cols, featuredIn, pinned };
    },
    [client, accountId, capabilities.collections],
    {
      enabled: Boolean(client),
      fallbackError: 'Unable to load profile',
      onStart: () => {
        setAccount(null);
        setRel(null);
        setCollections([]);
        setInCollections([]);
        setPinnedStatuses([]);
        setLoadMoreError(null);
        setTab('posts');
      },
      onSuccess: ({ acc, rel: nextRel, cols, featuredIn, pinned }) => {
        setAccount(acc);
        setRel(nextRel);
        setCollections(cols);
        setInCollections(featuredIn);
        setPinnedStatuses(pinned);
      },
    },
  );

  const tabState = useAsyncViewState(
    async () => {
      if (!client) throw new Error('Not connected');
      return client.getAccountStatuses(accountId, {
        exclude_replies: tab === 'posts',
        only_media: tab === 'media',
      });
    },
    [client, accountId, tab],
    {
      enabled: Boolean(client && tab !== 'collections'),
      fallbackError: 'Unable to load posts',
      onStart: () => {
        setStatuses([]);
        setHasMore(false);
        setLoadMoreError(null);
      },
      onSuccess: (res) => {
        setStatuses(res);
        setHasMore(res.length >= 20);
      },
    },
  );

  const loadOlder = async () => {
    if (!client || loadingMore || statuses.length === 0) return;
    const maxId = statuses[statuses.length - 1]?.id;
    if (!maxId) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const more = await client.getAccountStatuses(accountId, {
        exclude_replies: tab === 'posts',
        only_media: tab === 'media',
        max_id: maxId,
      });
      setStatuses((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        return [...prev, ...more.filter((s) => !seen.has(s.id))];
      });
      setHasMore(more.length >= 20);
    } catch (err) {
      const message = extractErrorMessage(err, 'Unable to load older posts');
      setLoadMoreError(message);
      announce(message);
    } finally {
      setLoadingMore(false);
    }
  };

  if (profileState.loading) {
    return (
      <div className="empty-state" role="status">
        Loading profile…
      </div>
    );
  }

  if (profileState.error) {
    return (
      <ViewErrorState
        message={profileState.error}
        onRetry={profileState.retry}
      />
    );
  }

  if (!account) {
    return (
      <div className="empty-state" role="status">
        Loading profile…
      </div>
    );
  }

  const isMe = currentAccount?.id === account.id;
  const isFollowingOrRequested = Boolean(rel?.following || rel?.requested);

  const handleToggleFollow = async () => {
    if (!client?.isAuthenticated || !rel || actionBusy) return;
    setActionBusy(true);
    clearPollTimers();
    const shouldFollow = !isFollowingOrRequested;
    try {
      const next = await client.followAccount(account.id, shouldFollow);
      setRel(next);
      if (next.following) {
        setAccount((prev) => (prev ? { ...prev, followers_count: prev.followers_count + 1 } : prev));
        announce(`Following @${account.acct}`);
      } else if (next.requested) {
        announce(
          account.locked
            ? `Follow request sent to @${account.acct}`
            : `Follow requested for @${account.acct}…`,
        );
        // Remote unlocked accounts return requested:true until ActivityPub Accept arrives
        if (!account.locked) {
          for (const delay of [2000, 5000]) {
            const tid = window.setTimeout(() => {
              void client
                .getRelationships([account.id])
                .then((rels) => {
                  const updated = rels[0];
                  if (!updated) return;
                  setRel(updated);
                  if (updated.following) {
                    clearPollTimers();
                    setAccount((prev) => (prev ? { ...prev, followers_count: prev.followers_count + 1 } : prev));
                  }
                })
                .catch(() => {});
            }, delay);
            pollTimersRef.current.push(tid);
          }
        }
      } else {
        if (rel.following) {
          setAccount((prev) =>
            prev ? { ...prev, followers_count: Math.max(0, prev.followers_count - 1) } : prev,
          );
        }
        announce(rel.requested ? `Cancelled follow request to @${account.acct}` : `Unfollowed @${account.acct}`);
      }
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Follow action failed');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 className="center-header-title">
            <AccountName name={account.display_name || account.username} emojis={account.emojis} />
          </h1>
          <div className="center-header-subtitle">{account.statuses_count} posts</div>
        </div>
      </header>

      {account.header && <img src={account.header_static || account.header} alt="" className="profile-banner" />}

      <div className="profile-meta-box">
        <div className="profile-top-row">
          <img src={account.avatar_static || account.avatar} alt="" className="avatar avatar-lg" />
          {isMe && client?.isAuthenticated && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setEditProfileOpen(true)}
            >
              <Pencil size={14} aria-hidden="true" />
              Edit profile
            </button>
          )}
          {!isMe && rel && client?.isAuthenticated && (
            <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
              <button
                type="button"
                className={`btn btn-sm ${isFollowingOrRequested ? '' : 'btn-primary'}`}
                disabled={actionBusy}
                title={
                  rel.following
                    ? `Unfollow @${account.acct}`
                    : rel.requested
                      ? `Cancel follow request to @${account.acct}`
                      : `Follow @${account.acct}`
                }
                onClick={() => void handleToggleFollow()}
              >
                {rel.following ? (
                  <UserCheck size={14} aria-hidden="true" />
                ) : rel.requested ? (
                  <Clock size={14} aria-hidden="true" />
                ) : (
                  <UserPlus size={14} aria-hidden="true" />
                )}
                {rel.following ? 'Following' : rel.requested ? 'Requested' : 'Follow'}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                title={`Send private message to @${account.acct}`}
                aria-label={`Send private message to @${account.username}`}
                onClick={() => openComposer({ directTo: account, initialVisibility: 'direct' })}
              >
                <Mail size={14} aria-hidden="true" />
                Message
              </button>
            </div>
          )}
        </div>

        <h2 style={{ margin: 0, fontSize: '1.25rem' }}>
          <AccountName name={account.display_name || account.username} emojis={account.emojis} />
        </h2>
        <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem', marginBottom: 10 }}>@{account.acct}</div>

        {!isMe && rel && client?.isAuthenticated && (
          <div className="profile-utility-bar" role="toolbar" aria-label={`Relationship controls for @${account.username}`}>
            {rel.following && (
              <div className="profile-utility-group">
                <ProfileFollowingActions account={account} rel={rel} onRelChange={setRel} showLabels />
              </div>
            )}
            <div className="profile-utility-mod">
              <button
                type="button"
                className="btn btn-sm btn-icon profile-util-icon"
                aria-pressed={rel.muting}
                style={rel.muting ? { color: 'var(--fav-color)', borderColor: 'var(--fav-color)' } : undefined}
                title={rel.muting ? 'Unmute account' : 'Mute account'}
                aria-label={rel.muting ? 'Unmute account' : 'Mute account'}
                onClick={async () => {
                  try {
                    const next = await client.muteAccount(
                      account.id,
                      !rel.muting,
                      !rel.muting
                        ? {
                            notifications: prefs.defaultMuteNotifications,
                            duration: prefs.defaultMuteDuration,
                          }
                        : undefined,
                    );
                    setRel(next);
                    announce(next.muting ? 'Account muted' : 'Account unmuted');
                  } catch (err) {
                    announce(err instanceof Error ? err.message : 'Mute action failed');
                  }
                }}
              >
                <VolumeX size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-sm btn-icon profile-util-icon"
                aria-pressed={rel.blocking}
                style={rel.blocking ? { color: 'var(--danger-color)', borderColor: 'var(--danger-color)' } : undefined}
                title={rel.blocking ? 'Unblock account' : 'Block account'}
                aria-label={rel.blocking ? 'Unblock account' : 'Block account'}
                onClick={async () => {
                  if (!rel.blocking) {
                    const confirmed = await confirm({
                      title: `Block @${account.acct}?`,
                      description: 'You won’t see their posts or notifications.',
                      confirmLabel: 'Block account',
                      tone: 'danger',
                    });
                    if (!confirmed) return;
                  }
                  try {
                    const next = await client.blockAccount(account.id, !rel.blocking);
                    setRel(next);
                    announce(next.blocking ? 'Account blocked' : 'Account unblocked');
                  } catch (err) {
                    announce(err instanceof Error ? err.message : 'Block action failed');
                  }
                }}
              >
                <ShieldBan size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-sm btn-icon profile-util-icon"
                title={`Report @${account.acct}`}
                aria-label={`Report @${account.username}`}
                onClick={() => openReportModal({ account })}
              >
                <Flag size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
        <RichText html={account.note} emojis={account.emojis} />

        {prefs.fediscrobbleEnabled && prefs.fediscrobbleShowOnProfiles && (
          <ListeningPill
            fields={account.fields}
            note={account.note}
            variant="profile"
            showArtwork={prefs.fediscrobbleShowArtwork}
            requireVerified={prefs.fediscrobbleRequireVerified}
            followingOnly={prefs.fediscrobbleFollowingOnly}
            isKnownFollowing={isMe ? true : rel ? rel.following : false}
          />
        )}

        <div style={{ display: 'flex', gap: 18, marginTop: 12, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
          <span><strong style={{ color: 'var(--text-primary)' }}>{account.following_count}</strong> following</span>
          <span><strong style={{ color: 'var(--text-primary)' }}>{account.followers_count}</strong> followers</span>
          <span><strong style={{ color: 'var(--text-primary)' }}>{account.statuses_count}</strong> posts</span>
        </div>

        {account.fields.length > 0 && (
          <div className="profile-fields">
            {account.fields.map((f, i) => (
              <div key={i} className="profile-field-row">
                <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>{f.name}</span>
                <span className={f.verified_at ? 'verified-badge' : ''}>
                  {f.verified_at && <CheckCircle2 size={14} aria-label="Verified" />}
                  <RichText html={f.value} emojis={account.emojis} />
                </span>
              </div>
            ))}
          </div>
        )}

        {!isMe && rel && (
          <ProfilePrivateNote account={account} rel={rel} onRelChange={setRel} />
        )}
      </div>

      <div
        className="tabs-bar"
        role="tablist"
        aria-label="Profile sections"
        onKeyDown={(e) => {
          const order: ProfileTab[] = ['posts', 'replies', 'media', 'collections'];
          const i = order.indexOf(tab);
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            setTab(order[(i + 1) % order.length]);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setTab(order[(i - 1 + order.length) % order.length]);
          }
        }}
      >
        {(
          [
            ['posts', 'Posts'],
            ['replies', 'Posts & Replies'],
            ['media', 'Media'],
            ['collections', `Featured (${collections.length + inCollections.length})`],
          ] as Array<[ProfileTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            id={`profile-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls={`profile-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            className="tab-btn"
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div id={`profile-panel-${tab}`} role="tabpanel" aria-labelledby={`profile-tab-${tab}`}>
        {tab === 'collections' ? (
          <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {collections.length === 0 && inCollections.length === 0 ? (
              <div className="empty-state">No public collections yet.</div>
            ) : (
              <>
                {collections.map((c) => (
                  <div key={c.id} className="profile-field-row">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <FolderHeart size={16} color="var(--accent)" aria-hidden="true" />
                      <strong>{c.name}</strong>
                      <span style={{ color: 'var(--text-muted)' }}>({c.item_count ?? c.items_count ?? 0} accounts)</span>
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => openInspector({ kind: 'collection', collectionId: c.id })}
                    >
                      Open
                    </button>
                  </div>
                ))}
                {inCollections.map((c) => (
                  <div key={`in-${c.id}`} className="profile-field-row">
                    <span>Featured in <strong>{c.name}</strong></span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => openInspector({ kind: 'collection', collectionId: c.id })}
                    >
                      View
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
        ) : tabState.loading ? (
          <div className="empty-state" role="status">
            Loading posts…
          </div>
        ) : tabState.error ? (
          <ViewErrorState
            message={tabState.error}
            onRetry={tabState.retry}
          />
        ) : statuses.length === 0 && (tab !== 'posts' || pinnedStatuses.length === 0) ? (
          <div className="empty-state">No posts in this tab.</div>
        ) : (
          <>
            {tab === 'posts' &&
              pinnedStatuses.map((st) => (
                <div key={`pinned-${st.id}`}>
                  <div className="pinned-status-cue">
                    <Pin size={12} aria-hidden="true" />
                    Pinned post
                  </div>
                  <StatusCard
                    status={st}
                    onStatusDelete={(id) => {
                      setPinnedStatuses((prev) => prev.filter((p) => p.id !== id));
                      setStatuses((prev) => prev.filter((p) => p.id !== id));
                    }}
                  />
                </div>
              ))}
            {statuses
              .filter((st) => tab !== 'posts' || !pinnedStatuses.some((p) => p.id === st.id))
              .map((st) => (
                <StatusCard
                  key={st.id}
                  status={st}
                  onStatusDelete={(id) => setStatuses((prev) => prev.filter((p) => p.id !== id))}
                />
              ))}
            {loadMoreError && (
              <ViewErrorState
                variant="banner"
                message={loadMoreError}
                onRetry={() => void loadOlder()}
              />
            )}
            {hasMore && (
              <div style={{ padding: 20, textAlign: 'center' }}>
                <button type="button" className="btn" disabled={loadingMore} onClick={() => void loadOlder()}>
                  {loadingMore ? 'Loading older posts…' : 'Load older posts'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
