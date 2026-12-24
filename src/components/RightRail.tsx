import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Contrast,
  Expand,
  Hash,
  Keyboard,
  Moon,
  Pin,
  Search,
  Send,
  Server,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';
import type { QuoteApprovalPolicy, SearchResult, Tag, TrendLink, Visibility } from '../api/types';
import { useApp, type ThemeMode } from '../state/AppContext';
import {
  deleteDraft,
  getDraft,
  QUICK_DRAFT_ID,
  saveDraft,
  subscribeDraftChanges,
} from '../utils/drafts';
import { countMastodonCharacters } from '../utils/html';
import { useCharacterShortcut } from '../utils/useCharacterShortcut';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { MentionTextarea } from './MentionTextarea';
import { AccountName } from './RichText';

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
    instanceInfo,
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
  } = useApp();

  const railRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult | null>(null);
  const [searching, setSearching] = useState(false);

  const [quickText, setQuickText] = useState('');
  const [quickSending, setQuickSending] = useState(false);
  const quickDebounceRef = useRef<number | null>(null);
  const hydratedQuickSessionRef = useRef<string | null>(null);
  const quickUserEditedRef = useRef(false);
  const quickDraftCreatedAtRef = useRef<number | null>(null);

  const [tags, setTags] = useState<Tag[]>([]);
  const [links, setLinks] = useState<TrendLink[]>([]);
  const [trendingOpen, setTrendingOpen] = useState<boolean>(() => prefs.pinTrending);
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
    if (!client) return;
    void Promise.all([client.getTrendingTags(), client.getTrendingLinks()]).then(([t, l]) => {
      setTags(t.slice(0, 5));
      setLinks(l.slice(0, 3));
    });
  }, [client]);

  useEffect(() => {
    if (!client || !query.trim()) {
      setSearchResults(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setSearching(true);
      void client
        .search(query.trim(), { limit: 5 })
        .then(setSearchResults)
        .catch(() => setSearchResults(null))
        .finally(() => setSearching(false));
    }, 240);
    return () => window.clearTimeout(timer);
  }, [client, query]);

  const defaultVisibility: Visibility = currentAccount?.source?.privacy ?? 'public';
  const defaultQuotePolicy: QuoteApprovalPolicy =
    defaultVisibility === 'private' || defaultVisibility === 'direct'
      ? 'nobody'
      : (currentAccount?.source?.quote_policy ?? 'public');

  const activeSessionId = activeSession?.id ?? null;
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
        void saveDraft({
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
        });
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
          <div className="search-box">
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
          </div>

          {query.trim() && (
            <section className="rail-section" style={{ marginTop: 0 }} aria-label="Search results">
              <div className="rail-section-title">
                <span>{searching ? 'Searching…' : 'Search Results'}</span>
                <button type="button" className="btn-ghost btn-sm" onClick={() => setQuery('')}>
                  Clear
                </button>
              </div>
              {searchResults &&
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
                        navigate({ view: 'tag', tag: tag.name });
                        setQuery('');
                      }}
                    >
                      <Hash size={14} aria-hidden="true" />
                      <span>#{tag.name}</span>
                    </button>
                  ))}
                  {searchResults?.statuses.slice(0, 2).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      className="nav-item-btn"
                      style={{ padding: '6px 8px', fontSize: '0.82rem', alignItems: 'flex-start' }}
                      onClick={() => {
                        openInspector({ kind: 'thread', statusId: st.id });
                        setQuery('');
                      }}
                    >
                      <span>Post by @{st.account.username}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Right-Rail Quick Composer */}
          {client?.isAuthenticated && (
            <section className="rail-section" style={{ marginTop: 0 }} aria-label="Quick post composer">
              <div className="rail-section-title">
                <span>Quick Compose</span>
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

          {/* Server & Mastodon 5.0 API v12 Capability Card */}
          <section className="rail-section" style={{ marginTop: 0 }} aria-label="Connected server capabilities">
            <div className="rail-section-title">
              <span>{instanceInfo?.domain || 'Server'}</span>
              <Server size={13} aria-hidden="true" />
            </div>
            <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              Mastodon <strong>{capabilities.serverVersion}</strong> • API v{capabilities.apiVersion}
            </div>
            <div className="capability-grid">
              <span className={`cap-chip ${capabilities.isMastodon5 ? 'is-on' : ''}`}>5.0 v12</span>
              <span className={`cap-chip ${capabilities.quoteAuthoring ? 'is-on' : ''}`}>Quotes</span>
              <span className={`cap-chip ${capabilities.collections ? 'is-on' : ''}`}>Collections</span>
              <span className={`cap-chip ${capabilities.groupedNotifications ? 'is-on' : ''}`}>Notifs v2</span>
              <span className={`cap-chip ${capabilities.accountState ? 'is-on' : ''}`}>AccountState</span>
            </div>
          </section>

          {/* Trending Hashtags & Links (collapsible, collapsed unless pinned) */}
          {(tags.length > 0 || links.length > 0) && (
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
                  <span className="rail-count-pill">{tags.length + links.length}</span>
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
