import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Plus, RefreshCw, Sparkles } from 'lucide-react';
import { isAbortError, type StreamEventType } from '../api/client';
import type { Status } from '../api/types';
import { useAppActions, useAppCore, useAppOverlays } from '../state/AppContext';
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
import { isEditableShortcutTarget, useCharacterShortcut } from '../utils/useCharacterShortcut';
import { StatusCard } from './StatusCard';
import { BoostsCarousel } from './BoostsCarousel';
import { StatusSkeleton } from './Skeleton';
import { ViewErrorState } from './ViewErrorState';
import { ActiveFilterBar } from './ActiveFilterBar';
import { OfflineBanner } from './OfflineBanner';
import { WindowedChunk } from './WindowedChunk';

export const MAX_QUEUED_NEW_STATUSES = 250;

interface TimelinePageSectionProps {
  entries: TimelineEntry[];
  selectedStatusId: string | null;
  inspectedStatusId: string | null;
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
    registerCardRef,
    onSelect,
    onStatusChange,
    onStatusDelete,
    onAccountHidden,
  }) => (
    <>
      {entries.map((entry) => {
        if (entry.type === 'boosts-carousel') {
          return (
            <BoostsCarousel
              key={entry.key}
              items={entry.items}
              onStatusChange={onStatusChange}
            />
          );
        }
        const actualId = (entry.status.reblog ?? entry.status).id;
        const isHighlighted =
          entry.status.id === selectedStatusId ||
          (inspectedStatusId !== null && inspectedStatusId === actualId);
        return (
          <div
            key={entry.key}
            ref={(el) => registerCardRef(entry.status.id, el)}
          >
            <StatusCard
              status={entry.status}
              selected={isHighlighted}
              onSelect={onSelect}
              onStatusChange={onStatusChange}
              onStatusDelete={onStatusDelete}
              onAccountHidden={onAccountHidden}
            />
          </div>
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

export const TimelineView: React.FC<TimelineViewProps> = ({ kind, title, subtitle, listId, tag }) => {
  const { activeSession, client, capabilities, capabilitiesReady, currentAccount, prefs, timelineVersion, isOnline } =
    useAppCore();
  const {
    updatePrefs,
    openInspector,
    openComposer,
    subscribeUserStream,
    subscribeReplyCreated,
    subscribeStatusMutation,
    announce,
    confirm,
    timelineCache,
  } = useAppActions();
  const { inspector } = useAppOverlays();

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
  const registerCardRef = useCallback((statusId: string, el: HTMLElement | null) => {
    if (el) cardRefs.current.set(statusId, el);
    else cardRefs.current.delete(statusId);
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

  const handleRefresh = useCallback(() => {
    hydratedCacheRef.current = null;
    timelineCache?.delete(cacheKey);
    window.scrollTo({ top: 0, behavior: 'auto' });
    void load();
  }, [timelineCache, cacheKey, load]);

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

  // Vim-like single-character keyboard shortcuts for timeline reading (j/k/o/r/f/b/q)
  useCharacterShortcut((e) => {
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
          <h1 className="center-header-title">{title}</h1>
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
      ) : (
        <section aria-label={title}>
          {pageChunks.map((chunk) => {
            const inspectedId = inspector?.kind === 'thread' ? inspector.statusId : null;
            const chunkSelectedId =
              kbdSelectedId && chunk.statusIds.has(kbdSelectedId) ? kbdSelectedId : null;
            const chunkInspectedId =
              inspectedId && chunk.actualStatusIds.has(inspectedId) ? inspectedId : null;
            return (
              <WindowedChunk
                key={chunk.key}
                chunkId={chunk.key}
                itemCount={chunk.entries.length}
                estimatedItemHeight={220}
                forceMounted={Boolean(chunkSelectedId || chunkInspectedId)}
              >
                <TimelinePageSection
                  entries={chunk.entries}
                  selectedStatusId={chunkSelectedId}
                  inspectedStatusId={chunkInspectedId}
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
};
