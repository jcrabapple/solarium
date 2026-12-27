import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  Copy,
  Expand,
  ExternalLink,
  FolderHeart,
  GitBranch,
  Globe,
  History,
  Maximize2,
  MessageCircle,
  RefreshCw,
  Repeat2,
  Search,
  Send,
  Star,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { isAbortError } from '../api/client';
import type {
  Account,
  CollectionWithAccounts,
  CredentialAccount,
  QuoteApprovalPolicy,
  Relationship,
  Status,
  StatusContext,
  StatusEdit,
  Visibility,
} from '../api/types';
import { useAppActions, useAppCore, useAppOverlays, type ReactionsTab } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import { useDraftAutosave } from '../state/useDraftAutosave';
import { useProfileRelationship } from '../state/useProfileRelationship';
import { inlineReplyDraftId, toDraftTargetMeta } from '../utils/drafts';
import {
  countMastodonCharacters,
  formatFullDate,
  formatRelativeTime,
  htmlToPlainText,
  safeExternalUrl,
  safeHostname,
} from '../utils/html';
import {
  buildDescendantTree,
  extractUnrolledThread,
  mergeRemoteContext,
  parseRemoteStatusRef,
  type ThreadNode,
} from '../utils/thread';
import { StatusCard } from './StatusCard';
import { AccountName, RichText } from './RichText';
import { CardSkeleton, ProfileHeaderSkeleton, StatusSkeleton } from './Skeleton';
import { MediaGrid } from './MediaGrid';
import { MentionTextarea } from './MentionTextarea';
import { PollCard } from './PollCard';
import { QuoteCard } from './QuoteCard';
import {
  ProfilePrimaryActions,
  ProfilePrivateNote,
  ProfileRelationshipToolbar,
} from './ProfileRelationshipExtras';
import { ListeningPill } from './ListeningPill';
import { ViewErrorState } from './ViewErrorState';

const REPLY_VISIBILITY_LABELS: Record<Visibility, string> = {
  public: 'Public',
  unlisted: 'Unlisted',
  private: 'Followers',
  direct: 'Direct',
};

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

function buildReplyMentionPrefix(target: Status, currentAccount: CredentialAccount | null): string {
  const seen = new Set<string>();
  const handles: string[] = [];
  const myAcct = currentAccount?.acct.toLowerCase();
  const addHandle = (acct: string) => {
    const lower = acct.toLowerCase();
    if (seen.has(lower)) return;
    seen.add(lower);
    handles.push(`@${acct}`);
  };
  addHandle(target.account.acct);
  for (const m of target.mentions) {
    if (m.acct.toLowerCase() !== myAcct) addHandle(m.acct);
  }
  return `${handles.join(' ')} `;
}

