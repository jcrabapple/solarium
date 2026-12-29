import React, { Suspense, lazy, useEffect, useLayoutEffect, useRef } from 'react';
import { Bell, Compass, Hash, Home, Menu, PenSquare, Search, Settings, Sun } from 'lucide-react';
import {
  AppProvider,
  useAppActions,
  useAppCore,
  useAppFeedback,
  useAppOverlays,
  useAppUnread,
} from './state/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmDialog } from './components/ConfirmDialog';
import { LeftRail } from './components/LeftRail';
import { RightRail } from './components/RightRail';
import { CardSkeleton, StatusSkeleton } from './components/Skeleton';
import { TimelineView } from './components/TimelineView';
import { formatDocumentTitle, routeToPath, routeToTitle } from './utils/routing';
import { useCharacterShortcut } from './utils/useCharacterShortcut';
import { useChromeScrollOffsets } from './utils/useChromeScrollOffsets';
import { useCompactViewport } from './utils/useCompactViewport';
import { capturePendingDialogTrigger } from './utils/useDialogFocusTrap';

const AuthScreen = lazy(() =>
  import('./components/AuthScreen').then((m) => ({ default: m.AuthScreen })),
);
const NotificationsView = lazy(() =>
  import('./components/NotificationsView').then((m) => ({ default: m.NotificationsView })),
);
const MessagesView = lazy(() =>
  import('./components/MessagesView').then((m) => ({ default: m.MessagesView })),
);
const TopicsView = lazy(() =>
  import('./components/TopicsView').then((m) => ({ default: m.TopicsView })),
);
const ProfileView = lazy(() =>
  import('./components/ProfileView').then((m) => ({ default: m.ProfileView })),
);
const ExploreView = lazy(() =>
  import('./components/ExploreView').then((m) => ({ default: m.ExploreView })),
);
const SearchView = lazy(() =>
  import('./components/SearchView').then((m) => ({ default: m.SearchView })),
);
const ListsView = lazy(() =>
  import('./components/ListsView').then((m) => ({ default: m.ListsView })),
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView })),
);
const ComposerModal = lazy(() =>
  import('./components/ComposerModal').then((m) => ({ default: m.ComposerModal })),
);
const EditProfileModal = lazy(() =>
  import('./components/EditProfileModal').then((m) => ({ default: m.EditProfileModal })),
);
const MediaLightbox = lazy(() =>
  import('./components/MediaLightbox').then((m) => ({ default: m.MediaLightbox })),
);
const ReportModal = lazy(() =>
  import('./components/ReportModal').then((m) => ({ default: m.ReportModal })),
);
const ScheduledPostsModal = lazy(() =>
  import('./components/ScheduledPostsModal').then((m) => ({ default: m.ScheduledPostsModal })),
);
const DraftsModal = lazy(() =>
  import('./components/DraftsModal').then((m) => ({ default: m.DraftsModal })),
);
const ShortcutsModal = lazy(() =>
  import('./components/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal })),
);

const ViewLoadingFallback: React.FC = () => (
  <StatusSkeleton count={3} label="Loading view" />
);

const AuthLoadingFallback: React.FC = () => (
  <main className="auth-page">
    <div className="auth-card">
      <CardSkeleton count={2} variant="card" lines={3} label="Loading sign-in" />
    </div>
  </main>
);

const ModalLoadingFallback: React.FC = () => (
  <div className="modal-backdrop">
    <div className="modal-card" style={{ maxWidth: 440 }}>
      <CardSkeleton count={2} variant="card" lines={3} label="Loading dialog" />
    </div>
  </div>
);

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
    confirmDialog,
    draftsModalOpen,
  } = useAppOverlays();
  const {
    closeInspector,
    openComposer,
    closeLightbox,
    setShortcutsOpen,
    setAuthModalOpen,
    setMobileMenuOpen,
    setMobileSearchOpen,
    resolveConfirm,
  } = useAppActions();

  // Global Escape handler (always active even when character shortcuts are disabled)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (confirmDialog) {
        e.preventDefault();
        resolveConfirm(false);
        return;
      }
      if (lightbox) {
        closeLightbox();
      } else if (composer.open || reportTarget || editProfileOpen || scheduledModalOpen || draftsModalOpen) {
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
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    lightbox,
    closeLightbox,
    composer.open,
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
    confirmDialog,
    resolveConfirm,
    draftsModalOpen,
  ]);

  // Global single-character shortcuts (n, ?)
  useCharacterShortcut((e) => {
    if (confirmDialog) return;
    if (e.key === 'n' && activeSession && activeSession.mode !== 'public') {
      e.preventDefault();
      openComposer();
    } else if (e.key === '?') {
      e.preventDefault();
      setShortcutsOpen(!shortcutsOpen);
    }
  });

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

