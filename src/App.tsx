import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { Bell, Compass, Home, Mail, Menu, PenSquare, Search, Settings, Sun } from 'lucide-react';
import {
  AppProvider,
  useAppActions,
  useAppDirectory,
  useAppDrawers,
  useAppFeedback,
  useAppInspector,
  useAppModals,
  useAppNavigation,
  useAppPrefs,
  useAppSession,
  useAppUnread,
} from './state/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LeftRail } from './components/LeftRail';
import { LiveStatus } from './components/LiveStatus';
import { OfflineBanner } from './components/OfflineBanner';
import { RightRail } from './components/RightRail';
import { CardSkeleton, StatusSkeleton } from './components/Skeleton';
import { TimelineView } from './components/TimelineView';
import { formatDocumentTitle, routeToPath, routeToTitle } from './utils/routing';
import {
  setNavigationChordPending,
  setOverlayModalOpen,
  useCharacterShortcut,
} from './utils/useCharacterShortcut';
import { useChromeScrollOffsets } from './utils/useChromeScrollOffsets';
import { useCompactViewport } from './utils/useCompactViewport';
import { capturePendingDialogTrigger } from './utils/useDialogFocusTrap';

const AuthScreen = lazy(() =>
  import('./components/AuthScreen').then((m) => ({ default: m.AuthScreen })),
);
const NotificationsView = lazy(() =>
  import('./components/NotificationsView').then((m) => ({ default: m.NotificationsView })),
);
const CatchupView = lazy(() =>
  import('./components/CatchupView').then((m) => ({ default: m.CatchupView })),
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
const ThreadView = lazy(() =>
  import('./components/ThreadView').then((m) => ({ default: m.ThreadView })),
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
const LazyOverlayModalsHost = lazy(() =>
  import('./components/OverlayModalsHost').then((m) => ({ default: m.OverlayModalsHost })),
);
const ConfirmDialog = lazy(() =>
  import('./components/ConfirmDialog').then((m) => ({ default: m.ConfirmDialog })),
);

const ViewLoadingFallback: React.FC = () => (
  <>
    <OfflineBanner />
    <StatusSkeleton count={3} label="Loading view" />
  </>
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

const NAV_CHORD_TIMEOUT_MS = 1000;

const GlobalKeyboardShortcuts: React.FC = () => {
  const { activeSession, currentAccount } = useAppSession();
  const { prefs } = useAppPrefs();
  const { inspector } = useAppInspector();
  const { mobileMenuOpen, mobileSearchOpen } = useAppDrawers();
  const {
    composer,
    lightbox,
    shortcutsOpen,
    authModalOpen,
    reportTarget,
    filterPostTarget,
    guestInteraction,
    editProfileOpen,
    scheduledModalOpen,
    confirmDialog,
    draftsModalOpen,
  } = useAppModals();
  const {
    navigate,
    closeInspector,
    openComposer,
    openGuestInteraction,
    closeLightbox,
    setShortcutsOpen,
    setAuthModalOpen,
    setMobileMenuOpen,
    setMobileSearchOpen,
    resolveConfirm,
  } = useAppActions();

  const pendingChordRef = useRef(false);
  const chordTimerRef = useRef<number | null>(null);

  const clearPendingChord = useCallback(() => {
    if (chordTimerRef.current !== null) {
      window.clearTimeout(chordTimerRef.current);
      chordTimerRef.current = null;
    }
    pendingChordRef.current = false;
    setNavigationChordPending(false);
  }, []);

  const hasNonShortcutsOverlayModal =
    composer.open ||
    editProfileOpen ||
    Boolean(reportTarget) ||
    Boolean(filterPostTarget) ||
    Boolean(guestInteraction) ||
    scheduledModalOpen ||
    draftsModalOpen ||
    Boolean(lightbox) ||
    authModalOpen;
  const hasOverlayModal = hasNonShortcutsOverlayModal || shortcutsOpen;
  const hasAnyModal = hasOverlayModal || Boolean(confirmDialog);

  useEffect(() => {
    setOverlayModalOpen(hasAnyModal);
    if (hasAnyModal || !prefs.enableKeyboardShortcuts || !activeSession) {
      clearPendingChord();
    }
  }, [hasAnyModal, prefs.enableKeyboardShortcuts, activeSession, clearPendingChord]);

  useEffect(
    () => () => {
      clearPendingChord();
      setOverlayModalOpen(false);
    },
    [clearPendingChord],
  );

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
      } else if (
        composer.open ||
        reportTarget ||
        filterPostTarget ||
        guestInteraction ||
        editProfileOpen ||
        scheduledModalOpen ||
        draftsModalOpen
      ) {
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
    filterPostTarget,
    guestInteraction,
    editProfileOpen,
    scheduledModalOpen,
    confirmDialog,
    resolveConfirm,
    draftsModalOpen,
  ]);

  // Global single-character shortcuts (g chords, n, ?)
  useCharacterShortcut(
    (e) => {
      if (pendingChordRef.current) {
        if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') {
          return;
        }
        clearPendingChord();
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === 'Escape' || !activeSession || hasAnyModal) {
          return;
        }
        const authed = activeSession.mode !== 'public';
        switch (e.key) {
          case 'h':
            navigate(authed ? { view: 'home' } : { view: 'local' });
            break;
          case 'n':
            if (authed) navigate({ view: 'notifications' });
            break;
          case 'e':
            navigate({ view: 'explore' });
            break;
          case 'p':
            if (authed && currentAccount) {
              navigate({ view: 'profile', accountId: currentAccount.id });
            }
            break;
          case 'b':
            if (authed) navigate({ view: 'bookmarks' });
            break;
          case 'f':
            if (authed) navigate({ view: 'favourites' });
            break;
          case 'l':
            navigate({ view: 'local' });
            break;
          default:
            break;
        }
        return;
      }

      if (confirmDialog) return;

      if (e.key === '?' && !hasNonShortcutsOverlayModal) {
        e.preventDefault();
        setShortcutsOpen(!shortcutsOpen);
        return;
      }

      if (hasAnyModal || !activeSession) return;

      if (e.key === 'g') {
        e.preventDefault();
        pendingChordRef.current = true;
        setNavigationChordPending(true);
        chordTimerRef.current = window.setTimeout(() => {
          clearPendingChord();
        }, NAV_CHORD_TIMEOUT_MS);
      } else if (e.key === 'n') {
        e.preventDefault();
        if (activeSession.mode !== 'public') {
          openComposer();
        } else {
          openGuestInteraction({ action: 'compose' });
        }
      }
    },
    true,
    { capture: true },
  );

  return null;
};

