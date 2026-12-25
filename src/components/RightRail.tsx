import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Clock,
  Contrast,
  Expand,
  FileText,
  Hash,
  Keyboard,
  Moon,
  Pin,
  Search,
  Send,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';
import type { IMastodonClient } from '../api/client';
import type { QuoteApprovalPolicy, SearchResult, Tag, TrendLink, Visibility } from '../api/types';
import { useApp, type ThemeMode } from '../state/AppContext';
import { extractErrorMessage } from '../state/useAsyncViewState';
import {
  deleteDraft,
  getDraft,
  QUICK_DRAFT_ID,
  saveDraft,
  subscribeDraftChanges,
} from '../utils/drafts';
import { countMastodonCharacters, formatRelativeTime, htmlToPlainText } from '../utils/html';
import {
  RECENT_SEARCHES_EVENT,
  clearRecentSearches,
  loadRecentSearches,
  removeRecentSearch,
  saveRecentSearch,
} from '../utils/recentSearches';
import { useCharacterShortcut } from '../utils/useCharacterShortcut';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { MentionTextarea } from './MentionTextarea';
import { AccountName } from './RichText';
import { ViewErrorState } from './ViewErrorState';

const ContextualInspector = lazy(() =>
  import('./ContextualInspector').then((m) => ({ default: m.ContextualInspector })),
);

const InspectorLoadingFallback: React.FC = () => (
  <section className="inspector-panel" aria-label="Loading inspector">
    <div className="inspector-body">
      <div className="empty-state" role="status" aria-live="polite">
        Loading…
      </div>
    </div>
  </section>
);

const VISIBILITY_LABELS: Record<Visibility, string> = {
  public: 'Public',
  unlisted: 'Unlisted',
  private: 'Followers',
  direct: 'Direct',
};

