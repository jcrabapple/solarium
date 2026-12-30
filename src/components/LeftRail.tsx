import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Compass,
  FolderHeart,
  Globe,
  Hash,
  Home,
  Info,
  List as ListIcon,
  LogOut,
  Mail,
  PanelRight,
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
import { useAppActions, useAppCore, useAppOverlays, useAppUnread } from '../state/AppContext';
import { countDrafts } from '../utils/drafts';
import { useCompactViewport } from '../utils/useCompactViewport';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { AccountName } from './RichText';

const LeftRailUnreadBadge: React.FC<{ kind: 'notifications' | 'messages' }> = ({ kind }) => {
  const { unreadNotifCount, unreadMessagesCount } = useAppUnread();
  const count = kind === 'notifications' ? unreadNotifCount : unreadMessagesCount;
  if (count <= 0) return null;

  return (
    <>
      <span className="sr-only"> ({count} unread)</span>
      <span className="nav-badge" aria-hidden="true">
        {count > 99 ? '99+' : count}
      </span>
    </>
  );
};

export const LeftRail: React.FC = () => {
  const {
    sessions,
    activeSession,
    currentAccount,
    lists,
    collections,
    prefs,
    route,
  } = useAppCore();
  const {
    updatePrefs,
    navigate,
    openComposer,
    openGuestInteraction,
    openInspector,
    switchSession,
    removeSession,
    setAuthModalOpen,
    setMobileMenuOpen,
    setMobileSearchOpen,
    confirm,
  } = useAppActions();
  const { mobileMenuOpen } = useAppOverlays();

  const railRef = useRef<HTMLElement>(null);
  const lensTriggerRef = useRef<HTMLButtonElement>(null);
  const switcherToggleRef = useRef<HTMLButtonElement>(null);
  const isCompactViewport = useCompactViewport();
  const isDrawerDialogActive = mobileMenuOpen && isCompactViewport;
  useDialogFocusTrap(isDrawerDialogActive, railRef);

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const restoreSwitcherFocusRef = useRef(false);
  const [lensOpen, setLensOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [spacesOpenOverride, setSpacesOpenOverride] = useState<boolean | null>(null);

  // Restore focus to the switcher toggle after the session switch/close has committed,
  // so the toggle is not unmounted out from under the focused element.
  useEffect(() => {
    if (switcherOpen || !restoreSwitcherFocusRef.current) return;
    restoreSwitcherFocusRef.current = false;
    const toggle = switcherToggleRef.current;
    if (toggle && toggle.isConnected) {
      toggle.focus();
    }
  }, [switcherOpen, activeSession?.id]);

  useEffect(() => {
    const onOpenTimelineLens = () => {
      setLensOpen(true);
      window.setTimeout(() => {
        lensTriggerRef.current?.scrollIntoView?.({ block: 'nearest' });
        lensTriggerRef.current?.focus();
      }, 20);
    };
    window.addEventListener('solarium:open-timeline-lens', onOpenTimelineLens);
    return () => window.removeEventListener('solarium:open-timeline-lens', onOpenTimelineLens);
  }, []);
  const authed = Boolean(activeSession?.mode !== 'public');
  const activeLensCount = [prefs.hideBoosts, prefs.hideReplies, prefs.onlyMedia].filter(Boolean).length;
  const totalSpaces = lists.length + collections.length;
  const spacesOpen = spacesOpenOverride ?? totalSpaces === 0;
  const libraryRouteActive =
    route.view === 'topics' || route.view === 'bookmarks' || route.view === 'favourites';

  const navItems = [
    ...(authed ? [{ id: 'home', label: 'Home', icon: Home, route: { view: 'home' } as const }] : []),
    ...(authed
      ? [
          {
            id: 'notifications',
            label: 'Notifications',
            icon: Bell,
            route: { view: 'notifications' } as const,
            badgeKind: 'notifications' as const,
          },
          {
            id: 'messages',
            label: 'Messages',
            icon: Mail,
            route: { view: 'messages' } as const,
            badgeKind: 'messages' as const,
          },
        ]
      : []),
    { id: 'local', label: 'Local', icon: Users, route: { view: 'local' } as const },
    { id: 'federated', label: 'Federated', icon: Globe, route: { view: 'federated' } as const },
    { id: 'explore', label: 'Explore', icon: Compass, route: { view: 'explore' } as const },
    ...(authed
      ? [{ id: 'lists', label: 'Lists & Spaces', icon: ListIcon, route: { view: 'lists' } as const }]
      : []),
  ];

  const libraryItems = [
    { id: 'topics', label: 'Topics', icon: Hash, route: { view: 'topics' } as const },
    { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark, route: { view: 'bookmarks' } as const },
    { id: 'favourites', label: 'Favorites', icon: Star, route: { view: 'favourites' } as const },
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
        role={isDrawerDialogActive ? 'dialog' : undefined}
        aria-modal={isDrawerDialogActive ? 'true' : undefined}
        aria-label="Primary navigation and timeline controls"
        tabIndex={isDrawerDialogActive ? -1 : undefined}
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
                  {'badgeKind' in item && item.badgeKind ? (
                    <LeftRailUnreadBadge kind={item.badgeKind} />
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
        onClick={() => {
          setMobileMenuOpen(false);
          if (authed) {
            openComposer();
          } else {
            openGuestInteraction({ action: 'compose' });
          }
        }}
        title={authed ? 'Compose new post (shortcut: n)' : 'Sign in to compose a new post (shortcut: n)'}
      >
        <PenSquare size={18} aria-hidden="true" />
        <span>New Post</span>
      </button>

      {/* Phanpy-inspired Timeline Lens Controls (collapsible, collapsed by default) */}
      <section className="rail-section is-collapsible" aria-label="Timeline view controls">
        <button
          ref={lensTriggerRef}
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
            <div className={`toggle-row ${prefs.hideBoosts ? 'is-disabled' : ''}`}>
              <div className="toggle-row-label">
                <label htmlFor="sw-group-boosts">Boosts carousel</label>
                {prefs.hideBoosts && (
                  <span id="sw-group-boosts-note" className="toggle-row-note">
                    Boosts are hidden
                  </span>
                )}
              </div>
              <button
                id="sw-group-boosts"
                type="button"
                role="switch"
                aria-checked={prefs.hideBoosts ? false : prefs.groupBoosts}
                aria-describedby={prefs.hideBoosts ? 'sw-group-boosts-note' : undefined}
                disabled={prefs.hideBoosts}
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

      {/* Library: Topics, Bookmarks, Favorites (collapsible, collapsed by default) */}
      {authed && (
        <section className="rail-section is-collapsible" aria-label="Library">
          <button
            type="button"
            className="rail-collapse-btn"
            aria-expanded={libraryOpen}
            aria-controls="left-rail-library"
            onClick={() => setLibraryOpen((v) => !v)}
          >
            <span className="rail-collapse-stack">
              <span className="rail-collapse-label">
                <Bookmark size={13} aria-hidden="true" />
                <span>Library</span>
              </span>
              {!libraryOpen && (
                <span className="rail-collapse-subtitle">Topics, Bookmarks, Favorites</span>
              )}
            </span>
            <span className="rail-collapse-meta">
              {libraryRouteActive && !libraryOpen && (
                <span className="rail-count-pill is-on" aria-hidden="true">•</span>
              )}
              {libraryOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
            </span>
          </button>

          {libraryOpen && (
            <div id="left-rail-library" className="rail-collapse-body" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {libraryItems.map((item) => {
                const Icon = item.icon;
                const active = route.view === item.route.view;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="nav-item-btn"
                    style={{ padding: '6px 9px', fontSize: '0.85rem' }}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => navigate(item.route)}
                  >
                    <Icon size={14} aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Pinned Lists & Collections (permanently visible for signed-in users, expanded when empty) */}
      {authed && (
        <section className="rail-section is-collapsible" aria-label="Lists and Spaces">
          <button
            type="button"
            className="rail-collapse-btn"
            aria-expanded={spacesOpen}
            aria-controls="left-rail-spaces"
            onClick={() => setSpacesOpenOverride(!spacesOpen)}
          >
            <span className="rail-collapse-label">
              <ListIcon size={13} aria-hidden="true" />
              <span>Spaces</span>
            </span>
            <span className="rail-collapse-meta">
              {totalSpaces > 0 && <span className="rail-count-pill">{totalSpaces}</span>}
              {spacesOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
            </span>
          </button>

          {spacesOpen && (
            <div id="left-rail-spaces" className="rail-collapse-body" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {totalSpaces === 0 ? (
                <div className="rail-spaces-empty">
                  <p className="rail-spaces-empty-text">No lists or collections yet</p>
                  <div className="rail-spaces-empty-actions">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => navigate({ view: 'lists', createList: true })}
                    >
                      <Plus size={13} aria-hidden="true" />
                      New List
                    </button>
                    <button
                      type="button"
                      className="rail-spaces-manage-link"
                      onClick={() => navigate({ view: 'lists' })}
                    >
                      Manage Lists &amp; Spaces
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {lists.slice(0, 6).map((list) => (
                    <button
                      key={list.id}
                      type="button"
                      className="nav-item-btn"
                      style={{ padding: '6px 9px', fontSize: '0.85rem' }}
                      title="Open list timeline"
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
                      title="Opens in right inspector"
                      onClick={() => openInspector({ kind: 'collection', collectionId: col.id })}
                    >
                      <FolderHeart size={14} aria-hidden="true" />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {col.name}
                      </span>
                      <span className="sr-only"> (opens in inspector)</span>
                      <PanelRight size={13} className="space-inspector-cue" aria-hidden="true" />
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
                        ? `Manage Lists & Spaces (${totalSpaces})…`
                        : 'Manage Lists & Spaces'}
                    </span>
                    <ChevronRight size={14} style={{ marginLeft: 'auto' }} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {/* Multi-Account Switcher */}
      <div className={`account-card${activeSession?.mode === 'demo' ? ' is-demo' : ''}`}>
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
                    <span className="account-name-text">
                      <AccountName
                        name={currentAccount.display_name || currentAccount.username}
                        emojis={currentAccount.emojis}
                      />
                    </span>
                    {activeSession?.mode === 'demo' && (
                      <span className="demo-mode-badge">Demo</span>
                    )}
                  </div>
                  <div className="account-acct" title={`@${currentAccount.acct}`}>
                    @{currentAccount.acct}
                  </div>
                </div>
              </button>
              <button
                ref={switcherToggleRef}
                type="button"
                className="btn btn-ghost btn-icon"
                aria-expanded={switcherOpen}
                aria-label="Switch or add account"
                onClick={() => setSwitcherOpen((v) => !v)}
              >
                <ChevronsUpDown size={16} aria-hidden="true" />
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
            {activeSession?.mode === 'demo' && (
              <div className="account-demo-footer">
                <p className="account-demo-note">Local sandbox · stays on this device</p>
                <button
                  type="button"
                  className="btn btn-sm account-demo-connect"
                  onClick={() => {
                    setSwitcherOpen(false);
                    setMobileMenuOpen(false);
                    setAuthModalOpen(true);
                  }}
                >
                  Connect account
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="account-row">
            <div className="account-meta">
              <div className="account-name">{activeSession?.instance}</div>
              <div className="account-acct">Public guest mode</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setAuthModalOpen(true)}>
                Sign in
              </button>
              {sessions.length > 1 && (
                <button
                  ref={switcherToggleRef}
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-expanded={switcherOpen}
                  aria-label="Switch or add account"
                  onClick={() => setSwitcherOpen((v) => !v)}
                >
                  <ChevronsUpDown size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

        {switcherOpen && (
          <div
            className="account-switcher-list"
            role="group"
            aria-label="Connected accounts"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                restoreSwitcherFocusRef.current = true;
                setSwitcherOpen(false);
              }
            }}
          >
            {sessions.map((s) => {
              const isActive = s.id === activeSession?.id;
              const isDemoSession = s.mode === 'demo';
              const fullHandle = s.account ? `@${s.account.username}@${s.instance}` : s.instance;
              const avatarSrc = s.account ? s.account.avatar_static || s.account.avatar : '';
              const modeSuffix =
                s.mode === 'public' ? ' (Guest)' : isDemoSession ? ' (Demo)' : '';
              const fallbackName = `${s.instance}${modeSuffix}`;
              const secondaryLabel = s.account
                ? fullHandle
                : s.mode === 'public'
                  ? 'Public guest mode'
                  : s.instance;

              return (
                <div key={s.id} className={`account-switcher-row${isActive ? ' is-active' : ''}`}>
                  <button
                    type="button"
                    className="account-switcher-btn"
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => {
                      if (!isActive) {
                        switchSession(s.id);
                      }
                      restoreSwitcherFocusRef.current = true;
                      setSwitcherOpen(false);
                    }}
                  >
                    {avatarSrc ? (
                      <img src={avatarSrc} alt="" className="avatar account-switcher-avatar" />
                    ) : (
                      <span
                        className="account-switcher-avatar account-switcher-avatar-fallback"
                        aria-hidden="true"
                      >
                        <Globe size={14} />
                      </span>
                    )}
                    <span className="account-switcher-meta">
                      <span className="account-switcher-name" title={s.account ? undefined : fallbackName}>
                        {s.account ? (
                          <>
                            <span className="account-switcher-name-text">
                              <AccountName
                                name={s.account.display_name || s.account.username}
                                emojis={s.account.emojis}
                              />
                            </span>
                            {isDemoSession && (
                              <span className="demo-mode-badge demo-mode-badge-sm">Demo</span>
                            )}
                          </>
                        ) : (
                          <>
                            <span className="account-switcher-name-text">{s.instance}</span>
                            {isDemoSession ? (
                              <span className="demo-mode-badge demo-mode-badge-sm">Demo</span>
                            ) : (
                              modeSuffix && (
                                <span className="account-switcher-mode-tag">{modeSuffix}</span>
                              )
                            )}
                          </>
                        )}
                      </span>
                      <span className="account-switcher-handle" title={fullHandle}>
                        {secondaryLabel}
                      </span>
                    </span>
                    {isActive && (
                      <Check
                        size={14}
                        className="account-switcher-check"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon account-switcher-signout"
                    aria-label={isDemoSession ? 'Exit demo workspace' : `Sign out of ${fullHandle}`}
                    title={isDemoSession ? 'Exit demo workspace' : `Sign out of ${fullHandle}`}
                    onClick={async () => {
                      const savedDraftCount = await countDrafts(s.id);
                      if (isDemoSession) {
                        const description =
                          savedDraftCount > 0
                            ? `Exiting the demo workspace removes this local sandbox from your browser and clears ${savedDraftCount} saved demo ${savedDraftCount === 1 ? 'draft' : 'drafts'}. No live Mastodon server is affected.`
                            : 'Exiting the demo workspace removes this local sandbox from your browser and clears any local demo drafts. No live Mastodon server is affected.';
                        const confirmed = await confirm({
                          title: 'Exit demo workspace?',
                          description,
                          confirmLabel: 'Exit demo',
                          tone: 'default',
                        });
                        if (!confirmed) return;
                        removeSession(s.id);
                        restoreSwitcherFocusRef.current = true;
                        setSwitcherOpen(false);
                        return;
                      }
                      const description =
                        savedDraftCount > 0
                          ? `Signing out revokes this session and permanently deletes ${savedDraftCount} saved ${savedDraftCount === 1 ? 'draft' : 'drafts'} for this account.`
                          : s.mode === 'public'
                            ? 'Signing out removes this guest session from your browser.'
                            : 'Signing out revokes this session and permanently deletes any saved drafts for this account.';
                      const confirmed = await confirm({
                        title: `Sign out of ${fullHandle}?`,
                        description,
                        confirmLabel: 'Sign out',
                        tone: 'danger',
                      });
                      if (!confirmed) return;
                      removeSession(s.id);
                      restoreSwitcherFocusRef.current = true;
                      setSwitcherOpen(false);
                    }}
                  >
                    <LogOut size={13} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              className="btn btn-sm account-switcher-add"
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

      {/* Compact Settings & About Solarium footer links */}
      <div className="rail-about-footer">
        <button
          type="button"
          className="rail-about-trigger"
          aria-current={route.view === 'settings' && route.tab !== 'about' ? 'page' : undefined}
          onClick={() => navigate({ view: 'settings', tab: 'preferences' })}
        >
          <Settings size={13} aria-hidden="true" />
          <span>Settings</span>
        </button>
        <button
          type="button"
          className="rail-about-trigger"
          aria-current={route.view === 'settings' && route.tab === 'about' ? 'page' : undefined}
          onClick={() => navigate({ view: 'settings', tab: 'about' })}
        >
          <Info size={13} aria-hidden="true" />
          <span>About Solarium</span>
        </button>
      </div>
    </aside>
    </>
  );
};
