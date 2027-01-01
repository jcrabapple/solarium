import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, Bookmark, Check, Clock, Plus, RefreshCw, Sparkles } from 'lucide-react';
import { isAbortError, type StreamEventType } from '../api/client';
import type { Status } from '../api/types';
import {
  useAppActions,
  useAppInspector,
  useAppNavigation,
  useAppPrefs,
  useAppSession,
} from '../state/AppContext';
import {
  MAX_SINGLE_CHUNK,
  addStatusesToLoadedIndex,
  buildTimelinePageChunks,
  createMutableLoadedStatusIndex,
  createMutableLoadedStatusIndexFromPages,
  filterStatusPages,
  filterVisibleQueuedStatuses,
  isStatusInLoadedIndex,
  mapStatusPages,
  matchesTimelineFilters,
  prependStatusesToPages,
  removeStatusIdFromLoadedIndex,
  removeStatusesFromLoadedIndex,
  snapshotLoadedStatusIndex,
  type LoadedStatusIndex,
  type MutableLoadedStatusIndex,
  type TimelineEntry,
} from '../utils/timeline';
import { buildTimelineCacheKey } from '../utils/timelineCache';
import { isNewerStatusId, resolveHomeResumeTarget } from '../utils/homeMarker';
import {
  isEditableShortcutTarget,
  isNavigationChordPending,
  isOverlayModalOpen,
  useCharacterShortcut,
} from '../utils/useCharacterShortcut';
import { getFocusableElements } from '../utils/useDialogFocusTrap';
import { StatusCard } from './StatusCard';
import { BoostsCarousel } from './BoostsCarousel';
import { StatusSkeleton } from './Skeleton';
import { ViewErrorState } from './ViewErrorState';
import { ActiveFilterBar } from './ActiveFilterBar';
import { LiveStatus } from './LiveStatus';
import { OfflineBanner } from './OfflineBanner';
import { HomeStarterSuggestions } from './HomeStarterSuggestions';
import { WindowedChunk } from './WindowedChunk';

export const MAX_QUEUED_NEW_STATUSES = 250;
export const HOME_MARKER_DEBOUNCE_MS = 2000;
export const MAX_HOME_JUMP_PAGES = 5;

type PendingBannerFocus =
  | { kind: 'heading' }
  | { kind: 'divider' }
  | { kind: 'status'; statusId: string }
  | null;

function focusWithoutScroll(el: HTMLElement | null | undefined): boolean {
  if (!el || typeof el.focus !== 'function') return false;
  el.focus({ preventScroll: true });
  return true;
}

function focusStatusCardTarget(cardEl: HTMLElement | null | undefined): boolean {
  if (!cardEl) return false;
  const focusables = getFocusableElements(cardEl);
  if (focusables.length > 0) {
    return focusWithoutScroll(focusables[0]);
  }
  return focusWithoutScroll(cardEl);
}

const UnreadDivider: React.FC<{ dividerRef?: React.RefObject<HTMLDivElement | null> }> = ({
  dividerRef,
}) => (
  <div
    ref={dividerRef}
    id="last-read-divider"
    className="unread-divider"
    role="separator"
    aria-label="New posts above, last read"
    tabIndex={-1}
  >
    <span className="unread-divider-line" aria-hidden="true" />
    <span className="unread-divider-pill">New posts above · Last read</span>
    <span className="unread-divider-line" aria-hidden="true" />
  </div>
);

interface TimelinePageSectionProps {
  entries: TimelineEntry[];
  selectedStatusId: string | null;
  inspectedStatusId: string | null;
  disclosureToggleStatusId?: string | null;
  disclosureToggleSeq?: number;
  unreadDividerStatusId?: string | null;
  unreadDividerRef?: React.RefObject<HTMLDivElement | null>;
  registerCardRef: (statusId: string, el: HTMLElement | null) => void;
  onSelect: () => void;
  onStatusChange: (updated: Status) => void;
  onStatusDelete: (deletedId: string) => void;
  onAccountHidden: (accountId: string) => void;
}

const TimelinePageSection: React.FC<TimelinePageSectionProps> = React.memo(
  ({
    entries,
    selectedStatusId,
    inspectedStatusId,
    disclosureToggleStatusId,
    disclosureToggleSeq = 0,
    unreadDividerStatusId,
    unreadDividerRef,
    registerCardRef,
    onSelect,
    onStatusChange,
    onStatusDelete,
    onAccountHidden,
  }) => (
    <>
      {entries.map((entry) => {
        if (entry.type === 'boosts-carousel') {
          const showDivider = Boolean(
            unreadDividerStatusId && entry.items.some((item) => item.id === unreadDividerStatusId),
          );
          return (
            <React.Fragment key={entry.key}>
              {showDivider && <UnreadDivider dividerRef={unreadDividerRef} />}
              <BoostsCarousel
                items={entry.items}
                onStatusChange={onStatusChange}
              />
            </React.Fragment>
          );
        }
        const actualId = (entry.status.reblog ?? entry.status).id;
        const isHighlighted =
          entry.status.id === selectedStatusId ||
          (inspectedStatusId !== null && inspectedStatusId === actualId);
        const showDivider = Boolean(
          unreadDividerStatusId && entry.status.id === unreadDividerStatusId,
        );
        return (
          <React.Fragment key={entry.key}>
            {showDivider && <UnreadDivider dividerRef={unreadDividerRef} />}
            <div ref={(el) => registerCardRef(entry.status.id, el)} tabIndex={-1}>
              <StatusCard
                status={entry.status}
                selected={isHighlighted}
                disclosureToggleSeq={
                  disclosureToggleStatusId === entry.status.id ? disclosureToggleSeq : 0
                }
                onSelect={onSelect}
                onStatusChange={onStatusChange}
                onStatusDelete={onStatusDelete}
                onAccountHidden={onAccountHidden}
              />
            </div>
          </React.Fragment>
        );
      })}
    </>
  ),
);
TimelinePageSection.displayName = 'TimelinePageSection';

interface TimelineViewProps {
  kind: 'home' | 'local' | 'federated' | 'bookmarks' | 'favourites' | 'list' | 'tag';
  title: string;
  subtitle?: string;
  listId?: string;
  tag?: string;
}

