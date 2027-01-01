import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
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
import {
  useAppActions,
  useAppInspector,
  useAppNavigation,
  useAppSession,
  type ReactionsTab,
  type SocialGraphTab,
} from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import { useProfileRelationship } from '../state/useProfileRelationship';
import { formatFullDate } from '../utils/html';
import { StatusCard } from './StatusCard';
import { AccountName, RichText } from './RichText';
import { Avatar } from './Avatar';
import { CardSkeleton, ProfileHeaderSkeleton, StatusSkeleton } from './Skeleton';
import { ProfileTrustHeader } from './ProfileTrustHeader';
import { TabBar } from './TabBar';
import { ThreadContent } from './ThreadContent';
import { ViewErrorState } from './ViewErrorState';
import '../styles/features/thread.css';
import '../styles/features/notifications-profile.css';

type AccountReactionTab = 'reblogs' | 'favourites';

interface ReactionTabState {
  items: Account[];
  nextMaxId: string | null;
  loaded: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
}

interface QuotesTabState {
  items: Status[];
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

const EMPTY_QUOTES_TAB: QuotesTabState = {
  items: [],
  nextMaxId: null,
  loaded: false,
  loading: false,
  loadingMore: false,
  error: null,
};

export const ContextualInspector: React.FC = () => {
  const { client, capabilities, currentAccount } = useAppSession();
  const { timelineVersion } = useAppNavigation();
  const {
    backInspector,
    closeInspector,
    openInspector,
    refreshCollections,
    ensureFullTextSearchCapability,
    subscribeStatusMutation,
    navigate,
    announce,
    confirm,
  } = useAppActions();
  const { inspector, inspectorHistory } = useAppInspector();

  const [profileAcc, setProfileAcc] = useState<Account | null>(null);
  const [profileRel, setProfileRel] = useState<Relationship | null>(null);
  const [profilePosts, setProfilePosts] = useState<Status[]>([]);
  const [profileFamiliarFollowers, setProfileFamiliarFollowers] = useState<Account[]>([]);

  const [edits, setEdits] = useState<StatusEdit[]>([]);
  const [reactionsStatus, setReactionsStatus] = useState<Status | null>(null);
  const [reactionTabs, setReactionTabs] = useState<Record<AccountReactionTab, ReactionTabState>>({
    reblogs: { ...EMPTY_REACTION_TAB },
    favourites: { ...EMPTY_REACTION_TAB },
  });
  const [quotesTab, setQuotesTab] = useState<QuotesTabState>({ ...EMPTY_QUOTES_TAB });
  const [reactionRels, setReactionRels] = useState<Record<string, Relationship>>({});
  const [reactionFollowBusy, setReactionFollowBusy] = useState<Record<string, boolean>>({});
  const [socialGraphAcc, setSocialGraphAcc] = useState<Account | null>(null);
  const [socialGraphTabs, setSocialGraphTabs] = useState<Record<SocialGraphTab, ReactionTabState>>({
    following: { ...EMPTY_REACTION_TAB },
    followers: { ...EMPTY_REACTION_TAB },
  });
  const [socialGraphRels, setSocialGraphRels] = useState<Record<string, Relationship>>({});
  const [socialGraphFollowBusy, setSocialGraphFollowBusy] = useState<Record<string, boolean>>({});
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
      : inspector?.kind === 'profile' || inspector?.kind === 'socialGraph'
        ? inspector.accountId
        : inspector?.kind === 'collection'
          ? inspector.collectionId
          : null;
  const supportsQuotes = Boolean(capabilities?.quoteAuthoring);
  const rawReactionsTab: ReactionsTab =
    inspector?.kind === 'reactions' ? (inspector.tab ?? 'reblogs') : 'reblogs';
  const activeReactionsTab: ReactionsTab =
    rawReactionsTab === 'quotes' && !supportsQuotes ? 'reblogs' : rawReactionsTab;
  const activeReactionsTabRef = useRef<ReactionsTab>(activeReactionsTab);
  activeReactionsTabRef.current = activeReactionsTab;
  const activeSocialGraphTab: SocialGraphTab =
    inspector?.kind === 'socialGraph' ? (inspector.tab ?? 'followers') : 'followers';
  const activeSocialGraphTabRef = useRef<SocialGraphTab>(activeSocialGraphTab);
  activeSocialGraphTabRef.current = activeSocialGraphTab;
  const inspectorKindRef = useRef(inspectorKind);
  inspectorKindRef.current = inspectorKind;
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
        if (initialTab === 'quotes') {
          if (client.isAuthenticated) {
            const [st, page] = await Promise.all([
              client.getStatus(inspectorTargetId),
              client.getStatusQuotes(inspectorTargetId),
            ]);
            if (!signal.cancelled) {
              setReactionsStatus(st);
              setReactionTabs({
                reblogs: { ...EMPTY_REACTION_TAB },
                favourites: { ...EMPTY_REACTION_TAB },
              });
              setQuotesTab({
                items: page.items,
                nextMaxId: page.nextMaxId,
                loaded: true,
                loading: false,
                loadingMore: false,
                error: null,
              });
              setReactionRels({});
            }
          } else {
            const st = await client.getStatus(inspectorTargetId);
            if (!signal.cancelled) {
              setReactionsStatus(st);
              setReactionTabs({
                reblogs: { ...EMPTY_REACTION_TAB },
                favourites: { ...EMPTY_REACTION_TAB },
              });
              setQuotesTab({ ...EMPTY_QUOTES_TAB });
              setReactionRels({});
            }
          }
        } else {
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
            setQuotesTab({ ...EMPTY_QUOTES_TAB });
            setReactionRels(relMap);
          }
        }
      } else if (inspectorKind === 'socialGraph') {
        const initialTab = activeSocialGraphTabRef.current;
        const accPromise = client.getAccount(inspectorTargetId);
        const tabPromise = client.isAuthenticated
          ? (initialTab === 'following'
              ? client.getFollowingPage(inspectorTargetId)
              : client.getFollowersPage(inspectorTargetId)
            )
              .then((page) => ({ ok: true as const, page }))
              .catch((err) => ({
                ok: false as const,
                error: err instanceof Error ? err.message : `Unable to load ${initialTab}`,
              }))
          : Promise.resolve(null);
        const [acc, tabRes] = await Promise.all([accPromise, tabPromise]);
        const relMap = tabRes && tabRes.ok ? await fetchReactionRelationships(tabRes.page.items) : {};
        if (!signal.cancelled) {
          setSocialGraphAcc(acc);
          const initialTabState: ReactionTabState =
            tabRes === null
              ? { ...EMPTY_REACTION_TAB, loaded: true }
              : tabRes.ok
                ? {
                    items: tabRes.page.items,
                    nextMaxId: tabRes.page.nextMaxId,
                    loaded: true,
                    loading: false,
                    loadingMore: false,
                    error: null,
                  }
                : {
                    ...EMPTY_REACTION_TAB,
                    error: tabRes.error,
                  };
          setSocialGraphTabs({
            following: initialTab === 'following' ? initialTabState : { ...EMPTY_REACTION_TAB },
            followers: initialTab === 'followers' ? initialTabState : { ...EMPTY_REACTION_TAB },
          });
          setSocialGraphRels(relMap);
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
        setProfileFamiliarFollowers([]);
        setEdits([]);
        setReactionsStatus(null);
        setReactionTabs({
          reblogs: { ...EMPTY_REACTION_TAB },
          favourites: { ...EMPTY_REACTION_TAB },
        });
        setQuotesTab({ ...EMPTY_QUOTES_TAB });
        setReactionRels({});
        setReactionFollowBusy({});
        setSocialGraphAcc(null);
        setSocialGraphTabs({
          following: { ...EMPTY_REACTION_TAB },
          followers: { ...EMPTY_REACTION_TAB },
        });
        setSocialGraphRels({});
        setSocialGraphFollowBusy({});
        setCollectionDetail(null);
        scrollInspectorToTop();
      },
    },
  );

  const loading = inspectorState.loading;

  useEffect(() => {
    if (
      inspectorKind !== 'profile' ||
      !inspectorTargetId ||
      !client?.isAuthenticated ||
      currentAccount?.id === inspectorTargetId ||
      typeof client.getFamiliarFollowers !== 'function'
    ) {
      setProfileFamiliarFollowers([]);
      return;
    }
    let cancelled = false;
    setProfileFamiliarFollowers([]);
    void client
      .getFamiliarFollowers([inspectorTargetId])
      .then((res) => {
        if (cancelled) return;
        const entry =
          res.find((item) => item.id === inspectorTargetId)?.accounts ??
          res[0]?.accounts ??
          [];
        setProfileFamiliarFollowers(entry);
      })
      .catch(() => {
        if (!cancelled) setProfileFamiliarFollowers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [client, inspectorKind, inspectorTargetId, currentAccount?.id]);

  useEffect(() => {
    if (!subscribeStatusMutation) return;
    return subscribeStatusMutation((ev) => {
      if (ev.type === 'updated') {
        const unwrapped = ev.status.reblog ?? ev.status;
        setProfilePosts((prev) =>
          prev.map((p) =>
            p.id === unwrapped.id
              ? unwrapped
              : p.reblog?.id === unwrapped.id
                ? { ...p, reblog: unwrapped }
                : p,
          ),
        );
        setReactionsStatus((prev) => (prev && prev.id === unwrapped.id ? unwrapped : prev));
        setQuotesTab((prev) => ({
          ...prev,
          items: prev.items.map((p) =>
            p.id === unwrapped.id
              ? unwrapped
              : p.reblog?.id === unwrapped.id
                ? { ...p, reblog: unwrapped }
                : p,
          ),
        }));
      } else if (ev.type === 'deleted') {
        setProfilePosts((prev) =>
          prev.filter((p) => p.id !== ev.statusId && p.reblog?.id !== ev.statusId),
        );
        setQuotesTab((prev) => ({
          ...prev,
          items: prev.items.filter((p) => p.id !== ev.statusId && p.reblog?.id !== ev.statusId),
        }));
      } else if (ev.type === 'accountHidden') {
        setProfilePosts((prev) =>
          prev.filter(
            (p) => p.account.id !== ev.accountId && p.reblog?.account.id !== ev.accountId,
          ),
        );
        setQuotesTab((prev) => ({
          ...prev,
          items: prev.items.filter(
            (p) => p.account.id !== ev.accountId && p.reblog?.account.id !== ev.accountId,
          ),
        }));
      }
    });
  }, [subscribeStatusMutation]);

  const loadReactionsTab = useCallback(
    async (statusId: string, tab: ReactionsTab) => {
      if (!client) return;
      if (tab === 'quotes') {
        if (!client.isAuthenticated) return;
        setQuotesTab((prev) => ({ ...prev, loading: true, error: null }));
        try {
          const page = await client.getStatusQuotes(statusId);
          if (inspectorTargetIdRef.current !== statusId) return;
          setQuotesTab({
            items: page.items,
            nextMaxId: page.nextMaxId,
            loaded: true,
            loading: false,
            loadingMore: false,
            error: null,
          });
        } catch (err) {
          if (inspectorTargetIdRef.current !== statusId) return;
          setQuotesTab((prev) => ({
            ...prev,
            loading: false,
            error: err instanceof Error ? err.message : 'Unable to load quotes',
          }));
        }
        return;
      }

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
    if (activeReactionsTab === 'quotes') {
      if (client?.isAuthenticated && !quotesTab.loaded && !quotesTab.loading && !quotesTab.error) {
        void loadReactionsTab(inspectorTargetId, 'quotes');
      }
      return;
    }
    const tabState = reactionTabs[activeReactionsTab];
    if (!tabState.loaded && !tabState.loading && !tabState.error) {
      void loadReactionsTab(inspectorTargetId, activeReactionsTab);
    }
  }, [
    client?.isAuthenticated,
    inspectorKind,
    inspectorTargetId,
    activeReactionsTab,
    loading,
    inspectorState.error,
    reactionTabs,
    quotesTab,
    loadReactionsTab,
  ]);

  const handleLoadMoreReactions = useCallback(
    async (tab: ReactionsTab) => {
      if (!client || inspectorKind !== 'reactions' || !inspectorTargetId) return;
      const statusId = inspectorTargetId;
      if (tab === 'quotes') {
        if (!client.isAuthenticated || !quotesTab.nextMaxId || quotesTab.loadingMore) return;
        setQuotesTab((prev) => ({ ...prev, loadingMore: true }));
        try {
          const page = await client.getStatusQuotes(statusId, { max_id: quotesTab.nextMaxId });
          if (inspectorTargetIdRef.current !== statusId) return;
          setQuotesTab((prev) => {
            const existingIds = new Set(prev.items.map((st) => st.id));
            const merged = [...prev.items, ...page.items.filter((st) => !existingIds.has(st.id))];
            return {
              ...prev,
              items: merged,
              nextMaxId: page.nextMaxId,
              loadingMore: false,
            };
          });
        } catch (err) {
          if (inspectorTargetIdRef.current !== statusId) return;
          setQuotesTab((prev) => ({ ...prev, loadingMore: false }));
          announce(err instanceof Error ? err.message : 'Unable to load more quotes');
        }
        return;
      }

      const current = reactionTabs[tab];
      if (!current.nextMaxId || current.loadingMore) return;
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
    [client, inspectorKind, inspectorTargetId, reactionTabs, quotesTab, fetchReactionRelationships, announce],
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

  const loadSocialGraphTab = useCallback(
    async (accountId: string, tab: SocialGraphTab) => {
      if (!client || !client.isAuthenticated) return;
      setSocialGraphTabs((prev) => ({
        ...prev,
        [tab]: { ...prev[tab], loading: true, error: null },
      }));
      try {
        const page =
          tab === 'following'
            ? await client.getFollowingPage(accountId)
            : await client.getFollowersPage(accountId);
        const relMap = await fetchReactionRelationships(page.items);
        if (inspectorKindRef.current !== 'socialGraph' || inspectorTargetIdRef.current !== accountId) {
          return;
        }
        setSocialGraphTabs((prev) => ({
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
          setSocialGraphRels((prev) => ({ ...prev, ...relMap }));
        }
      } catch (err) {
        if (inspectorKindRef.current !== 'socialGraph' || inspectorTargetIdRef.current !== accountId) {
          return;
        }
        setSocialGraphTabs((prev) => ({
          ...prev,
          [tab]: {
            ...prev[tab],
            loading: false,
            error: err instanceof Error ? err.message : `Unable to load ${tab}`,
          },
        }));
      }
    },
    [client, fetchReactionRelationships],
  );

  useEffect(() => {
    if (
      inspectorKind !== 'socialGraph' ||
      !inspectorTargetId ||
      !client?.isAuthenticated ||
      loading ||
      inspectorState.error ||
      socialGraphAcc?.id !== inspectorTargetId
    ) {
      return;
    }
    const tabState = socialGraphTabs[activeSocialGraphTab];
    if (!tabState.loaded && !tabState.loading && !tabState.error) {
      void loadSocialGraphTab(inspectorTargetId, activeSocialGraphTab);
    }
  }, [
    client?.isAuthenticated,
    inspectorKind,
    inspectorTargetId,
    activeSocialGraphTab,
    loading,
    inspectorState.error,
    socialGraphAcc?.id,
    socialGraphTabs,
    loadSocialGraphTab,
  ]);

  const handleLoadMoreSocialGraph = useCallback(
    async (tab: SocialGraphTab) => {
      if (!client || !client.isAuthenticated || inspectorKind !== 'socialGraph' || !inspectorTargetId) {
        return;
      }
      const current = socialGraphTabs[tab];
      if (!current.nextMaxId || current.loadingMore) return;
      const accountId = inspectorTargetId;
      setSocialGraphTabs((prev) => ({
        ...prev,
        [tab]: { ...prev[tab], loadingMore: true },
      }));
      try {
        const page =
          tab === 'following'
            ? await client.getFollowingPage(accountId, { max_id: current.nextMaxId })
            : await client.getFollowersPage(accountId, { max_id: current.nextMaxId });
        const relMap = await fetchReactionRelationships(page.items);
        if (inspectorKindRef.current !== 'socialGraph' || inspectorTargetIdRef.current !== accountId) {
          return;
        }
        setSocialGraphTabs((prev) => {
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
          setSocialGraphRels((prev) => ({ ...prev, ...relMap }));
        }
      } catch (err) {
        if (inspectorKindRef.current !== 'socialGraph' || inspectorTargetIdRef.current !== accountId) {
          return;
        }
        setSocialGraphTabs((prev) => ({
          ...prev,
          [tab]: { ...prev[tab], loadingMore: false },
        }));
        announce(err instanceof Error ? err.message : 'Unable to load more accounts');
      }
    },
    [client, inspectorKind, inspectorTargetId, socialGraphTabs, fetchReactionRelationships, announce],
  );

  const handleToggleSocialGraphFollow = useCallback(
    async (account: Account) => {
      if (!client?.isAuthenticated || socialGraphFollowBusy[account.id]) return;
      const targetAccountId = inspectorTargetIdRef.current;
      const currentRel = socialGraphRels[account.id];
      const nextFollow = !(currentRel?.following || currentRel?.requested);
      setSocialGraphFollowBusy((prev) => ({ ...prev, [account.id]: true }));
      try {
        const updated = await client.followAccount(account.id, nextFollow);
        if (
          inspectorKindRef.current === 'socialGraph' &&
          inspectorTargetIdRef.current === targetAccountId
        ) {
          setSocialGraphRels((prev) => ({ ...prev, [account.id]: updated }));
        }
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
        if (
          inspectorKindRef.current === 'socialGraph' &&
          inspectorTargetIdRef.current === targetAccountId
        ) {
          setSocialGraphFollowBusy((prev) => ({ ...prev, [account.id]: false }));
        }
      }
    },
    [client, socialGraphFollowBusy, socialGraphRels, announce],
  );

  if (!inspector) return null;

  const renderAccountListRow = (
    acc: Account,
    rels: Record<string, Relationship>,
    busyMap: Record<string, boolean>,
    onToggleFollowAccount: (account: Account) => void | Promise<void>,
  ) => {
    const rel = rels[acc.id];
    const isSelf = currentAccount?.id === acc.id;
    const showFollow = Boolean(client?.isAuthenticated && !isSelf);
    const isFollowing = Boolean(rel?.following);
    const isRequested = Boolean(rel?.requested);
    const isBusy = Boolean(busyMap[acc.id]);

    return (
      <div key={acc.id} className="reaction-account-row">
        <button
          type="button"
          className="reaction-account-trigger"
          onClick={() => openInspector({ kind: 'profile', accountId: acc.id })}
        >
          <Avatar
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
            onClick={() => void onToggleFollowAccount(acc)}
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
  };

  const socialGraphTabLabel = activeSocialGraphTab === 'following' ? 'Following' : 'Followers';
  const socialGraphAccName = socialGraphAcc
    ? socialGraphAcc.display_name || socialGraphAcc.username
    : null;

  const heading =
    inspector.kind === 'thread'
      ? 'Thread Inspector'
      : inspector.kind === 'profile'
        ? 'Profile Preview'
        : inspector.kind === 'socialGraph'
          ? socialGraphAccName
            ? `${socialGraphTabLabel} · ${socialGraphAccName}`
            : socialGraphTabLabel
          : inspector.kind === 'history'
            ? 'Edit History'
            : inspector.kind === 'reactions'
              ? 'Reactions'
              : 'Collection';

  return (
    <section className="inspector-panel" aria-label={heading}>
      <header className="inspector-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          {inspectorHistory.length > 1 && (
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Back in inspector" onClick={backInspector}>
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
          )}
          <strong
            style={{
              fontSize: '0.92rem',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {inspector.kind === 'socialGraph' && socialGraphAcc ? (
              <>
                {socialGraphTabLabel} ·{' '}
                <AccountName
                  name={socialGraphAcc.display_name || socialGraphAcc.username}
                  emojis={socialGraphAcc.emojis}
                />
              </>
            ) : (
              heading
            )}
          </strong>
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
          ) : inspector.kind === 'socialGraph' ? (
            <CardSkeleton
              count={4}
              variant="card"
              lines={1}
              label={activeSocialGraphTab === 'following' ? 'Loading following' : 'Loading followers'}
            />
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
            <ProfileTrustHeader
              compact
              account={profileAcc}
              rel={profileRel}
              isMe={currentAccount?.id === profileAcc.id}
              isAuthenticated={Boolean(client?.isAuthenticated)}
              relationshipBusy={profileRelationshipBusy}
              familiarFollowers={profileFamiliarFollowers}
              onToggleFollow={handleToggleFollow}
              onToggleMute={handleToggleMute}
              onToggleBlock={handleToggleBlock}
              onRelChange={setProfileRel}
              onOpenAccount={(target) =>
                openInspector({ kind: 'profile', accountId: target.id })
              }
              onOpenSocialGraph={(graphTab) =>
                openInspector({ kind: 'socialGraph', accountId: profileAcc.id, tab: graphTab })
              }
              topActions={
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
              }
            />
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
          const reblogsCount = reactionsStatus?.reblogs_count ?? null;
          const favouritesCount = reactionsStatus?.favourites_count ?? null;
          const quotesCount = reactionsStatus?.quotes_count ?? null;
          const tabItems = [
            {
              id: 'reblogs' as const,
              label: (
                <>
                  <span>Boosted by</span>
                  {reblogsCount !== null && (
                    <span className="reactions-tab-count">{reblogsCount}</span>
                  )}
                </>
              ),
            },
            {
              id: 'favourites' as const,
              label: (
                <>
                  <span>Favorited by</span>
                  {favouritesCount !== null && (
                    <span className="reactions-tab-count">{favouritesCount}</span>
                  )}
                </>
              ),
            },
            ...(supportsQuotes
              ? [
                  {
                    id: 'quotes' as const,
                    label: (
                      <>
                        <span>Quotes</span>
                        {quotesCount !== null && (
                          <span className="reactions-tab-count">{quotesCount}</span>
                        )}
                      </>
                    ),
                  },
                ]
              : []),
          ];

          return (
            <div className="reactions-inspector">
              <TabBar<ReactionsTab>
                items={tabItems}
                activeId={activeReactionsTab}
                onSelect={(nextTab) =>
                  openInspector({ kind: 'reactions', statusId: inspector.statusId, tab: nextTab })
                }
                ariaLabel="Post reactions"
                idPrefix="reactions"
              />

              <div
                role="tabpanel"
                id={`reactions-panel-${activeReactionsTab}`}
                aria-labelledby={`reactions-tab-${activeReactionsTab}`}
                className="reactions-panel"
              >
                {activeReactionsTab === 'quotes' ? (
                  !client?.isAuthenticated ? (
                    <div className="reactions-empty">
                      Sign in to view posts quoting this post.
                    </div>
                  ) : quotesTab.loading ? (
                    <StatusSkeleton count={3} compact label="Loading quotes" />
                  ) : quotesTab.error ? (
                    <ViewErrorState
                      message={quotesTab.error}
                      onRetry={() => void loadReactionsTab(inspector.statusId, 'quotes')}
                    />
                  ) : quotesTab.items.length === 0 ? (
                    <div className="reactions-empty">
                      {quotesCount && quotesCount > 0
                        ? 'No local quotes found. Quotes from remote servers may not be visible here.'
                        : 'No quotes yet.'}
                    </div>
                  ) : (
                    <>
                      <div className="reactions-list reactions-quotes-list">
                        {quotesTab.items.map((st) => (
                          <StatusCard key={st.id} status={st} compact />
                        ))}
                      </div>
                      {quotesTab.nextMaxId && (
                        <div className="reactions-load-more">
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={quotesTab.loadingMore}
                            onClick={() => void handleLoadMoreReactions('quotes')}
                          >
                            {quotesTab.loadingMore ? 'Loading…' : 'Load more'}
                          </button>
                        </div>
                      )}
                    </>
                  )
                ) : (() => {
                  const currentTabState = reactionTabs[activeReactionsTab];
                  const activeExpectedCount =
                    activeReactionsTab === 'reblogs' ? reblogsCount : favouritesCount;

                  return currentTabState.loading ? (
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
                        {currentTabState.items.map((acc) =>
                          renderAccountListRow(
                            acc,
                            reactionRels,
                            reactionFollowBusy,
                            handleToggleReactionFollow,
                          ),
                        )}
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
                  );
                })()}
              </div>
            </div>
          );
        })() : inspector.kind === 'socialGraph' ? (() => {
          const currentTabState = socialGraphTabs[activeSocialGraphTab];
          const followingCount = socialGraphAcc?.following_count ?? null;
          const followersCount = socialGraphAcc?.followers_count ?? null;
          const activeExpectedCount =
            activeSocialGraphTab === 'following' ? followingCount : followersCount;

          return (
            <div className="reactions-inspector">
              <TabBar<SocialGraphTab>
                items={[
                  {
                    id: 'following',
                    label: (
                      <>
                        <span>Following</span>
                        {followingCount !== null && (
                          <span className="reactions-tab-count">{followingCount}</span>
                        )}
                      </>
                    ),
                  },
                  {
                    id: 'followers',
                    label: (
                      <>
                        <span>Followers</span>
                        {followersCount !== null && (
                          <span className="reactions-tab-count">{followersCount}</span>
                        )}
                      </>
                    ),
                  },
                ]}
                activeId={activeSocialGraphTab}
                onSelect={(nextTab) =>
                  openInspector({
                    kind: 'socialGraph',
                    accountId: inspector.accountId,
                    tab: nextTab,
                  })
                }
                ariaLabel="Profile social graph"
                idPrefix="social-graph"
              />

              <div
                role="tabpanel"
                id={
                  activeSocialGraphTab === 'following'
                    ? 'social-graph-panel-following'
                    : 'social-graph-panel-followers'
                }
                aria-labelledby={
                  activeSocialGraphTab === 'following'
                    ? 'social-graph-tab-following'
                    : 'social-graph-tab-followers'
                }
                className="reactions-panel"
              >
                {!client?.isAuthenticated ? (
                  <div className="reactions-empty">
                    {activeSocialGraphTab === 'following'
                      ? 'Sign in to view who this account follows.'
                      : 'Sign in to view who follows this account.'}
                  </div>
                ) : currentTabState.loading ? (
                  <CardSkeleton
                    count={3}
                    variant="card"
                    lines={1}
                    label={
                      activeSocialGraphTab === 'following'
                        ? 'Loading following'
                        : 'Loading followers'
                    }
                  />
                ) : currentTabState.error ? (
                  <ViewErrorState
                    message={currentTabState.error}
                    onRetry={() => void loadSocialGraphTab(inspector.accountId, activeSocialGraphTab)}
                  />
                ) : currentTabState.items.length === 0 ? (
                  <div className="reactions-empty">
                    {activeExpectedCount && activeExpectedCount > 0
                      ? activeSocialGraphTab === 'following'
                        ? 'No visible accounts found. Remote servers may hide or limit following lists.'
                        : 'No visible followers found. Remote servers may hide or limit follower lists.'
                      : activeSocialGraphTab === 'following'
                        ? 'Not following any accounts yet.'
                        : 'No followers yet.'}
                  </div>
                ) : (
                  <>
                    <div className="reactions-list">
                      {currentTabState.items.map((acc) =>
                        renderAccountListRow(
                          acc,
                          socialGraphRels,
                          socialGraphFollowBusy,
                          handleToggleSocialGraphFollow,
                        ),
                      )}
                    </div>
                    {currentTabState.nextMaxId && (
                      <div className="reactions-load-more">
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={currentTabState.loadingMore}
                          onClick={() => void handleLoadMoreSocialGraph(activeSocialGraphTab)}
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
                      <Avatar src={acc.avatar_static || acc.avatar} alt="" className="avatar avatar-sm" />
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
