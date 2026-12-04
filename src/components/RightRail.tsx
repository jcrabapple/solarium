import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Expand,
  Hash,
  Keyboard,
  Moon,
  Search,
  Send,
  Server,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';
import type { SearchResult, Tag, TrendLink } from '../api/types';
import { useApp } from '../state/AppContext';
import { ContextualInspector } from './ContextualInspector';
import { MentionTextarea } from './MentionTextarea';

export const RightRail: React.FC = () => {
  const {
    client,
    instanceInfo,
    capabilities,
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

  const searchInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult | null>(null);
  const [searching, setSearching] = useState(false);

  const [quickText, setQuickText] = useState('');
  const [quickSending, setQuickSending] = useState(false);

  const [tags, setTags] = useState<Tag[]>([]);
  const [links, setLinks] = useState<TrendLink[]>([]);
  const [trendingOpen, setTrendingOpen] = useState(false);

  // Focus search with `/`
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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

  const handleQuickPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client?.isAuthenticated || !quickText.trim()) return;
    setQuickSending(true);
    try {
      await client.createStatus({
        status: quickText.trim(),
        visibility: 'public',
        quote_approval_policy: 'public',
      });
      setQuickText('');
      bumpTimeline();
      announce('Post published');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to publish post');
    } finally {
      setQuickSending(false);
    }
  };

  const remaining = capabilities.maxCharacters - quickText.length;
  const isDrawerOpen = Boolean(inspector) || mobileSearchOpen;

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
        className={`right-rail ${isDrawerOpen ? 'is-drawer-open' : ''}`}
        aria-label={inspector ? 'Contextual inspector' : 'Companion dashboard'}
      >
        {inspector ? (
          <ContextualInspector />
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
            <label htmlFor="solis-search" className="sr-only">
              Search posts, people, and hashtags
            </label>
            <input
              ref={searchInputRef}
              id="solis-search"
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
                          {acc.display_name || acc.username}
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
                  style={{ fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--accent)' }}
                  onClick={() => openComposer({ initialText: quickText })}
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
                  maxLength={capabilities.maxCharacters}
                  onChange={setQuickText}
                />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '0.76rem', color: remaining < 40 ? 'var(--danger-color)' : 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                    {remaining} left
                  </span>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={!quickText.trim() || quickSending}>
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

          {/* Trending Hashtags & Links (collapsible, collapsed by default) */}
          {(tags.length > 0 || links.length > 0) && (
            <section className="rail-section is-collapsible" style={{ marginTop: 0 }} aria-label="Trending topics">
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
                <span className="rail-collapse-meta">
                  <span className="rail-count-pill">{tags.length + links.length}</span>
                  {trendingOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                </span>
              </button>

              {trendingOpen && (
                <div id="right-rail-trending" className="rail-collapse-body" style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {tags.map((t) => (
                    <button
                      key={t.name}
                      type="button"
                      className="nav-item-btn"
                      style={{ padding: '6px 8px', fontSize: '0.85rem' }}
                      onClick={() => navigate({ view: 'tag', tag: t.name })}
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
              onClick={() => updatePrefs({ theme: prefs.theme === 'light' ? 'dark' : 'light' })}
            >
              {prefs.theme === 'light' ? <Moon size={14} aria-hidden="true" /> : <Sun size={14} aria-hidden="true" />}
              {prefs.theme === 'light' ? 'Dark' : 'Light'}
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
