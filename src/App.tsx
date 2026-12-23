import React, { useEffect } from 'react';
import { Bell, Compass, Hash, Home, Menu, PenSquare, Search, Settings, Sun } from 'lucide-react';
import {
  AppProvider,
  useAppActions,
  useAppCore,
  useAppFeedback,
  useAppOverlays,
  useAppUnread,
} from './state/AppContext';
import { AuthScreen } from './components/AuthScreen';
import { LeftRail } from './components/LeftRail';
import { RightRail } from './components/RightRail';
import { TimelineView } from './components/TimelineView';
import { NotificationsView } from './components/NotificationsView';
import { MessagesView } from './components/MessagesView';
import { TopicsView } from './components/TopicsView';
import { ProfileView } from './components/ProfileView';
import { ExploreView } from './components/ExploreView';
import { ListsView } from './components/ListsView';
import { SettingsView } from './components/SettingsView';
import { ComposerModal } from './components/ComposerModal';
import { EditProfileModal } from './components/EditProfileModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MediaLightbox } from './components/MediaLightbox';
import { ReportModal } from './components/ReportModal';
import { ScheduledPostsModal } from './components/ScheduledPostsModal';
import { ShortcutsModal } from './components/ShortcutsModal';

const GlobalKeyboardShortcuts: React.FC = () => {
  const { activeSession } = useAppCore();
  const {
    inspector,
    composer,
    lightbox,
    shortcutsOpen,
    authModalOpen,
    mobileMenuOpen,
    mobileSearchOpen,
    reportTarget,
    editProfileOpen,
    scheduledModalOpen,
  } = useAppOverlays();
  const {
    closeInspector,
    openComposer,
    closeLightbox,
    setShortcutsOpen,
    setAuthModalOpen,
    setMobileMenuOpen,
    setMobileSearchOpen,
  } = useAppActions();

  // Global keyboard shortcuts (n, ?, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightbox) {
          closeLightbox();
        } else if (composer.open || reportTarget || editProfileOpen || scheduledModalOpen) {
          // Handled inside respective modal
          return;
        } else if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else if (authModalOpen) {
          setAuthModalOpen(false);
        } else if (mobileMenuOpen) {
          setMobileMenuOpen(false);
        } else if (mobileSearchOpen) {
          setMobileSearchOpen(false);
        } else if (inspector) {
          closeInspector();
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'n' && activeSession && activeSession.mode !== 'public') {
        e.preventDefault();
        openComposer();
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen(!shortcutsOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeSession,
    lightbox,
    closeLightbox,
    composer.open,
    openComposer,
    shortcutsOpen,
    setShortcutsOpen,
    authModalOpen,
    setAuthModalOpen,
    mobileMenuOpen,
    setMobileMenuOpen,
    mobileSearchOpen,
    setMobileSearchOpen,
    inspector,
    closeInspector,
    reportTarget,
    editProfileOpen,
    scheduledModalOpen,
  ]);

  return null;
};

const MobileMenuButton: React.FC = () => {
  const { currentAccount } = useAppCore();
  const { mobileMenuOpen } = useAppOverlays();
  const { setMobileMenuOpen } = useAppActions();

  return (
    <button
      type="button"
      className={
        currentAccount
          ? 'btn btn-ghost mobile-menu-btn is-avatar-trigger'
          : 'btn btn-ghost btn-icon mobile-menu-btn'
      }
      title="Open navigation menu and timeline filters"
      aria-label="Open navigation menu and timeline filters"
      aria-expanded={mobileMenuOpen}
      onClick={() => setMobileMenuOpen(true)}
    >
      {currentAccount ? (
        <>
          <img
            src={currentAccount.avatar_static || currentAccount.avatar}
            alt=""
            className="avatar avatar-sm mobile-menu-avatar"
          />
          <Menu size={15} className="mobile-menu-cue" aria-hidden="true" />
        </>
      ) : (
        <Menu size={20} aria-hidden="true" />
      )}
    </button>
  );
};

const MobileSearchButton: React.FC = () => {
  const { mobileSearchOpen } = useAppOverlays();
  const { setMobileSearchOpen } = useAppActions();

  return (
    <button
      type="button"
      className="btn btn-ghost mobile-search-btn is-drawer-trigger"
      title="Open search and server info"
      aria-label="Open search and server info"
      aria-expanded={mobileSearchOpen}
      onClick={() => setMobileSearchOpen(true)}
    >
      <Menu size={15} className="mobile-menu-cue" aria-hidden="true" />
      <Search size={18} aria-hidden="true" />
    </button>
  );
};