const MobileMenuButton: React.FC = () => {
  const { currentAccount } = useAppSession();
  const { mobileMenuOpen } = useAppDrawers();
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
  const { mobileSearchOpen } = useAppDrawers();
  const { setMobileSearchOpen } = useAppActions();

  return (
    <button
      type="button"
      className="btn btn-ghost mobile-search-btn is-drawer-trigger"
      title="Open search and discover"
      aria-label="Open search and discover"
      aria-expanded={mobileSearchOpen}
      onClick={() => setMobileSearchOpen(true)}
    >
      <Menu size={15} className="mobile-menu-cue" aria-hidden="true" />
      <Search size={18} aria-hidden="true" />
    </button>
  );
};

const MobileUnreadBadge: React.FC<{ kind: 'notifications' | 'messages' }> = ({ kind }) => {
  const { unreadNotifCount, unreadMessagesCount } = useAppUnread();
  const count = kind === 'notifications' ? unreadNotifCount : unreadMessagesCount;
  if (count <= 0) return null;

  return (
    <>
      <span className="sr-only"> ({count} unread)</span>
      <span className="mobile-nav-dot" aria-hidden="true">
        {count > 9 ? '9+' : count}
      </span>
    </>
  );
};

const OverlayModalsHost: React.FC = () => {
  const {
    composer,
    editProfileOpen,
    reportTarget,
    filterPostTarget,
    guestInteraction,
    scheduledModalOpen,
    draftsModalOpen,
    lightbox,
    shortcutsOpen,
    authModalOpen,
  } = useAppModals();

  const hasOverlayModal =
    composer.open ||
    editProfileOpen ||
    Boolean(reportTarget) ||
    Boolean(filterPostTarget) ||
    Boolean(guestInteraction) ||
    scheduledModalOpen ||
    draftsModalOpen ||
    Boolean(lightbox) ||
    shortcutsOpen ||
    authModalOpen;

  if (!hasOverlayModal) return null;

  return (
    <ErrorBoundary variant="modal" resetKeys={[hasOverlayModal]}>
      <Suspense fallback={<ModalLoadingFallback />}>
        <LazyOverlayModalsHost />
      </Suspense>
    </ErrorBoundary>
  );
};

