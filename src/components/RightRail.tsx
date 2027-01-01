import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Expand,
  FileText,
  Hash,
  Keyboard,
  Pin,
  Search,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  isAbortError,
  normalizeInstanceHost,
  RestMastodonClient,
  type IMastodonClient,
} from '../api/client';
import type { SearchResult, Tag, TrendLink, Visibility } from '../api/types';
import { THEME_OPTIONS, getThemeOption } from '../constants/themes';
import {
  useAppActions,
  useAppDraftCount,
  useAppDrawers,
  useAppInspector,
  useAppNavigation,
  useAppPrefs,
  useAppSession,
} from '../state/AppContext';
import { extractErrorMessage } from '../state/useAsyncViewState';
import { LiveStatus } from './LiveStatus';
import { EXPLORE_SOURCE_EVENT, loadExploreSource } from '../utils/exploreSource';
import { formatRelativeTime, htmlToPlainText, safeExternalUrl } from '../utils/html';
import {
  RECENT_SEARCHES_EVENT,
  clearRecentSearches,
  loadRecentSearches,
  removeRecentSearch,
  saveRecentSearch,
} from '../utils/recentSearches';
import { useCharacterShortcut } from '../utils/useCharacterShortcut';
import { useCompactViewport } from '../utils/useCompactViewport';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import type { CompactComposerHandle } from './CompactComposer';
import { AccountName } from './RichText';
import { CardSkeleton, SkeletonLine, StatusSkeleton } from './Skeleton';
import { ViewErrorState } from './ViewErrorState';

const ContextualInspector = lazy(() =>
  import('./ContextualInspector').then((m) => ({ default: m.ContextualInspector })),
);

const CompactComposer = lazy(() =>
  import('./CompactComposer').then((m) => ({ default: m.CompactComposer })),
);

const QUICK_COMPOSE_DRAFT_ID = 'quick';

const QuickComposerLoadingFallback: React.FC = () => (
  <div
    className="compact-composer"
    role="status"
    aria-busy="true"
    aria-label="Loading quick composer"
  >
    <div
      className="skeleton-block"
      aria-hidden="true"
      style={{ minHeight: 74, width: '100%', borderRadius: 'var(--radius-sm)' }}
    />
    <div
      aria-hidden="true"
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
    >
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <SkeletonLine width={28} height={28} radius="var(--radius-sm)" />
        <SkeletonLine width={28} height={28} radius="var(--radius-sm)" />
        <SkeletonLine width={28} height={28} radius="var(--radius-sm)" />
      </div>
      <SkeletonLine width={72} height={30} radius="var(--radius-pill)" />
    </div>
  </div>
);

const InspectorLoadingFallback: React.FC = () => (
  <section className="inspector-panel" aria-label="Loading inspector">
    <div className="inspector-body">
      <StatusSkeleton count={2} compact label="Loading inspector" />
    </div>
  </section>
);

const RightRailDraftsButton: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const { draftCount } = useAppDraftCount();

  return (
    <button
      type="button"
      className="btn-ghost"
      style={{ fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--text-secondary)' }}
      aria-label={draftCount > 0 ? `Drafts (${draftCount})` : 'Drafts'}
      onClick={onOpen}
    >
      <FileText size={12} aria-hidden="true" />
      <span>Drafts</span>
      {draftCount > 0 && (
        <span className="rail-count-pill is-on" aria-hidden="true">
          {draftCount}
        </span>
      )}
    </button>
  );
};

const RightRailSearchShortcut: React.FC<{
  searchInputRef: React.RefObject<HTMLInputElement | null>;
}> = ({ searchInputRef }) => {
  const { route } = useAppNavigation();
  const { setMobileSearchOpen } = useAppActions();

  // Focus search with `/`
  useCharacterShortcut((e) => {
    if (e.key === '/') {
      e.preventDefault();
      if (route.view === 'search') {
        const pageSearchInput = document.getElementById('search-page-input') as HTMLInputElement | null;
        pageSearchInput?.focus();
        return;
      }
      if (window.innerWidth <= 1180) {
        setMobileSearchOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 40);
      } else {
        searchInputRef.current?.focus();
      }
    }
  });

  return null;
};