const MobileNotifBadge: React.FC = () => {
  const { unreadNotifCount } = useAppUnread();
  if (unreadNotifCount <= 0) return null;

  return (
    <>
      <span className="sr-only"> ({unreadNotifCount} unread)</span>
      <span className="mobile-nav-dot" aria-hidden="true">
        {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
      </span>
    </>
  );
};

const AuthModalHost: React.FC = () => {
  const { authModalOpen } = useAppOverlays();
  return authModalOpen ? <AuthScreen isModal /> : null;
};

const FeedbackAnnouncer: React.FC = () => {
  const { toast, liveMessage } = useAppFeedback();

  return (
    <>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </div>
    </>
  );
};

const SolariumWorkspace: React.FC = () => {
  const { activeSession, lists, route } = useAppCore();
  const { navigate, openComposer } = useAppActions();

  if (!activeSession) {
    return <AuthScreen />;
  }

  const authed = activeSession.mode !== 'public';

  const renderCenter = () => {
    switch (route.view) {
      case 'home':
        return <TimelineView kind="home" title="Home" subtitle={activeSession.instance} />;
      case 'local':
        return <TimelineView kind="local" title="Local Timeline" subtitle={`Posts from ${activeSession.instance}`} />;
      case 'federated':
        return <TimelineView kind="federated" title="Federated Timeline" subtitle="Public posts across connected servers" />;
      case 'bookmarks':
        return <TimelineView kind="bookmarks" title="Bookmarks" subtitle="Privately saved posts" />;
      case 'favourites':
        return <TimelineView kind="favourites" title="Favourites" subtitle="Posts you’ve starred" />;
      case 'lists':
        return <ListsView />;
      case 'list': {
        const resolvedTitle = route.title || lists.find((l) => l.id === route.listId)?.title || 'List';
        return <TimelineView kind="list" listId={route.listId} title={resolvedTitle} subtitle="Curated list timeline" />;
      }
      case 'tag':
        return <TimelineView kind="tag" tag={route.tag} title={`#${route.tag}`} subtitle="Hashtag timeline" />;
      case 'notifications':
        return <NotificationsView />;
      case 'messages':
        return <MessagesView />;
      case 'topics':
        return <TopicsView />;
      case 'explore':
        return <ExploreView />;
      case 'profile':
        return <ProfileView accountId={route.accountId} />;
      case 'settings':
        return <SettingsView />;
      default:
        return <TimelineView kind="home" title="Home" subtitle={activeSession.instance} />;
    }
  };

  return (
    <>
      <a href="#main-timeline" className="skip-link">
        Skip to main timeline
      </a>

      <div className="app-shell">
        <LeftRail />

        <main id="main-timeline" className="center-column" tabIndex={-1}>
          {/* Mobile & Tablet Top Bar */}
          <div className="mobile-topbar">
            <MobileMenuButton />

            <button
              type="button"
              className="brand-mark"
              style={{ fontSize: '1.2rem' }}
              onClick={() => navigate(authed ? { view: 'home' } : { view: 'local' })}
            >
              <span className="brand-sun" style={{ width: 26, height: 26, borderRadius: 8 }} aria-hidden="true">
                <Sun size={15} />
              </span>
              <span>Solarium</span>
            </button>

            <MobileSearchButton />
          </div>

          {renderCenter()}
        </main>

        <RightRail />
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-nav" aria-label="Mobile navigation">
        <button
          type="button"
          aria-current={route.view === 'home' || route.view === 'local' ? 'page' : undefined}
          onClick={() => navigate(authed ? { view: 'home' } : { view: 'local' })}
        >
          <Home size={20} aria-hidden="true" />
          <span>Home</span>
        </button>
        {authed && (
          <button
            type="button"
            aria-current={route.view === 'notifications' ? 'page' : undefined}
            onClick={() => navigate({ view: 'notifications' })}
            style={{ position: 'relative' }}
          >
            <Bell size={20} aria-hidden="true" />
            <MobileNotifBadge />
            <span>Notifs</span>
          </button>
        )}
        <button
          type="button"
          aria-current={route.view === 'explore' ? 'page' : undefined}
          onClick={() => navigate({ view: 'explore' })}
        >
          <Compass size={20} aria-hidden="true" />
          <span>Explore</span>
        </button>
        {authed && (
          <button
            type="button"
            aria-current={route.view === 'topics' ? 'page' : undefined}
            onClick={() => navigate({ view: 'topics' })}
          >
            <Hash size={20} aria-hidden="true" />
            <span>Topics</span>
          </button>
        )}
        {authed ? (
          <button
            type="button"
            className="mobile-compose-btn"
            aria-label="Compose new post"
            onClick={() => openComposer()}
          >
            <PenSquare size={20} aria-hidden="true" />
            <span>Post</span>
          </button>
        ) : (
          <button
            type="button"
            aria-current={route.view === 'settings' ? 'page' : undefined}
            onClick={() => navigate({ view: 'settings' })}
          >
            <Settings size={20} aria-hidden="true" />
            <span>Settings</span>
          </button>
        )}
      </nav>

      <ComposerModal />
      <EditProfileModal />
      <ReportModal />
      <ScheduledPostsModal />
      <MediaLightbox />
      <ShortcutsModal />
      <AuthModalHost />
      <FeedbackAnnouncer />
    </>
  );
};

export const App: React.FC = () => (
  <ErrorBoundary>
    <AppProvider>
      <GlobalKeyboardShortcuts />
      <SolariumWorkspace />
    </AppProvider>
  </ErrorBoundary>
);

export default App;
