import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FolderHeart,
  Pencil,
  Pin,
  Search,
} from 'lucide-react';
import type { Account, Collection, Relationship, Status } from '../api/types';
import { useAppActions, useAppCore } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import { usePaginatedFeed } from '../state/usePaginatedFeed';
import { useProfileRelationship } from '../state/useProfileRelationship';
import { routeToTitle } from '../utils/routing';
import { AccountName, RichText } from './RichText';
import {
  ProfilePrimaryActions,
  ProfilePrivateNote,
  ProfileRelationshipToolbar,
} from './ProfileRelationshipExtras';
import { StatusCard } from './StatusCard';
import { ListeningPill } from './ListeningPill';
import { CardSkeleton, ProfileHeaderSkeleton, StatusSkeleton } from './Skeleton';
import { TabBar } from './TabBar';
import { ViewErrorState } from './ViewErrorState';

interface ProfileViewProps {
  accountId: string;
}

type ProfileTab = 'posts' | 'replies' | 'media' | 'collections';

export const ProfileView: React.FC<ProfileViewProps> = ({ accountId }) => {
  const { client, capabilities, currentAccount, prefs } = useAppCore();
  const {
    openInspector,
    setEditProfileOpen,
    subscribeStatusMutation,
    announce,
    navigate,
    ensureFullTextSearchCapability,
  } = useAppActions();
  const [account, setAccount] = useState<Account | null>(null);
  const [rel, setRel] = useState<Relationship | null>(null);
  const [tab, setTab] = useState<ProfileTab>('posts');
  const [pinnedStatuses, setPinnedStatuses] = useState<Status[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [inCollections, setInCollections] = useState<Collection[]>([]);
  const [collectionsRequestAccountId, setCollectionsRequestAccountId] = useState<string | null>(null);
  const [collectionsLoaded, setCollectionsLoaded] = useState(false);
  const prevAccountIdRef = useRef(accountId);

  useEffect(() => {
    void ensureFullTextSearchCapability?.();
  }, [ensureFullTextSearchCapability]);

  useEffect(() => {
    if (prevAccountIdRef.current !== accountId) {
      prevAccountIdRef.current = accountId;
      setCollectionsRequestAccountId(null);
      setCollectionsLoaded(false);
    }
  }, [accountId]);

  const collectionsRequested = collectionsRequestAccountId === accountId;

  const selectTab = useCallback(
    (nextTab: ProfileTab) => {
      setTab(nextTab);
      if (nextTab === 'collections') {
        setCollectionsRequestAccountId(accountId);
      }
    },
    [accountId],
  );

  const tabFeed = usePaginatedFeed<Status, string | undefined>({
    scopeKey: `${accountId}:${tab}`,
    deps: [client],
    enabled: Boolean(client && tab !== 'collections'),
    getItemKey: (s) => s.id,
    fallbackError: 'Unable to load posts',
    loadMoreFallbackError: 'Unable to load older posts',
    onError: (message, mode) => {
      if (mode === 'nextPage') {
        announce(message);
      }
    },
    fetchPage: async ({ mode, cursor, signal }) => {
      if (!client) throw new Error('Not connected');
      const res = await client.getAccountStatuses(accountId, {
        exclude_replies: tab === 'posts',
        only_media: tab === 'media',
        ...(mode === 'nextPage' && cursor ? { max_id: cursor } : {}),
        signal,
      });
      return {
        items: res,
        hasMore: res.length >= 20,
        nextCursor: res.length > 0 ? res[res.length - 1].id : cursor,
      };
    },
  });

  const statuses = tabFeed.items;
  const loadingMore = tabFeed.loadingMore;
  const loadMoreError = tabFeed.loadMoreError;
  const hasMore = tabFeed.hasMore;

  const handlePinnedStatusDelete = useCallback(
    (id: string) => {
      setPinnedStatuses((prev) => prev.filter((p) => p.id !== id && p.reblog?.id !== id));
      tabFeed.setItems((prev) => prev.filter((p) => p.id !== id && p.reblog?.id !== id));
    },
    [tabFeed.setItems],
  );

  const handleStatusDelete = useCallback(
    (id: string) => {
      tabFeed.setItems((prev) => prev.filter((p) => p.id !== id && p.reblog?.id !== id));
    },
    [tabFeed.setItems],
  );

  const handleAccountHidden = useCallback(
    (hiddenAccountId: string) => {
      const keep = (p: Status) =>
        p.account.id !== hiddenAccountId && p.reblog?.account.id !== hiddenAccountId;
      setPinnedStatuses((prev) => prev.filter(keep));
      tabFeed.setItems((prev) => prev.filter(keep));
    },
    [tabFeed.setItems],
  );

  useEffect(() => {
    if (!subscribeStatusMutation) return;
    return subscribeStatusMutation((ev) => {
      if (ev.type === 'updated') {
        const unwrapped = ev.status.reblog ?? ev.status;
        const patch = (p: Status): Status =>
          p.id === unwrapped.id
            ? unwrapped
            : p.reblog?.id === unwrapped.id
              ? { ...p, reblog: unwrapped }
              : p;
        setPinnedStatuses((prev) => prev.map(patch));
        tabFeed.setItems((prev) => prev.map(patch));
      } else if (ev.type === 'deleted') {
        handlePinnedStatusDelete(ev.statusId);
      } else if (ev.type === 'accountHidden') {
        handleAccountHidden(ev.accountId);
      }
    });
  }, [subscribeStatusMutation, handlePinnedStatusDelete, handleAccountHidden, tabFeed.setItems]);

  useEffect(() => {
    if (!account || account.id !== accountId) return;
    const label = account.display_name?.trim() || (account.acct?.trim() ? `@${account.acct.trim()}` : '');
    if (!label) return;
    document.title = routeToTitle({ view: 'profile', accountId }, { profileName: label });
  }, [account, accountId]);
  useEffect(() => {
    if (!currentAccount || currentAccount.id !== accountId) return;
    setAccount((prev) => (prev && prev.id === currentAccount.id ? { ...prev, ...currentAccount } : prev));
  }, [currentAccount, accountId]);

  const {
    busy: relationshipBusy,
    handleToggleFollow,
    handleToggleMute,
    handleToggleBlock,
  } = useProfileRelationship({
    account,
    rel,
    setAccount,
    setRel,
    resetKey: accountId,
  });

  const profileState = useAsyncViewState(
    async () => {
      if (!client) throw new Error('Not connected');
      const [acc, rels, pinned] = await Promise.all([
        client.getAccount(accountId),
        client.getRelationships([accountId]),
        client.getAccountStatuses(accountId, { pinned: true }).catch(() => []),
      ]);
      return { acc, rel: rels[0] ?? null, pinned };
    },
    [client, accountId],
    {
      enabled: Boolean(client),
      fallbackError: 'Unable to load profile',
      onStart: () => {
        setAccount(null);
        setRel(null);
        setCollections([]);
        setInCollections([]);
        setCollectionsLoaded(false);
        setCollectionsRequestAccountId(null);
        setPinnedStatuses([]);
        setTab('posts');
      },
      onSuccess: ({ acc, rel: nextRel, pinned }) => {
        setAccount(acc);
        setRel(nextRel);
        setPinnedStatuses(pinned);
      },
    },
  );

  const collectionsState = useAsyncViewState(
    async () => {
      if (!client) throw new Error('Not connected');
      const [cols, featuredIn] = await Promise.all([
        client.getCollections(accountId),
        client.getInCollections(accountId),
      ]);
      return { cols, featuredIn };
    },
    [client, accountId, capabilities.collections],
    {
      enabled: Boolean(client && capabilities.collections && collectionsRequested),
      fallbackError: 'Unable to load featured collections',
      onStart: () => {
        setCollections([]);
        setInCollections([]);
        setCollectionsLoaded(false);
      },
      onSuccess: ({ cols, featuredIn }) => {
        setCollections(cols);
        setInCollections(featuredIn);
        setCollectionsLoaded(true);
      },
    },
  );

  const loadOlder = () => tabFeed.loadMore();

  if (profileState.loading) {
    return (
      <div>
        <ProfileHeaderSkeleton label="Loading profile" />
        <StatusSkeleton count={3} label="Loading profile posts" />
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
      <div>
        <ProfileHeaderSkeleton label="Loading profile" />
        <StatusSkeleton count={3} label="Loading profile posts" />
      </div>
    );
  }

  const isMe = currentAccount?.id === account.id;
  const fullTextSearchDisabled =
    !client?.isAuthenticated || capabilities.fullTextSearch === false;
  const searchPostsTooltip = !client?.isAuthenticated
    ? 'Sign in to search posts by this account'
    : capabilities.fullTextSearch === false
      ? 'Full-text post search is disabled on this server'
      : `Search posts by @${account.acct}`;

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

      {account.header && !/\/missing\.png(?:$|\?)/.test(account.header_static || account.header) && (
        <img src={account.header_static || account.header} alt="" className="profile-banner" />
      )}

      <div className="profile-meta-box">
        <div className="profile-top-row">
          <img src={account.avatar_static || account.avatar} alt="" className="avatar avatar-lg" />
          <div className="profile-top-actions">
            <button
              type="button"
              className="btn btn-sm"
              disabled={fullTextSearchDisabled}
              title={searchPostsTooltip}
              onClick={() =>
                navigate({
                  view: 'search',
                  tab: 'posts',
                  accountId: account.id,
                  accountLabel: `@${account.acct}`,
                })
              }
            >
              <Search size={14} aria-hidden="true" />
              Search posts
            </button>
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
              <ProfilePrimaryActions
                account={account}
                rel={rel}
                busy={relationshipBusy}
                onToggleFollow={handleToggleFollow}
              />
            )}
          </div>
        </div>

        <h2 style={{ margin: 0, fontSize: '1.25rem' }}>
          <AccountName name={account.display_name || account.username} emojis={account.emojis} />
        </h2>
        <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem', marginBottom: 10 }}>@{account.acct}</div>

        {!isMe && rel && client?.isAuthenticated && (
          <ProfileRelationshipToolbar
            account={account}
            rel={rel}
            onRelChange={setRel}
            onToggleMute={handleToggleMute}
            onToggleBlock={handleToggleBlock}
            busy={relationshipBusy}
          />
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

      <TabBar<ProfileTab>
        items={[
          { id: 'posts', label: 'Posts' },
          { id: 'replies', label: 'Posts & Replies' },
          { id: 'media', label: 'Media' },
          {
            id: 'collections',
            label: collectionsLoaded
              ? `Featured (${collections.length + inCollections.length})`
              : 'Featured',
          },
        ]}
        activeId={tab}
        onSelect={selectTab}
        ariaLabel="Profile sections"
        idPrefix="profile"
      />

      <div id={`profile-panel-${tab}`} role="tabpanel" aria-labelledby={`profile-tab-${tab}`}>
        {tab === 'collections' ? (
          collectionsState.loading ? (
            <CardSkeleton count={3} variant="row" lines={2} label="Loading featured collections" />
          ) : collectionsState.error ? (
            <ViewErrorState
              message={collectionsState.error}
              onRetry={collectionsState.retry}
            />
          ) : (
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
          )
        ) : tabFeed.loading ? (
          <StatusSkeleton count={3} label="Loading posts" />
        ) : tabFeed.initialError ? (
          <ViewErrorState
            message={tabFeed.initialError}
            onRetry={() => void tabFeed.retry()}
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
                    onStatusDelete={handlePinnedStatusDelete}
                    onAccountHidden={handleAccountHidden}
                  />
                </div>
              ))}
            {statuses
              .filter((st) => tab !== 'posts' || !pinnedStatuses.some((p) => p.id === st.id))
              .map((st) => (
                <StatusCard
                  key={st.id}
                  status={st}
                  onStatusDelete={handleStatusDelete}
                  onAccountHidden={handleAccountHidden}
                />
              ))}
            {loadMoreError && (
              <ViewErrorState
                variant="banner"
                message={loadMoreError}
                onRetry={() => void tabFeed.retry()}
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
