import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  FolderHeart,
  Pin,
  Search,
} from 'lucide-react';
import type { Account, Collection, FeaturedTag, Relationship, Status } from '../api/types';
import { useAppActions, useAppInspector, useAppSession } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import { usePaginatedFeed } from '../state/usePaginatedFeed';
import { useProfileRelationship } from '../state/useProfileRelationship';
import { routeToTitle } from '../utils/routing';
import { AccountName } from './RichText';
import { OfflineBanner } from './OfflineBanner';
import { ProfileTrustHeader } from './ProfileTrustHeader';
import { StatusCard } from './StatusCard';
import { CardSkeleton, ProfileHeaderSkeleton, StatusSkeleton } from './Skeleton';
import { TabBar } from './TabBar';
import { ViewErrorState } from './ViewErrorState';
import '../styles/features/notifications-profile.css';

interface ProfileViewProps {
  accountId: string;
}

type ProfileTab = 'posts' | 'replies' | 'media' | 'collections';

export const ProfileView: React.FC<ProfileViewProps> = ({ accountId }) => {
  const { client, capabilities, currentAccount } = useAppSession();
  const { inspector } = useAppInspector();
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
  const [endorsements, setEndorsements] = useState<Account[]>([]);
  const [collectionsRequestAccountId, setCollectionsRequestAccountId] = useState<string | null>(null);
  const [collectionsLoaded, setCollectionsLoaded] = useState(false);
  const [familiarFollowers, setFamiliarFollowers] = useState<Account[]>([]);
  const [featuredTags, setFeaturedTags] = useState<FeaturedTag[]>([]);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const prevAccountIdRef = useRef(accountId);

  useEffect(() => {
    void ensureFullTextSearchCapability?.();
  }, [ensureFullTextSearchCapability]);

  useEffect(() => {
    if (prevAccountIdRef.current !== accountId) {
      prevAccountIdRef.current = accountId;
      setCollectionsRequestAccountId(null);
      setCollectionsLoaded(false);
      setEndorsements([]);
      setSelectedTag(null);
    }
  }, [accountId]);

  useEffect(() => {
    if (!client) {
      setFamiliarFollowers([]);
      setFeaturedTags([]);
      return;
    }
    let cancelled = false;
    setFamiliarFollowers([]);
    setFeaturedTags([]);

    const fetchFamiliar =
      client.isAuthenticated &&
      currentAccount?.id !== accountId &&
      typeof client.getFamiliarFollowers === 'function'
        ? client
            .getFamiliarFollowers([accountId])
            .then(
              (res) =>
                res.find((entry) => entry.id === accountId)?.accounts ??
                res[0]?.accounts ??
                [],
            )
            .catch(() => [])
        : Promise.resolve<Account[]>([]);

    const fetchFeaturedTags =
      typeof client.getFeaturedTags === 'function'
        ? client.getFeaturedTags(accountId).catch(() => [])
        : Promise.resolve<FeaturedTag[]>([]);

    void Promise.all([fetchFamiliar, fetchFeaturedTags]).then(([familiar, tags]) => {
      if (cancelled) return;
      setFamiliarFollowers(familiar);
      setFeaturedTags(tags);
    });

    return () => {
      cancelled = true;
    };
  }, [client, accountId, currentAccount?.id]);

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

  const handleSelectTag = useCallback(
    (tagName: string | null) => {
      setSelectedTag(tagName);
      if (tagName !== null && tab === 'collections') {
        setTab('posts');
      }
    },
    [tab],
  );

  const tabFeed = usePaginatedFeed<Status, string | undefined>({
    scopeKey: `${accountId}:${tab}:${selectedTag ?? ''}`,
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
        ...(selectedTag ? { tagged: selectedTag } : {}),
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
        setEndorsements([]);
        setCollectionsLoaded(false);
        setCollectionsRequestAccountId(null);
        setPinnedStatuses([]);
        setSelectedTag(null);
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
      const endorsementsPromise =
        typeof client.getEndorsements === 'function'
          ? client.getEndorsements(accountId).catch(() => [])
          : Promise.resolve<Account[]>([]);

      if (!capabilities.collections) {
        const endorsed = await endorsementsPromise;
        return { cols: [] as Collection[], featuredIn: [] as Collection[], endorsed };
      }

      const [cols, featuredIn, endorsed] = await Promise.all([
        client.getCollections(accountId),
        client.getInCollections(accountId),
        endorsementsPromise,
      ]);
      return { cols, featuredIn, endorsed };
    },
    [client, accountId, capabilities.collections],
    {
      enabled: Boolean(client && collectionsRequested),
      fallbackError: 'Unable to load featured collections',
      onStart: () => {
        setCollections([]);
        setInCollections([]);
        setEndorsements([]);
        setCollectionsLoaded(false);
      },
      onSuccess: ({ cols, featuredIn, endorsed }) => {
        setCollections(cols);
        setInCollections(featuredIn);
        setEndorsements(endorsed);
        setCollectionsLoaded(true);
      },
    },
  );

  const loadOlder = () => tabFeed.loadMore();

  if (profileState.loading) {
    return (
      <div>
        <OfflineBanner />
        <ProfileHeaderSkeleton label="Loading profile" />
        <StatusSkeleton count={3} label="Loading profile posts" />
      </div>
    );
  }

  if (profileState.error) {
    return (
      <div>
        <OfflineBanner />
        <ViewErrorState
          message={profileState.error}
          onRetry={profileState.retry}
        />
      </div>
    );
  }

  if (!account) {
    return (
      <div>
        <OfflineBanner />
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

      <OfflineBanner />

      <ProfileTrustHeader
        account={account}
        rel={rel}
        isMe={isMe}
        isAuthenticated={Boolean(client?.isAuthenticated)}
        relationshipBusy={relationshipBusy}
        familiarFollowers={familiarFollowers}
        onToggleFollow={handleToggleFollow}
        onToggleMute={handleToggleMute}
        onToggleBlock={handleToggleBlock}
        onRelChange={setRel}
        onEditProfile={() => setEditProfileOpen(true)}
        onOpenAccount={(target) => navigate({ view: 'profile', accountId: target.id })}
        onOpenSocialGraph={(graphTab) =>
          openInspector({ kind: 'socialGraph', accountId: account.id, tab: graphTab })
        }
        activeSocialGraphTab={
          inspector?.kind === 'socialGraph' && inspector.accountId === account.id
            ? (inspector.tab ?? 'followers')
            : null
        }
        topActions={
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
        }
      >
        {featuredTags.length > 0 && (
          <div
            className="profile-featured-tags"
            role="group"
            aria-label="Featured hashtags"
          >
            <button
              type="button"
              className={`profile-tag-pill ${selectedTag === null ? 'is-active' : ''}`.trim()}
              aria-pressed={selectedTag === null}
              onClick={() => handleSelectTag(null)}
            >
              All posts
            </button>
            {featuredTags.map((ft) => {
              const active = selectedTag?.toLowerCase() === ft.name.toLowerCase();
              const count = Number(ft.statuses_count);
              return (
                <button
                  key={ft.id || ft.name}
                  type="button"
                  className={`profile-tag-pill ${active ? 'is-active' : ''}`.trim()}
                  aria-pressed={active}
                  onClick={() => handleSelectTag(active ? null : ft.name)}
                >
                  <span>#{ft.name}</span>
                  {Number.isFinite(count) && count > 0 && (
                    <span className="profile-tag-count">{count}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </ProfileTrustHeader>

      <TabBar<ProfileTab>
        items={[
          { id: 'posts', label: 'Posts' },
          { id: 'replies', label: 'Posts & Replies' },
          { id: 'media', label: 'Media' },
          {
            id: 'collections',
            label: collectionsLoaded
              ? `Featured (${collections.length + inCollections.length + endorsements.length})`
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
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              {collections.length === 0 && inCollections.length === 0 && endorsements.length === 0 ? (
                <div className="empty-state">No featured accounts or collections yet.</div>
              ) : (
                <>
                  {endorsements.length > 0 && (
                    <section aria-label="Endorsed accounts" className="profile-featured-section">
                      <h3 className="profile-featured-heading">
                        <Award size={14} aria-hidden="true" />
                        Endorsed accounts
                      </h3>
                      <div className="profile-endorsed-list">
                        {endorsements.map((endorsedAcc) => (
                          <div key={endorsedAcc.id} className="profile-field-row">
                            <span className="profile-endorsed-account">
                              <img
                                src={endorsedAcc.avatar_static || endorsedAcc.avatar}
                                alt=""
                                className="avatar avatar-sm"
                              />
                              <span className="profile-endorsed-meta">
                                <strong className="profile-endorsed-name">
                                  <AccountName
                                    name={endorsedAcc.display_name || endorsedAcc.username}
                                    emojis={endorsedAcc.emojis}
                                  />
                                </strong>
                                <span className="profile-endorsed-handle">@{endorsedAcc.acct}</span>
                              </span>
                            </span>
                            <button
                              type="button"
                              className="btn btn-sm"
                              aria-label={`View profile for @${endorsedAcc.acct}`}
                              onClick={() => navigate({ view: 'profile', accountId: endorsedAcc.id })}
                            >
                              View
                            </button>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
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
        ) : statuses.length === 0 && (tab !== 'posts' || selectedTag !== null || pinnedStatuses.length === 0) ? (
          <div className="empty-state">
            {selectedTag ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                <span>No posts tagged #{selectedTag} in this tab.</span>
                <button type="button" className="btn btn-sm" onClick={() => handleSelectTag(null)}>
                  Show all posts
                </button>
              </div>
            ) : (
              'No posts in this tab.'
            )}
          </div>
        ) : (
          <>
            {tab === 'posts' &&
              selectedTag === null &&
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
              .filter((st) => tab !== 'posts' || selectedTag !== null || !pinnedStatuses.some((p) => p.id === st.id))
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
