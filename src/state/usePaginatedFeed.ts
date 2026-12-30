import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { isAbortError } from '../api/client';
import { extractErrorMessage } from './useAsyncViewState';

export type PaginatedFeedMode = 'refresh' | 'nextPage';

export interface PaginatedFeedPageResult<T, TCursor = string | null> {
  items: T[];
  hasMore: boolean;
  nextCursor?: TCursor;
}

export interface PaginatedFeedFetchContext<TCursor> {
  mode: PaginatedFeedMode;
  cursor: TCursor | undefined;
  signal: AbortSignal;
}

export interface UsePaginatedFeedOptions<T, TCursor = string | null> {
  scopeKey: string;
  deps?: React.DependencyList;
  enabled?: boolean;
  initialCursor?: TCursor;
  getItemKey: (item: T) => string;
  fetchPage: (
    ctx: PaginatedFeedFetchContext<TCursor>,
  ) => Promise<PaginatedFeedPageResult<T, TCursor>>;
  fallbackError?: string;
  loadMoreFallbackError?: string;
  getRefreshDelayMs?: () => number;
  resetOnScopeChange?: boolean;
  onRefreshStart?: () => void;
  onRefreshSuccess?: (result: PaginatedFeedPageResult<T, TCursor>) => void;
  onError?: (message: string, mode: PaginatedFeedMode, err: unknown) => void;
}

export interface UsePaginatedFeedReturn<T> {
  items: T[];
  pages: T[][];
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  initialError: string | null;
  loadMoreError: string | null;
  error: string | null;
  failedMode: PaginatedFeedMode | null;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  retry: () => Promise<void>;
  setItems: React.Dispatch<React.SetStateAction<T[]>>;
  setPages: React.Dispatch<React.SetStateAction<T[][]>>;
  reset: () => void;
}

function dedupePage<T>(
  incoming: T[],
  getItemKey: (item: T) => string,
  existingKeys?: Set<string>,
): T[] {
  const seen = existingKeys ? new Set(existingKeys) : new Set<string>();
  const fresh: T[] = [];
  for (const item of incoming) {
    const key = getItemKey(item);
    if (!seen.has(key)) {
      seen.add(key);
      fresh.push(item);
    }
  }
  return fresh;
}

