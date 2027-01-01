import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Loader2, RefreshCw, X } from 'lucide-react';
import type { Status } from '../api/types';
import { useAppActions, useAppInspector, useAppSession } from '../state/AppContext';
import {
  CATCHUP_CATEGORY_OPTIONS,
  CATCHUP_SORT_OPTIONS,
  CATCHUP_WINDOW_OPTIONS,
  DEFAULT_CATCHUP_WINDOW,
  computeCategoryCounts,
  fetchCatchupDigest,
  filterCatchupStatuses,
  formatCatchupError,
  formatSnapshotLabel,
  getCatchupWindowLabel,
  groupCatchupByAuthor,
  isAbortError,
  parseCatchupWindow,
  sortCatchupStatuses,
  type CatchupCategory,
  type CatchupFetchProgress,
  type CatchupSort,
  type CatchupWindow,
} from '../utils/catchup';
import {
  createCatchupSnapshotId,
  listCatchupSnapshots,
  saveCatchupSnapshot,
  updateCatchupSnapshot,
  type CatchupSnapshot,
} from '../utils/catchupStorage';
import { isEditableShortcutTarget, useCharacterShortcut } from '../utils/useCharacterShortcut';
import { AccountName } from './RichText';
import { StatusSkeleton } from './Skeleton';
import { StatusCard } from './StatusCard';
import { ViewErrorState } from './ViewErrorState';
import '../styles/features/catchup.css';