const RightRailQuickSearch: React.FC<{
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  mobileSearchOpen: boolean;
  isMobileSearchDrawer: boolean;
}> = ({ searchInputRef, mobileSearchOpen, isMobileSearchDrawer }) => {
  const { activeSession, client } = useAppSession();
  const { prefs } = useAppPrefs();
  const { route } = useAppNavigation();
  const { openInspector, navigate, setMobileSearchOpen } = useAppActions();

  const activeSessionId = activeSession?.id ?? null;
  const searchAreaRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentQueries, setRecentQueries] = useState<string[]>(() => loadRecentSearches(activeSessionId));
  const [searchResults, setSearchResults] = useState<SearchResult | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchRetryTick, setSearchRetryTick] = useState(0);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    setRecentQueries(loadRecentSearches(activeSessionId));
    const onRecentChanged = () => {
      setRecentQueries(loadRecentSearches(activeSessionId));
    };
    window.addEventListener(RECENT_SEARCHES_EVENT, onRecentChanged);
    return () => window.removeEventListener(RECENT_SEARCHES_EVENT, onRecentChanged);
  }, [activeSessionId]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!client || !trimmed) {
      setSearchResults(null);
      setSearchError(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      void client
        .search(trimmed, { limit: 5, signal: controller.signal })
        .then((res) => {
          if (cancelled || controller.signal.aborted) return;
          setSearchResults(res);
          setSearchError(null);
        })
        .catch((err) => {
          if (cancelled || controller.signal.aborted || isAbortError(err)) return;
          setSearchResults(null);
          setSearchError(extractErrorMessage(err, 'Search failed'));
        })
        .finally(() => {
          if (!cancelled && !controller.signal.aborted) setSearching(false);
        });
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [client, query, searchRetryTick]);

  const submitSearchPage = (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) return;
    setRecentQueries(saveRecentSearch(activeSessionId, trimmed));
    setMobileSearchOpen(false);
    setSearchFocused(false);
    setQuery('');
    navigate({ view: 'search', query: trimmed, tab: 'all' });
  };

  if (route.view === 'search' && !mobileSearchOpen) {
    return null;
  }

  return (
    <div
      ref={searchAreaRef}
      onFocus={() => setSearchFocused(true)}
      onBlur={(e) => {
        if (!searchAreaRef.current?.contains(e.relatedTarget as Node | null)) {
          setSearchFocused(false);
        }
      }}
    >
      <form
        className="search-box"
        role="search"
        aria-label="Quick search"
        onSubmit={(e) => {
          e.preventDefault();
          submitSearchPage(query);
        }}
      >
        <Search size={15} aria-hidden="true" />
        <label htmlFor="solarium-search" className="sr-only">
          Search posts, people, and hashtags
        </label>
        <input
          ref={searchInputRef}
          id="solarium-search"
          type="search"
          className="input"
          placeholder={
            isMobileSearchDrawer
              ? 'Search people, #tags, posts'
              : 'Search people, #tags, posts (/)'
          }
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </form>

      {!query.trim() && searchFocused && recentQueries.length > 0 && (
        <section className="rail-section" style={{ marginTop: 8 }} aria-label="Recent searches">
          <div className="rail-section-title">
            <span>Recent Searches</span>
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => {
                clearRecentSearches(activeSessionId);
                setRecentQueries([]);
              }}
            >
              Clear all
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {recentQueries.map((recent) => (
              <div key={recent} className="rail-recent-row">
                <button
                  type="button"
                  className="nav-item-btn rail-recent-btn"
                  onClick={() => submitSearchPage(recent)}
                >
                  <Clock size={13} aria-hidden="true" />
                  <span className="rail-recent-text">{recent}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon rail-recent-del"
                  aria-label={`Remove "${recent}" from recent searches`}
                  onClick={() => setRecentQueries(removeRecentSearch(activeSessionId, recent))}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <LiveStatus srOnly>
        {(() => {
          if (!query.trim() || searchError) return '';
          if (searching) return 'Searching…';
          if (!searchResults) return '';
          const total =
            searchResults.accounts.length +
            searchResults.hashtags.length +
            searchResults.statuses.length;
          if (total === 0) return 'No matches found.';
          return `${total} search ${total === 1 ? 'result' : 'results'} found.`;
        })()}
      </LiveStatus>

      {query.trim() && (
        <section className="rail-section" style={{ marginTop: 8 }} aria-label="Search results">
          <div className="rail-section-title">
            <span>{searching ? 'Searching…' : 'Search Results'}</span>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setQuery('')}>
              Clear
            </button>
          </div>
          {searchError ? (
            <ViewErrorState
              variant="banner"
              compact
              message={searchError}
              onRetry={() => setSearchRetryTick((t) => t + 1)}
            />
          ) : searchResults &&
          searchResults.accounts.length === 0 &&
          searchResults.hashtags.length === 0 &&
          searchResults.statuses.length === 0 ? (
            <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No matches found.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {searchResults?.accounts.slice(0, 3).map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  className="nav-item-btn"
                  style={{ padding: '6px 8px' }}
                  onClick={() => {
                    setMobileSearchOpen(false);
                    openInspector({ kind: 'profile', accountId: acc.id });
                    setQuery('');
                  }}
                >
                  <img src={acc.avatar_static || acc.avatar} alt="" className="avatar avatar-sm" style={{ width: 26, height: 26 }} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.85rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <AccountName name={acc.display_name || acc.username} emojis={acc.emojis} />
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>@{acc.acct}</div>
                  </div>
                </button>
              ))}
              {searchResults?.hashtags.slice(0, 3).map((tag) => (
                <button
                  key={tag.name}
                  type="button"
                  className="nav-item-btn"
                  style={{ padding: '6px 8px', fontSize: '0.86rem' }}
                  onClick={() => {
                    setMobileSearchOpen(false);
                    navigate({ view: 'tag', tag: tag.name });
                    setQuery('');
                  }}
                >
                  <Hash size={14} aria-hidden="true" />
                  <span>#{tag.name}</span>
                </button>
              ))}
              {searchResults?.statuses.slice(0, 2).map((st) => {
                const hasSpoiler = Boolean(st.spoiler_text?.trim());
                const hideForCw = hasSpoiler && !prefs.autoExpandCW;
                const plainExcerpt = htmlToPlainText(st.content);
                const fallbackExcerpt =
                  plainExcerpt ||
                  (st.media_attachments.length > 0 ? '[Media attachment]' : '');
                return (
                  <button
                    key={st.id}
                    type="button"
                    className="nav-item-btn search-post-preview"
                    onClick={() => {
                      setMobileSearchOpen(false);
                      openInspector({ kind: 'thread', statusId: st.id });
                      setQuery('');
                    }}
                  >
                    <div className="search-post-preview-meta">
                      <span className="search-post-preview-author">@{st.account.username}</span>
                      <span className="search-post-preview-time">
                        {formatRelativeTime(st.created_at)}
                      </span>
                    </div>
                    {hideForCw ? (
                      <div className="search-post-preview-cw">
                        <AlertTriangle size={12} aria-hidden="true" />
                        <span className="search-post-excerpt">Content warning: {st.spoiler_text.trim()}</span>
                      </div>
                    ) : (
                      <div className="search-post-excerpt">{fallbackExcerpt}</div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          <div className="search-popover-footer">
            <button
              type="button"
              className="btn btn-sm search-view-all-btn"
              onClick={() => submitSearchPage(query)}
            >
              <Search size={13} aria-hidden="true" />
              <span>View all results</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
};

export const RightRail: React.FC = React.memo(() => {
  const { activeSession, client, currentAccount, serverPreferences } = useAppSession();
  const { prefs } = useAppPrefs();
  const {
    updatePrefs,
    closeInspector,
    navigate,
    openComposer,
    bumpTimeline,
    announce,
    setShortcutsOpen,
    setMobileSearchOpen,
    setDraftsModalOpen,
    setScheduledModalOpen,
  } = useAppActions();
  const { inspector } = useAppInspector();
  const { mobileSearchOpen } = useAppDrawers();

  const handleQuickPublished = useCallback(() => {
    bumpTimeline();
    announce('Post published');
  }, [bumpTimeline, announce]);

  const activeSessionId = activeSession?.id ?? null;
  const railRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const quickComposerRef = useRef<CompactComposerHandle>(null);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [themeMenuAbove, setThemeMenuAbove] = useState(false);
  const themeMenuWrapRef = useRef<HTMLDivElement>(null);
  const themeTriggerRef = useRef<HTMLButtonElement>(null);
  const themeItemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [tags, setTags] = useState<Tag[]>([]);
  const [links, setLinks] = useState<TrendLink[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(false);
  const [trendingError, setTrendingError] = useState<string | null>(null);
  const [trendingRetryTick, setTrendingRetryTick] = useState(0);
  const [trendingOpen, setTrendingOpen] = useState<boolean>(() => prefs.pinTrending);
  const homeHost = client ? normalizeInstanceHost(client.instance) : '';
  const exploreScopeId = activeSessionId ?? (homeHost || null);
  const [exploreSourceHost, setExploreSourceHost] = useState<string | null>(() => {
    const saved = loadExploreSource(exploreScopeId);
    return saved && saved !== homeHost ? saved : null;
  });
  const trendingCacheRef = useRef<
    WeakMap<IMastodonClient, Map<string, { tags: Tag[]; links: TrendLink[] }>>
  >(new WeakMap());
  const [drawerViewportBox, setDrawerViewportBox] = useState<{ top: number; height: number } | null>(null);

  useEffect(() => {
    const syncExploreSource = () => {
      const saved = loadExploreSource(exploreScopeId);
      setExploreSourceHost(saved && saved !== homeHost ? saved : null);
    };
    syncExploreSource();
    window.addEventListener(EXPLORE_SOURCE_EVENT, syncExploreSource);
    return () => window.removeEventListener(EXPLORE_SOURCE_EVENT, syncExploreSource);
  }, [exploreScopeId, homeHost]);

  useEffect(() => {
    if (prefs.pinTrending) {
      setTrendingOpen(true);
    }
  }, [prefs.pinTrending]);

  useEffect(() => {
    if (!client) {
      setTags([]);
      setLinks([]);
      setTrendingError(null);
      setTrendingLoading(false);
      return;
    }
    const cacheKey = exploreSourceHost ?? '__home__';
    const clientCache = trendingCacheRef.current.get(client);
    const cached = clientCache?.get(cacheKey);
    if (cached) {
      setTags(cached.tags);
      setLinks(cached.links);
      setTrendingError(null);
      setTrendingLoading(false);
      return;
    }
    setTags([]);
    setLinks([]);
    if (!trendingOpen) {
      setTrendingError(null);
      setTrendingLoading(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setTrendingLoading(true);
    setTrendingError(null);
    const trendingClient = exploreSourceHost ? new RestMastodonClient(exploreSourceHost, null) : client;
    void Promise.allSettled([
      trendingClient.getTrendingTags({ signal: controller.signal }),
      trendingClient.getTrendingLinks({ signal: controller.signal }),
    ]).then(([tagsRes, linksRes]) => {
      if (cancelled || controller.signal.aborted) return;
      const tagsOk = tagsRes.status === 'fulfilled';
      const linksOk = linksRes.status === 'fulfilled';
      if (!tagsOk && !linksOk) {
        setTags([]);
        setLinks([]);
        setTrendingError(
          extractErrorMessage(tagsRes.reason, 'Unable to load trending topics right now.'),
        );
        setTrendingLoading(false);
        return;
      }
      const nextTags = tagsOk ? tagsRes.value.slice(0, 5) : [];
      const nextLinks = linksOk ? linksRes.value.slice(0, 3) : [];
      if (tagsOk && linksOk) {
        let map = trendingCacheRef.current.get(client);
        if (!map) {
          map = new Map();
          trendingCacheRef.current.set(client, map);
        }
        map.set(cacheKey, { tags: nextTags, links: nextLinks });
      }
      setTags(nextTags);
      setLinks(nextLinks);
      setTrendingError(null);
      setTrendingLoading(false);
    });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [client, trendingOpen, exploreSourceHost, trendingRetryTick]);

  const defaultVisibility: Visibility =
    (serverPreferences?.['posting:default:visibility'] as Visibility | undefined) ??
    currentAccount?.source?.privacy ??
    'public';
  const isDrawerOpen = Boolean(inspector) || mobileSearchOpen;
  const isCompactViewport = useCompactViewport();
  const isDrawerDialogActive = isDrawerOpen && isCompactViewport;
  const isMobileSearchDrawer = mobileSearchOpen && !inspector && isCompactViewport;

  useEffect(() => {
    if (isMobileSearchDrawer) {
      setTrendingOpen(true);
    }
  }, [isMobileSearchDrawer]);

  // Track mobile/tablet visualViewport so the right-rail drawer stays cleanly above the on-screen keyboard
  useEffect(() => {
    if (!isDrawerOpen) {
      setDrawerViewportBox(null);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;

    const sync = () => {
      if (window.innerWidth <= 1180) {
        setDrawerViewportBox({ top: vv.offsetTop, height: vv.height });
      } else {
        setDrawerViewportBox(null);
      }
    };
    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
    };
  }, [isDrawerOpen]);

  const drawerStyle: React.CSSProperties | undefined =
    isDrawerOpen && drawerViewportBox
      ? {
          top: `${drawerViewportBox.top}px`,
          height: `${drawerViewportBox.height}px`,
          bottom: 'auto',
        }
      : undefined;

  useDialogFocusTrap(
    isDrawerDialogActive,
    railRef,
    mobileSearchOpen && !inspector ? searchInputRef : undefined,
  );

  // Dismiss & focus management for Theme selector popover
  useEffect(() => {
    if (!themeMenuOpen) return;
    const activeIndex = Math.max(
      0,
      THEME_OPTIONS.findIndex((o) => o.mode === prefs.theme),
    );
    const focusTimer = window.setTimeout(() => {
      themeItemRefs.current[activeIndex]?.focus();
    }, 0);
    const onPointerDown = (e: MouseEvent) => {
      if (!themeMenuWrapRef.current?.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setThemeMenuOpen(false);
        themeTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [themeMenuOpen, prefs.theme]);

  const activeTheme = getThemeOption(prefs.theme);
  const ActiveThemeIcon = activeTheme.icon;

  return (
    <>
      <RightRailSearchShortcut searchInputRef={searchInputRef} />
      {isDrawerOpen && (
        <div
          className="drawer-backdrop drawer-backdrop-tablet"
          aria-hidden="true"
          onClick={() => {
            if (inspector) closeInspector();
            if (mobileSearchOpen) setMobileSearchOpen(false);
          }}
        />
      )}
      <aside
        ref={railRef}
        className={`right-rail ${isDrawerOpen ? 'is-drawer-open' : ''}`}
        style={drawerStyle}
        role={isDrawerDialogActive ? 'dialog' : undefined}
        aria-modal={isDrawerDialogActive ? 'true' : undefined}
        aria-label={inspector ? 'Contextual inspector' : 'Companion dashboard'}
        tabIndex={isDrawerDialogActive ? -1 : undefined}
      >
        {inspector ? (
          <Suspense fallback={<InspectorLoadingFallback />}>
            <ContextualInspector />
          </Suspense>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {mobileSearchOpen && (
              <div className="mobile-search-drawer-header">
                <strong style={{ fontSize: '0.96rem' }}>Search &amp; Discover</strong>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Close search drawer"
                  onClick={() => setMobileSearchOpen(false)}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            )}
          {/* Instant Search */}
          <RightRailQuickSearch
            searchInputRef={searchInputRef}
            mobileSearchOpen={mobileSearchOpen}
            isMobileSearchDrawer={isMobileSearchDrawer}
          />

          {/* Right-Rail Quick Composer */}
          {client?.isAuthenticated && !isCompactViewport && (
            <section className="rail-section" style={{ marginTop: 0 }} aria-label="Quick post composer">
              <div className="rail-section-title">
                <span>Quick Compose</span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--text-secondary)' }}
                    aria-label="Scheduled posts"
                    title="Scheduled posts"
                    onClick={() => {
                      const openScheduled = async () => {
                        await quickComposerRef.current?.flushDraft();
                        setMobileSearchOpen(false);
                        setScheduledModalOpen(true);
                      };
                      void openScheduled();
                    }}
                  >
                    <CalendarClock size={12} aria-hidden="true" />
                    <span>Scheduled</span>
                  </button>
                  <RightRailDraftsButton
                    onOpen={() => {
                      const openDrafts = async () => {
                        await quickComposerRef.current?.flushDraft();
                        setMobileSearchOpen(false);
                        setDraftsModalOpen(true);
                      };
                      void openDrafts();
                    }}
                  />
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--accent-text)' }}
                    onClick={() => {
                      const transfer = async () => {
                        await quickComposerRef.current?.flushDraft();
                        const payload = quickComposerRef.current?.getTransferPayload();
                        if (!payload) {
                          openComposer();
                          return;
                        }
                        openComposer({
                          initialText: payload.text || undefined,
                          initialSpoiler: payload.showCW ? payload.spoilerText : undefined,
                          initialShowCW: payload.showCW,
                          initialVisibility: payload.visibility,
                          initialMedia: payload.media,
                          fromTransfer: payload.hasContent,
                          sourceDraftId: payload.hasContent ? payload.draftId : null,
                        });
                      };
                      void transfer();
                    }}
                  >
                    <Expand size={12} aria-hidden="true" />
                    Full editor
                  </button>
                </div>
              </div>
              <Suspense fallback={<QuickComposerLoadingFallback />}>
                <CompactComposer
                  ref={quickComposerRef}
                  inputId="quick-compose-input"
                  ariaLabel="Write a quick post"
                  placeholder="Share something thoughtful… (@ to mention, # for tags, : for emoji)"
                  submitLabel="Publish"
                  submittingLabel="Posting…"
                  surface="quick"
                  draftId={QUICK_COMPOSE_DRAFT_ID}
                  origin="right-rail"
                  defaultVisibility={defaultVisibility}
                  minHeight={74}
                  clearTextOnContextChange
                  compactVisibilityIcon={false}
                  onPublished={handleQuickPublished}
                />
              </Suspense>
            </section>
          )}

          {/* Trending Hashtags & Links (collapsible, collapsed unless pinned) */}
          {client && (
            <section className="rail-section is-collapsible" style={{ marginTop: 0 }} aria-label="Trending topics">
              <div className="rail-collapse-header">
                <button
                  type="button"
                  className="rail-collapse-btn"
                  aria-expanded={trendingOpen}
                  aria-controls="right-rail-trending"
                  onClick={() => setTrendingOpen((v) => !v)}
                >
                  <span className="rail-collapse-label">
                    <TrendingUp size={13} aria-hidden="true" />
                    <span>Trending</span>
                  </span>
                  {tags.length + links.length > 0 && (
                    <span className="rail-count-pill">{tags.length + links.length}</span>
                  )}
                </button>
                {trendingOpen && (
                  <button
                    type="button"
                    className={`rail-pin-btn ${prefs.pinTrending ? 'is-pinned' : ''}`}
                    aria-pressed={prefs.pinTrending}
                    aria-label={prefs.pinTrending ? 'Unpin open by default' : 'Pin open by default'}
                    title={prefs.pinTrending ? 'Pinned open (click to unpin)' : 'Pin open by default'}
                    onClick={() => {
                      const nextPinned = !prefs.pinTrending;
                      updatePrefs({ pinTrending: nextPinned });
                      announce(nextPinned ? 'Trending pinned open' : 'Trending unpinned');
                    }}
                  >
                    <Pin size={12} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  className="rail-collapse-chevron"
                  aria-hidden="true"
                  tabIndex={-1}
                  onClick={() => setTrendingOpen((v) => !v)}
                >
                  {trendingOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
              </div>

              {trendingOpen && (
                <div id="right-rail-trending" className="rail-collapse-body" style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {trendingLoading && tags.length === 0 && links.length === 0 ? (
                    <CardSkeleton count={4} variant="compact" lines={1} label="Loading trending" />
                  ) : trendingError && tags.length === 0 && links.length === 0 ? (
                    <ViewErrorState
                      variant="banner"
                      compact
                      message={trendingError}
                      onRetry={() => setTrendingRetryTick((t) => t + 1)}
                    />
                  ) : tags.length === 0 && links.length === 0 ? (
                    <div style={{ padding: '8px', fontSize: '0.8rem', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
                      <span>No trending topics right now.</span>
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        style={{ padding: '2px 0', color: 'var(--accent-text)', fontWeight: 600 }}
                        onClick={() => {
                          setMobileSearchOpen(false);
                          navigate({ view: 'explore' });
                        }}
                      >
                        Explore another server
                      </button>
                    </div>
                  ) : null}
                  {tags.map((t) => (
                    <button
                      key={t.name}
                      type="button"
                      className="nav-item-btn"
                      style={{ padding: '6px 8px', fontSize: '0.85rem' }}
                      onClick={() => {
                        setMobileSearchOpen(false);
                        navigate({ view: 'tag', tag: t.name });
                      }}
                    >
                      <Hash size={14} aria-hidden="true" />
                      <span style={{ fontWeight: 600 }}>{t.name}</span>
                      {t.history?.[0]?.uses && (
                        <span style={{ marginLeft: 'auto', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {t.history[0].uses}
                        </span>
                      )}
                    </button>
                  ))}
                  {links.length > 0 && (
                    <div style={{ marginTop: 6, paddingTop: 8, borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {links.map((link, idx) => {
                        const safeLinkUrl = safeExternalUrl(link.url);
                        const content = (
                          <>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{link.provider_name}</div>
                            <div style={{ fontWeight: 600 }}>{link.title}</div>
                          </>
                        );
                        return safeLinkUrl ? (
                          <a
                            key={link.url || idx}
                            href={safeLinkUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ display: 'block', fontSize: '0.82rem', color: 'var(--text-primary)' }}
                          >
                            {content}
                          </a>
                        ) : (
                          <div
                            key={link.url || idx}
                            style={{ display: 'block', fontSize: '0.82rem', color: 'var(--text-primary)' }}
                          >
                            {content}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Quick Appearance & Keyboard Shortcuts Footer */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            <div className="right-rail-menu-wrap" ref={themeMenuWrapRef}>
              {themeMenuOpen && (
                <div
                  id="right-rail-theme-menu"
                  role="menu"
                  aria-label="Theme selector"
                  className={`right-rail-popover ${themeMenuAbove ? 'is-above' : 'is-below'}`}
                  onKeyDown={(e) => {
                    const items = themeItemRefs.current;
                    const idx = items.indexOf(document.activeElement as HTMLButtonElement | null);
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      items[(idx + 1) % THEME_OPTIONS.length]?.focus();
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      items[(idx - 1 + THEME_OPTIONS.length) % THEME_OPTIONS.length]?.focus();
                    } else if (e.key === 'Home') {
                      e.preventDefault();
                      items[0]?.focus();
                    } else if (e.key === 'End') {
                      e.preventDefault();
                      items[THEME_OPTIONS.length - 1]?.focus();
                    } else if (e.key === 'Tab') {
                      setThemeMenuOpen(false);
                    }
                  }}
                >
                  {THEME_OPTIONS.map((option, idx) => {
                    const OptionIcon = option.icon;
                    const checked = prefs.theme === option.mode;
                    return (
                      <button
                        key={option.mode}
                        ref={(el) => {
                          themeItemRefs.current[idx] = el;
                        }}
                        type="button"
                        role="menuitemradio"
                        aria-checked={checked}
                        className={`right-rail-menu-item ${checked ? 'is-active' : ''}`}
                        onClick={() => {
                          updatePrefs({ theme: option.mode });
                          setThemeMenuOpen(false);
                          themeTriggerRef.current?.focus();
                        }}
                      >
                        <span className="right-rail-menu-item-label">
                          <OptionIcon size={14} aria-hidden="true" />
                          <span>{option.label}</span>
                        </span>
                        {checked && <Check size={14} className="right-rail-menu-check" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              )}
              <button
                ref={themeTriggerRef}
                type="button"
                className="btn btn-sm right-rail-theme-trigger"
                aria-haspopup="menu"
                aria-expanded={themeMenuOpen}
                aria-controls="right-rail-theme-menu"
                onClick={() => {
                  setThemeMenuOpen((prev) => {
                    const next = !prev;
                    if (next && themeTriggerRef.current) {
                      const rect = themeTriggerRef.current.getBoundingClientRect();
                      setThemeMenuAbove(rect.bottom + 240 > window.innerHeight);
                    }
                    return next;
                  });
                }}
              >
                <ActiveThemeIcon size={14} aria-hidden="true" />
                <span>{activeTheme.label}</span>
                {themeMenuOpen ? (
                  <ChevronUp size={12} aria-hidden="true" />
                ) : (
                  <ChevronDown size={12} aria-hidden="true" />
                )}
              </button>
            </div>
            {!isMobileSearchDrawer && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShortcutsOpen(true)}
              >
                <Keyboard size={14} aria-hidden="true" />
                Shortcuts (?)
              </button>
            )}
          </div>
          </div>
        )}
      </aside>
    </>
  );
});
RightRail.displayName = 'RightRail';