export const ContextualInspector: React.FC = () => {
  const { activeSession, client, capabilities, currentAccount, prefs, timelineVersion } = useAppCore();
  const {
    backInspector,
    closeInspector,
    openInspector,
    openComposer,
    refreshCollections,
    notifyReplyCreated,
    subscribeReplyCreated,
    navigate,
    announce,
    confirm,
  } = useAppActions();
  const { inspector, inspectorHistory } = useAppOverlays();

  const [threadRefreshing, setThreadRefreshing] = useState(false);
  const [threadStatus, setThreadStatus] = useState<Status | null>(null);
  const [threadCtx, setThreadCtx] = useState<StatusContext>({ ancestors: [], descendants: [] });
  const [threadViewMode, setThreadViewMode] = useState<'tree' | 'unroll'>('tree');
  const [remoteStatusOrigins, setRemoteStatusOrigins] = useState<Map<string, string>>(new Map());
  const [remoteFetchState, setRemoteFetchState] = useState<{
    status: 'idle' | 'loading' | 'done' | 'error';
    addedCount?: number;
    host?: string;
    message?: string;
    originalUrl?: string;
  }>({ status: 'idle' });
  const [unrollCwOpen, setUnrollCwOpen] = useState<Set<string>>(new Set());
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [flashedId, setFlashedId] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<Status | null>(null);
  const [replySending, setReplySending] = useState(false);
  const [inlineFocusTick, setInlineFocusTick] = useState(0);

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

  const nodeRefs = useRef<Map<string, HTMLElement>>(new Map());
  const ancestorsRef = useRef<HTMLDivElement | null>(null);
  const inspectorBodyRef = useRef<HTMLDivElement | null>(null);
  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const threadStatusRef = useRef<Status | null>(null);
  threadStatusRef.current = threadStatus;
  const threadCtxRef = useRef<StatusContext>(threadCtx);
  threadCtxRef.current = threadCtx;
  const lastHandledFocusNonceRef = useRef<number | null>(null);
  const lastFocusedThreadKeyRef = useRef<string | null>(null);
  const prefilledReplyTargetIdRef = useRef<string | null>(null);
  const remoteFetchAbortRef = useRef<AbortController | null>(null);

  const inspectorKind = inspector?.kind ?? null;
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
  const threadFocusReply = inspector?.kind === 'thread' ? Boolean(inspector.focusReply) : false;
  const threadFocusNonce = inspector?.kind === 'thread' ? (inspector.replyFocusNonce ?? 0) : 0;
  const threadOpenNonce = inspector?.kind === 'thread' ? (inspector.focusNonce ?? 0) : 0;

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

  const activeSessionId = activeSession?.id ?? null;
  const activeReplyTargetForDraft = replyTarget ?? threadStatus;
  const activeReplyDraftId = activeReplyTargetForDraft
    ? inlineReplyDraftId(activeReplyTargetForDraft.id)
    : null;
  const isReplyAuthed = Boolean(client?.isAuthenticated && activeSessionId);

  const {
    text: replyText,
    handleUserChange: handleReplyTextChange,
    setTextProgrammatically: setReplyTextProgrammatically,
    clearDraft: clearReplyDraft,
  } = useDraftAutosave({
    enabled: inspectorKind === 'thread' && isReplyAuthed && Boolean(activeReplyTargetForDraft),
    sessionId: activeSessionId,
    draftId: activeReplyDraftId,
    origin: 'contextual-inspector',
    shouldHydrate: (draft, currentText) => {
      if (!draft.text.trim() || !activeReplyTargetForDraft) return false;
      const prefixTrim = buildReplyMentionPrefix(activeReplyTargetForDraft, currentAccount).trim();
      const currentTrim = currentText.trim();
      return !currentTrim || currentTrim === prefixTrim;
    },
    isMeaningful: (value) => {
      if (!activeReplyTargetForDraft) return false;
      const prefixTrim = buildReplyMentionPrefix(activeReplyTargetForDraft, currentAccount).trim();
      const trimmed = value.trim();
      return trimmed.length > 0 && trimmed !== prefixTrim;
    },
    buildDraft: ({ text, sessionId, draftId, createdAt, updatedAt }) => {
      if (!activeReplyTargetForDraft) return null;
      const target = activeReplyTargetForDraft;
      const vis: Visibility = target.visibility ?? currentAccount?.source?.privacy ?? 'public';
      const qp: QuoteApprovalPolicy =
        vis === 'private' || vis === 'direct'
          ? 'nobody'
          : (currentAccount?.source?.quote_policy ?? 'public');
      return {
        id: draftId,
        sessionId,
        surface: 'inline-reply',
        text,
        spoilerText: target.spoiler_text || '',
        showCW: Boolean(target.spoiler_text),
        visibility: vis,
        quotePolicy: qp,
        language: currentAccount?.source?.language ?? '',
        sensitiveMedia: Boolean(target.spoiler_text),
        media: [],
        poll: null,
        scheduleOpen: false,
        scheduledAt: '',
        replyTo: toDraftTargetMeta(target),
        quoteStatus: null,
        directTo: null,
        createdAt,
        updatedAt,
      };
    },
    saveDeps: [activeReplyTargetForDraft, currentAccount],
    onHydrate: () => {
      if (activeReplyTargetForDraft) {
        prefilledReplyTargetIdRef.current = activeReplyTargetForDraft.id;
      }
    },
    onExternalSave: () => {
      if (activeReplyTargetForDraft) {
        prefilledReplyTargetIdRef.current = activeReplyTargetForDraft.id;
      }
    },
    onExternalReset: () => {
      prefilledReplyTargetIdRef.current = null;
    },
  });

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

  const scrollInspectorToBottom = useCallback(() => {
    const body = inspectorBodyRef.current;
    if (body) {
      body.scrollTop = body.scrollHeight;
    }
    const rail = body?.closest('.right-rail') as HTMLElement | null;
    if (rail) {
      rail.scrollTop = rail.scrollHeight;
    }
  }, []);

  const scrollElementInInspector = useCallback(
    (
      el: HTMLElement,
      opts: { block?: 'start' | 'center'; smooth?: boolean; topOffset?: number } = {},
    ): boolean => {
      const { block = 'start', smooth = false, topOffset = 24 } = opts;
      const body = inspectorBodyRef.current;
      const rail = body?.closest('.right-rail') as HTMLElement | null;
      const containers: HTMLElement[] = [];
      if (body) containers.push(body);
      if (rail && rail !== body) containers.push(rail);

      let scrolled = false;
      for (const container of containers) {
        if (container.scrollHeight <= container.clientHeight + 1) continue;
        const elRect = el.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const deltaTop = elRect.top - containerRect.top;
        const desiredOffset =
          block === 'center'
            ? Math.max(topOffset, (container.clientHeight - elRect.height) / 2)
            : topOffset;
        const nextTop = Math.max(0, container.scrollTop + deltaTop - desiredOffset);
        if (smooth && typeof container.scrollTo === 'function') {
          container.scrollTo({ top: nextTop, behavior: 'smooth' });
        } else {
          container.scrollTop = nextTop;
        }
        scrolled = true;
      }
      return scrolled;
    },
    [],
  );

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
      if (!client || !inspectorKind || !inspectorTargetId) return null;
      if (inspectorKind === 'thread') {
        const [st, ctx] = await Promise.all([
          client.getStatus(inspectorTargetId),
          client.getStatusContext(inspectorTargetId),
        ]);
        if (!signal.cancelled) {
          setThreadStatus(st);
          setThreadCtx(ctx);
          setReplyTarget(st);
        }
      } else if (inspectorKind === 'profile') {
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
      enabled: Boolean(client && inspectorKind && inspectorTargetId),
      fallbackError: 'Unable to load inspector details',
      onStart: () => {
        setThreadStatus(null);
        setThreadCtx({ ancestors: [], descendants: [] });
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
        setThreadRefreshing(false);
        setCollapsedIds(new Set());
        setFlashedId(null);
        setThreadViewMode('tree');
        setRemoteStatusOrigins(new Map());
        setRemoteFetchState({ status: 'idle' });
        setUnrollCwOpen(new Set());
        setReplyTarget(null);
        setReplyTextProgrammatically('');
        lastHandledFocusNonceRef.current = null;
        lastFocusedThreadKeyRef.current = null;
        prefilledReplyTargetIdRef.current = null;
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

  // When opened via Reply from a timeline, prefill mentions and scroll to the bottom reply box
  useEffect(() => {
    if (
      inspectorKind !== 'thread' ||
      !threadFocusReply ||
      loading ||
      !threadStatus ||
      threadStatus.id !== inspectorTargetId
    ) {
      return;
    }
    if (lastHandledFocusNonceRef.current === threadFocusNonce) return;
    lastHandledFocusNonceRef.current = threadFocusNonce;
    prefilledReplyTargetIdRef.current = threadStatus.id;
    setReplyTarget(threadStatus);
    setReplyTextProgrammatically((prev) =>
      prev.trim() ? prev : buildReplyMentionPrefix(threadStatus, currentAccount),
    );
    setInlineFocusTick((t) => t + 1);
  }, [
    inspectorKind,
    inspectorTargetId,
    threadFocusReply,
    threadFocusNonce,
    loading,
    threadStatus,
    currentAccount,
    setReplyTextProgrammatically,
  ]);

  // After React commits the inline reply target/text, scroll inspector to bottom and focus input without scrolling window
  useEffect(() => {
    if (inlineFocusTick === 0) return;
    const rafId = window.requestAnimationFrame(() => {
      scrollInspectorToBottom();
      const el = replyTextareaRef.current;
      if (el) {
        el.focus({ preventScroll: true });
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [inlineFocusTick, scrollInspectorToBottom]);

  // Keep the inline reply field scrolled cleanly above the mobile virtual keyboard
  useEffect(() => {
    if (inspectorKind !== 'thread') return;
    const vv = window.visualViewport;
    if (!vv) return;

    const onViewportChange = () => {
      if (document.activeElement !== replyTextareaRef.current) return;
      window.requestAnimationFrame(() => {
        scrollInspectorToBottom();
      });
    };

    vv.addEventListener('resize', onViewportChange);
    vv.addEventListener('scroll', onViewportChange);
    return () => {
      vv.removeEventListener('resize', onViewportChange);
      vv.removeEventListener('scroll', onViewportChange);
    };
  }, [inspectorKind, scrollInspectorToBottom]);

  // Append newly created replies (from inline box or Full editor) into the open thread and stay at bottom
  useEffect(() => {
    return subscribeReplyCreated(({ reply, inReplyToId }) => {
      const currentStatus = threadStatusRef.current;
      const currentCtx = threadCtxRef.current;
      if (!currentStatus) return;

      const belongsToThread =
        currentStatus.id === inReplyToId ||
        currentCtx.ancestors.some((a) => a.id === inReplyToId) ||
        currentCtx.descendants.some((d) => d.id === inReplyToId);
      if (!belongsToThread) return;

      if (currentStatus.id === inReplyToId) {
        setThreadStatus((prev) =>
          prev && prev.id === inReplyToId ? { ...prev, replies_count: prev.replies_count + 1 } : prev,
        );
      }
      setThreadCtx((prev) => {
        const nextAncestors = prev.ancestors.map((a) =>
          a.id === inReplyToId ? { ...a, replies_count: a.replies_count + 1 } : a,
        );
        const updatedDescendants = prev.descendants.map((d) =>
          d.id === inReplyToId ? { ...d, replies_count: d.replies_count + 1 } : d,
        );
        const alreadyPresent = updatedDescendants.some((d) => d.id === reply.id);
        return {
          ancestors: nextAncestors,
          descendants: alreadyPresent ? updatedDescendants : [...updatedDescendants, reply],
        };
      });

      window.requestAnimationFrame(() => {
        scrollInspectorToBottom();
      });
    });
  }, [subscribeReplyCreated, scrollInspectorToBottom]);

  const handleReplyToInThread = useCallback(
    (target: Status) => {
      prefilledReplyTargetIdRef.current = target.id;
      setReplyTarget((prevTarget) => {
        setReplyTextProgrammatically((prevText) => {
          if (!prevText.trim() || prevTarget?.id !== target.id) {
            return buildReplyMentionPrefix(target, currentAccount);
          }
          return prevText;
        });
        return target;
      });
      setInlineFocusTick((t) => t + 1);
    },
    [currentAccount, setReplyTextProgrammatically],
  );

  const registerNodeRef = useCallback((id: string, el: HTMLElement | null) => {
    if (el) nodeRefs.current.set(id, el);
    else nodeRefs.current.delete(id);
  }, []);

  // Scroll directly to the focused post when opening a thread with ancestors (e.g., from Notifications)
  useEffect(() => {
    if (
      inspectorKind !== 'thread' ||
      threadFocusReply ||
      loading ||
      !threadStatus ||
      threadStatus.id !== inspectorTargetId ||
      threadViewMode !== 'tree'
    ) {
      return;
    }
    const focusKey = `${threadStatus.id}:${threadOpenNonce}`;
    if (lastFocusedThreadKeyRef.current === focusKey) return;
    lastFocusedThreadKeyRef.current = focusKey;

    if (threadCtx.ancestors.length === 0) {
      scrollInspectorToTop();
      return;
    }

    const alignFocusedPost = () => {
      const focusedEl = nodeRefs.current.get(threadStatus.id);
      if (!focusedEl) return;
      scrollElementInInspector(focusedEl, { block: 'start', smooth: false, topOffset: 24 });
    };

    const rafId = window.requestAnimationFrame(alignFocusedPost);

    // Keep the focused post aligned if ancestor media finishes loading shortly after mount,
    // stopping immediately once the user starts scrolling or interacting.
    let userInteracted = false;
    let observer: ResizeObserver | null = null;
    const stopObserving = () => {
      userInteracted = true;
      observer?.disconnect();
    };

    const bodyEl = inspectorBodyRef.current;
    const railEl = bodyEl?.closest('.right-rail') as HTMLElement | null;
    const scrollTargets = [bodyEl, railEl].filter((x): x is HTMLElement => Boolean(x));
    for (const target of scrollTargets) {
      target.addEventListener('wheel', stopObserving, { passive: true, once: true });
      target.addEventListener('touchstart', stopObserving, { passive: true, once: true });
      target.addEventListener('pointerdown', stopObserving, { passive: true, once: true });
    }

    const ancestorsEl = ancestorsRef.current;
    if (ancestorsEl && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        if (!userInteracted) alignFocusedPost();
      });
      observer.observe(ancestorsEl);
    }

    const disconnectTimer = window.setTimeout(() => {
      observer?.disconnect();
    }, 1500);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(disconnectTimer);
      observer?.disconnect();
      for (const target of scrollTargets) {
        target.removeEventListener('wheel', stopObserving);
        target.removeEventListener('touchstart', stopObserving);
        target.removeEventListener('pointerdown', stopObserving);
      }
    };
  }, [
    inspectorKind,
    inspectorTargetId,
    threadFocusReply,
    threadOpenNonce,
    loading,
    threadStatus,
    threadCtx.ancestors.length,
    threadViewMode,
    scrollElementInInspector,
    scrollInspectorToTop,
  ]);

  const jumpToPost = useCallback(
    (targetId: string) => {
      const el = nodeRefs.current.get(targetId);
      if (!el) return;
      const smooth = !prefs.reduceMotion;
      const scrolled = scrollElementInInspector(el, { block: 'center', smooth });
      if (!scrolled && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
      }
      setFlashedId(targetId);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setFlashedId(null), 1600);
    },
    [prefs.reduceMotion, scrollElementInInspector],
  );

  const toggleCollapse = useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const descendantTree = useMemo(
    () => (threadStatus ? buildDescendantTree(threadStatus, threadCtx.descendants) : []),
    [threadStatus, threadCtx.descendants],
  );

  const unrolled = useMemo(
    () =>
      threadStatus
        ? extractUnrolledThread(threadStatus, threadCtx.ancestors, threadCtx.descendants)
        : null,
    [threadStatus, threadCtx.ancestors, threadCtx.descendants],
  );

  const remoteTarget = useMemo(() => {
    if (!client || !threadStatus) return null;
    const direct = parseRemoteStatusRef(threadStatus, client.instance);
    if (direct) return { ref: direct, anchorStatus: threadStatus };
    const rootAncestor = threadCtx.ancestors[0];
    if (rootAncestor) {
      const ancRef = parseRemoteStatusRef(rootAncestor, client.instance);
      if (ancRef) return { ref: ancRef, anchorStatus: rootAncestor };
    }
    return null;
  }, [client, threadStatus, threadCtx.ancestors]);

  useEffect(() => {
    return () => {
      remoteFetchAbortRef.current?.abort();
      remoteFetchAbortRef.current = null;
    };
  }, [client, inspectorKind, inspectorTargetId, timelineVersion]);

  const handleRefreshThread = useCallback(async () => {
    if (!client || !inspector || inspector.kind !== 'thread' || threadRefreshing || loading) return;
    remoteFetchAbortRef.current?.abort();
    remoteFetchAbortRef.current = null;
    setThreadRefreshing(true);
    try {
      const [st, ctx] = await Promise.all([
        client.getStatus(inspector.statusId),
        client.getStatusContext(inspector.statusId),
      ]);
      const prevTotal = threadCtx.ancestors.length + threadCtx.descendants.length;
      const nextTotal = ctx.ancestors.length + ctx.descendants.length;
      const delta = nextTotal - prevTotal;

      setThreadStatus(st);
      setThreadCtx(ctx);
      setRemoteStatusOrigins(new Map());
      setRemoteFetchState({ status: 'idle' });
      announce(
        delta > 0
          ? `Thread refreshed (${delta} new ${delta === 1 ? 'post' : 'posts'})`
          : 'Thread refreshed',
        true,
      );
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not refresh thread', true);
    } finally {
      setThreadRefreshing(false);
    }
  }, [client, inspector, threadRefreshing, loading, threadCtx.ancestors.length, threadCtx.descendants.length, announce]);

  const handleFetchRemoteReplies = useCallback(async () => {
    if (!client || !threadStatus || !remoteTarget || remoteFetchState.status === 'loading') return;
    const { ref, anchorStatus } = remoteTarget;
    remoteFetchAbortRef.current?.abort();
    const controller = new AbortController();
    remoteFetchAbortRef.current = controller;
    setRemoteFetchState({ status: 'loading', host: ref.host, originalUrl: ref.originalUrl });
    try {
      const remoteCtx = await client.fetchRemoteContext(ref.host, ref.remoteId, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const merged = mergeRemoteContext(
        anchorStatus,
        anchorStatus.id === threadStatus.id
          ? threadCtx
          : {
              ancestors: threadCtx.ancestors.filter((a) => a.id !== anchorStatus.id),
              descendants: [threadStatus, ...threadCtx.descendants],
            },
        remoteCtx,
        ref.host,
        ref.remoteId,
      );

      if (anchorStatus.id === threadStatus.id) {
        setThreadCtx(merged.context);
      } else {
        // Re-partition relative to the focused `threadStatus`
        const existingAncIds = new Set(threadCtx.ancestors.map((a) => a.id));
        const newAncs = merged.context.ancestors.filter((a) => !existingAncIds.has(a.id));
        const newDescs = merged.context.descendants.filter((d) => d.id !== threadStatus.id);
        setThreadCtx({
          ancestors: [...newAncs, ...threadCtx.ancestors],
          descendants: newDescs,
        });
      }

      if (merged.remoteStatusIds.length > 0) {
        setRemoteStatusOrigins((prev) => {
          const next = new Map(prev);
          for (const id of merged.remoteStatusIds) next.set(id, ref.host);
          return next;
        });
      }

      const addedCount = merged.addedAncestors + merged.addedDescendants;
      setRemoteFetchState({
        status: 'done',
        addedCount,
        host: ref.host,
        originalUrl: ref.originalUrl,
      });
      announce(
        addedCount > 0
          ? `Loaded ${addedCount} missing remote ${addedCount === 1 ? 'reply' : 'replies'} from ${ref.host}`
          : `Thread is already up to date with ${ref.host}`,
      );
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setRemoteFetchState({
        status: 'error',
        host: ref.host,
        originalUrl: ref.originalUrl,
        message: `Could not reach ${ref.host} directly (the server may require authorized fetch or block browser CORS).`,
      });
      announce(`Could not fetch remote replies from ${ref.host}`);
    } finally {
      if (remoteFetchAbortRef.current === controller) {
        remoteFetchAbortRef.current = null;
      }
    }
  }, [client, threadStatus, remoteTarget, remoteFetchState.status, threadCtx, announce]);

  const handleResolveRemoteStatus = useCallback(
    async (remoteStatus: Status): Promise<Status | null> => {
      if (!client?.isAuthenticated) return null;
      const lookup = remoteStatus.url || remoteStatus.uri;
      if (!lookup) return null;
      const resolved = await client.resolveStatus(lookup);
      if (!resolved) return null;

      // Replace the synthetic remote status in thread state and remap child reply pointers
      const oldId = remoteStatus.id;
      const remap = (list: Status[]) =>
        list.map((st) => {
          if (st.id === oldId) return { ...resolved, in_reply_to_id: st.in_reply_to_id };
          if (st.in_reply_to_id === oldId) return { ...st, in_reply_to_id: resolved.id };
          return st;
        });

      setThreadCtx((prev) => ({
        ancestors: remap(prev.ancestors),
        descendants: remap(prev.descendants),
      }));
      setRemoteStatusOrigins((prev) => {
        const next = new Map(prev);
        next.delete(oldId);
        return next;
      });
      return resolved;
    },
    [client],
  );

  const handleCopyUnrolled = useCallback(async () => {
    if (!unrolled) return;
    const header = `${unrolled.author.display_name || unrolled.author.username} (@${unrolled.author.acct})`;
    const body = unrolled.posts
      .map((p, idx) => {
        const cw = p.spoiler_text ? `[CW: ${p.spoiler_text}]\n` : '';
        const text = htmlToPlainText(p.content);
        return unrolled.posts.length > 1 ? `[${idx + 1}/${unrolled.posts.length}]\n${cw}${text}` : `${cw}${text}`;
      })
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(`${header}\n\n${body}`);
      announce('Copied unrolled thread text');
    } catch {
      announce('Could not copy thread text');
    }
  }, [unrolled, announce]);

  // Original thread starter account ID (first ancestor, or focused status if it's the root)
  const opAccountId = threadCtx.ancestors[0]?.account.id ?? threadStatus?.account.id ?? null;

  const handleFocusedStatusChange = useCallback((updated: Status) => {
    setThreadStatus(updated.reblog ?? updated);
  }, []);

  const replyingToById = useMemo(() => {
    const map = new Map<
      string,
      { label: string; emojis?: Status['account']['emojis']; isOp?: boolean; onJump?: () => void }
    >();

    for (let idx = 1; idx < threadCtx.ancestors.length; idx += 1) {
      const ancestor = threadCtx.ancestors[idx];
      const prevParent = threadCtx.ancestors[idx - 1];
      map.set(ancestor.id, {
        label: prevParent.account.display_name || `@${prevParent.account.username}`,
        emojis: prevParent.account.emojis,
        isOp: prevParent.account.id === opAccountId,
        onJump: () => jumpToPost(prevParent.id),
      });
    }

    if (threadStatus && threadCtx.ancestors.length > 0) {
      const lastAncestor = threadCtx.ancestors[threadCtx.ancestors.length - 1];
      map.set(threadStatus.id, {
        label: lastAncestor.account.display_name || `@${lastAncestor.account.username}`,
        emojis: lastAncestor.account.emojis,
        isOp: lastAncestor.account.id === opAccountId,
        onJump: () => jumpToPost(lastAncestor.id),
      });
    }

    const visit = (nodes: ThreadNode[]) => {
      for (const node of nodes) {
        const parent = node.parent;
        if (parent) {
          const parentAcc = parent.account;
          const parentName = parentAcc.display_name || `@${parentAcc.username}`;
          map.set(node.status.id, {
            label: parentName,
            emojis: parentAcc.emojis,
            isOp: Boolean(opAccountId && parentAcc.id === opAccountId),
            onJump: () => jumpToPost(parent.id),
          });
        }
        if (node.children.length > 0) visit(node.children);
      }
    };
    visit(descendantTree);

    return map;
  }, [threadCtx.ancestors, threadStatus, descendantTree, opAccountId, jumpToPost]);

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

  const activeReplyTarget = replyTarget ?? threadStatus;
  const replyVisibility: Visibility =
    activeReplyTarget?.visibility ?? currentAccount?.source?.privacy ?? 'public';
  const replyQuotePolicy: QuoteApprovalPolicy =
    replyVisibility === 'private' || replyVisibility === 'direct'
      ? 'nobody'
      : (currentAccount?.source?.quote_policy ?? 'public');
  const replyRemaining =
    capabilities.maxCharacters - countMastodonCharacters(replyText, capabilities.charactersReservedPerUrl);

  const handleInlineReplySubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!client?.isAuthenticated || !activeReplyTarget || !replyText.trim() || replyRemaining < 0 || replySending) {
      return;
    }
    setReplySending(true);
    try {
      const created = await client.createStatus({
        status: replyText.trim(),
        in_reply_to_id: activeReplyTarget.id,
        visibility: replyVisibility,
        quote_approval_policy: replyQuotePolicy,
        spoiler_text: activeReplyTarget.spoiler_text || undefined,
        sensitive: Boolean(activeReplyTarget.spoiler_text),
      });
      prefilledReplyTargetIdRef.current = null;
      await clearReplyDraft();
      notifyReplyCreated(created, activeReplyTarget.id);
      announce('Reply published');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not publish reply');
    } finally {
      setReplySending(false);
    }
  };

  const maxVisualDepth = typeof window !== 'undefined' && window.innerWidth <= 600 ? 3 : 4;

  const renderBranch = (nodes: ThreadNode[], visualDepth: number): React.ReactNode =>
    nodes.map((node) => {
      const isCollapsed = collapsedIds.has(node.status.id);
      const isOp = Boolean(opAccountId && node.status.account.id === opAccountId);
      const nextVisualDepth = node.isSelfContinuation ? visualDepth : Math.min(visualDepth + 1, maxVisualDepth);
      const colorLevel = ((visualDepth - 1) % 4) + 1;

      return (
        <div
          key={node.status.id}
          ref={(el) => registerNodeRef(node.status.id, el)}
          className={`thread-node ${node.isSelfContinuation ? 'is-self-chain' : ''} ${flashedId === node.status.id ? 'is-parent-flash' : ''}`}
          data-depth={visualDepth}
        >
          <StatusCard
            status={node.status}
            compact
            isOp={isOp}
            hideTimelineReplyCue
            remoteOrigin={remoteStatusOrigins.get(node.status.id) ?? null}
            onResolveRemote={handleResolveRemoteStatus}
            onReply={handleReplyToInThread}
            replyingTo={replyingToById.get(node.status.id) ?? null}
          />

          {node.children.length > 0 && (
            <div className="thread-branch-toggle-row">
              <button
                type="button"
                className="thread-branch-toggle"
                aria-expanded={!isCollapsed}
                onClick={() => toggleCollapse(node.status.id)}
              >
                {isCollapsed ? (
                  <>
                    <ChevronRight size={14} aria-hidden="true" />
                    Show {node.descendantCount} {node.descendantCount === 1 ? 'reply' : 'replies'}
                  </>
                ) : (
                  <>
                    <ChevronDown size={14} aria-hidden="true" />
                    Hide {node.descendantCount} {node.descendantCount === 1 ? 'reply' : 'replies'}
                  </>
                )}
              </button>
            </div>
          )}

          {!isCollapsed && node.children.length > 0 && (
            <div
              className={`thread-children thread-rail-level-${colorLevel} ${node.isSelfContinuation ? 'is-flat-continuation' : ''}`}
            >
              {renderBranch(node.children, nextVisualDepth)}
            </div>
          )}
        </div>
      );
    });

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
        {loading ? (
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
        ) : inspector.kind === 'thread' && threadStatus ? (
          <div className="thread-tree">
            {/* Thread Mode & Remote Hydration Toolbar */}
            <div className="thread-inspector-toolbar" role="toolbar" aria-label="Thread tools">
              <div className="thread-mode-switch" role="group" aria-label="Thread reading mode">
                <button
                  type="button"
                  className={`thread-mode-btn ${threadViewMode === 'tree' ? 'is-active' : ''}`}
                  aria-pressed={threadViewMode === 'tree'}
                  onClick={() => setThreadViewMode('tree')}
                >
                  <GitBranch size={13} aria-hidden="true" />
                  <span>Thread</span>
                </button>
                <button
                  type="button"
                  className={`thread-mode-btn ${threadViewMode === 'unroll' ? 'is-active' : ''}`}
                  aria-pressed={threadViewMode === 'unroll'}
                  onClick={() => setThreadViewMode('unroll')}
                >
                  <BookOpen size={13} aria-hidden="true" />
                  <span>
                    Unroll{unrolled && unrolled.posts.length > 1 ? ` (${unrolled.posts.length})` : ''}
                  </span>
                </button>
              </div>

              <div className="thread-toolbar-actions">
                <button
                  type="button"
                  className="btn btn-sm thread-remote-btn"
                  disabled={threadRefreshing}
                  title="Refresh thread to check for new replies"
                  onClick={() => void handleRefreshThread()}
                >
                  <RefreshCw
                    size={13}
                    className={threadRefreshing ? 'spin-icon' : undefined}
                    aria-hidden="true"
                  />
                  <span>{threadRefreshing ? 'Refreshing…' : 'Refresh thread'}</span>
                </button>

                {remoteTarget && (
                  <button
                    type="button"
                    className="btn btn-sm thread-remote-btn"
                    disabled={remoteFetchState.status === 'loading'}
                    title={`Fetch missing replies directly from ${remoteTarget.ref.host}`}
                    onClick={() => void handleFetchRemoteReplies()}
                  >
                    {remoteFetchState.status === 'loading' ? (
                      <RefreshCw size={13} className="spin-icon" aria-hidden="true" />
                    ) : (
                      <CloudDownload size={13} aria-hidden="true" />
                    )}
                    <span>
                      {remoteFetchState.status === 'loading'
                        ? 'Fetching…'
                        : remoteFetchState.status === 'done'
                          ? 'Refresh remote'
                          : 'Fetch remote'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {remoteFetchState.status === 'done' && remoteFetchState.host && (
              <div className="thread-remote-banner is-ok" role="status">
                <Globe size={13} aria-hidden="true" />
                <span>
                  {remoteFetchState.addedCount && remoteFetchState.addedCount > 0
                    ? `Loaded +${remoteFetchState.addedCount} remote ${remoteFetchState.addedCount === 1 ? 'reply' : 'replies'} from ${remoteFetchState.host}.`
                    : `Up to date with ${remoteFetchState.host} — no missing replies found.`}
                </span>
              </div>
            )}

            {remoteFetchState.status === 'error' && remoteFetchState.host && (
              <div className="thread-remote-banner is-error" role="alert">
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
                <div style={{ flex: 1 }}>
                  <span>{remoteFetchState.message}</span>
                  {(() => {
                    const safeOriginalUrl = safeExternalUrl(remoteFetchState.originalUrl);
                    return safeOriginalUrl ? (
                      <>
                        {' '}
                        <a
                          href={safeOriginalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 600 }}
                        >
                          Open on {remoteFetchState.host}
                          <ExternalLink size={11} aria-hidden="true" />
                        </a>
                      </>
                    ) : null;
                  })()}
                </div>
              </div>
            )}

            {threadViewMode === 'unroll' && unrolled ? (
              <article className="thread-unroll-article" aria-label="Unrolled thread reader">
                <header className="thread-unroll-masthead">
                  <button
                    type="button"
                    style={{ padding: 0, flexShrink: 0 }}
                    aria-label={`View profile of ${unrolled.author.display_name || unrolled.author.username}`}
                    onClick={() => openInspector({ kind: 'profile', accountId: unrolled.author.id })}
                  >
                    <img
                      src={unrolled.author.avatar_static || unrolled.author.avatar}
                      alt=""
                      className="avatar"
                    />
                  </button>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                      <AccountName
                        name={unrolled.author.display_name || unrolled.author.username}
                        emojis={unrolled.author.emojis}
                      />
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      @{unrolled.author.acct}
                    </div>
                    <div className="thread-unroll-meta">
                      <span>
                        {unrolled.posts.length} {unrolled.posts.length === 1 ? 'post' : 'posts'}
                      </span>
                      <span>·</span>
                      <span>{unrolled.estimatedMinutes} min read</span>
                      {unrolled.posts[0] && (
                        <>
                          <span>·</span>
                          <time
                            dateTime={unrolled.posts[0].created_at}
                            title={formatFullDate(unrolled.posts[0].created_at)}
                          >
                            {formatRelativeTime(unrolled.posts[0].created_at)}
                          </time>
                        </>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    title="Copy unrolled thread text"
                    onClick={() => void handleCopyUnrolled()}
                  >
                    <Copy size={13} aria-hidden="true" />
                    Copy
                  </button>
                </header>

                <div className="thread-unroll-body">
                  {unrolled.posts.map((post, idx) => {
                    const cwRevealed = !post.spoiler_text || unrollCwOpen.has(post.id);
                    const partOrigin = remoteStatusOrigins.get(post.id);
                    return (
                      <section key={post.id} className="thread-unroll-segment">
                        {(unrolled.posts.length > 1 || partOrigin) && (
                          <div className="thread-unroll-part-bar">
                            {unrolled.posts.length > 1 && (
                              <span className="thread-unroll-part-num">
                                {idx + 1} / {unrolled.posts.length}
                              </span>
                            )}
                            {partOrigin && (
                              <span className="remote-origin-badge">
                                <Globe size={11} aria-hidden="true" /> {partOrigin}
                              </span>
                            )}
                            <button
                              type="button"
                              className="thread-unroll-jump"
                              onClick={() => {
                                setThreadViewMode('tree');
                                window.setTimeout(() => jumpToPost(post.id), 40);
                              }}
                            >
                              Show in thread
                            </button>
                          </div>
                        )}

                        {post.spoiler_text && (
                          <div className="cw-banner" style={{ marginBottom: 8 }}>
                            <span className="cw-label">
                              <AlertTriangle size={14} aria-hidden="true" />
                              <span>CW: {post.spoiler_text}</span>
                            </span>
                            <button
                              type="button"
                              className="btn btn-sm"
                              aria-expanded={cwRevealed}
                              onClick={() =>
                                setUnrollCwOpen((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(post.id)) next.delete(post.id);
                                  else next.add(post.id);
                                  return next;
                                })
                              }
                            >
                              {cwRevealed ? 'Hide' : 'Show'}
                            </button>
                          </div>
                        )}

                        {cwRevealed && (
                          <>
                            <RichText
                              html={post.content}
                              emojis={post.emojis}
                              mentions={post.mentions}
                            />
                            <MediaGrid
                              attachments={post.media_attachments}
                              sensitive={post.sensitive && !post.spoiler_text}
                            />
                            {post.poll && (
                              <PollCard
                                poll={post.poll}
                                onUpdated={(updatedPoll) => {
                                  const patch = (st: Status) =>
                                    st.id === post.id ? { ...st, poll: updatedPoll } : st;
                                  setThreadStatus((prev) => (prev ? patch(prev) : prev));
                                  setThreadCtx((prev) => ({
                                    ancestors: prev.ancestors.map(patch),
                                    descendants: prev.descendants.map(patch),
                                  }));
                                }}
                              />
                            )}
                            <QuoteCard quote={post.quote} />
                            {post.card && !post.quote && post.media_attachments.length === 0 && (() => {
                              const card = post.card;
                              const safeCardUrl = safeExternalUrl(card.url);
                              const cardContent = (
                                <>
                                  {card.image && (
                                    <img src={card.image} alt="" className="preview-card-img" loading="lazy" />
                                  )}
                                  <div className="preview-card-body">
                                    <div className="preview-card-provider">
                                      {card.provider_name || safeHostname(card.url)}
                                    </div>
                                    <div className="preview-card-title">{card.title}</div>
                                  </div>
                                </>
                              );
                              return safeCardUrl ? (
                                <a
                                  href={safeCardUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="preview-card"
                                >
                                  {cardContent}
                                </a>
                              ) : (
                                <div className="preview-card">
                                  {cardContent}
                                </div>
                              );
                            })()}
                          </>
                        )}
                      </section>
                    );
                  })}
                </div>

                <footer className="thread-unroll-footer">
                  {client?.isAuthenticated && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={async () => {
                        const tail = unrolled.posts[unrolled.posts.length - 1] ?? threadStatus;
                        if (remoteStatusOrigins.has(tail.id)) {
                          const resolved = await handleResolveRemoteStatus(tail);
                          handleReplyToInThread(resolved ?? threadStatus);
                          return;
                        }
                        handleReplyToInThread(tail);
                      }}
                    >
                      <MessageCircle size={14} aria-hidden="true" />
                      Reply to thread
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setThreadViewMode('tree')}
                  >
                    <GitBranch size={14} aria-hidden="true" />
                    {unrolled.otherRepliesCount > 0
                      ? `View ${unrolled.otherRepliesCount} ${unrolled.otherRepliesCount === 1 ? 'reply' : 'replies'} in Thread`
                      : 'Back to Thread view'}
                  </button>
                </footer>
              </article>
            ) : (
              <>
                {/* Ancestor chain leading into the focused post */}
                {threadCtx.ancestors.length > 0 && (
                  <div ref={ancestorsRef} className="thread-ancestors" aria-label="Parent posts">
                    {threadCtx.ancestors.map((a) => (
                      <div
                        key={a.id}
                        ref={(el) => registerNodeRef(a.id, el)}
                        className={`thread-ancestor-item ${flashedId === a.id ? 'is-parent-flash' : ''}`}
                      >
                        <StatusCard
                          status={a}
                          compact
                          isOp={a.account.id === opAccountId}
                          hideTimelineReplyCue
                          remoteOrigin={remoteStatusOrigins.get(a.id) ?? null}
                          onResolveRemote={handleResolveRemoteStatus}
                          onReply={handleReplyToInThread}
                          replyingTo={replyingToById.get(a.id) ?? null}
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* Focused Post */}
                <div
                  ref={(el) => registerNodeRef(threadStatus.id, el)}
                  className={`thread-focus-wrap ${flashedId === threadStatus.id ? 'is-parent-flash' : ''}`}
                >
                  <StatusCard
                    status={threadStatus}
                    compact
                    isOp={threadStatus.account.id === opAccountId}
                    hideTimelineReplyCue
                    onReply={handleReplyToInThread}
                    onStatusChange={handleFocusedStatusChange}
                    replyingTo={replyingToById.get(threadStatus.id) ?? null}
                  />
                  <div className="thread-reactions-bar" aria-label="Post reactions">
                    <button
                      type="button"
                      className="thread-reaction-stat-btn"
                      onClick={() =>
                        openInspector({ kind: 'reactions', statusId: threadStatus.id, tab: 'reblogs' })
                      }
                    >
                      <Repeat2 size={14} aria-hidden="true" />
                      <strong>{threadStatus.reblogs_count}</strong>
                      <span>{threadStatus.reblogs_count === 1 ? 'Boost' : 'Boosts'}</span>
                    </button>
                    <button
                      type="button"
                      className="thread-reaction-stat-btn"
                      onClick={() =>
                        openInspector({ kind: 'reactions', statusId: threadStatus.id, tab: 'favourites' })
                      }
                    >
                      <Star size={14} aria-hidden="true" />
                      <strong>{threadStatus.favourites_count}</strong>
                      <span>{threadStatus.favourites_count === 1 ? 'Favourite' : 'Favourites'}</span>
                    </button>
                  </div>
                </div>

                {/* Branching Descendant Replies */}
                {descendantTree.length > 0 ? (
                  <div className="thread-descendants" aria-label="Thread replies">
                    <div className="thread-section-label">
                      Replies ({threadCtx.descendants.length})
                    </div>
                    {renderBranch(descendantTree, 1)}
                  </div>
                ) : (
                  <div style={{ padding: 18, fontSize: '0.84rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                    No replies yet. Start the conversation below.
                  </div>
                )}
              </>
            )}

            <div className="thread-bottom-refresh">
              <button
                type="button"
                className="btn btn-sm thread-remote-btn"
                disabled={threadRefreshing}
                title="Refresh thread to check for new replies"
                onClick={() => void handleRefreshThread()}
              >
                <RefreshCw
                  size={13}
                  className={threadRefreshing ? 'spin-icon' : undefined}
                  aria-hidden="true"
                />
                <span>{threadRefreshing ? 'Refreshing…' : 'Refresh thread'}</span>
              </button>
            </div>

            {client?.isAuthenticated && activeReplyTarget && (
              <section className="thread-inline-reply" aria-label="Reply to thread">
                <div className="thread-inline-reply-header">
                  <span className="thread-inline-reply-target">
                    <MessageCircle size={13} aria-hidden="true" />
                    <span>
                      Replying to <strong>@{activeReplyTarget.account.username}</strong>
                    </span>
                    {activeReplyTarget.id !== threadStatus.id && (
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ fontSize: '0.72rem', padding: '1px 5px', marginLeft: 4 }}
                        onClick={() => handleReplyToInThread(threadStatus)}
                      >
                        Reset
                      </button>
                    )}
                  </span>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{
                      fontSize: '0.74rem',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      color: 'var(--accent-text)',
                      flexShrink: 0,
                    }}
                    onClick={() => {
                      const transferred = replyText;
                      prefilledReplyTargetIdRef.current = null;
                      void clearReplyDraft();
                      openComposer({
                        replyTo: activeReplyTarget,
                        initialText: transferred || undefined,
                        fromTransfer: Boolean(transferred.trim()),
                      });
                    }}
                  >
                    <Expand size={12} aria-hidden="true" />
                    Full editor
                  </button>
                </div>
                <form
                  onSubmit={(e) => void handleInlineReplySubmit(e)}
                  onFocus={(e) => {
                    if (
                      (e.target as Node) === replyTextareaRef.current &&
                      activeReplyTarget &&
                      !replyText.trim() &&
                      prefilledReplyTargetIdRef.current !== activeReplyTarget.id
                    ) {
                      prefilledReplyTargetIdRef.current = activeReplyTarget.id;
                      const prefix = buildReplyMentionPrefix(activeReplyTarget, currentAccount);
                      setReplyTextProgrammatically(prefix);
                      window.requestAnimationFrame(() => {
                        const el = replyTextareaRef.current;
                        if (el && document.activeElement === el) {
                          el.setSelectionRange(prefix.length, prefix.length);
                        }
                      });
                    }
                    window.requestAnimationFrame(() => scrollInspectorToBottom());
                    window.setTimeout(() => scrollInspectorToBottom(), 250);
                  }}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      void handleInlineReplySubmit(e);
                    }
                  }}
                  style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                >
                  <label htmlFor="thread-inline-reply-input" className="sr-only">
                    Reply to @{activeReplyTarget.account.username}
                  </label>
                  <MentionTextarea
                    id="thread-inline-reply-input"
                    inputRef={replyTextareaRef}
                    className="textarea"
                    style={{ minHeight: 78 }}
                    placeholder={`Reply to @${activeReplyTarget.account.username}… (@ to mention)`}
                    value={replyText}
                    onChange={handleReplyTextChange}
                  />
                  <div className="thread-inline-reply-footer">
                    <span
                      style={{
                        fontSize: '0.74rem',
                        color:
                          replyRemaining < 0
                            ? 'var(--danger-color)'
                            : replyRemaining < 40
                              ? 'var(--fav-color)'
                              : 'var(--text-muted)',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {REPLY_VISIBILITY_LABELS[replyVisibility]} • {replyRemaining} left
                    </span>
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={!replyText.trim() || replyRemaining < 0 || replySending}
                    >
                      <Send size={13} aria-hidden="true" />
                      {replySending ? 'Replying…' : 'Reply'}
                    </button>
                  </div>
                </form>
              </section>
            )}
          </div>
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
                  <span>Favourited by</span>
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
                    label={activeReactionsTab === 'reblogs' ? 'Loading boosters' : 'Loading favouriters'}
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
                        : 'No local favouriters found. Reactions from remote servers may not be visible here.'
                      : activeReactionsTab === 'reblogs'
                        ? 'No boosts yet.'
                        : 'No favourites yet.'}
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