export const CatchupView: React.FC = () => {
  const { activeSession, client } = useAppSession();
  const { openInspector, announce } = useAppActions();
  const { inspector } = useAppInspector();

  const sessionId = activeSession?.id ?? '';
  const instance = activeSession?.instance ?? '';

  const [hydrated, setHydrated] = useState(false);
  const [snapshots, setSnapshots] = useState<CatchupSnapshot[]>([]);
  const [activeSnapshotId, setActiveSnapshotId] = useState<string | null>(null);
  const [selectedWindow, setSelectedWindow] = useState<CatchupWindow>(DEFAULT_CATCHUP_WINDOW);
  const [category, setCategory] = useState<CatchupCategory>('all');
  const [sort, setSort] = useState<CatchupSort>('chronological');
  const [groupByAuthor, setGroupByAuthor] = useState(true);

  const [fetching, setFetching] = useState(false);
  const [progress, setProgress] = useState<CatchupFetchProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kbdSelectedId, setKbdSelectedId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const runFetch = useCallback(
    async (windowValue: CatchupWindow) => {
      if (!client || !sessionId) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setFetching(true);
      setError(null);
      setProgress({
        page: 1,
        maxPages: 20,
        count: 0,
        waiting: false,
        oldestCreatedAt: null,
      });

      try {
        const result = await fetchCatchupDigest(client, {
          window: windowValue,
          signal: controller.signal,
          onProgress: (nextProgress) => {
            if (!mountedRef.current || controller.signal.aborted) return;
            setProgress(nextProgress);
          },
        });

        if (!mountedRef.current || controller.signal.aborted) return;

        const newId = createCatchupSnapshotId();
        const updatedList = await saveCatchupSnapshot({
          id: newId,
          sessionId,
          instance,
          window: windowValue,
          fetchedAt: result.fetchedAt,
          statuses: result.statuses,
          pagesFetched: result.pagesFetched,
          truncated: result.truncated,
        });

        if (!mountedRef.current || controller.signal.aborted) return;

        setSnapshots(updatedList);
        setActiveSnapshotId(newId);
        setSelectedWindow(windowValue);
        setCategory('all');
        setKbdSelectedId(null);
        announce(
          `Catch-up loaded ${result.statuses.length} ${result.statuses.length === 1 ? 'post' : 'posts'} for ${getCatchupWindowLabel(windowValue)}`,
        );
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted || !mountedRef.current) {
          return;
        }
        setError(formatCatchupError(err));
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        if (mountedRef.current) {
          setFetching(false);
          setProgress(null);
        }
      }
    },
    [client, sessionId, instance, announce],
  );

  const handleCancelFetch = useCallback(() => {
    if (!abortRef.current) return;
    abortRef.current.abort();
    abortRef.current = null;
    setFetching(false);
    setProgress(null);
    announce('Cancelled Catch-up fetch');
  }, [announce]);

  // Restore cached snapshots on mount / session change; fetch initial digest only if none cached
  useEffect(() => {
    let cancelled = false;
    abortRef.current?.abort();
    abortRef.current = null;
    setHydrated(false);
    setError(null);
    setKbdSelectedId(null);

    if (!sessionId) {
      setSnapshots([]);
      setActiveSnapshotId(null);
      setHydrated(true);
      return;
    }

    void (async () => {
      const saved = await listCatchupSnapshots(sessionId);
      if (cancelled || !mountedRef.current) return;

      setSnapshots(saved);
      if (saved.length > 0) {
        setActiveSnapshotId(saved[0].id);
        setSelectedWindow(saved[0].window);
        setHydrated(true);
      } else {
        setActiveSnapshotId(null);
        setHydrated(true);
        void runFetch(DEFAULT_CATCHUP_WINDOW);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sessionId, runFetch]);

  const activeSnapshot = useMemo(() => {
    if (!snapshots.length) return null;
    if (!activeSnapshotId) return snapshots[0];
    return snapshots.find((s) => s.id === activeSnapshotId) ?? snapshots[0];
  }, [snapshots, activeSnapshotId]);

  const allStatuses = activeSnapshot?.statuses ?? [];

  const categoryCounts = useMemo(
    () => computeCategoryCounts(allStatuses),
    [allStatuses],
  );

  const visibleStatuses = useMemo(() => {
    const filtered = filterCatchupStatuses(allStatuses, category);
    return sortCatchupStatuses(
      filtered,
      sort,
      activeSnapshot?.fetchedAt ?? Date.now(),
    );
  }, [allStatuses, category, sort, activeSnapshot?.fetchedAt]);

  const authorGroups = useMemo(
    () => (groupByAuthor ? groupCatchupByAuthor(visibleStatuses) : []),
    [groupByAuthor, visibleStatuses],
  );

  // Ordered statuses as actually rendered on screen (respecting author grouping for j/k navigation)
  const orderedStatuses = useMemo(() => {
    if (!groupByAuthor) return visibleStatuses;
    return authorGroups.flatMap((g) => g.statuses);
  }, [groupByAuthor, visibleStatuses, authorGroups]);

  const registerCardRef = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) {
      cardRefs.current.set(id, el);
    } else {
      cardRefs.current.delete(id);
    }
  }, []);

  // Mutate active snapshot statuses in place and persist
  const mutateActiveSnapshotStatuses = useCallback(
    (updater: (statuses: Status[]) => Status[]) => {
      if (!activeSnapshot) return;
      const nextStatuses = updater(activeSnapshot.statuses);
      const updatedSnapshot: CatchupSnapshot = {
        ...activeSnapshot,
        statuses: nextStatuses,
      };
      setSnapshots((prev) =>
        prev.map((snap) => (snap.id === updatedSnapshot.id ? updatedSnapshot : snap)),
      );
      void updateCatchupSnapshot(updatedSnapshot);
    },
    [activeSnapshot],
  );

  const handleStatusChange = useCallback(
    (updated: Status) => {
      const actual = updated.reblog ?? updated;
      mutateActiveSnapshotStatuses((list) =>
        list.map((s) =>
          s.id === updated.id
            ? updated
            : s.id === actual.id
              ? actual
              : s.reblog?.id === actual.id
                ? { ...s, reblog: actual }
                : s,
        ),
      );
    },
    [mutateActiveSnapshotStatuses],
  );

  const handleStatusDelete = useCallback(
    (deletedId: string) => {
      mutateActiveSnapshotStatuses((list) =>
        list.filter((s) => s.id !== deletedId && s.reblog?.id !== deletedId),
      );
    },
    [mutateActiveSnapshotStatuses],
  );

  const handleAccountHidden = useCallback(
    (accountId: string) => {
      mutateActiveSnapshotStatuses((list) =>
        list.filter((s) => s.account.id !== accountId && s.reblog?.account.id !== accountId),
      );
    },
    [mutateActiveSnapshotStatuses],
  );

  const handleWindowChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextWindow = parseCatchupWindow(e.target.value);
    setSelectedWindow(nextWindow);
    void runFetch(nextWindow);
  };

  const handleSnapshotChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextId = e.target.value;
    const target = snapshots.find((s) => s.id === nextId);
    if (!target) return;
    setActiveSnapshotId(target.id);
    setSelectedWindow(target.window);
    setCategory('all');
    setKbdSelectedId(null);
  };

  // Keyboard navigation: Escape / Enter
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableShortcutTarget(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        setKbdSelectedId(null);
        return;
      }
      if (e.key === 'Enter' && kbdSelectedId) {
        const st = orderedStatuses.find((s) => s.id === kbdSelectedId);
        if (st) {
          e.preventDefault();
          const actual = st.reblog ?? st;
          openInspector({ kind: 'thread', statusId: actual.id });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [orderedStatuses, kbdSelectedId, openInspector]);

  // Vim-like keyboard shortcuts (j / k / o)
  useCharacterShortcut((e) => {
    if (orderedStatuses.length === 0) return;

    const currentIdx = kbdSelectedId
      ? orderedStatuses.findIndex((s) => s.id === kbdSelectedId)
      : -1;

    if (e.key === 'j') {
      e.preventDefault();
      const nextIdx = Math.min(orderedStatuses.length - 1, currentIdx + 1);
      const nextId = orderedStatuses[nextIdx]?.id ?? null;
      setKbdSelectedId(nextId);
      if (nextId) {
        cardRefs.current.get(nextId)?.scrollIntoView?.({
          block: 'nearest',
          behavior: 'smooth',
        });
      }
    } else if (e.key === 'k') {
      e.preventDefault();
      const nextIdx = Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1);
      const nextId = orderedStatuses[nextIdx]?.id ?? null;
      setKbdSelectedId(nextId);
      if (nextId) {
        cardRefs.current.get(nextId)?.scrollIntoView?.({
          block: 'nearest',
          behavior: 'smooth',
        });
      }
    } else if (e.key === 'o' && currentIdx >= 0 && orderedStatuses[currentIdx]) {
      e.preventDefault();
      const actual = orderedStatuses[currentIdx].reblog ?? orderedStatuses[currentIdx];
      openInspector({ kind: 'thread', statusId: actual.id });
    }
  });

  const inspectedStatusId = inspector?.kind === 'thread' ? inspector.statusId : null;
  const activeWindowLabel = getCatchupWindowLabel(
    activeSnapshot?.window ?? selectedWindow,
  );
  const subtitleText = activeSnapshot
    ? `${activeWindowLabel} · ${allStatuses.length} ${allStatuses.length === 1 ? 'post' : 'posts'}${instance ? ` · ${instance}` : ''}${activeSnapshot.truncated ? ' · page cap reached' : ''}`
    : instance
      ? `Home digest · ${instance}`
      : 'Home digest';

  return (
    <div className="catchup-view">
      <header className="center-header catchup-header">
        <div>
          <h1 className="center-header-title">Catch-up</h1>
          <div className="center-header-subtitle catchup-subtitle">{subtitleText}</div>
        </div>
        <div className="catchup-header-controls">
          <select
            className="catchup-select"
            aria-label="Catch-up time window"
            value={String(selectedWindow)}
            onChange={handleWindowChange}
          >
            {CATCHUP_WINDOW_OPTIONS.map((opt) => (
              <option key={String(opt.value)} value={String(opt.value)}>
                {opt.label}
              </option>
            ))}
          </select>

          {fetching ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleCancelFetch}
              aria-label="Cancel Catch-up fetch"
            >
              <X size={14} aria-hidden="true" />
              Cancel
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void runFetch(selectedWindow)}
              aria-label="Fetch new Catch-up digest"
            >
              <RefreshCw size={14} aria-hidden="true" />
              Fetch new
            </button>
          )}
        </div>
      </header>

      <section className="catchup-toolbar" aria-label="Digest filters and controls">
        <div
          className="catchup-categories"
          role="group"
          aria-label="Filter posts by category"
        >
          {CATCHUP_CATEGORY_OPTIONS.map((opt) => {
            const active = category === opt.value;
            const count = categoryCounts[opt.value];
            return (
              <button
                key={opt.value}
                type="button"
                className={`catchup-chip ${active ? 'is-active' : ''}`}
                aria-pressed={active}
                onClick={() => {
                  setCategory(opt.value);
                  setKbdSelectedId(null);
                }}
              >
                <span>{opt.label}</span>
                <span className="catchup-chip-count">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="catchup-controls-row">
          <div className="catchup-controls-left">
            <label className="catchup-inline-control">
              <span className="catchup-inline-label">Sort:</span>
              <select
                className="catchup-inline-select"
                aria-label="Sort posts"
                value={sort}
                onChange={(e) => setSort(e.target.value as CatchupSort)}
              >
                {CATCHUP_SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="catchup-toggle-control">
              <label htmlFor="catchup-group-author" className="catchup-toggle-label">
                Group by author
              </label>
              <button
                id="catchup-group-author"
                type="button"
                role="switch"
                aria-checked={groupByAuthor}
                className="switch-btn catchup-switch"
                onClick={() => setGroupByAuthor((v) => !v)}
              />
            </div>
          </div>

          {snapshots.length > 0 && (
            <label className="catchup-inline-control catchup-snapshot-control">
              <span className="catchup-inline-label">Snapshot:</span>
              <select
                className="catchup-inline-select"
                aria-label="Saved snapshots"
                value={activeSnapshot?.id ?? ''}
                onChange={handleSnapshotChange}
              >
                {snapshots.map((snap) => (
                  <option key={snap.id} value={snap.id}>
                    {formatSnapshotLabel(snap.fetchedAt)}
                    {snap.window === 'beyond' ? ' · 12h+' : ` · ${snap.window}h`}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </section>

      {fetching && progress && (
        <div className="catchup-progress" role="status" aria-live="polite">
          <div className="catchup-progress-copy">
            <Loader2 size={15} className="spin" aria-hidden="true" />
            <span>
              Fetching page {progress.page} of up to {progress.maxPages} ·{' '}
              {progress.count} {progress.count === 1 ? 'post' : 'posts'} collected
              {progress.waiting ? ' · pacing requests…' : ''}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={handleCancelFetch}
          >
            Cancel
          </button>
        </div>
      )}

      {error && activeSnapshot && (
        <ViewErrorState
          variant="banner"
          message={error}
          onRetry={() => void runFetch(selectedWindow)}
        />
      )}

      {!hydrated || (fetching && !activeSnapshot) ? (
        <StatusSkeleton count={4} showMedia label="Loading Catch-up digest" />
      ) : error && !activeSnapshot ? (
        <ViewErrorState
          title="Could not load Catch-up"
          message={error}
          onRetry={() => void runFetch(selectedWindow)}
        />
      ) : !activeSnapshot ? (
        <div className="empty-state">
          <Clock size={26} aria-hidden="true" style={{ color: 'var(--text-muted)', marginBottom: 8 }} />
          <p style={{ margin: 0, fontWeight: 600 }}>Ready to catch up on your Home timeline.</p>
          <p style={{ marginTop: 6, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
            Choose a time window above and fetch a structured digest of missed posts.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ marginTop: 12 }}
            onClick={() => void runFetch(selectedWindow)}
          >
            <RefreshCw size={14} aria-hidden="true" />
            Fetch digest
          </button>
        </div>
      ) : visibleStatuses.length === 0 ? (
        <div className="empty-state">
          {category !== 'all' ? (
            <>
              <p style={{ margin: 0, fontWeight: 600 }}>
                No posts in this category for {activeWindowLabel.toLowerCase()}.
              </p>
              <p style={{ marginTop: 6, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                Switch back to All to see all {allStatuses.length} posts in this snapshot.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ marginTop: 12 }}
                onClick={() => setCategory('all')}
              >
                Show all posts
              </button>
            </>
          ) : (
            <>
              <p style={{ margin: 0, fontWeight: 600 }}>
                No Home posts found in {activeWindowLabel.toLowerCase()}.
              </p>
              <p style={{ marginTop: 6, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                Try selecting a wider time window or fetching again later.
              </p>
            </>
          )}
        </div>
      ) : groupByAuthor ? (
        <section className="catchup-feed" aria-label="Catch-up digest grouped by author">
          {authorGroups.map((group) => (
            <section
              key={group.account.id}
              className="catchup-author-group"
              aria-label={`Posts by ${group.account.display_name || group.account.username}`}
            >
              <div className="catchup-author-header">
                <button
                  type="button"
                  className="catchup-author-trigger"
                  onClick={() =>
                    openInspector({ kind: 'profile', accountId: group.account.id })
                  }
                >
                  <span className="catchup-author-name">
                    <AccountName
                      name={group.account.display_name || group.account.username}
                      emojis={group.account.emojis}
                    />
                  </span>
                  <span className="catchup-author-handle">@{group.account.acct}</span>
                </button>
                <span className="catchup-author-count">
                  {group.statuses.length} {group.statuses.length === 1 ? 'post' : 'posts'}
                </span>
              </div>
              {group.statuses.map((st) => {
                const actual = st.reblog ?? st;
                return (
                  <div
                    key={st.id}
                    ref={(el) => registerCardRef(st.id, el)}
                  >
                    <StatusCard
                      status={st}
                      selected={kbdSelectedId === st.id || inspectedStatusId === actual.id}
                      onSelect={() => setKbdSelectedId(null)}
                      onStatusChange={handleStatusChange}
                      onStatusDelete={handleStatusDelete}
                      onAccountHidden={handleAccountHidden}
                    />
                  </div>
                );
              })}
            </section>
          ))}
        </section>
      ) : (
        <section className="catchup-feed" aria-label="Catch-up digest">
          {visibleStatuses.map((st) => {
            const actual = st.reblog ?? st;
            return (
              <div
                key={st.id}
                ref={(el) => registerCardRef(st.id, el)}
              >
                <StatusCard
                  status={st}
                  selected={kbdSelectedId === st.id || inspectedStatusId === actual.id}
                  onSelect={() => setKbdSelectedId(null)}
                  onStatusChange={handleStatusChange}
                  onStatusDelete={handleStatusDelete}
                  onAccountHidden={handleAccountHidden}
                />
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
};
