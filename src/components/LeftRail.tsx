import React, { useRef, useState } from 'react';
import {
  Bell,
  Bookmark,
  ChevronDown,
  ChevronRight,
  Compass,
  ExternalLink,
  FolderHeart,
  GitCommitHorizontal,
  Globe,
  Hash,
  Home,
  List as ListIcon,
  LogOut,
  Mail,
  PenSquare,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Star,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { APP_COMMIT, GITHUB_REPO_URL, getCommitUrl } from '../utils/buildInfo';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { AccountName } from './RichText';

export const LeftRail: React.FC = () => {
  const {
    sessions,
    activeSession,
    currentAccount,
    capabilities,
    lists,
    collections,
    unreadNotifCount,
    unreadMessagesCount,
    prefs,
    updatePrefs,
    route,
    navigate,
    openComposer,
    openInspector,
    switchSession,
    removeSession,
    setAuthModalOpen,
    mobileMenuOpen,
    setMobileMenuOpen,
    setMobileSearchOpen,
  } = useApp();

  const railRef = useRef<HTMLElement>(null);
  useDialogFocusTrap(mobileMenuOpen, railRef);

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [lensOpen, setLensOpen] = useState(false);
  const [spacesOpen, setSpacesOpen] = useState(false);
  const authed = Boolean(activeSession?.mode !== 'public');
  const activeLensCount = [prefs.hideBoosts, prefs.hideReplies, prefs.onlyMedia].filter(Boolean).length;

  const navItems = [
    ...(authed ? [{ id: 'home', label: 'Home', icon: Home, route: { view: 'home' } as const }] : []),
    ...(authed
      ? [
          {
            id: 'notifications',
            label: 'Notifications',
            icon: Bell,
            route: { view: 'notifications' } as const,
            badge: unreadNotifCount,
          },
          {
            id: 'messages',
            label: 'Messages',
            icon: Mail,
            route: { view: 'messages' } as const,
            badge: unreadMessagesCount,
          },
        ]
      : []),
    { id: 'local', label: 'Local', icon: Users, route: { view: 'local' } as const },
    { id: 'federated', label: 'Federated', icon: Globe, route: { view: 'federated' } as const },
    { id: 'explore', label: 'Explore', icon: Compass, route: { view: 'explore' } as const },
    { id: 'search', label: 'Search', icon: Search, route: { view: 'search' } as const },
    ...(authed
      ? [
          { id: 'topics', label: 'Topics', icon: Hash, route: { view: 'topics' } as const },
          { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark, route: { view: 'bookmarks' } as const },
          { id: 'favourites', label: 'Favourites', icon: Star, route: { view: 'favourites' } as const },
        ]
      : []),
    { id: 'settings', label: 'Settings', icon: Settings, route: { view: 'settings' } as const },
  ];

  return (
    <>
      {mobileMenuOpen && (
        <div
          className="drawer-backdrop"
          aria-hidden="true"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}
      <aside
        ref={railRef}
        className={`left-rail ${mobileMenuOpen ? 'is-mobile-open' : ''}`}
        aria-label="Primary navigation and timeline controls"
        tabIndex={mobileMenuOpen ? -1 : undefined}
      >
        <div className="brand-row">
          <button
            type="button"
            className="brand-mark"
            onClick={() => navigate(authed ? { view: 'home' } : { view: 'local' })}
            aria-label="Solarium home"
          >
            <span className="brand-sun" aria-hidden="true">
              <Sun size={18} />
            </span>
            <span>Solarium</span>
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="version-pill" title={`Mastodon API v${capabilities.apiVersion}`}>
              API v{capabilities.apiVersion}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-icon tablet-search-btn"
              aria-label="Search & Discover"
              title="Search & Discover (/)"
              onClick={() => setMobileSearchOpen(true)}
            >
              <Search size={17} aria-hidden="true" />
            </button>
            {mobileMenuOpen && (
              <button
                type="button"
                className="btn btn-ghost btn-icon mobile-only-close"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

      <nav aria-label="Main sections">
        <ul className="nav-list">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = route.view === item.route.view;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className="nav-item-btn"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => navigate(item.route)}
                >
                  <Icon size={18} aria-hidden="true" />
                  <span>{item.label}</span>
                  {item.badge && item.badge > 0 ? (
                    <>
                      <span className="sr-only"> ({item.badge} unread)</span>
                      <span className="nav-badge" aria-hidden="true">
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    </>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <button
        type="button"
        className="compose-cta"
        disabled={!authed}
        onClick={() => {
          setMobileMenuOpen(false);
          openComposer();
        }}
        title={authed ? 'Compose new post (shortcut: n)' : 'Sign in to compose posts'}
      >
        <PenSquare size={18} aria-hidden="true" />
        <span>New Post</span>
      </button>

      {/* Phanpy-inspired Timeline Lens Controls (collapsible, collapsed by default) */}
      <section className="rail-section is-collapsible" aria-label="Timeline view controls">
        <button
          type="button"
          className="rail-collapse-btn"
          aria-expanded={lensOpen}
          aria-controls="left-rail-lens"
          onClick={() => setLensOpen((v) => !v)}
        >
          <span className="rail-collapse-label">
            <SlidersHorizontal size={13} aria-hidden="true" />
            <span>Timeline Lens</span>
          </span>
          <span className="rail-collapse-meta">
            {activeLensCount > 0 && <span className="rail-count-pill is-on">{activeLensCount}</span>}
            {lensOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          </span>
        </button>

        {lensOpen && (
          <div id="left-rail-lens" className="rail-collapse-body">
            <div className="toggle-row">
              <label htmlFor="sw-group-boosts">Boosts carousel</label>
              <button
                id="sw-group-boosts"
                type="button"
                role="switch"
                aria-checked={prefs.groupBoosts}
                className="switch-btn"
                onClick={() => updatePrefs({ groupBoosts: !prefs.groupBoosts })}
              />
            </div>
            <div className="toggle-row">
              <label htmlFor="sw-hide-boosts">Hide boosts</label>
              <button
                id="sw-hide-boosts"
                type="button"
                role="switch"
                aria-checked={prefs.hideBoosts}
                className="switch-btn"
                onClick={() => updatePrefs({ hideBoosts: !prefs.hideBoosts })}
              />
            </div>
            <div className="toggle-row">
              <label htmlFor="sw-hide-replies">Hide replies</label>
              <button
                id="sw-hide-replies"
                type="button"
                role="switch"
                aria-checked={prefs.hideReplies}
                className="switch-btn"
                onClick={() => updatePrefs({ hideReplies: !prefs.hideReplies })}
              />
            </div>
            <div className="toggle-row">
              <label htmlFor="sw-only-media">Media only</label>
              <button
                id="sw-only-media"
                type="button"
                role="switch"
                aria-checked={prefs.onlyMedia}
                className="switch-btn"
                onClick={() => updatePrefs({ onlyMedia: !prefs.onlyMedia })}
              />
            </div>
          </div>
        )}
      </section>

      {/* Pinned Lists & Collections (collapsible, collapsed by default) */}
      {(lists.length > 0 || collections.length > 0) && (
        <section className="rail-section is-collapsible" aria-label="Lists and collections">
          <button
            type="button"
            className="rail-collapse-btn"
            aria-expanded={spacesOpen}
            aria-controls="left-rail-spaces"
            onClick={() => setSpacesOpen((v) => !v)}
          >
            <span className="rail-collapse-label">
              <ListIcon size={13} aria-hidden="true" />
              <span>Spaces</span>
            </span>
            <span className="rail-collapse-meta">
              <span className="rail-count-pill">{lists.length + collections.length}</span>
              {spacesOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
            </span>
          </button>

          {spacesOpen && (
            <div id="left-rail-spaces" className="rail-collapse-body" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {lists.slice(0, 6).map((list) => (
                <button
                  key={list.id}
                  type="button"
                  className="nav-item-btn"
                  style={{ padding: '6px 9px', fontSize: '0.85rem' }}
                  aria-current={route.view === 'list' && route.listId === list.id ? 'page' : undefined}
                  onClick={() => navigate({ view: 'list', listId: list.id, title: list.title })}
                >
                  <ListIcon size={14} aria-hidden="true" />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {list.title}
                  </span>
                </button>
              ))}
              {collections.slice(0, 4).map((col) => (
                <button
                  key={col.id}
                  type="button"
                  className="nav-item-btn"
                  style={{ padding: '6px 9px', fontSize: '0.85rem' }}
                  onClick={() => openInspector({ kind: 'collection', collectionId: col.id })}
                >
                  <FolderHeart size={14} aria-hidden="true" />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {col.name}
                  </span>
                </button>
              ))}
              <button
                type="button"
                className="nav-item-btn"
                style={{
                  padding: '6px 9px',
                  fontSize: '0.82rem',
                  color: 'var(--accent-text)',
                  fontWeight: 600,
                  marginTop: 2,
                  borderTop: '1px solid var(--border-subtle)',
                  borderRadius: '0 0 var(--radius-xs) var(--radius-xs)',
                }}
                aria-current={route.view === 'lists' ? 'page' : undefined}
                onClick={() => navigate({ view: 'lists' })}
              >
                <span>
                  {lists.length > 6 || collections.length > 4
                    ? `See all (${lists.length + collections.length})…`
                    : 'See all Spaces…'}
                </span>
                <ChevronRight size={14} style={{ marginLeft: 'auto' }} aria-hidden="true" />
              </button>
            </div>
          )}
        </section>
      )}

      {/* Multi-Account Switcher */}
      <div className="account-card">
        {currentAccount ? (
          <>
            <div className="account-row">
              <button
                type="button"
                className="account-profile-btn"
                onClick={() => navigate({ view: 'profile', accountId: currentAccount.id })}
              >
                <img
                  src={currentAccount.avatar_static || currentAccount.avatar}
                  alt=""
                  className="avatar avatar-sm"
                />
                <div className="account-meta">
                  <div className="account-name">
                    <AccountName
                      name={currentAccount.display_name || currentAccount.username}
                      emojis={currentAccount.emojis}
                    />
                  </div>
                  <div className="account-acct" title={`@${currentAccount.acct}`}>
                    @{currentAccount.acct}
                  </div>
                </div>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-expanded={switcherOpen}
                aria-label="Switch or add account"
                onClick={() => setSwitcherOpen((v) => !v)}
              >
                <Plus size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="account-stats">
              <span>
                <strong>{currentAccount.following_count.toLocaleString()}</strong> following
              </span>
              <span aria-hidden="true" className="account-stats-dot">
                ·
              </span>
              <span>
                <strong>{currentAccount.followers_count.toLocaleString()}</strong> followers
              </span>
            </div>
          </>
        ) : (
          <div className="account-row">
            <div className="account-meta">
              <div className="account-name">{activeSession?.instance}</div>
              <div className="account-acct">Public guest mode</div>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setAuthModalOpen(true)}>
              Sign in
            </button>
          </div>
        )}

        {switcherOpen && (
          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {sessions.map((s) => (
              <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ flex: 1, justifyContent: 'flex-start', fontWeight: s.id === activeSession?.id ? 700 : 500 }}
                  onClick={() => {
                    switchSession(s.id);
                    setSwitcherOpen(false);
                  }}
                >
                  {s.account ? `@${s.account.username}` : s.instance}
                  {s.mode === 'demo' ? ' (Demo)' : s.mode === 'public' ? ' (Guest)' : ''}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  style={{ width: 26, height: 26 }}
                  aria-label={`Sign out of ${s.instance}`}
                  onClick={() => removeSession(s.id)}
                >
                  <LogOut size={13} aria-hidden="true" />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setSwitcherOpen(false);
                setAuthModalOpen(true);
              }}
            >
              <Plus size={14} aria-hidden="true" />
              Connect another server
            </button>
          </div>
        )}
      </div>

      {/* About Solarium */}
      <section className="rail-section rail-about" aria-label="About Solarium">
        <div className="rail-section-title" style={{ marginBottom: 6 }}>
          <span>About Solarium</span>
          <Sun size={13} aria-hidden="true" />
        </div>
        <div className="rail-about-row">
          <span className="rail-about-commit">
            <GitCommitHorizontal size={13} aria-hidden="true" />
            {getCommitUrl() ? (
              <a
                href={getCommitUrl()!}
                target="_blank"
                rel="noopener noreferrer"
                title={`View commit ${APP_COMMIT} on GitHub`}
              >
                <code>{APP_COMMIT}</code>
              </a>
            ) : (
              <code>{APP_COMMIT}</code>
            )}
          </span>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="rail-about-link"
          >
            <span>GitHub</span>
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        </div>
      </section>
    </aside>
    </>
  );
};