const OverlayModalsHost: React.FC = () => {
  const {
    composer,
    editProfileOpen,
    reportTarget,
    scheduledModalOpen,
    draftsModalOpen,
    lightbox,
    shortcutsOpen,
    authModalOpen,
  } = useAppOverlays();
  const {
    closeComposer,
    setEditProfileOpen,
    closeReportModal,
    setScheduledModalOpen,
    setDraftsModalOpen,
    closeLightbox,
    setShortcutsOpen,
    setAuthModalOpen,
  } = useAppActions();

  return (
    <>
      {composer.open && (
        <ErrorBoundary
          variant="modal"
          title="Composer could not load"
          description="We couldn’t open the post composer right now. Your other views are unaffected."
          resetKeys={[composer.open]}
          onClose={closeComposer}
        >
          <Suspense fallback={<ModalLoadingFallback />}>
            <ComposerModal />
          </Suspense>
        </ErrorBoundary>
      )}
      {editProfileOpen && (
        <ErrorBoundary
          variant="modal"
          title="Edit Profile could not load"
          description="We couldn’t open the profile editor right now. Your drafts and other views are unaffected."
          resetKeys={[editProfileOpen]}
          onClose={() => setEditProfileOpen(false)}
        >
          <Suspense fallback={<ModalLoadingFallback />}>
            <EditProfileModal />
          </Suspense>
        </ErrorBoundary>
      )}
      {reportTarget && (
        <ErrorBoundary
          variant="modal"
          title="Report dialog could not load"
          description="We couldn’t open the report form right now. Your drafts and other views are unaffected."
          resetKeys={[Boolean(reportTarget)]}
          onClose={closeReportModal}
        >
          <Suspense fallback={<ModalLoadingFallback />}>
            <ReportModal />
          </Suspense>
        </ErrorBoundary>
      )}
      {scheduledModalOpen && (
        <ErrorBoundary
          variant="modal"
          title="Scheduled Posts could not load"
          description="We couldn’t open your scheduled posts right now. Your drafts and other views are unaffected."
          resetKeys={[scheduledModalOpen]}
          onClose={() => setScheduledModalOpen(false)}
        >
          <Suspense fallback={<ModalLoadingFallback />}>
            <ScheduledPostsModal />
          </Suspense>
        </ErrorBoundary>
      )}
      {draftsModalOpen && (
        <ErrorBoundary
          variant="modal"
          title="Drafts could not load"
          description="We couldn’t open your drafts right now. Your active workspace is unaffected."
          resetKeys={[draftsModalOpen]}
          onClose={() => setDraftsModalOpen(false)}
        >
          <Suspense fallback={<ModalLoadingFallback />}>
            <DraftsModal />
          </Suspense>
        </ErrorBoundary>
      )}
      {lightbox && (
        <ErrorBoundary
          variant="modal"
          title="Media viewer could not load"
          description="We couldn’t display this media right now. Your drafts and other views are unaffected."
          resetKeys={[Boolean(lightbox)]}
          onClose={closeLightbox}
        >
          <Suspense fallback={<ModalLoadingFallback />}>
            <MediaLightbox />
          </Suspense>
        </ErrorBoundary>
      )}
      {shortcutsOpen && (
        <ErrorBoundary
          variant="modal"
          title="Keyboard Shortcuts could not load"
          description="We couldn’t open the shortcuts guide right now. Your drafts and other views are unaffected."
          resetKeys={[shortcutsOpen]}
          onClose={() => setShortcutsOpen(false)}
        >
          <Suspense fallback={<ModalLoadingFallback />}>
            <ShortcutsModal />
          </Suspense>
        </ErrorBoundary>
      )}
      {authModalOpen && (
        <ErrorBoundary
          variant="modal"
          title="Sign in could not load"
          description="We couldn’t open the account sign-in dialog right now. Your current session is unaffected."
          resetKeys={[authModalOpen]}
          onClose={() => setAuthModalOpen(false)}
        >
          <Suspense fallback={<ModalLoadingFallback />}>
            <AuthScreen isModal />
          </Suspense>
        </ErrorBoundary>
      )}
    </>
  );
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

function setElementInert(el: HTMLElement | null, inert: boolean): void {
  if (!el) return;
  el.inert = inert;
  if (inert) {
    el.setAttribute('inert', '');
  } else {
    el.removeAttribute('inert');
  }
}

interface OverlayInertControllerProps {
  skipLinkRef: React.RefObject<HTMLAnchorElement | null>;
  appShellRef: React.RefObject<HTMLDivElement | null>;
  mainRef: React.RefObject<HTMLElement | null>;
  mobileNavRef: React.RefObject<HTMLElement | null>;
  overlayModalsRef: React.RefObject<HTMLDivElement | null>;
}

const OverlayInertController: React.FC<OverlayInertControllerProps> = ({
  skipLinkRef,
  appShellRef,
  mainRef,
  mobileNavRef,
  overlayModalsRef,
}) => {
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
    confirmDialog,
    draftsModalOpen,
  } = useAppOverlays();
  const isCompactViewport = useCompactViewport();

  const hasConfirmDialog = Boolean(confirmDialog);
  const hasOverlayModal =
    composer.open ||
    editProfileOpen ||
    Boolean(reportTarget) ||
    scheduledModalOpen ||
    draftsModalOpen ||
    Boolean(lightbox) ||
    shortcutsOpen ||
    authModalOpen;
  const hasModal = hasOverlayModal || hasConfirmDialog;
  const leftDrawerActive = !hasModal && mobileMenuOpen && isCompactViewport;
  const rightDrawerActive = !hasModal && !leftDrawerActive && (Boolean(inspector) || mobileSearchOpen) && isCompactViewport;

  useLayoutEffect(() => {
    const appShell = appShellRef.current;
    const leftRail = appShell?.querySelector<HTMLElement>(':scope > .left-rail') ?? null;
    const rightRail = appShell?.querySelector<HTMLElement>(':scope > .right-rail') ?? null;

    if (hasModal || leftDrawerActive || rightDrawerActive) {
      capturePendingDialogTrigger(document.activeElement);
    }

    setElementInert(skipLinkRef.current, hasModal || leftDrawerActive || rightDrawerActive);
    setElementInert(appShell, hasModal);
    setElementInert(leftRail, !hasModal && rightDrawerActive);
    setElementInert(mainRef.current, !hasModal && (leftDrawerActive || rightDrawerActive));
    setElementInert(rightRail, !hasModal && leftDrawerActive);
    setElementInert(mobileNavRef.current, hasModal || leftDrawerActive || rightDrawerActive);
    setElementInert(overlayModalsRef.current, hasConfirmDialog);

    return () => {
      setElementInert(skipLinkRef.current, false);
      setElementInert(appShell, false);
      setElementInert(leftRail, false);
      setElementInert(mainRef.current, false);
      setElementInert(rightRail, false);
      setElementInert(mobileNavRef.current, false);
      setElementInert(overlayModalsRef.current, false);
    };
  }, [
    skipLinkRef,
    appShellRef,
    mainRef,
    mobileNavRef,
    overlayModalsRef,
    hasModal,
    hasConfirmDialog,
    leftDrawerActive,
    rightDrawerActive,
  ]);

  return null;
};