export const FeedbackAnnouncer: React.FC = () => {
  const { toast, liveMessage } = useAppFeedback();
  const { lightbox } = useAppModals();

  return (
    <>
      {toast && !lightbox && (
        <div className="toast" aria-hidden="true">
          {toast}
        </div>
      )}

      <LiveStatus srOnly data-feedback-announcer="true">
        {liveMessage}
      </LiveStatus>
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
  const { inspector } = useAppInspector();
  const { mobileMenuOpen, mobileSearchOpen } = useAppDrawers();
  const {
    composer,
    lightbox,
    shortcutsOpen,
    authModalOpen,
    reportTarget,
    filterPostTarget,
    guestInteraction,
    editProfileOpen,
    scheduledModalOpen,
    confirmDialog,
    draftsModalOpen,
  } = useAppModals();
  const isCompactViewport = useCompactViewport();

  const hasConfirmDialog = Boolean(confirmDialog);
  const hasOverlayModal =
    composer.open ||
    editProfileOpen ||
    Boolean(reportTarget) ||
    Boolean(filterPostTarget) ||
    Boolean(guestInteraction) ||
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

const DocumentTitleSync: React.FC = () => {
  const { activeSession } = useAppSession();
  const { route } = useAppNavigation();
  const { lists } = useAppDirectory();

  const documentTitle = activeSession
    ? routeToTitle(route, { lists })
    : formatDocumentTitle('Sign in');

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle, route]);

  return null;
};

const ChromeScrollOffsetsSync: React.FC = () => {
  const { activeSession, client } = useAppSession();
  const { route } = useAppNavigation();
  const { prefs } = useAppPrefs();

  useChromeScrollOffsets({
    active: Boolean(activeSession && client),
    route,
    fontScale: prefs.fontScale,
  });

  return null;
};

const ListTimelineRoute: React.FC<{ sessionId: string; listId: string; title?: string }> = ({
  sessionId,
  listId,
  title,
}) => {
  const { lists } = useAppDirectory();
  const resolvedTitle = title || lists.find((l) => l.id === listId)?.title || 'List';
  return (
    <TimelineView
      key={`${sessionId}:list:${listId}`}
      kind="list"
      listId={listId}
      title={resolvedTitle}
      subtitle="Curated list timeline"
    />
  );
};

const CatchupRoute: React.FC<{ sessionId: string; instance: string }> = ({
  sessionId,
  instance,
}) => {
  const { prefs } = useAppPrefs();
  if (!prefs.catchupEnabled) {
    return <TimelineView key={`${sessionId}:home`} kind="home" title="Home" subtitle={instance} />;
  }
  return <CatchupView key={`${sessionId}:catchup`} />;
};

