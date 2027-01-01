import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OfflineBanner } from './OfflineBanner';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudDownload,
  Copy,
  Expand,
  ExternalLink,
  GitBranch,
  Globe,
  MessageCircle,
  Quote,
  RefreshCw,
  Repeat2,
  Star,
} from 'lucide-react';
import { isAbortError } from '../api/client';
import type { CredentialAccount, Status, StatusContext, Visibility } from '../api/types';
import { useAppActions, useAppPrefs, useAppSession } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import { inlineReplyDraftId } from '../utils/drafts';
import {
  formatFullDate,
  formatRelativeTime,
  htmlToPlainText,
  safeExternalUrl,
} from '../utils/html';
import { routeToTitle } from '../utils/routing';
import {
  buildDescendantTree,
  extractUnrolledThread,
  mergeRemoteContext,
  parseRemoteStatusRef,
  type ThreadNode,
} from '../utils/thread';
import { CompactComposer, type CompactComposerHandle } from './CompactComposer';
import { LinkPreviewCard } from './LinkPreviewCard';
import { MediaGrid } from './MediaGrid';
import { PollCard } from './PollCard';
import { QuoteCard } from './QuoteCard';
import { AccountName, RichText } from './RichText';
import { StatusSkeleton } from './Skeleton';
import { StatusCard } from './StatusCard';
import { ViewErrorState } from './ViewErrorState';
import '../styles/features/thread.css';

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

export interface ThreadContentProps {
  statusId: string;
  variant: 'inspector' | 'page';
  focusReply?: boolean;
  replyFocusNonce?: number;
  focusNonce?: number;
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
  onBack?: () => void;
  backLabel?: string;
}