const SolariumWorkspace: React.FC = () => {
  const { activeSession, client, lists, route, prefs } = useAppCore();
  const { navigate, openComposer } = useAppActions();
  const skipLinkRef = useRef<HTMLAnchorElement>(null);
  const appShellRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const mobileNavRef = useRef<HTMLElement>(null);
  const overlayModalsRef = useRef<HTMLDivElement>(null);

  useChromeScrollOffsets({
    active: Boolean(activeSession && client),
    route,
    fontScale: prefs.fontScale,
  });

  const documentTitle = activeSession
    ? routeToTitle(route, { lists })
    : formatDocumentTitle('Sign in');

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle, route]);

  if (!activeSession) {
    return (
      <Suspense fallback={<AuthLoadingFallback />}>
        <AuthScreen />
      </Suspense>
    );
  }

  if (!client) {
    return <AuthLoadingFallback />;
  }

  const authed = activeSession.mode !== 'public';
  const routeResetKey = routeToPath(route);
  const viewLabel = (() => {
    switch (route.view) {
      case 'home':
        return 'Home';
      case 'local':
        return 'Local Timeline';
      case 'federated':
        return 'Federated Timeline';
      case 'bookmarks':
        return 'Bookmarks';
      case 'favourites':
        return 'Favourites';
      case 'lists':
        return 'Lists';
      case 'list':
        return 'List';
      case 'tag':
        return `#${route.tag}`;
      case 'notifications':
        return 'Notifications';
      case 'messages':
        return 'Messages';
      case 'topics':
        return 'Topics';
      case 'explore':
        return 'Explore';
      case 'search':
        return 'Search';
      case 'profile':
        return 'Profile';
      case 'settings':
        return 'Settings';
      default:
        return 'This view';
    }
  })();

  const renderCenter = () => {
    switch (route.view) {
      case 'home':
        return <TimelineView key="home" kind="home" title="Home" subtitle={activeSession.instance} />;
      case 'local':
        return <TimelineView key="local" kind="local" title="Local Timeline" subtitle={`Posts from ${activeSession.instance}`} />;
      case 'federated':
        return <TimelineView key="federated" kind="federated" title="Federated Timeline" subtitle="Public posts across connected servers" />;
      case 'bookmarks':
        return <TimelineView key="bookmarks" kind="bookmarks" title="Bookmarks" subtitle="Privately saved posts" />;
      case 'favourites':
        return <TimelineView key="favourites" kind="favourites" title="Favourites" subtitle="Posts you’ve starred" />;
      case 'lists':
        return <ListsView />;
      case 'list': {
        const resolvedTitle = route.title || lists.find((l) => l.id === route.listId)?.title || 'List';
        return <TimelineView key={`list:${route.listId}`} kind="list" listId={route.listId} title={resolvedTitle} subtitle="Curated list timeline" />;
      }
      case 'tag':
        return <TimelineView key={`tag:${route.tag}`} kind="tag" tag={route.tag} title={`#${route.tag}`} subtitle="Hashtag timeline" />;
      case 'notifications':
        return <NotificationsView />;
      case 'messages':
        return <MessagesView />;
      case 'topics':
        return <TopicsView />;
      case 'explore':
        return <ExploreView />;
      case 'search':
        return <SearchView query={route.query} tab={route.tab} />;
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
      <OverlayInertController
        skipLinkRef={skipLinkRef}
        appShellRef={appShellRef}
        mainRef={mainRef}
        mobileNavRef={mobileNavRef}
        overlayModalsRef={overlayModalsRef}
      />

      <a ref={skipLinkRef} href="#main-timeline" className="skip-link">
        Skip to main timeline
      </a>

      <div ref={appShellRef} className="app-shell">
        <LeftRail />

        <main ref={mainRef} id="main-timeline" className="center-column" tabIndex={-1}>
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

          <ErrorBoundary
            variant="panel"
            title={`${viewLabel} could not load`}
            description="We couldn’t display this view right now. Your drafts and other views are unaffected."
            resetKeys={[routeResetKey, activeSession.id]}
            onReturnHome={() => navigate(authed ? { view: 'home' } : { view: 'local' })}
          >
            <Suspense fallback={<ViewLoadingFallback />}>{renderCenter()}</Suspense>
          </ErrorBoundary>
        </main>

        <ErrorBoundary
          variant="panel"
          containerAs="aside"
          containerClassName="right-rail"
          title="Sidebar could not load"
          description="We couldn’t render the utility rail right now. Your timeline and navigation are unaffected."
          resetKeys={[activeSession.id, routeResetKey]}
        >
          <RightRail />
        </ErrorBoundary>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav ref={mobileNavRef} className="mobile-nav" aria-label="Mobile navigation">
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

      <div ref={overlayModalsRef} className="overlay-modals-host">
        <OverlayModalsHost />
      </div>
    </>
  );
};

export const App: React.FC = () => (
  <ErrorBoundary>
    <AppProvider>
      <GlobalKeyboardShortcuts />
      <SolariumWorkspace />
      <ConfirmDialog />
      <FeedbackAnnouncer />
    </AppProvider>
  </ErrorBoundary>
);

export default App;
