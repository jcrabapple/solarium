import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkCheck,
  Check,
  Hash,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { Status, Tag } from '../api/types';
import { isAbortError } from '../api/client';
import { useAppActions, useAppCore } from '../state/AppContext';
import { extractErrorMessage } from '../state/useAsyncViewState';
import { buildTimelineEntriesFromPages } from '../utils/timeline';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { StatusCard } from './StatusCard';
import { BoostsCarousel } from './BoostsCarousel';
import { StatusSkeleton } from './Skeleton';
import { ViewErrorState } from './ViewErrorState';
import { ActiveFilterBar, getActiveLensFilters } from './ActiveFilterBar';

function topicsDefaultKey(sessionId: string): string {
  return `solarium:topics-default:${sessionId}`;
}

function legacyTopicsDefaultKey(sessionId: string): string {
  return `solis:topics-default:${sessionId}`;
}

function getTagKey(tags: string[]): string {
  return Array.from(
    new Set(tags.map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean)),
  )
    .sort()
    .join(',');
}

function loadSavedDefaultTags(sessionId: string | null): string[] | null {
  if (!sessionId) return null;
  try {
    const raw =
      localStorage.getItem(topicsDefaultKey(sessionId)) ??
      localStorage.getItem(legacyTopicsDefaultKey(sessionId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? Array.from(
          new Set(parsed.map((t) => String(t).trim().replace(/^#/, '').toLowerCase()).filter(Boolean)),
        )
      : null;
  } catch {
    return null;
  }
}

export const TopicsView: React.FC = () => {
  const { client, activeSession, prefs, timelineVersion } = useAppCore();
  const { updatePrefs, subscribeStatusMutation, announce, navigate } = useAppActions();
  const sessionId = activeSession?.id ?? null;
  const authed = activeSession?.mode !== 'public';

  const [followedTags, setFollowedTags] = useState<Tag[]>([]);
  const [savedDefault, setSavedDefault] = useState<string[] | null>(() => loadSavedDefaultTags(sessionId));
  const [enabledTags, setEnabledTags] = useState<string[]>(() => {
    const stored = loadSavedDefaultTags(sessionId);
    return stored && stored.length > 0 ? stored : [];
  });
  const [tagsLoaded, setTagsLoaded] = useState(false);
  const [tagsError, setTagsError] = useState<string | null>(null);
  const [tagsRetryTick, setTagsRetryTick] = useState(0);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersOpenRef = useRef(filtersOpen);
  filtersOpenRef.current = filtersOpen;
  const [newTagInput, setNewTagInput] = useState('');
  const [addingTag, setAddingTag] = useState(false);
  const [trendingSuggestions, setTrendingSuggestions] = useState<Tag[]>([]);

  const [pages, setPages] = useState<Status[][]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [timelineError, setTimelineError] = useState<string | null>(null);
  const statuses = useMemo(() => pages.flat(), [pages]);
  const loadSeqRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const hasLoadedOnceRef = useRef(false);
  const filterModalRef = useRef<HTMLElement>(null);

  const handleStatusChange = useCallback((updated: Status) => {
    const actual = updated.reblog ?? updated;
    setPages((prev) =>
      prev.map((page) =>
        page.map((s) =>
          s.id === updated.id
            ? updated
            : s.id === actual.id
              ? actual
              : s.reblog?.id === actual.id
                ? { ...s, reblog: actual }
                : s,
        ),
      ),
    );
  }, []);

  const handleStatusDelete = useCallback((id: string) => {
    setPages((prev) =>
      prev
        .map((page) => page.filter((s) => s.id !== id && s.reblog?.id !== id))
        .filter((page) => page.length > 0),
    );
  }, []);

  const handleAccountHidden = useCallback((accountId: string) => {
    setPages((prev) =>
      prev
        .map((page) =>
          page.filter((s) => s.account.id !== accountId && s.reblog?.account.id !== accountId),
        )
        .filter((page) => page.length > 0),
    );
  }, []);

  useEffect(() => {
    if (!subscribeStatusMutation) return;
    return subscribeStatusMutation((ev) => {
      if (ev.type === 'updated') {
        handleStatusChange(ev.status);
      } else if (ev.type === 'deleted') {
        handleStatusDelete(ev.statusId);
      } else if (ev.type === 'accountHidden') {
        handleAccountHidden(ev.accountId);
      }
    });
  }, [subscribeStatusMutation, handleStatusChange, handleStatusDelete, handleAccountHidden]);

  useDialogFocusTrap(filtersOpen, filterModalRef);

  const retryLoadTags = useCallback(() => {
    setTagsRetryTick((t) => t + 1);
  }, []);

  // Load followed tags once per session (or when retried)
  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    const storedDefault = loadSavedDefaultTags(sessionId);
    const preloadedTags = storedDefault && storedDefault.length > 0 ? storedDefault : [];
    setTagsLoaded(false);
    setTagsError(null);
    setTimelineError(null);
    setLoading(true);
    setSavedDefault(storedDefault);
    setEnabledTags((prev) => (getTagKey(prev) === getTagKey(preloadedTags) ? prev : preloadedTags));

    void (async () => {
      try {
        const tags = await client.getFollowedTags();
        if (cancelled) return;
        setFollowedTags(tags);
        const allLower = tags.map((t) => t.name.toLowerCase());
        if (storedDefault !== null) {
          const valid = storedDefault.filter((t) => allLower.includes(t));
          setEnabledTags((prev) => (getTagKey(prev) === getTagKey(valid) ? prev : valid));
        } else {
          setEnabledTags((prev) => (getTagKey(prev) === getTagKey(allLower) ? prev : allLower));
        }
        if (tags.length === 0) {
          const trending = await client.getTrendingTags().catch(() => []);
          if (!cancelled) setTrendingSuggestions(trending.slice(0, 6));
        }
        setTagsLoaded(true);
      } catch (err) {
        if (!cancelled) {
          loadAbortRef.current?.abort();
          loadAbortRef.current = null;
          loadSeqRef.current += 1;
          setTagsError(
            extractErrorMessage(
              err,
              'We couldn’t reach your followed hashtags right now. Your drafts and other views are unaffected.',
            ),
          );
          setLoading(false);
          setLoadingMore(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [client, sessionId, tagsRetryTick]);

  const enabledKey = useMemo(() => getTagKey(enabledTags), [enabledTags]);
  const canLoadTimeline = tagsLoaded || (savedDefault !== null && savedDefault.length > 0);

  const loadStatuses = useCallback(
    async (maxId?: string) => {
      if (!client || !canLoadTimeline || tagsError) return;
      if (enabledTags.length === 0) {
        loadAbortRef.current?.abort();
        loadAbortRef.current = null;
        setPages([]);
        setTimelineError(null);
        setLoading(false);
        setLoadingMore(false);
        return;
      }
      loadAbortRef.current?.abort();
      const controller = new AbortController();
      loadAbortRef.current = controller;
      const seq = ++loadSeqRef.current;
      if (maxId) setLoadingMore(true);
      else setLoading(true);
      setTimelineError(null);
      try {
        const res = await client.getTopicsTimeline(enabledTags, {
          max_id: maxId,
          limit: 30,
          only_media: prefs.onlyMedia ? true : undefined,
          signal: controller.signal,
        });
        if (controller.signal.aborted || loadSeqRef.current !== seq) return;
        hasLoadedOnceRef.current = true;
        setPages((prev) => {
          if (!maxId) return res.length > 0 ? [res] : [];
          const seen = new Set(prev.flat().map((s) => s.id));
          const fresh = res.filter((s) => !seen.has(s.id));
          return fresh.length > 0 ? [...prev, fresh] : prev;
        });
      } catch (err) {
        if (controller.signal.aborted || isAbortError(err) || loadSeqRef.current !== seq) return;
        setTimelineError(extractErrorMessage(err, 'Unable to load topics timeline'));
      } finally {
        if (loadAbortRef.current === controller) {
          loadAbortRef.current = null;
        }
        if (loadSeqRef.current === seq) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client, canLoadTimeline, tagsError, enabledKey, prefs.onlyMedia],
  );

  useEffect(() => {
    if (!canLoadTimeline || tagsError) return;
    const delay = filtersOpenRef.current && hasLoadedOnceRef.current ? 300 : 0;
    if (delay === 0) {
      void loadStatuses();
      return () => {
        loadAbortRef.current?.abort();
        loadAbortRef.current = null;
      };
    }
    const timer = window.setTimeout(() => {
      void loadStatuses();
    }, delay);
    return () => {
      window.clearTimeout(timer);
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
    };
  }, [loadStatuses, timelineVersion, canLoadTimeline, tagsError]);

  useEffect(() => {
    if (!filtersOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setFiltersOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filtersOpen]);

  const enabledTagSet = useMemo(() => new Set(enabledTags), [enabledTags]);

  const topicTagsById = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const st of statuses) {
      const actual = st.reblog ?? st;
      const matched: string[] = [];
      const seen = new Set<string>();
      for (const t of actual.tags) {
        const lower = t.name.toLowerCase();
        if (enabledTagSet.has(lower) && !seen.has(lower)) {
          seen.add(lower);
          matched.push(t.name);
        }
      }
      if (matched.length === 0) {
        // Fallback: scan content for enabled #hashtags if server omitted tags array
        const text = actual.content.replace(/<[^>]+>/g, ' ');
        for (const tag of enabledTags) {
          const re = new RegExp(`#${tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
          if (re.test(text) && !seen.has(tag)) {
            seen.add(tag);
            const display = followedTags.find((ft) => ft.name.toLowerCase() === tag)?.name ?? tag;
            matched.push(display);
          }
        }
      }
      if (matched.length > 0) {
        map.set(actual.id, matched);
      }
    }
    return map;
  }, [statuses, enabledTagSet, enabledTags, followedTags]);

  const entries = useMemo(
    () =>
      buildTimelineEntriesFromPages(pages, {
        groupBoosts: prefs.groupBoosts,
        hideBoosts: prefs.hideBoosts,
        hideReplies: prefs.hideReplies,
        onlyMedia: prefs.onlyMedia,
      }),
    [pages, prefs.groupBoosts, prefs.hideBoosts, prefs.hideReplies, prefs.onlyMedia],
  );

  const toggleTag = (tagLower: string) => {
    setEnabledTags((prev) =>
      prev.includes(tagLower) ? prev.filter((t) => t !== tagLower) : [...prev, tagLower],
    );
  };

  const selectAll = () => {
    setEnabledTags(followedTags.map((t) => t.name.toLowerCase()));
  };

  const clearAll = () => {
    setEnabledTags([]);
  };

  const saveAsDefault = () => {
    if (!sessionId) return;
    const normalized = Array.from(new Set(enabledTags));
    localStorage.setItem(topicsDefaultKey(sessionId), JSON.stringify(normalized));
    setSavedDefault(normalized);
    announce(`Saved ${normalized.length} hashtag${normalized.length === 1 ? '' : 's'} as your Topics default`);
  };

  const resetDefault = () => {
    if (!sessionId) return;
    localStorage.removeItem(topicsDefaultKey(sessionId));
    setSavedDefault(null);
    setEnabledTags(followedTags.map((t) => t.name.toLowerCase()));
    announce('Reset Topics default to all followed hashtags');
  };

  const handleFollowNewTag = async (rawName: string) => {
    if (!client?.isAuthenticated) return;
    const clean = rawName.trim().replace(/^#/, '');
    if (!clean) return;
    setAddingTag(true);
    try {
      const tag = await client.followTag(clean, true);
      const lower = tag.name.toLowerCase();
      setFollowedTags((prev) =>
        prev.some((t) => t.name.toLowerCase() === lower) ? prev : [tag, ...prev],
      );
      setEnabledTags((prev) => (prev.includes(lower) ? prev : [lower, ...prev]));
      setTagsError(null);
      setTagsLoaded(true);
      setNewTagInput('');
      announce(`Followed #${tag.name}`);
    } catch (err) {
      announce(err instanceof Error ? err.message : `Could not follow #${clean}`);
    } finally {
      setAddingTag(false);
    }
  };

  const isFiltered = followedTags.length > 0 && enabledTags.length < followedTags.length;
  const activeLensCount = getActiveLensFilters(prefs).length;
  const hasAnyActiveFilter = isFiltered || activeLensCount > 0;
  const showHashtagChips = !filtersOpen && isFiltered && enabledTags.length > 0;
  const filterButtonCount =
    isFiltered && activeLensCount > 0
      ? ` (${enabledTags.length}/${followedTags.length} · ${activeLensCount})`
      : isFiltered
        ? ` (${enabledTags.length}/${followedTags.length})`
        : activeLensCount > 0
          ? ` (${activeLensCount})`
          : '';
  const matchesSavedDefault =
    savedDefault !== null &&
    savedDefault.length === enabledTags.length &&
    [...savedDefault].sort().join(',') === enabledKey;

  const handleClearLensFilters = () => {
    updatePrefs({ hideBoosts: false, hideReplies: false, onlyMedia: false });
    announce('Cleared all timeline filters');
  };

  const subtitle = tagsError
    ? activeSession?.instance
      ? `Followed hashtags on ${activeSession.instance}`
      : 'Followed hashtags'
    : followedTags.length === 0
      ? 'Follow hashtags to build your Topics feed'
      : enabledTags.length === followedTags.length
        ? `All ${followedTags.length} followed hashtags`
        : `${enabledTags.length} of ${followedTags.length} followed hashtags`;

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 className="center-header-title">
            <Hash size={20} color="var(--accent)" aria-hidden="true" />
            Topics
          </h1>
          <div className="center-header-subtitle">{subtitle}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className={`btn btn-sm ${filtersOpen || hasAnyActiveFilter ? 'btn-primary' : ''}`}
            aria-expanded={filtersOpen}
            aria-controls="topics-filter-panel"
            onClick={() => setFiltersOpen((v) => !v)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>
              Filters{filterButtonCount}
            </span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={() => {
              if (tagsError) {
                retryLoadTags();
              } else {
                void loadStatuses();
              }
            }}
            disabled={loading}
            aria-label="Refresh topics timeline"
          >
            <RefreshCw size={14} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Accessible Modal / Sheet for Hashtag Filters (always visible regardless of scroll position) */}
      {filtersOpen && (
        <div
          className="modal-backdrop composer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="topics-filters-title"
          onClick={() => setFiltersOpen(false)}
        >
          <section
            ref={filterModalRef}
            id="topics-filter-panel"
            className="modal-card composer-card"
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div>
                <h2 id="topics-filters-title" style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.25rem' }}>
                  Topics Filters
                </h2>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {followedTags.length === 0
                    ? 'Follow hashtags below to build your Topics feed.'
                    : `${enabledTags.length} of ${followedTags.length} followed hashtags enabled`}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Close topics filters"
                onClick={() => setFiltersOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm" onClick={selectAll} disabled={followedTags.length === 0}>
                All
              </button>
              <button type="button" className="btn btn-sm" onClick={clearAll} disabled={enabledTags.length === 0}>
                None
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={saveAsDefault}
                disabled={followedTags.length === 0 || matchesSavedDefault}
              >
                <BookmarkCheck size={14} aria-hidden="true" />
                {matchesSavedDefault ? 'Default Saved' : 'Save as Default'}
              </button>
              {savedDefault !== null && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  title="Reset default back to all followed hashtags"
                  onClick={resetDefault}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  Reset
                </button>
              )}
            </div>

            {followedTags.length > 0 ? (
              <div
                className="topics-chip-grid"
                role="group"
                aria-label="Toggle followed hashtags"
                style={{ maxHeight: '42vh', overflowY: 'auto', padding: '2px 0' }}
              >
                {followedTags.map((tag) => {
                  const lower = tag.name.toLowerCase();
                  const checked = enabledTags.includes(lower);
                  return (
                    <button
                      key={tag.name}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      className={`topic-chip ${checked ? 'is-active' : ''}`}
                      onClick={() => toggleTag(lower)}
                    >
                      {checked ? (
                        <Check size={13} aria-hidden="true" />
                      ) : (
                        <Hash size={13} aria-hidden="true" />
                      )}
                      <span>#{tag.name}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', padding: '6px 0' }}>
                You aren’t following any hashtags on this account yet. Add one below to start!
              </div>
            )}

            {client?.isAuthenticated && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleFollowNewTag(newTagInput);
                }}
                style={{ display: 'flex', gap: 8 }}
              >
                <label htmlFor="follow-topic-input" className="sr-only">
                  Follow a new hashtag
                </label>
                <input
                  id="follow-topic-input"
                  type="text"
                  className="input"
                  placeholder="Follow a #hashtag to add it to Topics…"
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn btn-sm"
                  style={{ flexShrink: 0 }}
                  disabled={!newTagInput.trim() || addingTag}
                >
                  <Plus size={14} aria-hidden="true" />
                  Follow
                </button>
              </form>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setFiltersOpen(false)}>
                Done
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Shared inline active filter strip for hashtag subset & Timeline Lens filters */}
      <ActiveFilterBar
        ariaLabel="Active topics and timeline filters"
        leadingChips={
          showHashtagChips ? (
            <>
              {enabledTags.slice(0, 8).map((tag) => (
                <span key={tag} className="cap-chip is-on">
                  #{tag}
                </span>
              ))}
              {enabledTags.length > 8 && (
                <span className="cap-chip">+{enabledTags.length - 8} more</span>
              )}
            </>
          ) : undefined
        }
        trailingAction={
          showHashtagChips ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ flexShrink: 0 }}
              onClick={() => setFiltersOpen(true)}
            >
              Edit filters
            </button>
          ) : undefined
        }
      />

      {timelineError && entries.length > 0 && (
        <ViewErrorState
          variant="banner"
          message={timelineError}
          onRetry={() => void loadStatuses(statuses[statuses.length - 1]?.id)}
        />
      )}

      {loading ? (
        <StatusSkeleton count={3} label="Loading topics" />
      ) : tagsError ? (
        <ViewErrorState
          layout="centered"
          title="Topics could not load"
          message={tagsError}
          retryLabel="Retry"
          onRetry={retryLoadTags}
          secondaryAction={{
            label: 'Return to Home',
            onClick: () => navigate(authed ? { view: 'home' } : { view: 'local' }),
          }}
        />
      ) : tagsLoaded && followedTags.length === 0 ? (
        <div className="empty-state">
          <p style={{ margin: 0, fontWeight: 700, color: 'var(--text-primary)' }}>
            You aren’t following any hashtags yet.
          </p>
          <p style={{ marginTop: 6, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            Follow hashtags to collect conversations from across the Fediverse into one calm Topics feed.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleFollowNewTag(newTagInput);
            }}
            style={{ display: 'flex', gap: 8, maxWidth: 360, margin: '14px auto 0' }}
          >
            <input
              type="text"
              className="input"
              placeholder="e.g. photography"
              aria-label="Hashtag to follow"
              value={newTagInput}
              onChange={(e) => setNewTagInput(e.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={!newTagInput.trim() || addingTag}>
              Follow
            </button>
          </form>
          {trendingSuggestions.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 8 }}>
                Popular on your server:
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                {trendingSuggestions.map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    className="topic-chip"
                    onClick={() => void handleFollowNewTag(t.name)}
                  >
                    <Plus size={13} aria-hidden="true" />
                    #{t.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : enabledTags.length === 0 ? (
        <div className="empty-state">
          <p style={{ margin: 0, fontWeight: 600 }}>All hashtags are currently disabled in your filter.</p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ marginTop: 12 }}
            onClick={selectAll}
          >
            Enable all followed hashtags
          </button>
        </div>
      ) : timelineError && entries.length === 0 ? (
        <ViewErrorState
          title="Could not load topics timeline"
          message={timelineError}
          onRetry={() => void loadStatuses()}
        />
      ) : entries.length === 0 ? (
        <div className="empty-state">
          {activeLensCount > 0 ? (
            <>
              <p style={{ margin: 0, fontWeight: 600 }}>
                No posts match your active timeline filters for these hashtags.
              </p>
              <p style={{ marginTop: 6, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                Clear your active filters or enable more hashtags in Filters.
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
              <p style={{ margin: 0, fontWeight: 600 }}>No recent posts found for your selected hashtags.</p>
              <p style={{ marginTop: 6, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                Try enabling more hashtags in Filters or checking back later.
              </p>
            </>
          )}
        </div>
      ) : (
        <section aria-label="Topics timeline">
          {entries.map((entry) =>
            entry.type === 'boosts-carousel' ? (
              <BoostsCarousel
                key={entry.key}
                items={entry.items}
                topicTagsById={topicTagsById}
                onStatusChange={handleStatusChange}
              />
            ) : (
              <StatusCard
                key={entry.key}
                status={entry.status}
                topicTags={topicTagsById.get((entry.status.reblog ?? entry.status).id)}
                onStatusChange={handleStatusChange}
                onStatusDelete={handleStatusDelete}
                onAccountHidden={handleAccountHidden}
              />
            ),
          )}
        </section>
      )}

      {!loading && statuses.length >= 15 && (
        <div style={{ padding: 20, textAlign: 'center' }}>
          <button
            type="button"
            className="btn"
            disabled={loadingMore}
            onClick={() => void loadStatuses(statuses[statuses.length - 1]?.id)}
          >
            {loadingMore ? 'Loading older posts…' : 'Load older posts'}
          </button>
        </div>
      )}
    </div>
  );
};