export const TimelineView: React.FC<TimelineViewProps> = React.memo(({ kind, title, subtitle, listId, tag }) => {
  const {
    activeSession,
    client,
    capabilities,
    capabilitiesReady,
    currentAccount,
    homeLastReadId,
    isOnline,
  } = useAppSession();
  const { prefs } = useAppPrefs();
  const { timelineVersion } = useAppNavigation();
  const {
    updatePrefs,
    navigate,
    saveHomeMarker,
    openInspector,
    openComposer,
    subscribeUserStream,
    subscribeReplyCreated,
    subscribeStatusMutation,
    notifyStatusMutation,
    announce,
    confirm,
    timelineCache,
  } = useAppActions();
  const { inspector } = useAppInspector();

  const isHomeMarkerEnabled =
    kind === 'home' && Boolean(client?.isAuthenticated) && prefs.homeMarkerEnabled;

  const isSavedCollection = kind === 'bookmarks' || kind === 'favourites';
  const effectiveHideBoosts = !isSavedCollection && prefs.hideBoosts;
  const effectiveHideReplies = !isSavedCollection && prefs.hideReplies;
  const effectiveOnlyMedia = !isSavedCollection && prefs.onlyMedia;
  const hasActiveLensFilters = effectiveHideBoosts || effectiveHideReplies || effectiveOnlyMedia;

  const waitingForCapabilities =
    (effectiveHideBoosts || effectiveHideReplies) && capabilitiesReady === false;
  const serverExcludeReblogs =
    !isSavedCollection && capabilities.timelineExclusions && effectiveHideBoosts;
  const serverExcludeReplies =
    !isSavedCollection && capabilities.timelineExclusions && effectiveHideReplies;

  const sessionId = activeSession?.id ?? '';
  const cacheKey = useMemo(
    () =>
      buildTimelineCacheKey({
        sessionId,
        kind,
        listId,
        tag,
        hideBoosts: effectiveHideBoosts,
        hideReplies: effectiveHideReplies,
        onlyMedia: effectiveOnlyMedia,
        serverExcludeReblogs,
        serverExcludeReplies,
      }),
    [
      sessionId,
      kind,
      listId,
      tag,
      effectiveHideBoosts,
      effectiveHideReplies,
      effectiveOnlyMedia,
      serverExcludeReblogs,
      serverExcludeReplies,
    ],
  );

  const initialCacheEntryRef = useRef(
    !waitingForCapabilities && sessionId && client
      ? timelineCache?.get(cacheKey, timelineVersion)
      : undefined,
  );
  const initialCacheEntry = initialCacheEntryRef.current;

  const [pages, setPages] = useState<Status[][]>(() => initialCacheEntry?.pages ?? []);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const [nextMaxId, setNextMaxId] = useState<string | null>(() => initialCacheEntry?.nextMaxId ?? null);
  const [queuedNew, setQueuedNew] = useState<Status[]>(() => initialCacheEntry?.queuedNew ?? []);
  const [loading, setLoading] = useState(() => !initialCacheEntry);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastFailedMaxIdRef = useRef<string | undefined>(undefined);
  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const prevIdentityRef = useRef({ client, kind, listId, tag });
  const hasLoadedRef = useRef(Boolean(initialCacheEntry));
  const hydratedCacheRef = useRef<{ key: string; version: number } | null>(
    initialCacheEntry ? { key: cacheKey, version: timelineVersion } : null,
  );
  const [kbdSelectedId, setKbdSelectedId] = useState<string | null>(
    () => initialCacheEntry?.kbdSelectedId ?? null,
  );
  const [disclosureToggle, setDisclosureToggle] = useState<{
    statusId: string;
    seq: number;
  } | null>(null);
  const [tagFollowing, setTagFollowing] = useState<boolean | null>(null);
  const [tagBusy, setTagBusy] = useState(false);
  const activeTagRef = useRef<string | undefined>(tag);
  activeTagRef.current = tag;
  const pendingShortcutActionsRef = useRef<Set<string>>(new Set());

  const loadedIndexRef = useRef<MutableLoadedStatusIndex>(
    createMutableLoadedStatusIndexFromPages(initialCacheEntry?.pages ?? []),
  );
  const [loadedIndex, setLoadedIndex] = useState<LoadedStatusIndex>(() =>
    snapshotLoadedStatusIndex(loadedIndexRef.current),
  );
  const syncLoadedIndexSnapshot = useCallback(() => {
    setLoadedIndex(snapshotLoadedStatusIndex(loadedIndexRef.current));
  }, []);
  const queuedIdsRef = useRef<Set<string>>(
    new Set(initialCacheEntry?.queuedNew.map((s) => s.id) ?? []),
  );
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const pendingScrollIdRef = useRef<string | null>(null);
  const homeObserverRef = useRef<IntersectionObserver | null>(null);
  const cardElementToIdRef = useRef<Map<Element, string>>(new Map());
  const visibleStatusIdsRef = useRef<Set<string>>(new Set());
  const unreadDividerRef = useRef<HTMLDivElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const resumeBannerRef = useRef<HTMLDivElement | null>(null);
  const pendingBannerFocusRef = useRef<PendingBannerFocus>(null);
  const [resumeMarkerId, setResumeMarkerId] = useState<string | null>(() =>
    isHomeMarkerEnabled ? (homeLastReadId ?? null) : null,
  );
  const [resumeBannerDismissed, setResumeBannerDismissed] = useState(false);
  const [jumpingToLastRead, setJumpingToLastRead] = useState(false);
  const [pendingJumpTargetId, setPendingJumpTargetId] = useState<string | null>(null);
  const homeMarkerSessionRef = useRef<string>(sessionId);
  const userAdvancedMarkerRef = useRef(false);
  const hasUserScrolledRef = useRef(false);
  const latestKnownMarkerRef = useRef<string | null>(
    isHomeMarkerEnabled ? (homeLastReadId ?? null) : null,
  );
  const pendingHomeMarkerRef = useRef<string | null>(null);
  const homeMarkerTimerRef = useRef<number | null>(null);

  const registerCardRef = useCallback((statusId: string, el: HTMLElement | null) => {
    const prevEl = cardRefs.current.get(statusId);
    if (prevEl && prevEl !== el) {
      homeObserverRef.current?.unobserve(prevEl);
      cardElementToIdRef.current.delete(prevEl);
      visibleStatusIdsRef.current.delete(statusId);
    }
    if (el) {
      cardRefs.current.set(statusId, el);
      cardElementToIdRef.current.set(el, statusId);
      homeObserverRef.current?.observe(el);
    } else {
      cardRefs.current.delete(statusId);
      visibleStatusIdsRef.current.delete(statusId);
    }
  }, []);
  const filterOptsRef = useRef({
    hideBoosts: effectiveHideBoosts,
    hideReplies: effectiveHideReplies,
    onlyMedia: effectiveOnlyMedia,
  });
  filterOptsRef.current = {
    hideBoosts: effectiveHideBoosts,
    hideReplies: effectiveHideReplies,
    onlyMedia: effectiveOnlyMedia,
  };

  const load = useCallback(
    async (maxId?: string) => {
      if (!client) return;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const reqId = ++requestSeqRef.current;
      if (maxId) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const page = await client.getTimelinePage(kind, {
          max_id: maxId,
          listId,
          tag,
          limit: 30,
          exclude_reblogs: serverExcludeReblogs ? true : undefined,
          exclude_replies: serverExcludeReplies ? true : undefined,
          only_media: effectiveOnlyMedia ? true : undefined,
          signal: controller.signal,
        });
        if (controller.signal.aborted || requestSeqRef.current !== reqId) return;
        hasLoadedRef.current = true;
        setNextMaxId(page.nextMaxId);
        if (!maxId) {
          loadedIndexRef.current = createMutableLoadedStatusIndex(page.items);
          syncLoadedIndexSnapshot();
          setPages(page.items.length > 0 ? [page.items] : []);
          queuedIdsRef.current.clear();
          setQueuedNew([]);
          setKbdSelectedId(null);
        } else {
          const fresh = page.items.filter((s) => !loadedIndexRef.current.statusIds.has(s.id));
          if (fresh.length > 0) {
            addStatusesToLoadedIndex(loadedIndexRef.current, fresh);
            syncLoadedIndexSnapshot();
            setPages((prev) => [...prev, fresh]);
          }
        }
        lastFailedMaxIdRef.current = undefined;
      } catch (err) {
        if (controller.signal.aborted || isAbortError(err) || requestSeqRef.current !== reqId) return;
        lastFailedMaxIdRef.current = maxId;
        setError(err instanceof Error ? err.message : 'Unable to load timeline');
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        if (!controller.signal.aborted && requestSeqRef.current === reqId) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [client, kind, listId, tag, serverExcludeReblogs, serverExcludeReplies, effectiveOnlyMedia],
  );

  useEffect(() => {
    const prev = prevIdentityRef.current;
    const identityChanged =
      prev.client !== client ||
      prev.kind !== kind ||
      prev.listId !== listId ||
      prev.tag !== tag;
    prevIdentityRef.current = { client, kind, listId, tag };

    if (waitingForCapabilities) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      if (client) setLoading(true);
      return () => {
        requestSeqRef.current += 1;
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
      };
    }

    if (
      !identityChanged &&
      hydratedCacheRef.current &&
      hydratedCacheRef.current.key === cacheKey &&
      hydratedCacheRef.current.version === timelineVersion
    ) {
      return () => {
        requestSeqRef.current += 1;
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
      };
    }

    if (identityChanged || !hasLoadedRef.current) {
      const cached = sessionId && client ? timelineCache?.get(cacheKey, timelineVersion) : undefined;
      if (cached) {
        hasLoadedRef.current = true;
        hydratedCacheRef.current = { key: cacheKey, version: timelineVersion };
        loadedIndexRef.current = createMutableLoadedStatusIndexFromPages(cached.pages);
        syncLoadedIndexSnapshot();
        setPages(cached.pages);
        setNextMaxId(cached.nextMaxId);
        queuedIdsRef.current = new Set(cached.queuedNew.map((s) => s.id));
        setQueuedNew(cached.queuedNew);
        setKbdSelectedId(cached.kbdSelectedId);
        setError(null);
        setLoading(false);
        lastFailedMaxIdRef.current = undefined;
        return () => {
          requestSeqRef.current += 1;
          abortControllerRef.current?.abort();
          abortControllerRef.current = null;
        };
      }
    }

    hydratedCacheRef.current = null;
    if (identityChanged) {
      hasLoadedRef.current = false;
      loadedIndexRef.current = createMutableLoadedStatusIndex();
      syncLoadedIndexSnapshot();
      setPages([]);
      setNextMaxId(null);
      queuedIdsRef.current.clear();
      setQueuedNew([]);
      setKbdSelectedId(null);
      setError(null);
      lastFailedMaxIdRef.current = undefined;
    }

    void load();
    return () => {
      requestSeqRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, [
    client,
    sessionId,
    kind,
    listId,
    tag,
    cacheKey,
    load,
    timelineCache,
    timelineVersion,
    waitingForCapabilities,
  ]);

  useEffect(() => {
    if (!timelineCache || !sessionId || !client || !hasLoadedRef.current || loading || waitingForCapabilities) {
      return;
    }
    if (error && pages.length === 0) return;
    timelineCache.set(cacheKey, {
      pages,
      nextMaxId,
      queuedNew,
      kbdSelectedId,
      timelineVersion,
      savedAt: Date.now(),
    });
  }, [
    timelineCache,
    sessionId,
    client,
    cacheKey,
    pages,
    nextMaxId,
    queuedNew,
    kbdSelectedId,
    loading,
    error,
    waitingForCapabilities,
    timelineVersion,
  ]);

  const flatStatuses = useMemo(() => pages.flat(), [pages]);
  const orderedStatusIds = useMemo(() => flatStatuses.map((s) => s.id), [flatStatuses]);
  const orderedStatusIdsRef = useRef<string[]>(orderedStatusIds);
  orderedStatusIdsRef.current = orderedStatusIds;

  const resumeTarget = useMemo(
    () =>
      isHomeMarkerEnabled
        ? resolveHomeResumeTarget(flatStatuses, resumeMarkerId)
        : {
            unreadCount: 0,
            dividerAnchorId: null,
            exactMatch: false,
            isMarkerOlderThanLoaded: false,
            oldestUnreadId: null,
          },
    [isHomeMarkerEnabled, flatStatuses, resumeMarkerId],
  );

  const showResumeBanner =
    isHomeMarkerEnabled && !loading && !resumeBannerDismissed && resumeTarget.unreadCount > 0;
  const showResumeBannerRef = useRef(showResumeBanner);
  showResumeBannerRef.current = showResumeBanner;
  const unreadDividerStatusId =
    isHomeMarkerEnabled && !loading ? resumeTarget.dividerAnchorId : null;

  const flushPendingHomeMarker = useCallback(() => {
    if (homeMarkerTimerRef.current !== null) {
      window.clearTimeout(homeMarkerTimerRef.current);
      homeMarkerTimerRef.current = null;
    }
    const pendingId = pendingHomeMarkerRef.current;
    if (!pendingId || !isHomeMarkerEnabled) return;
    pendingHomeMarkerRef.current = null;
    saveHomeMarker?.(pendingId);
  }, [isHomeMarkerEnabled, saveHomeMarker]);

  const scheduleHomeMarkerUpdate = useCallback(
    (candidateId: string) => {
      if (!isHomeMarkerEnabled || !candidateId) return;
      const baseline = pendingHomeMarkerRef.current ?? latestKnownMarkerRef.current;
      if (!isNewerStatusId(candidateId, baseline, orderedStatusIdsRef.current)) {
        return;
      }
      latestKnownMarkerRef.current = candidateId;
      pendingHomeMarkerRef.current = candidateId;
      userAdvancedMarkerRef.current = true;
      if (homeMarkerTimerRef.current !== null) {
        window.clearTimeout(homeMarkerTimerRef.current);
      }
      homeMarkerTimerRef.current = window.setTimeout(() => {
        homeMarkerTimerRef.current = null;
        const toFlush = pendingHomeMarkerRef.current;
        if (!toFlush) return;
        pendingHomeMarkerRef.current = null;
        saveHomeMarker?.(toFlush);
      }, HOME_MARKER_DEBOUNCE_MS);
    },
    [isHomeMarkerEnabled, saveHomeMarker],
  );

  const evaluateVisibleHomeMarker = useCallback(() => {
    if (!isHomeMarkerEnabled) return;
    if (showResumeBannerRef.current && !hasUserScrolledRef.current) return;
    const visible = visibleStatusIdsRef.current;
    if (visible.size === 0) return;
    for (const id of orderedStatusIdsRef.current) {
      if (visible.has(id)) {
        scheduleHomeMarkerUpdate(id);
        return;
      }
    }
  }, [isHomeMarkerEnabled, scheduleHomeMarkerUpdate]);

  // Keep Home resume anchor in sync with session changes and async server marker hydration
  useEffect(() => {
    if (!isHomeMarkerEnabled) {
      setResumeMarkerId(null);
      setResumeBannerDismissed(false);
      setPendingJumpTargetId(null);
      pendingBannerFocusRef.current = null;
      latestKnownMarkerRef.current = null;
      pendingHomeMarkerRef.current = null;
      if (homeMarkerTimerRef.current !== null) {
        window.clearTimeout(homeMarkerTimerRef.current);
        homeMarkerTimerRef.current = null;
      }
      return;
    }

    if (homeMarkerSessionRef.current !== sessionId) {
      homeMarkerSessionRef.current = sessionId;
      userAdvancedMarkerRef.current = false;
      hasUserScrolledRef.current = false;
      pendingHomeMarkerRef.current = null;
      if (homeMarkerTimerRef.current !== null) {
        window.clearTimeout(homeMarkerTimerRef.current);
        homeMarkerTimerRef.current = null;
      }
      latestKnownMarkerRef.current = homeLastReadId ?? null;
      setResumeMarkerId(homeLastReadId ?? null);
      setResumeBannerDismissed(false);
      setPendingJumpTargetId(null);
      pendingBannerFocusRef.current = null;
      return;
    }

    if (
      homeLastReadId &&
      isNewerStatusId(homeLastReadId, latestKnownMarkerRef.current, orderedStatusIdsRef.current)
    ) {
      latestKnownMarkerRef.current = homeLastReadId;
    }

    if (!userAdvancedMarkerRef.current) {
      setResumeMarkerId(homeLastReadId ?? null);
    }
  }, [isHomeMarkerEnabled, sessionId, homeLastReadId]);

  // Observe visible status cards for debounced monotonic Home marker updates
  useEffect(() => {
    if (!isHomeMarkerEnabled || typeof IntersectionObserver === 'undefined') {
      homeObserverRef.current?.disconnect();
      homeObserverRef.current = null;
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        let changed = false;
        for (const entry of entries) {
          const statusId = cardElementToIdRef.current.get(entry.target);
          if (!statusId) continue;
          if (entry.isIntersecting) {
            if (!visibleStatusIdsRef.current.has(statusId)) {
              visibleStatusIdsRef.current.add(statusId);
              changed = true;
            }
          } else if (visibleStatusIdsRef.current.delete(statusId)) {
            changed = true;
          }
        }
        if (changed) {
          evaluateVisibleHomeMarker();
        }
      },
      { threshold: 0.1 },
    );

    homeObserverRef.current = observer;
    for (const [statusId, el] of cardRefs.current.entries()) {
      cardElementToIdRef.current.set(el, statusId);
      observer.observe(el);
    }

    const onScroll = () => {
      if (!hasUserScrolledRef.current) {
        hasUserScrolledRef.current = true;
        evaluateVisibleHomeMarker();
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', onScroll);
      observer.disconnect();
      if (homeObserverRef.current === observer) {
        homeObserverRef.current = null;
      }
      visibleStatusIdsRef.current.clear();
    };
  }, [isHomeMarkerEnabled, evaluateVisibleHomeMarker]);

  // Flush pending Home marker updates when tab becomes hidden or component unmounts
  useEffect(() => {
    if (!isHomeMarkerEnabled) return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingHomeMarker();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flushPendingHomeMarker();
    };
  }, [isHomeMarkerEnabled, flushPendingHomeMarker]);

  const isFocusInBannerOrBody = useCallback(() => {
    if (typeof document === 'undefined') return false;
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) {
      return true;
    }
    return Boolean(resumeBannerRef.current?.contains(active));
  }, []);

  const applyPendingBannerFocus = useCallback(
    (pendingFocus: Exclude<PendingBannerFocus, null>, resolvedTargetEl?: HTMLElement | null) => {
      if (pendingFocus.kind === 'divider') {
        if (!focusWithoutScroll(resolvedTargetEl ?? unreadDividerRef.current)) {
          focusWithoutScroll(headingRef.current);
        }
        return;
      }
      if (pendingFocus.kind === 'status') {
        const cardEl = resolvedTargetEl ?? cardRefs.current.get(pendingFocus.statusId);
        if (!focusStatusCardTarget(cardEl)) {
          focusWithoutScroll(headingRef.current);
        }
        return;
      }
      focusWithoutScroll(headingRef.current);
    },
    [],
  );

  // Transfer keyboard focus cleanly when the Home resume banner unmounts
  useLayoutEffect(() => {
    if (showResumeBanner) return;
    const pendingFocus = pendingBannerFocusRef.current;
    if (!pendingFocus) return;
    if (pendingJumpTargetId && pendingFocus.kind !== 'heading') return;

    pendingBannerFocusRef.current = null;
    if (!isFocusInBannerOrBody()) return;
    applyPendingBannerFocus(pendingFocus);
  }, [showResumeBanner, pendingJumpTargetId, isFocusInBannerOrBody, applyPendingBannerFocus]);

  // Execute pending smooth scroll after Jump to last read mounts target chunk / divider
  useEffect(() => {
    if (!pendingJumpTargetId) return;
    const dividerEl =
      pendingJumpTargetId === '__divider__' ? unreadDividerRef.current : null;
    const targetEl =
      dividerEl ??
      (pendingJumpTargetId !== '__divider__' ? cardRefs.current.get(pendingJumpTargetId) : null);
    if (targetEl) {
      setPendingJumpTargetId(null);
      targetEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const pendingFocus = pendingBannerFocusRef.current;
      if (pendingFocus) {
        pendingBannerFocusRef.current = null;
        if (isFocusInBannerOrBody()) {
          applyPendingBannerFocus(pendingFocus, targetEl);
        }
      }
    } else if (!showResumeBanner) {
      setPendingJumpTargetId(null);
      const pendingFocus = pendingBannerFocusRef.current;
      if (pendingFocus) {
        pendingBannerFocusRef.current = null;
        if (isFocusInBannerOrBody()) {
          focusWithoutScroll(headingRef.current);
        }
      }
    }
  }, [
    pendingJumpTargetId,
    pages,
    unreadDividerStatusId,
    showResumeBanner,
    isFocusInBannerOrBody,
    applyPendingBannerFocus,
  ]);

  const handleMarkAllRead = useCallback(() => {
    if (!isHomeMarkerEnabled) return;
    if (homeMarkerTimerRef.current !== null) {
      window.clearTimeout(homeMarkerTimerRef.current);
      homeMarkerTimerRef.current = null;
    }
    pendingHomeMarkerRef.current = null;
    const newestId = orderedStatusIdsRef.current[0];
    userAdvancedMarkerRef.current = true;
    hasUserScrolledRef.current = true;
    if (isFocusInBannerOrBody()) {
      pendingBannerFocusRef.current = { kind: 'heading' };
    }
    setResumeBannerDismissed(true);
    setResumeMarkerId(null);
    setPendingJumpTargetId(null);
    if (newestId) {
      latestKnownMarkerRef.current = newestId;
      saveHomeMarker?.(newestId);
    }
    announce('Marked all Home posts as read');
  }, [isHomeMarkerEnabled, saveHomeMarker, announce, isFocusInBannerOrBody]);

  const handleJumpToLastRead = useCallback(async () => {
    if (!isHomeMarkerEnabled || !client || jumpingToLastRead || !resumeMarkerId) return;
    const focusStartedInBannerOrBody = isFocusInBannerOrBody();
    hasUserScrolledRef.current = true;
    userAdvancedMarkerRef.current = true;

    const currentFlat = pagesRef.current.flat();
    let target = resolveHomeResumeTarget(currentFlat, resumeMarkerId);

    if (target.dividerAnchorId) {
      if (focusStartedInBannerOrBody) {
        pendingBannerFocusRef.current = { kind: 'divider' };
      }
      setResumeBannerDismissed(true);
      if (unreadDividerRef.current) {
        unreadDividerRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } else {
        setPendingJumpTargetId('__divider__');
      }
      return;
    }

    if (!target.isMarkerOlderThanLoaded || !nextMaxId) {
      setResumeBannerDismissed(true);
      if (target.oldestUnreadId) {
        if (focusStartedInBannerOrBody) {
          pendingBannerFocusRef.current = { kind: 'status', statusId: target.oldestUnreadId };
        }
        const el = cardRefs.current.get(target.oldestUnreadId);
        if (el) {
          el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        } else {
          setPendingJumpTargetId(target.oldestUnreadId);
        }
      } else if (focusStartedInBannerOrBody) {
        pendingBannerFocusRef.current = { kind: 'heading' };
      }
      return;
    }

    setJumpingToLastRead(true);
    let cursorMaxId: string | null = nextMaxId;
    let accumulated = [...currentFlat];
    let fetchedPages = 0;

    try {
      while (cursorMaxId && fetchedPages < MAX_HOME_JUMP_PAGES) {
        fetchedPages += 1;
        const page = await client.getTimelinePage('home', {
          max_id: cursorMaxId,
          limit: 30,
          exclude_reblogs: serverExcludeReblogs ? true : undefined,
          exclude_replies: serverExcludeReplies ? true : undefined,
          only_media: effectiveOnlyMedia ? true : undefined,
        });
        cursorMaxId = page.nextMaxId;
        setNextMaxId(page.nextMaxId);
        const fresh = page.items.filter((s) => !loadedIndexRef.current.statusIds.has(s.id));
        if (fresh.length > 0) {
          addStatusesToLoadedIndex(loadedIndexRef.current, fresh);
          syncLoadedIndexSnapshot();
          setPages((prev) => [...prev, fresh]);
          accumulated = [...accumulated, ...fresh];
        }
        target = resolveHomeResumeTarget(accumulated, resumeMarkerId);
        if (target.dividerAnchorId || !target.isMarkerOlderThanLoaded || page.items.length === 0) {
          break;
        }
      }
    } catch {
      // Stop intermediate page fetches on error and fall back to oldest loaded post
    } finally {
      setJumpingToLastRead(false);
    }

    const shouldTransferFocus = focusStartedInBannerOrBody && isFocusInBannerOrBody();
    setResumeBannerDismissed(true);
    if (target.dividerAnchorId && target.exactMatch) {
      if (shouldTransferFocus) {
        pendingBannerFocusRef.current = { kind: 'divider' };
      }
      setPendingJumpTargetId('__divider__');
    } else if (target.oldestUnreadId) {
      if (shouldTransferFocus) {
        pendingBannerFocusRef.current = { kind: 'status', statusId: target.oldestUnreadId };
      }
      // Saved status was deleted or falls beyond the 5-page cap: scroll to oldest loaded post above it
      setPendingJumpTargetId(target.oldestUnreadId);
      if (!target.exactMatch) {
        announce('Last read post is no longer available; scrolled to the oldest loaded unread post');
      }
    } else if (shouldTransferFocus) {
      pendingBannerFocusRef.current = { kind: 'heading' };
    }
  }, [
    isHomeMarkerEnabled,
    client,
    jumpingToLastRead,
    resumeMarkerId,
    nextMaxId,
    serverExcludeReblogs,
    serverExcludeReplies,
    effectiveOnlyMedia,
    syncLoadedIndexSnapshot,
    announce,
    isFocusInBannerOrBody,
  ]);

  const handleRefresh = useCallback(() => {
    if (isHomeMarkerEnabled) {
      flushPendingHomeMarker();
      userAdvancedMarkerRef.current = false;
      hasUserScrolledRef.current = false;
      setResumeBannerDismissed(false);
      setResumeMarkerId(latestKnownMarkerRef.current);
      setPendingJumpTargetId(null);
    }
    hydratedCacheRef.current = null;
    timelineCache?.delete(cacheKey);
    window.scrollTo({ top: 0, behavior: 'auto' });
    void load();
  }, [isHomeMarkerEnabled, flushPendingHomeMarker, timelineCache, cacheKey, load]);

  // Load follow state when viewing a #hashtag timeline
  useEffect(() => {
    if (kind !== 'tag' || !tag || !client?.isAuthenticated) {
      setTagFollowing(null);
      return;
    }
    let cancelled = false;
    void client
      .getTag(tag)
      .then((info) => {
        if (!cancelled) setTagFollowing(Boolean(info?.following));
      })
      .catch(() => {
        if (!cancelled) setTagFollowing(null);
      });
    return () => {
      cancelled = true;
    };
  }, [client, kind, tag]);

  const replaceStatusInPages = useCallback((updated: Status) => {
    const unwrapped = updated.reblog ?? updated;
    setPages((prev) =>
      mapStatusPages(prev, (s) =>
        s.id === unwrapped.id
          ? unwrapped
          : s.reblog?.id === unwrapped.id
            ? { ...s, reblog: unwrapped }
            : s,
      ),
    );
  }, []);

  const handleToggleFollowTag = async () => {
    if (!client?.isAuthenticated || !tag || tagBusy) return;
    const targetTag = tag;
    const prevFollowing = tagFollowing;
    const nextState = !prevFollowing;
    setTagFollowing(nextState);
    setTagBusy(true);
    try {
      const updated = await client.followTag(targetTag, nextState);
      const resolved = Boolean(updated.following ?? nextState);
      if (activeTagRef.current === targetTag) {
        setTagFollowing(resolved);
      }
      announce(resolved ? `Followed #${targetTag}` : `Unfollowed #${targetTag}`);
    } catch (err) {
      if (activeTagRef.current === targetTag) {
        setTagFollowing(prevFollowing);
      }
      announce(err instanceof Error ? err.message : `Could not update #${targetTag}`);
    } finally {
      setTagBusy(false);
    }
  };

  // Live streaming for Home (shared user stream) / Local / Federated on real servers
  useEffect(() => {
    const handleEvent = (ev: { type: StreamEventType; payload: unknown }) => {
      if (ev.type === 'update') {
        const incoming = ev.payload as Status;
        if (!matchesTimelineFilters(incoming, filterOptsRef.current)) return;
        if (isStatusInLoadedIndex(incoming, loadedIndexRef.current)) return;
        if (prefs.newPostsBehavior === 'auto') {
          addStatusesToLoadedIndex(loadedIndexRef.current, [incoming]);
          syncLoadedIndexSnapshot();
          setPages((prev) => prependStatusesToPages(prev, [incoming], MAX_SINGLE_CHUNK));
        } else {
          if (queuedIdsRef.current.has(incoming.id)) return;
          queuedIdsRef.current.add(incoming.id);
          while (queuedIdsRef.current.size > MAX_QUEUED_NEW_STATUSES) {
            const oldestId = queuedIdsRef.current.values().next().value;
            if (oldestId === undefined) break;
            queuedIdsRef.current.delete(oldestId);
          }
          setQueuedNew((prev) => {
            const next = [incoming, ...prev];
            if (next.length <= MAX_QUEUED_NEW_STATUSES) return next;
            const trimmed = next.slice(0, MAX_QUEUED_NEW_STATUSES);
            for (let i = MAX_QUEUED_NEW_STATUSES; i < next.length; i += 1) {
              queuedIdsRef.current.delete(next[i].id);
            }
            return trimmed;
          });
        }
      } else if (ev.type === 'status.update') {
        const edited = ev.payload as Status;
        setPages((prev) =>
          mapStatusPages(prev, (s) =>
            s.id === edited.id ? edited : s.reblog?.id === edited.id ? { ...s, reblog: edited } : s,
          ),
        );
      } else if (ev.type === 'delete') {
        const deletedId = String(ev.payload);
        if (removeStatusIdFromLoadedIndex(loadedIndexRef.current, deletedId)) {
          syncLoadedIndexSnapshot();
        }
        setPages((prev) =>
          filterStatusPages(prev, (s) => s.id !== deletedId && s.reblog?.id !== deletedId).pages,
        );
        if (queuedIdsRef.current.delete(deletedId)) {
          setQueuedNew((prev) => prev.filter((s) => s.id !== deletedId));
        }
      }
    };

    if (kind === 'home') {
      return subscribeUserStream(handleEvent);
    }
    if (!client?.connectStream || !prefs.streamingEnabled || !capabilitiesReady) return;
    if (kind !== 'local' && kind !== 'federated') return;
    const stream = kind === 'local' ? 'public:local' : 'public';
    return client.connectStream(stream, handleEvent);
  }, [client, kind, subscribeUserStream, prefs.streamingEnabled, prefs.newPostsBehavior, capabilitiesReady]);

  // Increment reply counts in-place without reloading the timeline or losing scroll position
  useEffect(() => {
    return subscribeReplyCreated(({ inReplyToId }) => {
      setPages((prev) =>
        mapStatusPages(prev, (s) => {
          if (s.id === inReplyToId) {
            return { ...s, replies_count: s.replies_count + 1 };
          }
          if (s.reblog?.id === inReplyToId) {
            return { ...s, reblog: { ...s.reblog, replies_count: s.reblog.replies_count + 1 } };
          }
          return s;
        }),
      );
    });
  }, [subscribeReplyCreated]);

  const loadMoreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!prefs.infiniteScroll || !nextMaxId || loading || loadingMore) return;
    const el = loadMoreRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void load(nextMaxId);
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [prefs.infiniteScroll, nextMaxId, loading, loadingMore, load]);

  const pageChunks = useMemo(
    () =>
      buildTimelinePageChunks(pages, {
        groupBoosts: prefs.groupBoosts && !isSavedCollection,
        hideBoosts: effectiveHideBoosts,
        hideReplies: effectiveHideReplies,
        onlyMedia: effectiveOnlyMedia,
      }),
    [pages, prefs.groupBoosts, isSavedCollection, effectiveHideBoosts, effectiveHideReplies, effectiveOnlyMedia],
  );

  const hasEntries = pageChunks.length > 0;

  const selectableStatuses = useMemo(() => {
    const out: Status[] = [];
    for (const chunk of pageChunks) {
      for (const entry of chunk.entries) {
        if (entry.type === 'status') out.push(entry.status);
      }
    }
    return out;
  }, [pageChunks]);

  useEffect(() => {
    const pendingId = pendingScrollIdRef.current;
    if (!pendingId || pendingId !== kbdSelectedId) return;
    const el = cardRefs.current.get(pendingId);
    if (el) {
      pendingScrollIdRef.current = null;
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [kbdSelectedId, pageChunks]);

  // Non-character timeline keys (Escape, Enter) remain active even when character shortcuts are disabled
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableShortcutTarget(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        setKbdSelectedId(null);
        return;
      }
      if (e.key === 'Enter' && kbdSelectedId) {
        const st = selectableStatuses.find((s) => s.id === kbdSelectedId);
        if (st) {
          e.preventDefault();
          const actual = st.reblog ?? st;
          openInspector({ kind: 'thread', statusId: actual.id });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectableStatuses, kbdSelectedId, openInspector]);

  // Vim-like single-character keyboard shortcuts for timeline reading (j/k/o/r/f/b/d/l/x/q)
  useCharacterShortcut((e) => {
    if (isOverlayModalOpen() || isNavigationChordPending()) return;
    if (selectableStatuses.length === 0) return;

    const currentIdx = kbdSelectedId
      ? selectableStatuses.findIndex((s) => s.id === kbdSelectedId)
      : -1;

    if (e.key === 'j') {
      e.preventDefault();
      const nextIdx = Math.min(selectableStatuses.length - 1, currentIdx + 1);
      const nextId = selectableStatuses[nextIdx]?.id ?? null;
      setKbdSelectedId(nextId);
      if (nextId) {
        const el = cardRefs.current.get(nextId);
        if (el) {
          pendingScrollIdRef.current = null;
          el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        } else {
          pendingScrollIdRef.current = nextId;
        }
      }
    } else if (e.key === 'k') {
      e.preventDefault();
      const nextIdx = Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1);
      const nextId = selectableStatuses[nextIdx]?.id ?? null;
      setKbdSelectedId(nextId);
      if (nextId) {
        const el = cardRefs.current.get(nextId);
        if (el) {
          pendingScrollIdRef.current = null;
          el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        } else {
          pendingScrollIdRef.current = nextId;
        }
      }
    } else if (currentIdx >= 0 && selectableStatuses[currentIdx]) {
      const st = selectableStatuses[currentIdx];
      const actual = st.reblog ?? st;
      const canBoost =
        actual.visibility !== 'direct' &&
        (actual.visibility !== 'private' || actual.account.id === currentAccount?.id);
      const canQuote =
        capabilities.quoteAuthoring &&
        actual.quote_approval?.current_user !== 'denied' &&
        actual.visibility !== 'private' &&
        actual.visibility !== 'direct';
      if (e.key === 'o') {
        e.preventDefault();
        openInspector({ kind: 'thread', statusId: actual.id });
      } else if (e.key === 'r' && client?.isAuthenticated) {
        e.preventDefault();
        openInspector({ kind: 'thread', statusId: actual.id, focusReply: true });
      } else if (e.key === 'q' && client?.isAuthenticated && canQuote) {
        e.preventDefault();
        openComposer({ quoteStatus: actual });
      } else if (e.key === 'x') {
        if (actual.spoiler_text || (actual.sensitive && actual.media_attachments.length > 0)) {
          e.preventDefault();
          setDisclosureToggle((prev) => ({
            statusId: st.id,
            seq: (prev?.seq ?? 0) + 1,
          }));
        }
      } else if ((e.key === 'd' || e.key === 'l') && client?.isAuthenticated) {
        e.preventDefault();
        if (isOnline === false) {
          announce('You are offline. Reconnect to bookmark posts.');
          return;
        }
        const actionKey = `bookmark:${actual.id}`;
        if (pendingShortcutActionsRef.current.has(actionKey)) return;
        pendingShortcutActionsRef.current.add(actionKey);
        const prevStatus = actual;
        const nextBookmarked = !prevStatus.bookmarked;
        replaceStatusInPages({
          ...prevStatus,
          bookmarked: nextBookmarked,
        });
        void client
          .bookmarkStatus(prevStatus.id, nextBookmarked)
          .then((updated) => {
            replaceStatusInPages(updated);
            notifyStatusMutation({ type: 'updated', status: updated });
            announce(updated.bookmarked ? 'Saved to bookmarks' : 'Removed bookmark');
          })
          .catch((err) => {
            replaceStatusInPages(prevStatus);
            announce(err instanceof Error ? err.message : 'Failed to update bookmark');
          })
          .finally(() => {
            pendingShortcutActionsRef.current.delete(actionKey);
          });
      } else if (e.key === 'f' && client?.isAuthenticated) {
        e.preventDefault();
        if (isOnline === false) {
          announce('You are offline. Reconnect to favorite posts.');
          return;
        }
        const actionKey = `fav:${actual.id}`;
        if (pendingShortcutActionsRef.current.has(actionKey)) return;
        pendingShortcutActionsRef.current.add(actionKey);
        const prevStatus = actual;
        const nextFav = !prevStatus.favourited;
        replaceStatusInPages({
          ...prevStatus,
          favourited: nextFav,
          favourites_count: Math.max(0, prevStatus.favourites_count + (nextFav ? 1 : -1)),
        });
        void client
          .favouriteStatus(prevStatus.id, nextFav)
          .then((updated) => {
            replaceStatusInPages(updated);
            notifyStatusMutation({ type: 'updated', status: updated });
            announce(updated.favourited ? 'Favorited post' : 'Removed favorite');
          })
          .catch((err) => {
            replaceStatusInPages(prevStatus);
            announce(err instanceof Error ? err.message : 'Failed to update favorite');
          })
          .finally(() => {
            pendingShortcutActionsRef.current.delete(actionKey);
          });
      } else if (e.key === 'b' && client?.isAuthenticated && canBoost) {
        e.preventDefault();
        if (isOnline === false) {
          announce('You are offline. Reconnect to boost posts.');
          return;
        }
        const actionKey = `boost:${actual.id}`;
        if (pendingShortcutActionsRef.current.has(actionKey)) return;
        pendingShortcutActionsRef.current.add(actionKey);
        const prevStatus = actual;
        void (async () => {
          try {
            if (!prevStatus.reblogged && prefs.confirmBeforeBoost) {
              const confirmed = await confirm({
                title: 'Boost post?',
                description: `Boost this post by @${prevStatus.account.acct} to your followers?`,
                confirmLabel: 'Boost post',
                tone: 'default',
              });
              if (!confirmed) return;
            }
            const nextBoost = !prevStatus.reblogged;
            replaceStatusInPages({
              ...prevStatus,
              reblogged: nextBoost,
              reblogs_count: Math.max(0, prevStatus.reblogs_count + (nextBoost ? 1 : -1)),
            });
            const updated = await client.reblogStatus(
              prevStatus.id,
              nextBoost,
              nextBoost ? prefs.defaultBoostVisibility : undefined,
            );
            const unwrapped = updated.reblog ?? updated;
            replaceStatusInPages(unwrapped);
            notifyStatusMutation({ type: 'updated', status: unwrapped });
            announce(unwrapped.reblogged ? 'Boosted post' : 'Unboosted post');
          } catch (err) {
            replaceStatusInPages(prevStatus);
            announce(err instanceof Error ? err.message : 'Failed to update boost');
          } finally {
            pendingShortcutActionsRef.current.delete(actionKey);
          }
        })();
      }
    }
  });

  const visibleQueued = useMemo(
    () =>
      filterVisibleQueuedStatuses(queuedNew, loadedIndex, {
        hideBoosts: effectiveHideBoosts,
        hideReplies: effectiveHideReplies,
        onlyMedia: effectiveOnlyMedia,
      }),
    [queuedNew, loadedIndex, effectiveHideBoosts, effectiveHideReplies, effectiveOnlyMedia],
  );

  const queuedOnlyBoosts =
    visibleQueued.length > 0 && visibleQueued.every((s) => Boolean(s.reblog));

  const flushQueued = () => {
    if (visibleQueued.length === 0) {
      queuedIdsRef.current.clear();
      setQueuedNew([]);
      return;
    }
    const toPrepend = [...visibleQueued];
    const onlyBoosts = toPrepend.every((s) => Boolean(s.reblog));
    const fresh = toPrepend.filter((s) => !loadedIndexRef.current.statusIds.has(s.id));
    if (fresh.length > 0) {
      addStatusesToLoadedIndex(loadedIndexRef.current, fresh);
      syncLoadedIndexSnapshot();
      setPages((prev) => prependStatusesToPages(prev, fresh, MAX_SINGLE_CHUNK));
    }
    queuedIdsRef.current.clear();
    setQueuedNew([]);
    if (onlyBoosts && prefs.groupBoosts) {
      announce(
        `Added ${toPrepend.length} new ${toPrepend.length === 1 ? 'boost' : 'boosts'} to the Boosts Carousel`,
      );
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      announce(`Loaded ${toPrepend.length} new ${toPrepend.length === 1 ? 'post' : 'posts'}`);
    }
  };

  const handleUpdate = useCallback((updated: Status) => {
    const actual = updated.reblog ?? updated;
    setPages((prev) =>
      mapStatusPages(prev, (s) =>
        s.id === updated.id
          ? updated
          : s.id === actual.id
            ? actual
            : s.reblog?.id === actual.id
              ? { ...s, reblog: actual }
              : s,
      ),
    );
  }, []);

  const handleDelete = useCallback(
    (deletedId: string) => {
      if (removeStatusIdFromLoadedIndex(loadedIndexRef.current, deletedId)) {
        syncLoadedIndexSnapshot();
      }
      setPages((prev) =>
        filterStatusPages(prev, (s) => s.id !== deletedId && s.reblog?.id !== deletedId).pages,
      );
    },
    [syncLoadedIndexSnapshot],
  );

  const handleHideAccount = useCallback(
    (accountId: string) => {
      const res = filterStatusPages(
        pagesRef.current,
        (s) => s.account.id !== accountId && s.reblog?.account.id !== accountId,
      );
      if (res.removed.length > 0) {
        removeStatusesFromLoadedIndex(loadedIndexRef.current, res.removed);
        syncLoadedIndexSnapshot();
      }
      if (res.changed) {
        pagesRef.current = res.pages;
        setPages(res.pages);
      }
    },
    [syncLoadedIndexSnapshot],
  );

  useEffect(() => {
    if (!subscribeStatusMutation) return;
    return subscribeStatusMutation((ev) => {
      if (ev.type === 'updated') {
        const unwrapped = ev.status.reblog ?? ev.status;
        handleUpdate(unwrapped);
        setQueuedNew((prev) =>
          prev.map((s) =>
            s.id === unwrapped.id
              ? unwrapped
              : s.reblog?.id === unwrapped.id
                ? { ...s, reblog: unwrapped }
                : s,
          ),
        );
      } else if (ev.type === 'deleted') {
        handleDelete(ev.statusId);
        setQueuedNew((prev) =>
          prev.filter((s) => s.id !== ev.statusId && s.reblog?.id !== ev.statusId),
        );
      } else if (ev.type === 'accountHidden') {
        handleHideAccount(ev.accountId);
        setQueuedNew((prev) =>
          prev.filter(
            (s) => s.account.id !== ev.accountId && s.reblog?.account.id !== ev.accountId,
          ),
        );
      }
    });
  }, [subscribeStatusMutation, handleUpdate, handleDelete, handleHideAccount]);

  const handleSelect = useCallback(() => {
    setKbdSelectedId(null);
  }, []);

  const accountState = currentAccount?.state;
  const nonfunctional = accountState && accountState.functional === false;

  const handleClearLensFilters = () => {
    updatePrefs({ hideBoosts: false, hideReplies: false, onlyMedia: false });
    announce('Cleared all timeline filters');
  };

  const emptyStateCopy = useMemo(() => {
    switch (kind) {
      case 'bookmarks':
        return {
          heading: 'No bookmarks yet.',
          detail: 'Bookmark posts to save them here for later reading.',
        };
      case 'favourites':
        return {
          heading: 'No favorites yet.',
          detail: 'Posts you favorite will appear here.',
        };
      case 'home':
        return {
          heading: 'Your Home timeline is quiet right now.',
          detail: 'Follow more accounts or check back later for new posts.',
        };
      case 'local':
        return {
          heading: 'No recent local posts.',
          detail: 'Public posts from people on this server will appear here.',
        };
      case 'federated':
        return {
          heading: 'No recent federated posts.',
          detail: 'Public posts from connected servers will appear here.',
        };
      case 'list':
        return {
          heading: 'No posts in this list yet.',
          detail: 'Posts from accounts in this list will appear here.',
        };
      case 'tag': {
        const hashLabel = tag ? `#${tag}` : 'this hashtag';
        return {
          heading: `No recent posts for ${hashLabel}.`,
          detail: `Check back later for new posts tagged with ${hashLabel}.`,
        };
      }
    }
  }, [kind, tag]);

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 ref={headingRef} tabIndex={-1} className="center-header-title">
            {title}
          </h1>
          {subtitle && <div className="center-header-subtitle">{subtitle}</div>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {kind === 'tag' && tag && client?.isAuthenticated && tagFollowing !== null && (
            <button
              type="button"
              className={`btn btn-sm ${tagFollowing ? '' : 'btn-primary'} ${tagBusy ? 'is-pending' : ''}`.trim()}
              disabled={tagBusy}
              aria-busy={tagBusy || undefined}
              onClick={() => void handleToggleFollowTag()}
            >
              {tagFollowing ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
              {tagFollowing ? 'Following' : 'Follow'}
            </button>
          )}
          {kind === 'home' && client?.isAuthenticated && prefs.catchupEnabled && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => navigate({ view: 'catchup' })}
              aria-label="Open Catch-up digest"
            >
              <Clock size={14} aria-hidden="true" />
              Catch-up
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleRefresh}
            disabled={loading}
            aria-label="Refresh timeline"
          >
            <RefreshCw size={14} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </header>

      <OfflineBanner />

      {!isSavedCollection && <ActiveFilterBar />}

      {/* Mastodon 5.0 AccountState warning banner */}
      {nonfunctional && (
        <div className="state-banner" role="alert">
          <AlertCircle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Account setup incomplete</strong>
            <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
              {!accountState.confirmed
                ? 'Please confirm your email address to unlock full posting and interaction.'
                : !accountState.approved
                  ? 'Your registration is awaiting server moderator approval.'
                  : accountState.error || 'Some account actions are currently restricted.'}
            </div>
          </div>
        </div>
      )}

      {showResumeBanner && (
        <div
          ref={resumeBannerRef}
          className="home-resume-banner"
          role="region"
          aria-label="Unread posts since your last visit"
        >
          <div className="home-resume-banner-info">
            <Bookmark size={16} aria-hidden="true" className="home-resume-banner-icon" />
            <span className="home-resume-banner-text">
              {resumeTarget.unreadCount}
              {resumeTarget.isMarkerOlderThanLoaded && nextMaxId ? '+' : ''} unread{' '}
              {resumeTarget.unreadCount === 1 && !resumeTarget.isMarkerOlderThanLoaded
                ? 'post'
                : 'posts'}{' '}
              since your last visit
            </span>
          </div>
          <div className="home-resume-banner-actions">
            <button
              type="button"
              className="home-resume-jump-btn"
              disabled={jumpingToLastRead}
              onClick={() => void handleJumpToLastRead()}
            >
              <span>{jumpingToLastRead ? 'Finding last read…' : 'Jump to last read'}</span>
              <ArrowDown size={13} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="home-resume-mark-btn"
              disabled={jumpingToLastRead}
              onClick={handleMarkAllRead}
            >
              Mark all read
            </button>
          </div>
        </div>
      )}

      <LiveStatus srOnly>
        {visibleQueued.length > 0
          ? `${visibleQueued.length} new ${
              queuedOnlyBoosts
                ? visibleQueued.length === 1
                  ? 'boost'
                  : 'boosts'
                : visibleQueued.length === 1
                  ? 'post'
                  : 'posts'
            } available.`
          : ''}
      </LiveStatus>

      {visibleQueued.length > 0 && (
        <div className="new-posts-bar">
          <button type="button" className="btn btn-primary btn-sm" onClick={flushQueued}>
            <Sparkles size={14} aria-hidden="true" />
            Show {visibleQueued.length} new{' '}
            {queuedOnlyBoosts
              ? visibleQueued.length === 1
                ? 'boost'
                : 'boosts'
              : visibleQueued.length === 1
                ? 'post'
                : 'posts'}
          </button>
        </div>
      )}

      {error && hasEntries && (
        <ViewErrorState
          variant="banner"
          message={error}
          onRetry={() => void load(lastFailedMaxIdRef.current)}
        />
      )}

      {loading ? (
        <StatusSkeleton count={4} showMedia label="Loading posts" />
      ) : error && !hasEntries ? (
        <ViewErrorState
          message={error}
          onRetry={() => void load(lastFailedMaxIdRef.current)}
        />
      ) : !hasEntries ? (
        kind === 'home' && client?.isAuthenticated && !hasActiveLensFilters ? (
          <HomeStarterSuggestions
            heading={emptyStateCopy.heading}
            detail={emptyStateCopy.detail}
          />
        ) : (
          <div className="empty-state">
            {hasActiveLensFilters ? (
              <>
                <p style={{ margin: 0, fontWeight: 600 }}>
                  No posts match your active timeline filters.
                </p>
                <p style={{ marginTop: 6, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                  Clear your active filters to show all posts in this timeline.
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ marginTop: 12 }}
                  onClick={handleClearLensFilters}
                >
                  Clear filters
                </button>
              </>
            ) : (
              <>
                <p style={{ margin: 0, fontWeight: 600 }}>{emptyStateCopy.heading}</p>
                <p style={{ marginTop: 6, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                  {emptyStateCopy.detail}
                </p>
              </>
            )}
          </div>
        )
      ) : (
        <section aria-label={title}>
          {pageChunks.map((chunk) => {
            const inspectedId = inspector?.kind === 'thread' ? inspector.statusId : null;
            const chunkSelectedId =
              kbdSelectedId && chunk.statusIds.has(kbdSelectedId) ? kbdSelectedId : null;
            const chunkInspectedId =
              inspectedId && chunk.actualStatusIds.has(inspectedId) ? inspectedId : null;
            const chunkDividerId =
              unreadDividerStatusId && chunk.statusIds.has(unreadDividerStatusId)
                ? unreadDividerStatusId
                : null;
            const chunkPendingJump = Boolean(
              pendingJumpTargetId &&
                pendingJumpTargetId !== '__divider__' &&
                chunk.statusIds.has(pendingJumpTargetId),
            );
            const chunkDisclosureToggleId =
              disclosureToggle && chunk.statusIds.has(disclosureToggle.statusId)
                ? disclosureToggle.statusId
                : null;
            return (
              <WindowedChunk
                key={chunk.key}
                chunkId={chunk.key}
                itemCount={chunk.entries.length}
                estimatedItemHeight={220}
                forceMounted={Boolean(
                  chunkSelectedId || chunkInspectedId || chunkDividerId || chunkPendingJump,
                )}
              >
                <TimelinePageSection
                  entries={chunk.entries}
                  selectedStatusId={chunkSelectedId}
                  inspectedStatusId={chunkInspectedId}
                  disclosureToggleStatusId={chunkDisclosureToggleId}
                  disclosureToggleSeq={chunkDisclosureToggleId ? disclosureToggle?.seq ?? 0 : 0}
                  unreadDividerStatusId={chunkDividerId}
                  unreadDividerRef={chunkDividerId ? unreadDividerRef : undefined}
                  registerCardRef={registerCardRef}
                  onSelect={handleSelect}
                  onStatusChange={handleUpdate}
                  onStatusDelete={handleDelete}
                  onAccountHidden={handleHideAccount}
                />
              </WindowedChunk>
            );
          })}
        </section>
      )}

      {!loading && nextMaxId && (
        <div ref={loadMoreRef} style={{ padding: 20, textAlign: 'center' }}>
          <button
            type="button"
            className="btn"
            disabled={loadingMore}
            onClick={() => void load(nextMaxId)}
          >
            {loadingMore ? 'Loading older posts…' : 'Load older posts'}
          </button>
        </div>
      )}
    </div>
  );
});
TimelineView.displayName = 'TimelineView';