const SolariumWorkspace: React.FC = () => {
  const { activeSession, client } = useAppSession();
  const { route } = useAppNavigation();
  const { navigate, openComposer } = useAppActions();
  const skipLinkRef = useRef<HTMLAnchorElement>(null);
  const appShellRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const mobileNavRef = useRef<HTMLElement>(null);
  const overlayModalsRef = useRef<HTMLDivElement>(null);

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
  const viewLabel =
    route.view === 'tag'
      ? `#${route.tag}`
      : ({
          home: 'Home',
          catchup: 'Catch-up',
          local: 'Local Timeline',
          federated: 'Federated Timeline',
          bookmarks: 'Bookmarks',
          favourites: 'Favorites',
          lists: 'Lists & Collections',
          list: 'List',
          notifications: 'Notifications',
          messages: 'Messages',
          topics: 'Topics',
          explore: 'Explore',
          search: 'Search',
          profile: 'Profile',
          thread: 'Thread',
          settings: 'Settings',
        }[route.view] ?? 'This view');

  const renderCenter = () => {
    switch (route.view) {
      case 'home':
        return <TimelineView key={`${activeSession.id}:home`} kind="home" title="Home" subtitle={activeSession.instance} />;
      case 'catchup':
        return <CatchupRoute sessionId={activeSession.id} instance={activeSession.instance} />;
      case 'local':
        return <TimelineView key={`${activeSession.id}:local`} kind="local" title="Local Timeline" subtitle={`Posts from ${activeSession.instance}`} />;
      case 'federated':
        return <TimelineView key={`${activeSession.id}:federated`} kind="federated" title="Federated Timeline" subtitle="Public posts across connected servers" />;
      case 'bookmarks':
        return <TimelineView key={`${activeSession.id}:bookmarks`} kind="bookmarks" title="Bookmarks" subtitle="Privately saved posts" />;
      case 'favourites':
        return <TimelineView key={`${activeSession.id}:favourites`} kind="favourites" title="Favorites" subtitle="Posts you’ve starred" />;
      case 'lists':
        return <ListsView />;
      case 'list':
        return (
          <ListTimelineRoute
            key={`${activeSession.id}:list:${route.listId}`}
            sessionId={activeSession.id}
            listId={route.listId}
            title={route.title}
          />
        );
      case 'tag':
        return <TimelineView key={`${activeSession.id}:tag:${route.tag}`} kind="tag" tag={route.tag} title={`#${route.tag}`} subtitle="Hashtag timeline" />;
      case 'notifications':
        return <NotificationsView />;
      case 'messages':
        return <MessagesView />;
      case 'topics':
        return <TopicsView />;
      case 'explore':
        return <ExploreView initialTab={route.tab} />;
      case 'search':
        return (
          <SearchView
            query={route.query}
            tab={route.tab}
            accountId={route.accountId}
            accountLabel={route.accountLabel}
            following={route.following}
          />
        );
      case 'profile':
        return <ProfileView key={route.accountId} accountId={route.accountId} />;
      case 'thread':
        return <ThreadView key={`${activeSession.id}:thread:${route.statusId}`} statusId={route.statusId} />;
      case 'settings':
        return <SettingsView />;
      default:
        return <TimelineView key={`${activeSession.id}:default`} kind="home" title="Home" subtitle={activeSession.instance} />;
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
              {activeSession.mode === 'demo' && (
                <span className="demo-mode-badge demo-mode-badge-sm mobile-demo-badge">Demo</span>
              )}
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
            <span>Notifs</span>
            <MobileUnreadBadge kind="notifications" />
          </button>
        )}
        {authed && (
          <button
            type="button"
            aria-current={route.view === 'messages' ? 'page' : undefined}
            onClick={() => navigate({ view: 'messages' })}
            style={{ position: 'relative' }}
          >
            <Mail size={20} aria-hidden="true" />
            <span>Messages</span>
            <MobileUnreadBadge kind="messages" />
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

const ConfirmDialogHost: React.FC = () => {
  const { confirmDialog } = useAppModals();
  if (!confirmDialog) return null;
  return (
    <Suspense fallback={null}>
      <ConfirmDialog />
    </Suspense>
  );
};

export const App: React.FC = () => (
  <ErrorBoundary>
    <AppProvider>
      <DocumentTitleSync />
      <ChromeScrollOffsetsSync />
      <GlobalKeyboardShortcuts />
      <SolariumWorkspace />
      <ConfirmDialogHost />
      <FeedbackAnnouncer />
    </AppProvider>
  </ErrorBoundary>
);

export default App;
