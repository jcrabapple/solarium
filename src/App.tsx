import React, { useEffect } from 'react';
import { Bell, Compass, FolderHeart, Home, PenSquare, Settings } from 'lucide-react';
import { AppProvider, useApp } from './state/AppContext';
import { AuthScreen } from './components/AuthScreen';
import { LeftRail } from './components/LeftRail';
import { RightRail } from './components/RightRail';
import { TimelineView } from './components/TimelineView';
import { NotificationsView } from './components/NotificationsView';
import { CollectionsView } from './components/CollectionsView';
import { ProfileView } from './components/ProfileView';
import { ExploreView } from './components/ExploreView';
import { SettingsView } from './components/SettingsView';
import { ComposerModal } from './components/ComposerModal';
import { MediaLightbox } from './components/MediaLightbox';
import { ShortcutsModal } from './components/ShortcutsModal';

const SolisWorkspace: React.FC = () => {
  const {
    activeSession,
    route,
    navigate,
    inspector,
    closeInspector,
    composer,
    openComposer,
    closeComposer,
    lightbox,
    closeLightbox,
    shortcutsOpen,
    setShortcutsOpen,
    authModalOpen,
    setAuthModalOpen,
    toast,
    liveMessage,
  } = useApp();

  // Global keyboard shortcuts (n, ?, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightbox) {
          closeLightbox();
        } else if (composer.open) {
          closeComposer();
        } else if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else if (authModalOpen) {
          setAuthModalOpen(false);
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
    closeComposer,
    shortcutsOpen,
    setShortcutsOpen,
    authModalOpen,
    setAuthModalOpen,
    inspector,
    closeInspector,
  ]);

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
      case 'list':
        return <TimelineView kind="list" listId={route.listId} title={route.title || 'List'} subtitle="Curated list timeline" />;
      case 'tag':
        return <TimelineView kind="tag" tag={route.tag} title={`#${route.tag}`} subtitle="Hashtag timeline" />;
      case 'notifications':
        return <NotificationsView />;
      case 'collections':
        return <CollectionsView />;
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
          <Home size={19} aria-hidden="true" />
          <span>Home</span>
        </button>
        {authed && (
          <button
            type="button"
            aria-current={route.view === 'notifications' ? 'page' : undefined}
            onClick={() => navigate({ view: 'notifications' })}
          >
            <Bell size={19} aria-hidden="true" />
            <span>Notifs</span>
          </button>
        )}
        <button
          type="button"
          aria-current={route.view === 'explore' ? 'page' : undefined}
          onClick={() => navigate({ view: 'explore' })}
        >
          <Compass size={19} aria-hidden="true" />
          <span>Explore</span>
        </button>
        {authed && (
          <button
            type="button"
            aria-current={route.view === 'collections' ? 'page' : undefined}
            onClick={() => navigate({ view: 'collections' })}
          >
            <FolderHeart size={19} aria-hidden="true" />
            <span>Collections</span>
          </button>
        )}
        {authed ? (
          <button type="button" onClick={() => openComposer()}>
            <PenSquare size={19} aria-hidden="true" />
            <span>Post</span>
          </button>
        ) : (
          <button
            type="button"
            aria-current={route.view === 'settings' ? 'page' : undefined}
            onClick={() => navigate({ view: 'settings' })}
          >
            <Settings size={19} aria-hidden="true" />
            <span>Settings</span>
          </button>
        )}
      </nav>

      <ComposerModal />
      <MediaLightbox />
      <ShortcutsModal />
      {authModalOpen && <AuthScreen isModal />}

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

export const App: React.FC = () => (
  <AppProvider>
    <SolisWorkspace />
  </AppProvider>
);

export default App;