export const ThreadContent: React.FC<ThreadContentProps> = ({
  statusId,
  variant,
  focusReply = false,
  replyFocusNonce = 0,
  focusNonce = 0,
  scrollContainerRef,
  onBack,
  backLabel = 'Home',
}) => {
  const { client, capabilities, currentAccount } = useAppSession();
  const { prefs } = useAppPrefs();
  const {
    openInspector,
    closeInspector,
    openComposer,
    notifyReplyCreated,
    subscribeReplyCreated,
    notifyStatusMutation,
    subscribeStatusMutation,
    announce,
  } = useAppActions();

  const isInspector = variant === 'inspector';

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
  const [inlineFocusTick, setInlineFocusTick] = useState(0);

  const nodeRefs = useRef<Map<string, HTMLElement>>(new Map());
  const ancestorsRef = useRef<HTMLDivElement | null>(null);
  const inlineReplySectionRef = useRef<HTMLElement | null>(null);
  const composerRef = useRef<CompactComposerHandle | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const threadStatusRef = useRef<Status | null>(null);
  threadStatusRef.current = threadStatus;
  const threadCtxRef = useRef<StatusContext>(threadCtx);
  threadCtxRef.current = threadCtx;
  const lastHandledFocusNonceRef = useRef<number | null>(null);
  const lastFocusedThreadKeyRef = useRef<string | null>(null);
  const prefilledReplyTargetIdRef = useRef<string | null>(null);
  const remoteFetchAbortRef = useRef<AbortController | null>(null);

  const scrollInspectorToTop = useCallback(() => {
    if (!isInspector) return;
    const body = scrollContainerRef?.current;
    if (body) {
      body.scrollTop = 0;
    }
    const rail = body?.closest('.right-rail') as HTMLElement | null;
    if (rail) {
      rail.scrollTop = 0;
    }
  }, [isInspector, scrollContainerRef]);

  const scrollInspectorToBottom = useCallback(() => {
    if (!isInspector) return;
    const body = scrollContainerRef?.current;
    if (body) {
      body.scrollTop = body.scrollHeight;
    }
    const rail = body?.closest('.right-rail') as HTMLElement | null;
    if (rail) {
      rail.scrollTop = rail.scrollHeight;
    }
  }, [isInspector, scrollContainerRef]);

  const scrollElementInContainer = useCallback(
    (
      el: HTMLElement,
      opts: { block?: 'start' | 'center'; smooth?: boolean; topOffset?: number } = {},
    ): boolean => {
      const { block = 'start', smooth = false, topOffset = 24 } = opts;
      if (!isInspector) {
        if (typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block });
          return true;
        }
        return false;
      }
      const body = scrollContainerRef?.current;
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
    [isInspector, scrollContainerRef],
  );

  const threadState = useAsyncViewState(
    async (signal) => {
      if (!client || !statusId) return null;
      const [st, ctx] = await Promise.all([
        client.getStatus(statusId),
        client.getStatusContext(statusId),
      ]);
      if (!signal.cancelled) {
        setThreadStatus(st);
        setThreadCtx(ctx);
        setReplyTarget(st);
      }
      return true;
    },
    [client, statusId],
    {
      enabled: Boolean(client && statusId),
      fallbackError: 'Unable to load thread',
      onStart: () => {
        setThreadStatus(null);
        setThreadCtx({ ancestors: [], descendants: [] });
        setThreadRefreshing(false);
        setCollapsedIds(new Set());
        setFlashedId(null);
        setThreadViewMode('tree');
        setRemoteStatusOrigins(new Map());
        setRemoteFetchState({ status: 'idle' });
        setUnrollCwOpen(new Set());
        setReplyTarget(null);
        composerRef.current?.setTextProgrammatically('');
        lastHandledFocusNonceRef.current = null;
        lastFocusedThreadKeyRef.current = null;
        prefilledReplyTargetIdRef.current = null;
        scrollInspectorToTop();
      },
    },
  );

  const loading = threadState.loading;

  useEffect(() => {
    if (variant !== 'page' || !threadStatus || threadStatus.id !== statusId) return;
    const label =
      threadStatus.account.display_name?.trim() ||
      (threadStatus.account.acct?.trim() ? `@${threadStatus.account.acct.trim()}` : '');
    document.title = routeToTitle({ view: 'thread', statusId }, { threadAuthor: label || null });
  }, [variant, threadStatus, statusId]);

  // When opened via Reply from a timeline, prefill mentions and scroll to the bottom reply box
  useEffect(() => {
    if (!focusReply || loading || !threadStatus || threadStatus.id !== statusId) {
      return;
    }
    if (lastHandledFocusNonceRef.current === replyFocusNonce) return;
    lastHandledFocusNonceRef.current = replyFocusNonce;
    prefilledReplyTargetIdRef.current = threadStatus.id;
    setReplyTarget(threadStatus);
    composerRef.current?.setTextProgrammatically((prev) =>
      prev.trim() ? prev : buildReplyMentionPrefix(threadStatus, currentAccount),
    );
    setInlineFocusTick((t) => t + 1);
  }, [focusReply, replyFocusNonce, loading, threadStatus, statusId, currentAccount]);

  // After React commits the inline reply target/text, scroll and focus input
  useEffect(() => {
    if (inlineFocusTick === 0) return;
    const rafId = window.requestAnimationFrame(() => {
      if (isInspector) {
        scrollInspectorToBottom();
      } else {
        const replyEl = inlineReplySectionRef.current;
        if (replyEl && typeof replyEl.scrollIntoView === 'function') {
          replyEl.scrollIntoView({
            behavior: prefs.reduceMotion ? 'auto' : 'smooth',
            block: 'nearest',
          });
        }
      }
      composerRef.current?.focusTextarea({ preventScroll: isInspector, moveCaretToEnd: true });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [inlineFocusTick, isInspector, prefs.reduceMotion, scrollInspectorToBottom]);

  // Keep the inline reply field scrolled cleanly above the mobile virtual keyboard
  useEffect(() => {
    if (!isInspector) return;
    const vv = window.visualViewport;
    if (!vv) return;

    const onViewportChange = () => {
      const textarea = composerRef.current?.getTextareaElement();
      if (!textarea || document.activeElement !== textarea) return;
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
  }, [isInspector, scrollInspectorToBottom]);

  // Append newly created replies (from inline box or Full editor) into the open thread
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

      if (isInspector) {
        window.requestAnimationFrame(() => {
          scrollInspectorToBottom();
        });
      }
    });
  }, [subscribeReplyCreated, isInspector, scrollInspectorToBottom]);

  // Apply scoped status updates, deletions, and account hides without reloading the thread
  useEffect(() => {
    if (!subscribeStatusMutation) return;
    const patchStatus = (st: Status, updated: Status): Status =>
      st.id === updated.id
        ? updated
        : st.reblog?.id === updated.id
          ? { ...st, reblog: updated }
          : st;
    const matchesAccount = (st: Status, accountId: string): boolean =>
      st.account.id === accountId || st.reblog?.account.id === accountId;

    return subscribeStatusMutation((ev) => {
      if (ev.type === 'updated') {
        const unwrapped = ev.status.reblog ?? ev.status;
        setThreadStatus((prev) => (prev ? patchStatus(prev, unwrapped) : prev));
        setThreadCtx((prev) => ({
          ancestors: prev.ancestors.map((a) => patchStatus(a, unwrapped)),
          descendants: prev.descendants.map((d) => patchStatus(d, unwrapped)),
        }));
        setReplyTarget((prev) => (prev ? patchStatus(prev, unwrapped) : prev));
        return;
      }

      if (ev.type === 'deleted') {
        const currentStatus = threadStatusRef.current;
        if (currentStatus?.id === ev.statusId || statusId === ev.statusId) {
          if (isInspector) {
            closeInspector();
          } else {
            onBack?.();
          }
          return;
        }
        setThreadCtx((prev) => ({
          ancestors: prev.ancestors.filter(
            (a) => a.id !== ev.statusId && a.reblog?.id !== ev.statusId,
          ),
          descendants: prev.descendants.filter(
            (d) => d.id !== ev.statusId && d.reblog?.id !== ev.statusId,
          ),
        }));
        setReplyTarget((prev) =>
          prev && (prev.id === ev.statusId || prev.reblog?.id === ev.statusId)
            ? threadStatusRef.current
            : prev,
        );
        return;
      }

      if (ev.type === 'accountHidden') {
        const currentStatus = threadStatusRef.current;
        if (currentStatus && matchesAccount(currentStatus, ev.accountId)) {
          if (isInspector) {
            closeInspector();
          } else {
            onBack?.();
          }
          return;
        }
        setThreadCtx((prev) => ({
          ancestors: prev.ancestors.filter((a) => !matchesAccount(a, ev.accountId)),
          descendants: prev.descendants.filter((d) => !matchesAccount(d, ev.accountId)),
        }));
        setReplyTarget((prev) =>
          prev && matchesAccount(prev, ev.accountId) ? threadStatusRef.current : prev,
        );
      }
    });
  }, [subscribeStatusMutation, statusId, isInspector, closeInspector, onBack]);

  const handleReplyToInThread = useCallback(
    (target: Status) => {
      prefilledReplyTargetIdRef.current = target.id;
      setReplyTarget((prevTarget) => {
        composerRef.current?.setTextProgrammatically((prevText) => {
          if (!prevText.trim() || prevTarget?.id !== target.id) {
            return buildReplyMentionPrefix(target, currentAccount);
          }
          return prevText;
        });
        return target;
      });
      setInlineFocusTick((t) => t + 1);
    },
    [currentAccount],
  );

  const registerNodeRef = useCallback((id: string, el: HTMLElement | null) => {
    if (el) nodeRefs.current.set(id, el);
    else nodeRefs.current.delete(id);
  }, []);

  // Scroll directly to the focused post when opening a thread with ancestors
  useEffect(() => {
    if (
      focusReply ||
      loading ||
      !threadStatus ||
      threadStatus.id !== statusId ||
      threadViewMode !== 'tree'
    ) {
      return;
    }
    const focusKey = `${threadStatus.id}:${focusNonce}`;
    if (lastFocusedThreadKeyRef.current === focusKey) return;
    lastFocusedThreadKeyRef.current = focusKey;

    if (threadCtx.ancestors.length === 0) {
      scrollInspectorToTop();
      return;
    }

    const alignFocusedPost = () => {
      const focusedEl = nodeRefs.current.get(threadStatus.id);
      if (!focusedEl) return;
      scrollElementInContainer(focusedEl, { block: 'start', smooth: false, topOffset: 24 });
    };

    const rafId = window.requestAnimationFrame(alignFocusedPost);

    if (!isInspector) {
      return () => window.cancelAnimationFrame(rafId);
    }

    let userInteracted = false;
    let observer: ResizeObserver | null = null;
    const stopObserving = () => {
      userInteracted = true;
      observer?.disconnect();
    };

    const bodyEl = scrollContainerRef?.current;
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
    statusId,
    focusReply,
    focusNonce,
    loading,
    threadStatus,
    threadCtx.ancestors.length,
    threadViewMode,
    isInspector,
    scrollContainerRef,
    scrollElementInContainer,
    scrollInspectorToTop,
  ]);

  const jumpToPost = useCallback(
    (targetId: string) => {
      const el = nodeRefs.current.get(targetId);
      if (!el) return;
      const smooth = !prefs.reduceMotion;
      const scrolled = scrollElementInContainer(el, { block: 'center', smooth });
      if (!scrolled && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
      }
      setFlashedId(targetId);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setFlashedId(null), 1600);
    },
    [prefs.reduceMotion, scrollElementInContainer],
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
  }, [client, statusId]);

  const handleRefreshThread = useCallback(async () => {
    if (!client || !statusId || threadRefreshing || loading) return;
    remoteFetchAbortRef.current?.abort();
    remoteFetchAbortRef.current = null;
    setThreadRefreshing(true);
    try {
      const [st, ctx] = await Promise.all([
        client.getStatus(statusId),
        client.getStatusContext(statusId),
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
  }, [client, statusId, threadRefreshing, loading, threadCtx.ancestors.length, threadCtx.descendants.length, announce]);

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
        return unrolled.posts.length > 1
          ? `[${idx + 1}/${unrolled.posts.length}]\n${cw}${text}`
          : `${cw}${text}`;
      })
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(`${header}\n\n${body}`);
      announce('Copied unrolled thread text');
    } catch {
      announce('Could not copy thread text');
    }
  }, [unrolled, announce]);

  const opAccountId = threadCtx.ancestors[0]?.account.id ?? threadStatus?.account.id ?? null;

  const handleStatusChangeInThread = useCallback((updated: Status) => {
    const unwrapped = updated.reblog ?? updated;
    const patch = (st: Status) =>
      st.id === unwrapped.id
        ? unwrapped
        : st.reblog?.id === unwrapped.id
          ? { ...st, reblog: unwrapped }
          : st;
    setThreadStatus((prev) => (prev ? patch(prev) : prev));
    setThreadCtx((prev) => ({
      ancestors: prev.ancestors.map(patch),
      descendants: prev.descendants.map(patch),
    }));
    setReplyTarget((prev) => (prev ? patch(prev) : prev));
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

  const activeReplyTarget = replyTarget ?? threadStatus;
  const activeReplyDraftId = activeReplyTarget ? inlineReplyDraftId(activeReplyTarget.id) : null;
  const defaultReplyVisibility: Visibility =
    activeReplyTarget?.visibility ?? currentAccount?.source?.privacy ?? 'public';

  const maxVisualDepth = typeof window !== 'undefined' && window.innerWidth <= 600 ? 3 : 4;

  const renderBranch = (nodes: ThreadNode[], visualDepth: number): React.ReactNode =>
    nodes.map((node) => {
      const isCollapsed = collapsedIds.has(node.status.id);
      const isOp = Boolean(opAccountId && node.status.account.id === opAccountId);
      const nextVisualDepth = node.isSelfContinuation
        ? visualDepth
        : Math.min(visualDepth + 1, maxVisualDepth);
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
            compact={isInspector}
            isOp={isOp}
            hideTimelineReplyCue
            remoteOrigin={remoteStatusOrigins.get(node.status.id) ?? null}
            onResolveRemote={handleResolveRemoteStatus}
            onReply={handleReplyToInThread}
            onStatusChange={handleStatusChangeInThread}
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

  const renderToolbarControls = () => (
    <>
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
          disabled={threadRefreshing || loading}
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
    </>
  );

  const renderPageHeader = () => (
    <>
      <header className="center-header thread-view-header">
        <div className="thread-view-header-left">
          {onBack && (
            <button
              type="button"
              className="btn btn-sm thread-back-btn"
              aria-label={`Back to ${backLabel}`}
              onClick={onBack}
            >
              <ChevronLeft size={14} aria-hidden="true" />
              <span>{backLabel}</span>
            </button>
          )}
          <h1 className="center-header-title">Thread</h1>
        </div>
        <div className="thread-view-header-controls" role="toolbar" aria-label="Thread tools">
          {renderToolbarControls()}
        </div>
      </header>
      <OfflineBanner />
    </>
  );

  if (loading) {
    return (
      <div className={variant === 'page' ? 'thread-page' : undefined}>
        {variant === 'page' && renderPageHeader()}
        <StatusSkeleton count={3} compact={isInspector} label="Loading thread" />
      </div>
    );
  }

  if (threadState.error) {
    return (
      <div className={variant === 'page' ? 'thread-page' : undefined}>
        {variant === 'page' && renderPageHeader()}
        <ViewErrorState message={threadState.error} onRetry={threadState.retry} />
      </div>
    );
  }

  if (!threadStatus) {
    return (
      <div className={variant === 'page' ? 'thread-page' : undefined}>
        {variant === 'page' && renderPageHeader()}
        <StatusSkeleton count={3} compact={isInspector} label="Loading thread" />
      </div>
    );
  }

  const handleOpenFullEditor = async () => {
    if (!activeReplyTarget) return;
    await composerRef.current?.flushDraft();
    const payload = composerRef.current?.getTransferPayload();
    if (!payload) return;
    openComposer({
      replyTo: activeReplyTarget,
      initialText: payload.text || undefined,
      initialSpoiler: payload.showCW ? payload.spoilerText : undefined,
      initialShowCW: payload.showCW,
      initialVisibility: payload.visibility,
      initialMedia: payload.media,
      fromTransfer: payload.hasContent,
      sourceDraftId: payload.hasContent ? payload.draftId : null,
    });
  };

  return (
    <div className={variant === 'page' ? 'thread-page' : 'thread-tree'}>
      {variant === 'page' ? (
        renderPageHeader()
      ) : (
        <div className="thread-inspector-toolbar" role="toolbar" aria-label="Thread tools">
          {renderToolbarControls()}
        </div>
      )}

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
                        <span>Content warning: {post.spoiler_text}</span>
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
                      <RichText html={post.content} emojis={post.emojis} mentions={post.mentions} />
                      <MediaGrid
                        attachments={post.media_attachments}
                        sensitive={post.sensitive && !post.spoiler_text}
                      />
                      {post.poll && (
                        <PollCard
                          poll={post.poll}
                          onUpdated={(updatedPoll) => {
                            const updatedStatus = { ...post, poll: updatedPoll };
                            handleStatusChangeInThread(updatedStatus);
                            notifyStatusMutation?.({ type: 'updated', status: updatedStatus });
                          }}
                        />
                      )}
                      <QuoteCard quote={post.quote} />
                      {post.card && !post.quote && post.media_attachments.length === 0 && (
                        <LinkPreviewCard card={post.card} compact={variant === 'inspector'} />
                      )}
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
                    compact={isInspector}
                    isOp={a.account.id === opAccountId}
                    hideTimelineReplyCue
                    remoteOrigin={remoteStatusOrigins.get(a.id) ?? null}
                    onResolveRemote={handleResolveRemoteStatus}
                    onReply={handleReplyToInThread}
                    onStatusChange={handleStatusChangeInThread}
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
              compact={isInspector}
              isOp={threadStatus.account.id === opAccountId}
              hideTimelineReplyCue
              onReply={handleReplyToInThread}
              onStatusChange={handleStatusChangeInThread}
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
                <span>{threadStatus.favourites_count === 1 ? 'Favorite' : 'Favorites'}</span>
              </button>
              {capabilities?.quoteAuthoring && (
                <button
                  type="button"
                  className="thread-reaction-stat-btn"
                  onClick={() =>
                    openInspector({ kind: 'reactions', statusId: threadStatus.id, tab: 'quotes' })
                  }
                >
                  <Quote size={14} aria-hidden="true" />
                  <strong>{threadStatus.quotes_count ?? 0}</strong>
                  <span>{(threadStatus.quotes_count ?? 0) === 1 ? 'Quote' : 'Quotes'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Branching Descendant Replies */}
          {descendantTree.length > 0 ? (
            <div className="thread-descendants" aria-label="Thread replies">
              <div className="thread-section-label">Replies ({threadCtx.descendants.length})</div>
              {renderBranch(descendantTree, 1)}
            </div>
          ) : (
            <div
              style={{
                padding: 18,
                fontSize: '0.84rem',
                color: 'var(--text-muted)',
                textAlign: 'center',
              }}
            >
              No replies yet. Start the conversation below.
            </div>
          )}
        </>
      )}

      {client?.isAuthenticated && activeReplyTarget && (
        <section
          ref={inlineReplySectionRef}
          className={`thread-inline-reply ${variant === 'page' ? 'is-page' : ''}`}
          aria-label="Reply to thread"
        >
          <div className="thread-inline-reply-header">
            <span className="thread-inline-reply-target">
              <MessageCircle size={13} aria-hidden="true" />
              <span>
                Replying to <strong>@{activeReplyTarget.account.acct}</strong>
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
              onClick={() => void handleOpenFullEditor()}
            >
              <Expand size={12} aria-hidden="true" />
              Full editor
            </button>
          </div>

          <CompactComposer
            ref={composerRef}
            inputId={
              variant === 'page' ? 'thread-page-inline-reply-input' : 'thread-inline-reply-input'
            }
            ariaLabel={`Reply to @${activeReplyTarget.account.username}`}
            placeholder={`Reply to @${activeReplyTarget.account.username}… (@ to mention, # for tags, : for emoji)`}
            submitLabel="Reply"
            submittingLabel="Replying…"
            surface="inline-reply"
            draftId={activeReplyDraftId}
            origin={variant === 'page' ? 'thread-view' : 'contextual-inspector'}
            defaultVisibility={defaultReplyVisibility}
            defaultSpoilerText={activeReplyTarget.spoiler_text || ''}
            replyTo={activeReplyTarget}
            minHeight={variant === 'page' ? 86 : 78}
            shouldHydrate={(draft, currentText) => {
              if (!draft.text.trim()) return false;
              const prefixTrim = buildReplyMentionPrefix(activeReplyTarget, currentAccount).trim();
              const currentTrim = currentText.trim();
              return !currentTrim || currentTrim === prefixTrim;
            }}
            isTextMeaningful={(value) => {
              const prefixTrim = buildReplyMentionPrefix(activeReplyTarget, currentAccount).trim();
              const trimmed = value.trim();
              return trimmed.length > 0 && trimmed !== prefixTrim;
            }}
            onHydrate={() => {
              prefilledReplyTargetIdRef.current = activeReplyTarget.id;
            }}
            onExternalSave={() => {
              prefilledReplyTargetIdRef.current = activeReplyTarget.id;
            }}
            onExternalReset={() => {
              prefilledReplyTargetIdRef.current = null;
            }}
            onTextareaFocus={(e, currentText) => {
              const textarea = composerRef.current?.getTextareaElement();
              if (
                textarea &&
                (e.target as Node) === textarea &&
                !currentText.trim() &&
                prefilledReplyTargetIdRef.current !== activeReplyTarget.id
              ) {
                prefilledReplyTargetIdRef.current = activeReplyTarget.id;
                const prefix = buildReplyMentionPrefix(activeReplyTarget, currentAccount);
                composerRef.current?.setTextProgrammatically(prefix);
                window.requestAnimationFrame(() => {
                  if (document.activeElement === textarea) {
                    textarea.setSelectionRange(prefix.length, prefix.length);
                  }
                });
              }
              if (isInspector) {
                window.requestAnimationFrame(() => scrollInspectorToBottom());
                window.setTimeout(() => scrollInspectorToBottom(), 250);
              }
            }}
            onPublished={(created) => {
              prefilledReplyTargetIdRef.current = null;
              notifyReplyCreated(created, activeReplyTarget.id);
              announce('Reply published');
            }}
          />
        </section>
      )}
    </div>
  );
};
