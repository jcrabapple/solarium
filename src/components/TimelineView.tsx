import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, RefreshCw, Sparkles } from 'lucide-react';
import type { Status } from '../api/types';
import { useApp } from '../state/AppContext';
import { buildTimelineEntries, matchesTimelineFilters } from '../utils/timeline';
import { StatusCard } from './StatusCard';
import { BoostsCarousel } from './BoostsCarousel';

interface TimelineViewProps {
  kind: 'home' | 'local' | 'federated' | 'bookmarks' | 'favourites' | 'list' | 'tag';
  title: string;
  subtitle?: string;
  listId?: string;
  tag?: string;
}

export const TimelineView: React.FC<TimelineViewProps> = ({ kind, title, subtitle, listId, tag }) => {
  const {
    client,
    capabilities,
    currentAccount,
    prefs,
    timelineVersion,
    inspector,
    openInspector,
    openComposer,
    announce,
  } = useApp();

  const [statuses, setStatuses] = useState<Status[]>([]);
  const [queuedNew, setQueuedNew] = useState<Status[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kbdSelectedId, setKbdSelectedId] = useState<string | null>(null);

  const statusesRef = useRef<Status[]>([]);
  statusesRef.current = statuses;
  const filterOptsRef = useRef({
    hideBoosts: prefs.hideBoosts,
    hideReplies: prefs.hideReplies,
    onlyMedia: prefs.onlyMedia,
  });
  filterOptsRef.current = {
    hideBoosts: prefs.hideBoosts,
    hideReplies: prefs.hideReplies,
    onlyMedia: prefs.onlyMedia,
  };

  const serverExcludeReblogs = capabilities.timelineExclusions && prefs.hideBoosts;
  const serverExcludeReplies = capabilities.timelineExclusions && prefs.hideReplies;

  const load = useCallback(
    async (maxId?: string) => {
      if (!client) return;
      if (maxId) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await client.getTimeline(kind, {
          max_id: maxId,
          listId,
          tag,
          limit: 30,
          exclude_reblogs: serverExcludeReblogs ? true : undefined,
          exclude_replies: serverExcludeReplies ? true : undefined,
          only_media: prefs.onlyMedia ? true : undefined,
        });
        setStatuses((prev) => (maxId ? [...prev, ...res] : res));
        if (!maxId) {
          setQueuedNew([]);
          setKbdSelectedId(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load timeline');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [client, kind, listId, tag, serverExcludeReblogs, serverExcludeReplies, prefs.onlyMedia],
  );

  useEffect(() => {
    void load();
  }, [load, timelineVersion]);

  // Live streaming for Home / Local / Federated on real servers
  useEffect(() => {
    if (!client?.connectStream) return;
    if (kind !== 'home' && kind !== 'local' && kind !== 'federated') return;
    const stream = kind === 'home' ? 'user' : kind === 'local' ? 'public:local' : 'public';
    return client.connectStream(stream, (ev) => {
      if (ev.type === 'update') {
        const incoming = ev.payload as Status;
        if (!matchesTimelineFilters(incoming, filterOptsRef.current)) return;
        const alreadyLoaded = statusesRef.current.some(
          (s) => s.id === incoming.id || (incoming.reblog && (s.id === incoming.reblog.id || s.reblog?.id === incoming.reblog.id)),
        );
        if (alreadyLoaded) return;
        setQueuedNew((prev) => (prev.some((s) => s.id === incoming.id) ? prev : [incoming, ...prev]));
      } else if (ev.type === 'status.update') {
        const edited = ev.payload as Status;
        setStatuses((prev) =>
          prev.map((s) =>
            s.id === edited.id ? edited : s.reblog?.id === edited.id ? { ...s, reblog: edited } : s,
          ),
        );
      } else if (ev.type === 'delete') {
        const deletedId = String(ev.payload);
        setStatuses((prev) => prev.filter((s) => s.id !== deletedId));
        setQueuedNew((prev) => prev.filter((s) => s.id !== deletedId));
      }
    });
  }, [client, kind]);

  const entries = useMemo(
    () =>
      buildTimelineEntries(statuses, {
        groupBoosts: prefs.groupBoosts && kind !== 'bookmarks' && kind !== 'favourites',
        hideBoosts: prefs.hideBoosts,
        hideReplies: prefs.hideReplies,
        onlyMedia: prefs.onlyMedia,
      }),
    [statuses, prefs.groupBoosts, prefs.hideBoosts, prefs.hideReplies, prefs.onlyMedia, kind],
  );

  const selectableStatuses = useMemo(
    () => entries.filter((e): e is Extract<typeof e, { type: 'status' }> => e.type === 'status').map((e) => e.status),
    [entries],
  );

  // Vim-like keyboard shortcuts for timeline reading (j/k/Enter/r/f/b/q)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        setKbdSelectedId(null);
        return;
      }
      if (selectableStatuses.length === 0) return;

      const currentIdx = kbdSelectedId
        ? selectableStatuses.findIndex((s) => s.id === kbdSelectedId)
        : -1;

      if (e.key === 'j') {
        e.preventDefault();
        const nextIdx = Math.min(selectableStatuses.length - 1, currentIdx + 1);
        setKbdSelectedId(selectableStatuses[nextIdx]?.id ?? null);
      } else if (e.key === 'k') {
        e.preventDefault();
        const nextIdx = Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1);
        setKbdSelectedId(selectableStatuses[nextIdx]?.id ?? null);
      } else if (currentIdx >= 0 && selectableStatuses[currentIdx]) {
        const st = selectableStatuses[currentIdx];
        const actual = st.reblog ?? st;
        if (e.key === 'Enter' || e.key === 'o') {
          e.preventDefault();
          openInspector({ kind: 'thread', statusId: actual.id });
        } else if (e.key === 'r' && client?.isAuthenticated) {
          e.preventDefault();
          openComposer({ replyTo: actual });
        } else if (e.key === 'q' && client?.isAuthenticated && capabilities.quoteAuthoring) {
          e.preventDefault();
          openComposer({ quoteStatus: actual });
        } else if (e.key === 'f' && client?.isAuthenticated) {
          e.preventDefault();
          void client.favouriteStatus(actual.id, !actual.favourited).then((updated) => {
            setStatuses((prev) =>
              prev.map((s) =>
                s.id === updated.id ? updated : s.reblog?.id === updated.id ? { ...s, reblog: updated } : s,
              ),
            );
            announce(updated.favourited ? 'Favourited post' : 'Removed favourite');
          });
        } else if (e.key === 'b' && client?.isAuthenticated) {
          e.preventDefault();
          void client.reblogStatus(actual.id, !actual.reblogged).then((updated) => {
            setStatuses((prev) =>
              prev.map((s) =>
                s.id === updated.id ? updated : s.reblog?.id === updated.id ? { ...s, reblog: updated } : s,
              ),
            );
            announce(updated.reblogged ? 'Boosted post' : 'Unboosted post');
          });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectableStatuses, kbdSelectedId, openInspector, openComposer, client, capabilities.quoteAuthoring, announce]);

  const visibleQueued = useMemo(
    () =>
      queuedNew.filter((incoming) => {
        if (!matchesTimelineFilters(incoming, prefs)) return false;
        return !statuses.some(
          (s) =>
            s.id === incoming.id ||
            (incoming.reblog && (s.id === incoming.reblog.id || s.reblog?.id === incoming.reblog.id)),
        );
      }),
    [queuedNew, statuses, prefs],
  );

  const queuedOnlyBoosts =
    visibleQueued.length > 0 && visibleQueued.every((s) => Boolean(s.reblog));

  const flushQueued = () => {
    if (visibleQueued.length === 0) {
      setQueuedNew([]);
      return;
    }
    const toPrepend = [...visibleQueued];
    const onlyBoosts = toPrepend.every((s) => Boolean(s.reblog));
    setStatuses((prev) => {
      const existing = new Set(prev.map((s) => s.id));
      const fresh = toPrepend.filter((s) => !existing.has(s.id));
      return [...fresh, ...prev];
    });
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

  const accountState = currentAccount?.state;
  const nonfunctional = accountState && accountState.functional === false;

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 className="center-header-title">{title}</h1>
          {subtitle && <div className="center-header-subtitle">{subtitle}</div>}
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void load()}
          disabled={loading}
          aria-label="Refresh timeline"
        >
          <RefreshCw size={14} aria-hidden="true" />
          Refresh
        </button>
      </header>

      {/* Mastodon 5.0 AccountState warning banner */}
      {nonfunctional && (
        <div className="state-banner" role="alert">
          <AlertCircle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Account setup incomplete (Mastodon 5.0 AccountState)</strong>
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

      {error && (
        <div className="state-banner" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="empty-state" role="status" aria-live="polite">
          Loading posts…
        </div>
      ) : entries.length === 0 ? (
        <div className="empty-state">
          <p style={{ margin: 0, fontWeight: 600 }}>No posts match the current timeline filters.</p>
          <p style={{ marginTop: 6, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
            Try adjusting your view toggles in the left rail or refreshing.
          </p>
        </div>
      ) : (
        <div role="feed" aria-label={title}>
          {entries.map((entry) => {
            const handleUpdate = (updated: Status) => {
              const actual = updated.reblog ?? updated;
              setStatuses((prev) =>
                prev.map((s) =>
                  s.id === updated.id
                    ? updated
                    : s.id === actual.id
                      ? actual
                      : s.reblog?.id === actual.id
                        ? { ...s, reblog: actual }
                        : s,
                ),
              );
            };
            if (entry.type === 'boosts-carousel') {
              return <BoostsCarousel key={entry.key} items={entry.items} onStatusChange={handleUpdate} />;
            }
            const actualId = (entry.status.reblog ?? entry.status).id;
            const isHighlighted =
              entry.status.id === kbdSelectedId ||
              (inspector?.kind === 'thread' && inspector.statusId === actualId);
            return (
              <StatusCard
                key={entry.key}
                status={entry.status}
                selected={isHighlighted}
                onSelect={() => setKbdSelectedId(null)}
                onStatusChange={handleUpdate}
              />
            );
          })}
        </div>
      )}

      {!loading && statuses.length >= 15 && (
        <div style={{ padding: 20, textAlign: 'center' }}>
          <button
            type="button"
            className="btn"
            disabled={loadingMore}
            onClick={() => void load(statuses[statuses.length - 1]?.id)}
          >
            {loadingMore ? 'Loading older posts…' : 'Load older posts'}
          </button>
        </div>
      )}
    </div>
  );
};