export function usePaginatedFeed<T, TCursor = string | null>(
  options: UsePaginatedFeedOptions<T, TCursor>,
): UsePaginatedFeedReturn<T> {
  const {
    scopeKey,
    deps = [],
    enabled = true,
    initialCursor,
    getItemKey,
    fetchPage,
    fallbackError = 'Something went wrong',
    loadMoreFallbackError,
    getRefreshDelayMs,
    resetOnScopeChange = true,
  } = options;

  const [pages, setPagesState] = useState<T[][]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(enabled);
  const [loadingMore, setLoadingMore] = useState(false);
  const [initialError, setInitialError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [failedMode, setFailedMode] = useState<PaginatedFeedMode | null>(null);

  const pagesRef = useRef<T[][]>(pages);
  pagesRef.current = pages;
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const loadingMoreRef = useRef(loadingMore);
  loadingMoreRef.current = loadingMore;
  const failedModeRef = useRef<PaginatedFeedMode | null>(failedMode);
  failedModeRef.current = failedMode;
  const cursorRef = useRef<TCursor | undefined>(initialCursor);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);

  const fetchPageRef = useRef(fetchPage);
  fetchPageRef.current = fetchPage;
  const getItemKeyRef = useRef(getItemKey);
  getItemKeyRef.current = getItemKey;
  const initialCursorRef = useRef(initialCursor);
  initialCursorRef.current = initialCursor;
  const fallbackErrorRef = useRef(fallbackError);
  fallbackErrorRef.current = fallbackError;
  const loadMoreFallbackErrorRef = useRef(loadMoreFallbackError);
  loadMoreFallbackErrorRef.current = loadMoreFallbackError;
  const getRefreshDelayMsRef = useRef(getRefreshDelayMs);
  getRefreshDelayMsRef.current = getRefreshDelayMs;
  const resetOnScopeChangeRef = useRef(resetOnScopeChange);
  resetOnScopeChangeRef.current = resetOnScopeChange;
  const onRefreshStartRef = useRef(options.onRefreshStart);
  onRefreshStartRef.current = options.onRefreshStart;
  const onRefreshSuccessRef = useRef(options.onRefreshSuccess);
  onRefreshSuccessRef.current = options.onRefreshSuccess;
  const onErrorRef = useRef(options.onError);
  onErrorRef.current = options.onError;

  const items = useMemo(() => pages.flat(), [pages]);

  const setPages = useCallback<React.Dispatch<React.SetStateAction<T[][]>>>((updater) => {
    setPagesState((prev) => {
      const next = typeof updater === 'function' ? (updater as (p: T[][]) => T[][])(prev) : updater;
      pagesRef.current = next;
      return next;
    });
  }, []);

  const setItems = useCallback<React.Dispatch<React.SetStateAction<T[]>>>((updater) => {
    setPagesState((prev) => {
      const flat = prev.flat();
      const nextItems =
        typeof updater === 'function' ? (updater as (p: T[]) => T[])(flat) : updater;
      const nextPages = nextItems.length > 0 ? [nextItems] : [];
      pagesRef.current = nextPages;
      return nextPages;
    });
  }, []);

  const cancelInFlight = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    abortRef.current?.abort();
    abortRef.current = null;
    reqSeqRef.current += 1;
  }, []);

  const reset = useCallback(() => {
    cancelInFlight();
    pagesRef.current = [];
    cursorRef.current = initialCursorRef.current;
    hasMoreRef.current = false;
    loadingRef.current = false;
    loadingMoreRef.current = false;
    failedModeRef.current = null;
    setPagesState([]);
    setHasMore(false);
    setLoading(false);
    setLoadingMore(false);
    setInitialError(null);
    setLoadMoreError(null);
    setFailedMode(null);
  }, [cancelInFlight]);

  const refresh = useCallback(async () => {
    if (!enabledRef.current) return;
    cancelInFlight();

    const controller = new AbortController();
    abortRef.current = controller;
    const seq = reqSeqRef.current;

    loadingRef.current = true;
    loadingMoreRef.current = false;
    failedModeRef.current = null;
    setLoading(true);
    setLoadingMore(false);
    setInitialError(null);
    setLoadMoreError(null);
    setFailedMode(null);
    onRefreshStartRef.current?.();

    try {
      const result = await fetchPageRef.current({
        mode: 'refresh',
        cursor: initialCursorRef.current,
        signal: controller.signal,
      });
      if (controller.signal.aborted || reqSeqRef.current !== seq) return;

      const deduped = dedupePage(result.items, getItemKeyRef.current);
      const nextPages = deduped.length > 0 ? [deduped] : [];
      pagesRef.current = nextPages;
      cursorRef.current = result.nextCursor;
      hasMoreRef.current = result.hasMore;
      failedModeRef.current = null;

      setPagesState(nextPages);
      setHasMore(result.hasMore);
      setInitialError(null);
      setLoadMoreError(null);
      setFailedMode(null);
      onRefreshSuccessRef.current?.(result);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err) || reqSeqRef.current !== seq) return;
      const message = extractErrorMessage(err, fallbackErrorRef.current);
      failedModeRef.current = 'refresh';
      setInitialError(message);
      setFailedMode('refresh');
      onErrorRef.current?.(message, 'refresh', err);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (reqSeqRef.current === seq) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, [cancelInFlight]);

  const loadMore = useCallback(async () => {
    if (
      !enabledRef.current ||
      loadingRef.current ||
      loadingMoreRef.current ||
      !hasMoreRef.current
    ) {
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);
    if (failedModeRef.current === 'nextPage') {
      failedModeRef.current = null;
      setFailedMode(null);
    }

    try {
      const result = await fetchPageRef.current({
        mode: 'nextPage',
        cursor: cursorRef.current,
        signal: controller.signal,
      });
      if (controller.signal.aborted || reqSeqRef.current !== seq) return;

      const existingKeys = new Set(
        pagesRef.current.flat().map((item) => getItemKeyRef.current(item)),
      );
      const fresh = dedupePage(result.items, getItemKeyRef.current, existingKeys);
      const nextPages = fresh.length > 0 ? [...pagesRef.current, fresh] : pagesRef.current;
      const nextHasMore = result.hasMore && fresh.length > 0;

      pagesRef.current = nextPages;
      if (result.nextCursor !== undefined) {
        cursorRef.current = result.nextCursor;
      }
      hasMoreRef.current = nextHasMore;
      failedModeRef.current = null;

      setPagesState(nextPages);
      setHasMore(nextHasMore);
      setLoadMoreError(null);
      setFailedMode(null);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err) || reqSeqRef.current !== seq) return;
      const message = extractErrorMessage(
        err,
        loadMoreFallbackErrorRef.current ?? fallbackErrorRef.current,
      );
      failedModeRef.current = 'nextPage';
      setLoadMoreError(message);
      setFailedMode('nextPage');
      onErrorRef.current?.(message, 'nextPage', err);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (reqSeqRef.current === seq) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, []);

  const retry = useCallback(async () => {
    if (failedModeRef.current === 'nextPage') {
      await loadMore();
      return;
    }
    await refresh();
  }, [loadMore, refresh]);

  useEffect(() => {
    cancelInFlight();
    cursorRef.current = initialCursorRef.current;
    loadingMoreRef.current = false;
    failedModeRef.current = null;
    setLoadingMore(false);
    setInitialError(null);
    setLoadMoreError(null);
    setFailedMode(null);

    if (resetOnScopeChangeRef.current) {
      pagesRef.current = [];
      hasMoreRef.current = false;
      setPagesState([]);
      setHasMore(false);
    }

    if (!enabled) {
      loadingRef.current = false;
      setLoading(false);
      return;
    }

    const delay = getRefreshDelayMsRef.current?.() ?? 0;
    if (delay > 0) {
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void refresh();
      }, delay);
    } else {
      void refresh();
    }

    return () => {
      cancelInFlight();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, scopeKey, ...deps]);

  return {
    items,
    pages,
    hasMore,
    loading,
    loadingMore,
    initialError,
    loadMoreError,
    error: loadMoreError ?? initialError,
    failedMode,
    refresh,
    loadMore,
    retry,
    setItems,
    setPages,
    reset,
  };
}