export const RightRail: React.FC = () => {
  const {
    activeSession,
    client,
    capabilities,
    currentAccount,
    prefs,
    updatePrefs,
    inspector,
    openInspector,
    closeInspector,
    navigate,
    openComposer,
    bumpTimeline,
    announce,
    setShortcutsOpen,
    mobileSearchOpen,
    setMobileSearchOpen,
    draftCount,
    setDraftsModalOpen,
  } = useApp();

  const activeSessionId = activeSession?.id ?? null;
  const railRef = useRef<HTMLElement>(null);
  const searchAreaRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentQueries, setRecentQueries] = useState<string[]>(() => loadRecentSearches(activeSessionId));
  const [searchResults, setSearchResults] = useState<SearchResult | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchRetryTick, setSearchRetryTick] = useState(0);
  const [searching, setSearching] = useState(false);

  const [quickText, setQuickText] = useState('');
  const [quickSending, setQuickSending] = useState(false);
  const quickDebounceRef = useRef<number | null>(null);
  const hydratedQuickSessionRef = useRef<string | null>(null);
  const quickUserEditedRef = useRef(false);
  const quickDraftCreatedAtRef = useRef<number | null>(null);

  const [tags, setTags] = useState<Tag[]>([]);
  const [links, setLinks] = useState<TrendLink[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(false);
  const [trendingOpen, setTrendingOpen] = useState<boolean>(() => prefs.pinTrending);
  const trendingCacheRef = useRef<WeakMap<IMastodonClient, { tags: Tag[]; links: TrendLink[] }>>(
    new WeakMap(),
  );
  const [drawerViewportBox, setDrawerViewportBox] = useState<{ top: number; height: number } | null>(null);

  useEffect(() => {
    if (prefs.pinTrending) {
      setTrendingOpen(true);
    }
  }, [prefs.pinTrending]);

  // Focus search with `/`
  useCharacterShortcut((e) => {
    if (e.key === '/') {
      e.preventDefault();
      if (window.innerWidth <= 1180) {
        setMobileSearchOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 40);
      } else {
        searchInputRef.current?.focus();
      }
    }
  });

  useEffect(() => {
    if (!client) {
      setTags([]);
      setLinks([]);
      setTrendingLoading(false);
      return;
    }
    const cached = trendingCacheRef.current.get(client);
    if (cached) {
      setTags(cached.tags);
      setLinks(cached.links);
      setTrendingLoading(false);
      return;
    }
    setTags([]);
    setLinks([]);
    if (!trendingOpen) {
      setTrendingLoading(false);
      return;
    }
    let cancelled = false;
    setTrendingLoading(true);
    void Promise.allSettled([client.getTrendingTags(), client.getTrendingLinks()]).then(
      ([tagsRes, linksRes]) => {
        if (cancelled) return;
        const nextTags = tagsRes.status === 'fulfilled' ? tagsRes.value.slice(0, 5) : [];
        const nextLinks = linksRes.status === 'fulfilled' ? linksRes.value.slice(0, 3) : [];
        trendingCacheRef.current.set(client, { tags: nextTags, links: nextLinks });
        setTags(nextTags);
        setLinks(nextLinks);
        setTrendingLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [client, trendingOpen]);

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
    const timer = window.setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      void client
        .search(trimmed, { limit: 5 })
        .then((res) => {
          if (cancelled) return;
          setSearchResults(res);
          setSearchError(null);
        })
        .catch((err) => {
          if (cancelled) return;
          setSearchResults(null);
          setSearchError(extractErrorMessage(err, 'Search failed'));
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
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

  const defaultVisibility: Visibility = currentAccount?.source?.privacy ?? 'public';
  const defaultQuotePolicy: QuoteApprovalPolicy =
    defaultVisibility === 'private' || defaultVisibility === 'direct'
      ? 'nobody'
      : (currentAccount?.source?.quote_policy ?? 'public');

  const isAuthed = Boolean(client?.isAuthenticated && activeSessionId);

  // Hydrate Quick Compose draft for the active account and listen for external deletion
  useEffect(() => {
    if (quickDebounceRef.current) {
      window.clearTimeout(quickDebounceRef.current);
      quickDebounceRef.current = null;
    }
    hydratedQuickSessionRef.current = null;
    quickDraftCreatedAtRef.current = null;

    if (!isAuthed || !activeSessionId) {
      quickUserEditedRef.current = false;
      setQuickText('');
      return;
    }

    let cancelled = false;
    quickUserEditedRef.current = false;
    setQuickText('');

    void getDraft(activeSessionId, QUICK_DRAFT_ID).then((draft) => {
      if (cancelled) return;
      if (draft?.text) {
        quickUserEditedRef.current = false;
        quickDraftCreatedAtRef.current = draft.createdAt;
        setQuickText(draft.text);
      }
      hydratedQuickSessionRef.current = activeSessionId;
    });

    const unsubscribe = subscribeDraftChanges((ev) => {
      if (ev.sessionId !== activeSessionId) return;
      if (
        ev.type === 'clear-session' ||
        (ev.type === 'delete' && ev.draftId === QUICK_DRAFT_ID)
      ) {
        if (quickDebounceRef.current) {
          window.clearTimeout(quickDebounceRef.current);
          quickDebounceRef.current = null;
        }
        quickDraftCreatedAtRef.current = null;
        quickUserEditedRef.current = false;
        setQuickText('');
      } else if (ev.type === 'save' && ev.draftId === QUICK_DRAFT_ID) {
        if (ev.origin === 'right-rail') return;
        if (quickDebounceRef.current) {
          window.clearTimeout(quickDebounceRef.current);
          quickDebounceRef.current = null;
        }
        quickUserEditedRef.current = false;
        if (ev.draft) {
          quickDraftCreatedAtRef.current = ev.draft.createdAt;
          setQuickText(ev.draft.text);
        } else {
          void getDraft(activeSessionId, QUICK_DRAFT_ID).then((draft) => {
            if (cancelled || !draft) return;
            quickDraftCreatedAtRef.current = draft.createdAt;
            quickUserEditedRef.current = false;
            setQuickText(draft.text);
          });
        }
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
      if (quickDebounceRef.current) {
        window.clearTimeout(quickDebounceRef.current);
        quickDebounceRef.current = null;
      }
    };
  }, [activeSessionId, isAuthed]);

  // Debounced auto-save for Quick Compose
  useEffect(() => {
    if (!isAuthed || !activeSessionId || hydratedQuickSessionRef.current !== activeSessionId) {
      return;
    }
    if (!quickUserEditedRef.current) {
      return;
    }
    if (quickDebounceRef.current) {
      window.clearTimeout(quickDebounceRef.current);
    }
    const textToSave = quickText;
    quickDebounceRef.current = window.setTimeout(() => {
      quickDebounceRef.current = null;
      if (textToSave.trim()) {
        const now = Date.now();
        if (!quickDraftCreatedAtRef.current) quickDraftCreatedAtRef.current = now;
        void saveDraft(
          {
            id: QUICK_DRAFT_ID,
            sessionId: activeSessionId,
            surface: 'quick',
            text: textToSave,
            spoilerText: '',
            showCW: false,
            visibility: defaultVisibility,
            quotePolicy: defaultQuotePolicy,
            language: currentAccount?.source?.language ?? '',
            sensitiveMedia: false,
            media: [],
            poll: null,
            scheduleOpen: false,
            scheduledAt: '',
            replyTo: null,
            quoteStatus: null,
            directTo: null,
            createdAt: quickDraftCreatedAtRef.current,
            updatedAt: now,
          },
          { origin: 'right-rail' },
        );
      } else {
        quickDraftCreatedAtRef.current = null;
        void deleteDraft(activeSessionId, QUICK_DRAFT_ID);
      }
    }, 300);
    return () => {
      if (quickDebounceRef.current) {
        window.clearTimeout(quickDebounceRef.current);
        quickDebounceRef.current = null;
      }
    };
  }, [
    quickText,
    isAuthed,
    activeSessionId,
    defaultVisibility,
    defaultQuotePolicy,
    currentAccount?.source?.language,
  ]);

  const handleQuickPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client?.isAuthenticated || !quickText.trim() || remaining < 0) return;
    setQuickSending(true);
    try {
      await client.createStatus({
        status: quickText.trim(),
        visibility: defaultVisibility,
        quote_approval_policy: defaultQuotePolicy,
      });
      if (quickDebounceRef.current) {
        window.clearTimeout(quickDebounceRef.current);
        quickDebounceRef.current = null;
      }
      quickDraftCreatedAtRef.current = null;
      quickUserEditedRef.current = false;
      setQuickText('');
      if (activeSessionId) {
        await deleteDraft(activeSessionId, QUICK_DRAFT_ID);
      }
      bumpTimeline();
      announce('Post published');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to publish post');
    } finally {
      setQuickSending(false);
    }
  };

  const remaining =
    capabilities.maxCharacters - countMastodonCharacters(quickText, capabilities.charactersReservedPerUrl);
  const isDrawerOpen = Boolean(inspector) || mobileSearchOpen;
  const isCompactViewport = typeof window !== 'undefined' && window.innerWidth <= 1180;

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
    isDrawerOpen && isCompactViewport,
    railRef,
    mobileSearchOpen && !inspector ? searchInputRef : undefined,
  );

  const cycleTheme = () => {
    const order: ThemeMode[] = ['sunroom', 'sunroom-light', 'dark', 'light', 'high-contrast'];
    const idx = order.indexOf(prefs.theme);
    const next = order[(idx + 1) % order.length];
    updatePrefs({ theme: next });
  };

  const nextThemeLabel =
    prefs.theme === 'sunroom'
      ? 'Sunroom Light'
      : prefs.theme === 'sunroom-light'
        ? 'Deep Dark'
        : prefs.theme === 'dark'
          ? 'Paper Light'
          : prefs.theme === 'light'
            ? 'High Contrast'
            : 'Sunroom Dusk';

  return (
    <>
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
        aria-label={inspector ? 'Contextual inspector' : 'Companion dashboard'}
        tabIndex={isDrawerOpen && isCompactViewport ? -1 : undefined}
      >
        {inspector ? (
          <Suspense fallback={<InspectorLoadingFallback />}>
            <ContextualInspector />
          </Suspense>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {mobileSearchOpen && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 4 }}>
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
                placeholder="Search people, #tags, posts (/)"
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
                              <span className="search-post-excerpt">CW: {st.spoiler_text.trim()}</span>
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

          {/* Right-Rail Quick Composer */}
          {client?.isAuthenticated && (
            <section className="rail-section" style={{ marginTop: 0 }} aria-label="Quick post composer">
              <div className="rail-section-title">
                <span>Quick Compose</span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--text-secondary)' }}
                    aria-label={draftCount > 0 ? `Drafts (${draftCount})` : 'Drafts'}
                    onClick={() => {
                      const openDrafts = async () => {
                        if (quickDebounceRef.current && activeSessionId) {
                          window.clearTimeout(quickDebounceRef.current);
                          quickDebounceRef.current = null;
                          if (quickUserEditedRef.current) {
                            if (quickText.trim()) {
                              const now = Date.now();
                              if (!quickDraftCreatedAtRef.current) quickDraftCreatedAtRef.current = now;
                              await saveDraft(
                                {
                                  id: QUICK_DRAFT_ID,
                                  sessionId: activeSessionId,
                                  surface: 'quick',
                                  text: quickText,
                                  spoilerText: '',
                                  showCW: false,
                                  visibility: defaultVisibility,
                                  quotePolicy: defaultQuotePolicy,
                                  language: currentAccount?.source?.language ?? '',
                                  sensitiveMedia: false,
                                  media: [],
                                  poll: null,
                                  scheduleOpen: false,
                                  scheduledAt: '',
                                  replyTo: null,
                                  quoteStatus: null,
                                  directTo: null,
                                  createdAt: quickDraftCreatedAtRef.current,
                                  updatedAt: now,
                                },
                                { origin: 'right-rail' },
                              );
                            } else {
                              quickDraftCreatedAtRef.current = null;
                              await deleteDraft(activeSessionId, QUICK_DRAFT_ID);
                            }
                          }
                        }
                        setMobileSearchOpen(false);
                        setDraftsModalOpen(true);
                      };
                      void openDrafts();
                    }}
                  >
                    <FileText size={12} aria-hidden="true" />
                    <span>Drafts</span>
                    {draftCount > 0 && (
                      <span className="rail-count-pill is-on" aria-hidden="true">
                        {draftCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--accent-text)' }}
                    onClick={() => {
                      const transferred = quickText;
                      if (quickDebounceRef.current) {
                        window.clearTimeout(quickDebounceRef.current);
                        quickDebounceRef.current = null;
                      }
                      quickDraftCreatedAtRef.current = null;
                      quickUserEditedRef.current = false;
                      setQuickText('');
                      if (activeSessionId) {
                        void deleteDraft(activeSessionId, QUICK_DRAFT_ID);
                      }
                      openComposer({
                        initialText: transferred || undefined,
                        fromTransfer: Boolean(transferred.trim()),
                      });
                    }}
                  >
                    <Expand size={12} aria-hidden="true" />
                    Full editor
                  </button>
                </div>
              </div>
              <form onSubmit={handleQuickPost} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label htmlFor="quick-compose-input" className="sr-only">
                  Write a quick post
                </label>
                <MentionTextarea
                  id="quick-compose-input"
                  className="textarea"
                  style={{ minHeight: 74 }}
                  placeholder="Share something thoughtful… (@ to mention)"
                  value={quickText}
                  onChange={(val) => {
                    quickUserEditedRef.current = true;
                    setQuickText(val);
                  }}
                />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: '0.74rem', color: remaining < 0 ? 'var(--danger-color)' : remaining < 40 ? 'var(--fav-color)' : 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                    {VISIBILITY_LABELS[defaultVisibility]} • {remaining} left
                  </span>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={!quickText.trim() || remaining < 0 || quickSending}>
                    <Send size={13} aria-hidden="true" />
                    {quickSending ? 'Posting…' : 'Publish'}
                  </button>
                </div>
              </form>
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
                    <div className="empty-state" role="status" style={{ padding: '10px 8px', fontSize: '0.8rem' }}>
                      Loading trending…
                    </div>
                  ) : tags.length === 0 && links.length === 0 ? (
                    <div style={{ padding: '8px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      No trending topics right now.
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
                      {links.map((link) => (
                        <a
                          key={link.url}
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ display: 'block', fontSize: '0.82rem', color: 'var(--text-primary)' }}
                        >
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{link.provider_name}</div>
                          <div style={{ fontWeight: 600 }}>{link.title}</div>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Quick Appearance & Keyboard Shortcuts Footer */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={cycleTheme}
              title={`Switch theme to ${nextThemeLabel}`}
            >
              {prefs.theme === 'sunroom' || prefs.theme === 'dark' ? (
                <Sun size={14} aria-hidden="true" />
              ) : prefs.theme === 'light' ? (
                <Contrast size={14} aria-hidden="true" />
              ) : (
                <Moon size={14} aria-hidden="true" />
              )}
              {nextThemeLabel}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShortcutsOpen(true)}
            >
              <Keyboard size={14} aria-hidden="true" />
              Shortcuts (?)
            </button>
          </div>
          </div>
        )}
      </aside>
    </>
  );
};
