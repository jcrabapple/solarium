import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FolderHeart,
  History,
  Maximize2,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  Account,
  CollectionWithAccounts,
  Relationship,
  Status,
  StatusEdit,
} from '../api/types';
import { useAppActions, useAppCore, useAppOverlays, type ReactionsTab } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import { useProfileRelationship } from '../state/useProfileRelationship';
import { formatFullDate } from '../utils/html';
import { StatusCard } from './StatusCard';
import { AccountName, RichText } from './RichText';
import { CardSkeleton, ProfileHeaderSkeleton, StatusSkeleton } from './Skeleton';
import {
  ProfilePrimaryActions,
  ProfilePrivateNote,
  ProfileRelationshipToolbar,
} from './ProfileRelationshipExtras';
import { ListeningPill } from './ListeningPill';
import { ThreadContent } from './ThreadContent';
import { ViewErrorState } from './ViewErrorState';

interface ReactionTabState {
  items: Account[];
  nextMaxId: string | null;
  loaded: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
}

const EMPTY_REACTION_TAB: ReactionTabState = {
  items: [],
  nextMaxId: null,
  loaded: false,
  loading: false,
  loadingMore: false,
  error: null,
};

export const ContextualInspector: React.FC = () => {
  const { client, capabilities, currentAccount, prefs, timelineVersion } = useAppCore();
  const {
    backInspector,
    closeInspector,
    openInspector,
    refreshCollections,
    ensureFullTextSearchCapability,
    navigate,
    announce,
    confirm,
  } = useAppActions();
  const { inspector, inspectorHistory } = useAppOverlays();

  const [profileAcc, setProfileAcc] = useState<Account | null>(null);
  const [profileRel, setProfileRel] = useState<Relationship | null>(null);
  const [profilePosts, setProfilePosts] = useState<Status[]>([]);

  const [edits, setEdits] = useState<StatusEdit[]>([]);
  const [reactionsStatus, setReactionsStatus] = useState<Status | null>(null);
  const [reactionTabs, setReactionTabs] = useState<Record<ReactionsTab, ReactionTabState>>({
    reblogs: { ...EMPTY_REACTION_TAB },
    favourites: { ...EMPTY_REACTION_TAB },
  });
  const [reactionRels, setReactionRels] = useState<Record<string, Relationship>>({});
  const [reactionFollowBusy, setReactionFollowBusy] = useState<Record<string, boolean>>({});
  const [collectionDetail, setCollectionDetail] = useState<CollectionWithAccounts | null>(null);
  const [colSearch, setColSearch] = useState('');
  const [colSearchResults, setColSearchResults] = useState<Account[]>([]);
  const [colBusy, setColBusy] = useState(false);

  const inspectorBodyRef = useRef<HTMLDivElement | null>(null);

  const inspectorKind = inspector?.kind ?? null;

  useEffect(() => {
    if (inspectorKind === 'profile') {
      void ensureFullTextSearchCapability?.();
    }
  }, [inspectorKind, ensureFullTextSearchCapability]);
  const inspectorTargetId =
    inspector?.kind === 'thread' || inspector?.kind === 'history' || inspector?.kind === 'reactions'
      ? inspector.statusId
      : inspector?.kind === 'profile'
        ? inspector.accountId
        : inspector?.kind === 'collection'
          ? inspector.collectionId
          : null;
  const activeReactionsTab: ReactionsTab =
    inspector?.kind === 'reactions' ? (inspector.tab ?? 'reblogs') : 'reblogs';
  const activeReactionsTabRef = useRef<ReactionsTab>(activeReactionsTab);
  activeReactionsTabRef.current = activeReactionsTab;
  const inspectorTargetIdRef = useRef<string | null>(inspectorTargetId);
  inspectorTargetIdRef.current = inspectorTargetId;

  const fetchReactionRelationships = useCallback(
    async (accounts: Account[]): Promise<Record<string, Relationship>> => {
      if (!client?.isAuthenticated || accounts.length === 0) return {};
      const ids = accounts.map((a) => a.id).filter((id) => id !== currentAccount?.id);
      if (ids.length === 0) return {};
      try {
        const rels = await client.getRelationships(ids);
        const next: Record<string, Relationship> = {};
        for (const r of rels) next[r.id] = r;
        return next;
      } catch {
        return {};
      }
    },
    [client, currentAccount?.id],
  );

  const scrollInspectorToTop = useCallback(() => {
    const body = inspectorBodyRef.current;
    if (body) {
      body.scrollTop = 0;
    }
    const rail = body?.closest('.right-rail') as HTMLElement | null;
    if (rail) {
      rail.scrollTop = 0;
    }
  }, []);

  const {
    busy: profileRelationshipBusy,
    handleToggleFollow,
    handleToggleMute,
    handleToggleBlock,
  } = useProfileRelationship({
    account: profileAcc,
    rel: profileRel,
    setAccount: setProfileAcc,
    setRel: setProfileRel,
    resetKey: inspectorKind === 'profile' ? inspectorTargetId : null,
  });

  const inspectorState = useAsyncViewState(
    async (signal) => {
      if (!client || !inspectorKind || inspectorKind === 'thread' || !inspectorTargetId) return null;
      if (inspectorKind === 'profile') {
        const [acc, posts, rels] = await Promise.all([
          client.getAccount(inspectorTargetId),
          client.getAccountStatuses(inspectorTargetId, { exclude_replies: true }),
          client.getRelationships([inspectorTargetId]),
        ]);
        if (!signal.cancelled) {
          setProfileAcc(acc);
          setProfilePosts(posts.slice(0, 6));
          setProfileRel(rels[0] ?? null);
        }
      } else if (inspectorKind === 'history') {
        const list = await client.getStatusHistory(inspectorTargetId);
        if (!signal.cancelled) setEdits(list);
      } else if (inspectorKind === 'reactions') {
        const initialTab = activeReactionsTabRef.current;
        const [st, page] = await Promise.all([
          client.getStatus(inspectorTargetId),
          initialTab === 'reblogs'
            ? client.getStatusRebloggedBy(inspectorTargetId)
            : client.getStatusFavouritedBy(inspectorTargetId),
        ]);
        const relMap = await fetchReactionRelationships(page.items);
        if (!signal.cancelled) {
          setReactionsStatus(st);
          setReactionTabs({
            reblogs:
              initialTab === 'reblogs'
                ? {
                    items: page.items,
                    nextMaxId: page.nextMaxId,
                    loaded: true,
                    loading: false,
                    loadingMore: false,
                    error: null,
                  }
                : { ...EMPTY_REACTION_TAB },
            favourites:
              initialTab === 'favourites'
                ? {
                    items: page.items,
                    nextMaxId: page.nextMaxId,
                    loaded: true,
                    loading: false,
                    loadingMore: false,
                    error: null,
                  }
                : { ...EMPTY_REACTION_TAB },
          });
          setReactionRels(relMap);
        }
      } else if (inspectorKind === 'collection') {
        const detail = await client.getCollection(inspectorTargetId);
        if (!signal.cancelled) setCollectionDetail(detail);
      }
      return true;
    },
    [client, inspectorKind, inspectorTargetId, timelineVersion, fetchReactionRelationships],
    {
      enabled: Boolean(client && inspectorKind && inspectorKind !== 'thread' && inspectorTargetId),
      fallbackError: 'Unable to load inspector details',
      onStart: () => {
        setProfileAcc(null);
        setProfileRel(null);
        setProfilePosts([]);
        setEdits([]);
        setReactionsStatus(null);
        setReactionTabs({
          reblogs: { ...EMPTY_REACTION_TAB },
          favourites: { ...EMPTY_REACTION_TAB },
        });
        setReactionRels({});
        setReactionFollowBusy({});
        setCollectionDetail(null);
        scrollInspectorToTop();
      },
    },
  );

  const loading = inspectorState.loading;

  const loadReactionsTab = useCallback(
    async (statusId: string, tab: ReactionsTab) => {
      if (!client) return;
      setReactionTabs((prev) => ({
        ...prev,
        [tab]: { ...prev[tab], loading: true, error: null },
      }));
      try {
        const page =
          tab === 'reblogs'
            ? await client.getStatusRebloggedBy(statusId)
            : await client.getStatusFavouritedBy(statusId);
        const relMap = await fetchReactionRelationships(page.items);
        if (inspectorTargetIdRef.current !== statusId) return;
        setReactionTabs((prev) => ({
          ...prev,
          [tab]: {
            items: page.items,
            nextMaxId: page.nextMaxId,
            loaded: true,
            loading: false,
            loadingMore: false,
            error: null,
          },
        }));
        if (Object.keys(relMap).length > 0) {
          setReactionRels((prev) => ({ ...prev, ...relMap }));
        }
      } catch (err) {
        if (inspectorTargetIdRef.current !== statusId) return;
        setReactionTabs((prev) => ({
          ...prev,
          [tab]: {
            ...prev[tab],
            loading: false,
            error: err instanceof Error ? err.message : 'Unable to load reactions',
          },
        }));
      }
    },
    [client, fetchReactionRelationships],
  );

  useEffect(() => {
    if (inspectorKind !== 'reactions' || !inspectorTargetId || loading || inspectorState.error) return;
    const tabState = reactionTabs[activeReactionsTab];
    if (!tabState.loaded && !tabState.loading && !tabState.error) {
      void loadReactionsTab(inspectorTargetId, activeReactionsTab);
    }
  }, [
    inspectorKind,
    inspectorTargetId,
    activeReactionsTab,
    loading,
    inspectorState.error,
    reactionTabs,
    loadReactionsTab,
  ]);

  const handleLoadMoreReactions = useCallback(
    async (tab: ReactionsTab) => {
      if (!client || inspectorKind !== 'reactions' || !inspectorTargetId) return;
      const current = reactionTabs[tab];
      if (!current.nextMaxId || current.loadingMore) return;
      const statusId = inspectorTargetId;
      setReactionTabs((prev) => ({
        ...prev,
        [tab]: { ...prev[tab], loadingMore: true },
      }));
      try {
        const page =
          tab === 'reblogs'
            ? await client.getStatusRebloggedBy(statusId, { max_id: current.nextMaxId })
            : await client.getStatusFavouritedBy(statusId, { max_id: current.nextMaxId });
        const relMap = await fetchReactionRelationships(page.items);
        if (inspectorTargetIdRef.current !== statusId) return;
        setReactionTabs((prev) => {
          const existingIds = new Set(prev[tab].items.map((a) => a.id));
          const merged = [...prev[tab].items, ...page.items.filter((a) => !existingIds.has(a.id))];
          return {
            ...prev,
            [tab]: {
              ...prev[tab],
              items: merged,
              nextMaxId: page.nextMaxId,
              loadingMore: false,
            },
          };
        });
        if (Object.keys(relMap).length > 0) {
          setReactionRels((prev) => ({ ...prev, ...relMap }));
        }
      } catch (err) {
        if (inspectorTargetIdRef.current !== statusId) return;
        setReactionTabs((prev) => ({
          ...prev,
          [tab]: { ...prev[tab], loadingMore: false },
        }));
        announce(err instanceof Error ? err.message : 'Unable to load more accounts');
      }
    },
    [client, inspectorKind, inspectorTargetId, reactionTabs, fetchReactionRelationships, announce],
  );

  const handleToggleReactionFollow = useCallback(
    async (account: Account) => {
      if (!client?.isAuthenticated || reactionFollowBusy[account.id]) return;
      const currentRel = reactionRels[account.id];
      const nextFollow = !(currentRel?.following || currentRel?.requested);
      setReactionFollowBusy((prev) => ({ ...prev, [account.id]: true }));
      try {
        const updated = await client.followAccount(account.id, nextFollow);
        setReactionRels((prev) => ({ ...prev, [account.id]: updated }));
        announce(
          updated.following
            ? `Following @${account.acct}`
            : updated.requested
              ? `Requested to follow @${account.acct}`
              : `Unfollowed @${account.acct}`,
        );
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Could not update follow status');
      } finally {
        setReactionFollowBusy((prev) => ({ ...prev, [account.id]: false }));
      }
    },
    [client, reactionFollowBusy, reactionRels, announce],
  );

  if (!inspector) return null;

  const heading =
    inspector.kind === 'thread'
      ? 'Thread Inspector'
      : inspector.kind === 'profile'
        ? 'Profile Preview'
        : inspector.kind === 'history'
          ? 'Edit History'
          : inspector.kind === 'reactions'
            ? 'Reactions'
            : 'Collection';

  return (
    <section className="inspector-panel" aria-label={heading}>
      <header className="inspector-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {inspectorHistory.length > 1 && (
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Back in inspector" onClick={backInspector}>
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
          )}
          <strong style={{ fontSize: '0.92rem' }}>{heading}</strong>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {inspector.kind === 'thread' && (
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              title="Open full thread in center column"
              aria-label="Open full thread in center column"
              onClick={() => {
                navigate({ view: 'thread', statusId: inspector.statusId });
                closeInspector();
              }}
            >
              <Maximize2 size={15} aria-hidden="true" />
            </button>
          )}
          {inspector.kind === 'profile' && profileAcc && (
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              title="Open full profile in center column"
              aria-label="Open full profile in center column"
              onClick={() => {
                navigate({ view: 'profile', accountId: profileAcc.id });
                closeInspector();
              }}
            >
              <Maximize2 size={15} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close inspector (Escape)"
            onClick={closeInspector}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div ref={inspectorBodyRef} className="inspector-body">
        {inspector.kind === 'thread' ? (
          <ThreadContent
            statusId={inspector.statusId}
            variant="inspector"
            focusReply={Boolean(inspector.focusReply)}
            replyFocusNonce={inspector.replyFocusNonce ?? 0}
            focusNonce={inspector.focusNonce ?? 0}
            scrollContainerRef={inspectorBodyRef}
          />
        ) : loading ? (
          inspector.kind === 'profile' ? (
            <ProfileHeaderSkeleton compact label="Loading profile" />
          ) : inspector.kind === 'collection' ? (
            <CardSkeleton count={3} variant="card" lines={2} label="Loading collection" />
          ) : inspector.kind === 'reactions' ? (
            <CardSkeleton count={4} variant="card" lines={1} label="Loading reactions" />
          ) : (
            <StatusSkeleton count={3} compact label="Loading thread" />
          )
        ) : inspectorState.error ? (
          <ViewErrorState
            message={inspectorState.error}
            onRetry={inspectorState.retry}
          />
        ) : inspector.kind === 'profile' && profileAcc ? (
          <div>
            {profileAcc.header && (
              <img src={profileAcc.header_static || profileAcc.header} alt="" style={{ width: '100%', height: 110, objectFit: 'cover', display: 'block' }} />
            )}
            <div style={{ padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10, marginTop: profileAcc.header ? -32 : 0, marginBottom: 10 }}>
                <img
                  src={profileAcc.avatar_static || profileAcc.avatar}
                  alt=""
                  className="avatar"
                  style={{ width: 58, height: 58, border: '3px solid var(--bg-surface)' }}
                />
                <div className="profile-top-actions is-compact">
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!client?.isAuthenticated || capabilities?.fullTextSearch === false}
                    title={
                      !client?.isAuthenticated
                        ? 'Sign in to search posts by this account'
                        : capabilities?.fullTextSearch === false
                          ? 'Full-text post search is disabled on this server'
                          : `Search posts by @${profileAcc.acct}`
                    }
                    onClick={() => {
                      closeInspector();
                      navigate({
                        view: 'search',
                        tab: 'posts',
                        accountId: profileAcc.id,
                        accountLabel: `@${profileAcc.acct}`,
                      });
                    }}
                  >
                    <Search size={14} aria-hidden="true" />
                    Search posts
                  </button>
                  {profileRel && client?.isAuthenticated && currentAccount?.id !== profileAcc.id && (
                    <ProfilePrimaryActions
                      account={profileAcc}
                      rel={profileRel}
                      busy={profileRelationshipBusy}
                      onToggleFollow={handleToggleFollow}
                      compact
                    />
                  )}
                </div>
              </div>
              <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>
                <AccountName name={profileAcc.display_name || profileAcc.username} emojis={profileAcc.emojis} />
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: 10 }}>@{profileAcc.acct}</div>

              {profileRel && client?.isAuthenticated && currentAccount?.id !== profileAcc.id && (
                <ProfileRelationshipToolbar
                  account={profileAcc}
                  rel={profileRel}
                  onRelChange={setProfileRel}
                  onToggleMute={handleToggleMute}
                  onToggleBlock={handleToggleBlock}
                  busy={profileRelationshipBusy}
                  compact
                />
              )}
              <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                <RichText html={profileAcc.note} emojis={profileAcc.emojis} />
              </div>
              {prefs.fediscrobbleEnabled && prefs.fediscrobbleShowOnProfiles && (
                <ListeningPill
                  fields={profileAcc.fields}
                  note={profileAcc.note}
                  variant="profile"
                  showArtwork={prefs.fediscrobbleShowArtwork}
                  requireVerified={prefs.fediscrobbleRequireVerified}
                  followingOnly={prefs.fediscrobbleFollowingOnly}
                  isKnownFollowing={
                    currentAccount?.id === profileAcc.id
                      ? true
                      : profileRel
                        ? profileRel.following
                        : false
                  }
                />
              )}
              <div style={{ display: 'flex', gap: 14, marginTop: 12, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                <span><strong style={{ color: 'var(--text-primary)' }}>{profileAcc.following_count}</strong> following</span>
                <span><strong style={{ color: 'var(--text-primary)' }}>{profileAcc.followers_count}</strong> followers</span>
              </div>
              {profileAcc.fields.length > 0 && (
                <div className="profile-fields">
                  {profileAcc.fields.map((f, i) => (
                    <div key={i} className="profile-field-row" style={{ fontSize: '0.8rem' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{f.name}</span>
                      <span className={f.verified_at ? 'verified-badge' : ''}>
                        {f.verified_at && <CheckCircle2 size={13} aria-label="Verified link" />}
                        <RichText html={f.value} emojis={profileAcc.emojis} />
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {profileRel && currentAccount?.id !== profileAcc.id && (
                <ProfilePrivateNote
                  account={profileAcc}
                  rel={profileRel}
                  onRelChange={setProfileRel}
                />
              )}
            </div>
            <div style={{ borderTop: '1px solid var(--border-subtle)' }}>
              {profilePosts.map((p) => (
                <StatusCard key={p.id} status={p} compact />
              ))}
            </div>
          </div>
        ) : inspector.kind === 'history' ? (
          <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {edits.map((ed, idx) => (
              <div
                key={idx}
                style={{
                  padding: 12,
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-canvas)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: 6 }}>
                  <History size={13} aria-hidden="true" />
                  <span>{idx === 0 ? 'Original' : `Revision ${idx}`} • {formatFullDate(ed.created_at)}</span>
                </div>
                <RichText html={ed.content} emojis={ed.emojis} />
              </div>
            ))}
          </div>
        ) : inspector.kind === 'reactions' ? (() => {
          const currentTabState = reactionTabs[activeReactionsTab];
          const reblogsCount = reactionsStatus?.reblogs_count ?? null;
          const favouritesCount = reactionsStatus?.favourites_count ?? null;
          const activeExpectedCount = activeReactionsTab === 'reblogs' ? reblogsCount : favouritesCount;

          return (
            <div className="reactions-inspector">
              <div
                className="tabs-bar"
                role="tablist"
                aria-label="Post reactions"
                onKeyDown={(e) => {
                  const order: ReactionsTab[] = ['reblogs', 'favourites'];
                  const i = order.indexOf(activeReactionsTab);
                  let nextTab: ReactionsTab | null = null;
                  if (e.key === 'ArrowRight') {
                    nextTab = order[(i + 1) % order.length];
                  } else if (e.key === 'ArrowLeft') {
                    nextTab = order[(i - 1 + order.length) % order.length];
                  } else if (e.key === 'Home') {
                    nextTab = order[0];
                  } else if (e.key === 'End') {
                    nextTab = order[order.length - 1];
                  }
                  if (nextTab) {
                    e.preventDefault();
                    openInspector({ kind: 'reactions', statusId: inspector.statusId, tab: nextTab });
                    document.getElementById(`reactions-tab-${nextTab}`)?.focus();
                  }
                }}
              >
                <button
                  type="button"
                  role="tab"
                  id="reactions-tab-reblogs"
                  aria-selected={activeReactionsTab === 'reblogs'}
                  aria-controls="reactions-panel-reblogs"
                  tabIndex={activeReactionsTab === 'reblogs' ? 0 : -1}
                  className="tab-btn"
                  onClick={() =>
                    openInspector({ kind: 'reactions', statusId: inspector.statusId, tab: 'reblogs' })
                  }
                >
                  <span>Boosted by</span>
                  {reblogsCount !== null && <span className="reactions-tab-count">{reblogsCount}</span>}
                </button>
                <button
                  type="button"
                  role="tab"
                  id="reactions-tab-favourites"
                  aria-selected={activeReactionsTab === 'favourites'}
                  aria-controls="reactions-panel-favourites"
                  tabIndex={activeReactionsTab === 'favourites' ? 0 : -1}
                  className="tab-btn"
                  onClick={() =>
                    openInspector({ kind: 'reactions', statusId: inspector.statusId, tab: 'favourites' })
                  }
                >
                  <span>Favorited by</span>
                  {favouritesCount !== null && <span className="reactions-tab-count">{favouritesCount}</span>}
                </button>
              </div>

              <div
                role="tabpanel"
                id={activeReactionsTab === 'reblogs' ? 'reactions-panel-reblogs' : 'reactions-panel-favourites'}
                aria-labelledby={
                  activeReactionsTab === 'reblogs' ? 'reactions-tab-reblogs' : 'reactions-tab-favourites'
                }
                className="reactions-panel"
              >
                {currentTabState.loading ? (
                  <CardSkeleton
                    count={3}
                    variant="card"
                    lines={1}
                    label={activeReactionsTab === 'reblogs' ? 'Loading boosters' : 'Loading favoriters'}
                  />
                ) : currentTabState.error ? (
                  <ViewErrorState
                    message={currentTabState.error}
                    onRetry={() => void loadReactionsTab(inspector.statusId, activeReactionsTab)}
                  />
                ) : currentTabState.items.length === 0 ? (
                  <div className="reactions-empty">
                    {activeExpectedCount && activeExpectedCount > 0
                      ? activeReactionsTab === 'reblogs'
                        ? 'No local boosters found. Reactions from remote servers may not be visible here.'
                        : 'No local favoriters found. Reactions from remote servers may not be visible here.'
                      : activeReactionsTab === 'reblogs'
                        ? 'No boosts yet.'
                        : 'No favorites yet.'}
                  </div>
                ) : (
                  <>
                    <div className="reactions-list">
                      {currentTabState.items.map((acc) => {
                        const rel = reactionRels[acc.id];
                        const isSelf = currentAccount?.id === acc.id;
                        const showFollow = Boolean(client?.isAuthenticated && !isSelf);
                        const isFollowing = Boolean(rel?.following);
                        const isRequested = Boolean(rel?.requested);
                        const isBusy = Boolean(reactionFollowBusy[acc.id]);

                        return (
                          <div key={acc.id} className="reaction-account-row">
                            <button
                              type="button"
                              className="reaction-account-trigger"
                              onClick={() => openInspector({ kind: 'profile', accountId: acc.id })}
                            >
                              <img
                                src={acc.avatar_static || acc.avatar || undefined}
                                alt=""
                                className="avatar avatar-sm"
                              />
                              <div className="reaction-account-meta">
                                <div className="reaction-account-name">
                                  <AccountName
                                    name={acc.display_name || acc.username}
                                    emojis={acc.emojis}
                                  />
                                </div>
                                <div className="reaction-account-acct">@{acc.acct}</div>
                              </div>
                            </button>
                            {showFollow && (
                              <button
                                type="button"
                                className={`btn btn-sm ${isFollowing || isRequested ? '' : 'btn-primary'}`}
                                disabled={isBusy}
                                aria-pressed={isFollowing || isRequested}
                                aria-label={
                                  isFollowing
                                    ? `Unfollow @${acc.acct}`
                                    : isRequested
                                      ? `Cancel follow request for @${acc.acct}`
                                      : `Follow @${acc.acct}`
                                }
                                onClick={() => void handleToggleReactionFollow(acc)}
                              >
                                {isFollowing ? (
                                  <UserCheck size={13} aria-hidden="true" />
                                ) : (
                                  <UserPlus size={13} aria-hidden="true" />
                                )}
                                <span>
                                  {isFollowing ? 'Following' : isRequested ? 'Requested' : 'Follow'}
                                </span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {currentTabState.nextMaxId && (
                      <div className="reactions-load-more">
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={currentTabState.loadingMore}
                          onClick={() => void handleLoadMoreReactions(activeReactionsTab)}
                        >
                          {currentTabState.loadingMore ? 'Loading…' : 'Load more'}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })() : inspector.kind === 'collection' && collectionDetail ? (() => {
          const col = collectionDetail.collection;
          const ownerId = col.account_id ?? col.account?.id;
          const isOwner = Boolean(client?.isAuthenticated && currentAccount?.id && ownerId === currentAccount.id);
          const accMap = new Map(collectionDetail.accounts.map((a) => [a.id, a]));
          const items = col.items ?? [];
          const entries = items.length > 0
            ? items
                .map((item) => ({
                  item,
                  account: item.account_id ? accMap.get(item.account_id) ?? null : null,
                }))
                .filter((entry): entry is { item: NonNullable<typeof entry.item>; account: Account } => Boolean(entry.account))
            : collectionDetail.accounts
                .filter((a) => a.id !== ownerId)
                .map((account) => ({ item: null, account }));
          const myItem = currentAccount?.id
            ? items.find((i) => i.account_id === currentAccount.id)
            : undefined;

          const reloadCollection = async () => {
            const refreshed = await client!.getCollection(col.id);
            setCollectionDetail(refreshed);
            await refreshCollections();
          };

          return (
            <div style={{ padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <FolderHeart size={18} color="var(--accent)" aria-hidden="true" />
                <h3 style={{ margin: 0, fontSize: '1.05rem' }}>{col.name}</h3>
              </div>
              {col.description && (
                <p style={{ margin: '0 0 12px', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                  {col.description}
                </p>
              )}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 12 }}>
                <span>{entries.length} curated accounts</span>
                {myItem && !isOwner && client?.isAuthenticated && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={colBusy}
                    onClick={async () => {
                      const confirmed = await confirm({
                        title: `Leave collection “${col.name}”?`,
                        description: 'Your account will be removed from this curated collection.',
                        confirmLabel: 'Leave collection',
                        tone: 'danger',
                      });
                      if (!confirmed) return;
                      setColBusy(true);
                      try {
                        await client.revokeCollectionItem(col.id, myItem.id);
                        await reloadCollection();
                        announce(`Left collection “${col.name}”`);
                      } catch (err) {
                        announce(err instanceof Error ? err.message : 'Failed to leave collection');
                      } finally {
                        setColBusy(false);
                      }
                    }}
                  >
                    Leave collection
                  </button>
                )}
              </div>

              {isOwner && (
                <div style={{ marginBottom: 12 }}>
                  <div className="search-box">
                    <Search size={14} aria-hidden="true" />
                    <input
                      type="search"
                      className="input"
                      placeholder="Invite account to collection…"
                      aria-label="Invite account to collection"
                      value={colSearch}
                      onChange={async (e) => {
                        const q = e.target.value;
                        setColSearch(q);
                        if (!client || !q.trim()) {
                          setColSearchResults([]);
                          return;
                        }
                        const found = await client.searchAccounts(q, { limit: 5 });
                        setColSearchResults(found);
                      }}
                    />
                  </div>
                  {colSearchResults.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
                      {colSearchResults
                        .filter((r) => !entries.some((en) => en.account.id === r.id))
                        .map((acc) => (
                          <div key={acc.id} className="profile-field-row" style={{ padding: '6px 8px' }}>
                            <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>@{acc.acct}</span>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={colBusy}
                              onClick={async () => {
                                if (!client) return;
                                setColBusy(true);
                                try {
                                  await client.addCollectionItem(col.id, acc.id);
                                  setColSearch('');
                                  setColSearchResults([]);
                                  await reloadCollection();
                                  announce(`Invited @${acc.username} to “${col.name}”`);
                                } catch (err) {
                                  announce(err instanceof Error ? err.message : 'Could not add member');
                                } finally {
                                  setColBusy(false);
                                }
                              }}
                            >
                              <UserPlus size={12} aria-hidden="true" />
                              Invite
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {entries.map(({ item, account: acc }) => (
                  <div
                    key={item?.id ?? acc.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: 10,
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-canvas)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => openInspector({ kind: 'profile', accountId: acc.id })}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        flex: 1,
                        minWidth: 0,
                        padding: 0,
                        textAlign: 'left',
                      }}
                    >
                      <img src={acc.avatar_static || acc.avatar} alt="" className="avatar avatar-sm" />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <AccountName name={acc.display_name || acc.username} emojis={acc.emojis} />
                          {item?.state === 'pending' && <span className="cap-chip">Pending</span>}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>@{acc.acct}</div>
                      </div>
                    </button>
                    {isOwner && item && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        disabled={colBusy}
                        aria-label={`Remove @${acc.username} from ${col.name}`}
                        title={`Remove @${acc.username}`}
                        onClick={async () => {
                          if (!client) return;
                          setColBusy(true);
                          try {
                            await client.removeCollectionItem(col.id, item.id);
                            await reloadCollection();
                            announce(`Removed @${acc.username} from “${col.name}”`);
                          } catch (err) {
                            announce(err instanceof Error ? err.message : 'Could not remove member');
                          } finally {
                            setColBusy(false);
                          }
                        }}
                      >
                        <UserMinus size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })() : null}
      </div>
    </section>
  );
};
