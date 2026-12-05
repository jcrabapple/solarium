import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  beginMastodonOAuth,
  completeMastodonOAuth,
  normalizeInstanceHost,
  RestMastodonClient,
  type IMastodonClient,
} from '../api/client';
import { detectCapabilities } from '../api/capabilities';
import { DemoMastodonClient } from '../api/mockClient';
import { pathToRoute, routeToPath } from '../utils/routing';
import type {
  Account,
  AuthSession,
  Collection,
  CredentialAccount,
  CustomEmoji,
  InstanceV2,
  List,
  MastodonCapabilities,
  MediaAttachment,
  QuoteApprovalPolicy,
  Status,
  Visibility,
} from '../api/types';

export type ThemeMode = 'system' | 'light' | 'dark' | 'high-contrast';
export type AccentName = 'terracotta' | 'indigo' | 'forest' | 'plum' | 'amber';
export type FontScale = 'sm' | 'md' | 'lg';

export interface UserPreferences {
  theme: ThemeMode;
  accent: AccentName;
  fontScale: FontScale;
  groupBoosts: boolean;
  hideBoosts: boolean;
  hideReplies: boolean;
  onlyMedia: boolean;
  reduceMotion: boolean;
  requireAltReminder: boolean;
  autoExpandCW: boolean;
}

export type RouteState =
  | { view: 'home' }
  | { view: 'notifications' }
  | { view: 'messages' }
  | { view: 'local' }
  | { view: 'federated' }
  | { view: 'explore' }
  | { view: 'bookmarks' }
  | { view: 'favourites' }
  | { view: 'lists' }
  | { view: 'list'; listId: string; title?: string }
  | { view: 'topics' }
  | { view: 'tag'; tag: string }
  | { view: 'profile'; accountId: string }
  | { view: 'settings' };

export type InspectorTarget =
  | { kind: 'thread'; statusId: string }
  | { kind: 'profile'; accountId: string }
  | { kind: 'history'; statusId: string }
  | { kind: 'collection'; collectionId: string };

export interface ComposerState {
  open: boolean;
  replyTo?: Status | null;
  quoteStatus?: Status | null;
  editStatus?: Status | null;
  directTo?: Account | null;
  initialVisibility?: Visibility;
  initialText?: string;
  initialSpoiler?: string;
  initialQuotePolicy?: QuoteApprovalPolicy;
  initialPoll?: {
    options: string[];
    expiresIn?: number;
    multiple?: boolean;
  } | null;
  redraftNotice?: string | null;
}

export interface StreamEvent {
  type: 'update' | 'notification' | 'delete' | 'status.update';
  payload: unknown;
}

export interface MentionCandidate {
  account: Account;
  following: boolean;
  followedBy: boolean;
}

export interface LightboxState {
  media: MediaAttachment[];
  index: number;
}

const DEFAULT_PREFS: UserPreferences = {
  theme: 'dark',
  accent: 'terracotta',
  fontScale: 'md',
  groupBoosts: true,
  hideBoosts: false,
  hideReplies: false,
  onlyMedia: false,
  reduceMotion: false,
  requireAltReminder: true,
  autoExpandCW: false,
};

const SESSIONS_KEY = 'solis:sessions:v1';
const ACTIVE_SESSION_KEY = 'solis:active-session:v1';
const PREFS_KEY = 'solis:prefs:v1';

interface AppContextValue {
  sessions: AuthSession[];
  activeSession: AuthSession | null;
  client: IMastodonClient | null;
  instanceInfo: InstanceV2 | null;
  capabilities: MastodonCapabilities;
  currentAccount: CredentialAccount | null;
  lists: List[];
  collections: Collection[];
  customEmojis: CustomEmoji[];
  mentionDirectory: MentionCandidate[];
  unreadNotifCount: number;
  unreadMessagesCount: number;
  setUnreadMessagesCount: React.Dispatch<React.SetStateAction<number>>;
  markNotificationsRead: (latestId?: string) => void;
  prefs: UserPreferences;
  updatePrefs: (patch: Partial<UserPreferences>) => void;

  route: RouteState;
  navigate: (next: RouteState) => void;

  inspector: InspectorTarget | null;
  inspectorHistory: InspectorTarget[];
  openInspector: (target: InspectorTarget) => void;
  backInspector: () => void;
  closeInspector: () => void;

  composer: ComposerState;
  openComposer: (opts?: Omit<ComposerState, 'open'>) => void;
  closeComposer: () => void;
  timelineVersion: number;
  bumpTimeline: () => void;
  refreshSidebarData: () => Promise<void>;
  subscribeUserStream: (listener: (ev: StreamEvent) => void) => () => void;

  lightbox: LightboxState | null;
  openLightbox: (media: MediaAttachment[], index: number) => void;
  closeLightbox: () => void;

  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  mobileSearchOpen: boolean;
  setMobileSearchOpen: (open: boolean) => void;

  startDemoSession: () => Promise<void>;
  startPublicSession: (instance: string) => Promise<void>;
  startOAuthFlow: (instance: string, prompt?: 'login' | 'create') => Promise<void>;
  switchSession: (sessionId: string) => void;
  removeSession: (sessionId: string) => void;

  toast: string | null;
  announce: (message: string, showToast?: boolean) => void;
  liveMessage: string;
  authError: string | null;
  clearAuthError: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function loadStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function countUnreadGroups(
  groups: Array<{ most_recent_notification_id: string }>,
  lastReadId: string | null,
): number {
  if (!groups.length) return 0;
  if (!lastReadId) return groups.length;
  const lastIsNumeric = /^\d+$/.test(lastReadId);
  let unread = 0;
  for (const g of groups) {
    const id = g.most_recent_notification_id;
    if (id === lastReadId) break;
    if (lastIsNumeric && /^\d+$/.test(id)) {
      if (BigInt(id) > BigInt(lastReadId)) unread += 1;
      else break;
    } else {
      unread += 1;
    }
  }
  return unread;
}

function notifReadStorageKey(sessionKey: string): string {
  return `solis:notif-read:${sessionKey}`;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [sessions, setSessions] = useState<AuthSession[]>(() => loadStoredJson(SESSIONS_KEY, []));
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() =>
    localStorage.getItem(ACTIVE_SESSION_KEY),
  );
  const [prefs, setPrefs] = useState<UserPreferences>(() => ({
    ...DEFAULT_PREFS,
    ...loadStoredJson<Partial<UserPreferences>>(PREFS_KEY, {}),
  }));

  const [route, setRoute] = useState<RouteState>(() => {
    const storedSessions = loadStoredJson<AuthSession[]>(SESSIONS_KEY, []);
    const storedActiveId = localStorage.getItem(ACTIVE_SESSION_KEY);
    const active = storedSessions.find((s) => s.id === storedActiveId) ?? storedSessions[0] ?? null;
    const authed = active ? active.mode !== 'public' : true;
    return pathToRoute(window.location.pathname, authed);
  });
  const [inspectorStack, setInspectorStack] = useState<InspectorTarget[]>([]);
  const [composer, setComposer] = useState<ComposerState>({ open: false });
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [instanceInfo, setInstanceInfo] = useState<InstanceV2 | null>(null);
  const [currentAccount, setCurrentAccount] = useState<CredentialAccount | null>(null);
  const [lists, setLists] = useState<List[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [customEmojis, setCustomEmojis] = useState<CustomEmoji[]>([]);
  const [mentionDirectory, setMentionDirectory] = useState<MentionCandidate[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const [timelineVersion, setTimelineVersion] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const demoClientRef = useRef<DemoMastodonClient | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const userStreamListenersRef = useRef<Set<(ev: StreamEvent) => void>>(new Set());
  const routeRef = useRef<RouteState>(route);
  routeRef.current = route;
  const inspectorStackRef = useRef<InspectorTarget[]>(inspectorStack);
  inspectorStackRef.current = inspectorStack;
  const ignoringPopRef = useRef(false);

  const announce = useCallback((message: string, showToast = true) => {
    setLiveMessage('');
    window.setTimeout(() => setLiveMessage(message), 20);
    if (showToast) {
      setToast(message);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
    }
  }, []);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? null,
    [sessions, activeSessionId],
  );

  const sessionKey = activeSession?.id ?? null;
  const sessionMode = activeSession?.mode ?? null;
  const sessionInstance = activeSession?.instance ?? null;
  const sessionToken = activeSession?.accessToken ?? null;

  const client = useMemo<IMastodonClient | null>(() => {
    if (!sessionKey || !sessionMode || !sessionInstance) return null;
    if (sessionMode === 'demo') {
      if (!demoClientRef.current) {
        demoClientRef.current = new DemoMastodonClient();
      }
      return demoClientRef.current;
    }
    return new RestMastodonClient(sessionInstance, sessionToken);
  }, [sessionKey, sessionMode, sessionInstance, sessionToken]);

  const capabilities = useMemo(() => detectCapabilities(instanceInfo), [instanceInfo]);

  // Apply theme, accent, font scale, reduced motion to document root + listen to OS theme changes
  useEffect(() => {
    const root = document.documentElement;
    const mql = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      let resolvedTheme = prefs.theme;
      if (resolvedTheme === 'system') {
        resolvedTheme = mql.matches ? 'light' : 'dark';
      }
      root.dataset.theme = resolvedTheme;
      root.dataset.accent = prefs.accent;
      root.dataset.fontScale = prefs.fontScale;
      root.dataset.reduceMotion = prefs.reduceMotion ? 'true' : 'false';
    };
    apply();
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    if (prefs.theme === 'system') {
      mql.addEventListener('change', apply);
      return () => mql.removeEventListener('change', apply);
    }
  }, [prefs]);

  // Keep a single authenticated `user` WebSocket stream for live notifications & Home updates
  useEffect(() => {
    if (!client?.connectStream || !client.isAuthenticated) return;
    return client.connectStream('user', (ev) => {
      if (ev.type === 'notification') {
        if (routeRef.current.view !== 'notifications') {
          setUnreadNotifCount((c) => c + 1);
        }
      }
      for (const listener of userStreamListenersRef.current) {
        listener(ev);
      }
    });
  }, [client]);

  const subscribeUserStream = useCallback((listener: (ev: StreamEvent) => void) => {
    userStreamListenersRef.current.add(listener);
    return () => {
      userStreamListenersRef.current.delete(listener);
    };
  }, []);

  // Sync clean path URLs & browser Back/Forward (including mobile swipe-back on overlays)
  useEffect(() => {
    const hasOAuthParams = new URLSearchParams(window.location.search).has('code');
    if (!hasOAuthParams && !window.history.state?.solis) {
      const targetPath = routeToPath(routeRef.current);
      window.history.replaceState(
        { solis: true, route: routeRef.current, inspectorStack: [], lightbox: false },
        '',
        targetPath,
      );
    }

    const onPopState = (ev: PopStateEvent) => {
      if (ignoringPopRef.current) {
        ignoringPopRef.current = false;
        return;
      }
      const st = ev.state as {
        solis?: boolean;
        route?: RouteState;
        inspectorStack?: InspectorTarget[];
        lightbox?: boolean;
      } | null;

      setMobileMenuOpen(false);
      setMobileSearchOpen(false);
      if (st?.solis) {
        if (st.route) setRoute(st.route);
        setInspectorStack(Array.isArray(st.inspectorStack) ? st.inspectorStack : []);
        if (!st.lightbox) setLightbox(null);
      } else {
        const authed = sessionMode !== 'public';
        setRoute(pathToRoute(window.location.pathname, authed));
        setInspectorStack([]);
        setLightbox(null);
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [sessionMode]);

  useEffect(() => {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
  }, [sessions]);

  useEffect(() => {
    if (sessionKey) {
      localStorage.setItem(ACTIVE_SESSION_KEY, sessionKey);
    } else {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
    }
  }, [sessionKey]);

  const refreshSidebarData = useCallback(async () => {
    if (!client || !sessionKey) {
      setInstanceInfo(null);
      setCurrentAccount(null);
      setLists([]);
      setCollections([]);
      setCustomEmojis([]);
      setUnreadNotifCount(0);
      setUnreadMessagesCount(0);
      return;
    }
    try {
      const [info, emojis] = await Promise.all([
        client.getInstance(),
        client.getCustomEmojis().catch(() => []),
      ]);
      setInstanceInfo(info);
      setCustomEmojis(emojis);

      if (client.isAuthenticated) {
        const [acc, userLists, userCols, groupedNotifs, serverMarker, convs] = await Promise.all([
          client.verifyCredentials(true).catch(() => null),
          client.getLists().catch(() => []),
          client.getCollections().catch(() => []),
          client.getGroupedNotifications({ limit: 20 }).catch(() => null),
          client.getNotificationMarker().catch(() => null),
          client.getConversations({ limit: 25 }).catch(() => ({ items: [], nextMaxId: null })),
        ]);
        setCurrentAccount(acc);
        setLists(userLists);
        setCollections(userCols);
        setUnreadMessagesCount(convs.items.filter((c) => c.unread).length);

        const localMarker = localStorage.getItem(notifReadStorageKey(sessionKey));
        let effectiveMarker = serverMarker || localMarker;
        if (serverMarker && localMarker && /^\d+$/.test(serverMarker) && /^\d+$/.test(localMarker)) {
          effectiveMarker = BigInt(localMarker) > BigInt(serverMarker) ? localMarker : serverMarker;
        } else if (localMarker && !serverMarker) {
          effectiveMarker = localMarker;
        }
        const groups = groupedNotifs?.notification_groups ?? [];
        setUnreadNotifCount(countUnreadGroups(groups, effectiveMarker));

        if (acc) {
          setSessions((prev) =>
            prev.map((s) =>
              s.id === sessionKey ? { ...s, account: acc, instanceInfo: info } : s,
            ),
          );

          // Warm the local @mention directory once in the background (following + followers + recent notif actors)
          void Promise.all([
            client.getFollowing(acc.id, 80).catch(() => []),
            client.getFollowers(acc.id, 80).catch(() => []),
          ]).then(([followingList, followersList]) => {
            const byId = new Map<string, MentionCandidate>();
            for (const a of followingList) {
              if (a.id === acc.id) continue;
              byId.set(a.id, { account: a, following: true, followedBy: false });
            }
            for (const a of followersList) {
              if (a.id === acc.id) continue;
              const prev = byId.get(a.id);
              if (prev) prev.followedBy = true;
              else byId.set(a.id, { account: a, following: false, followedBy: true });
            }
            for (const a of groupedNotifs?.accounts ?? []) {
              if (a.id === acc.id || byId.has(a.id)) continue;
              byId.set(a.id, { account: a, following: false, followedBy: false });
            }
            setMentionDirectory(Array.from(byId.values()));
          });
        }
      } else {
        setCurrentAccount(null);
        setLists([]);
        setCollections([]);
        setMentionDirectory([]);
        setUnreadNotifCount(0);
        setUnreadMessagesCount(0);
      }
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to connect to server');
    }
  }, [client, sessionKey, announce]);

  useEffect(() => {
    void refreshSidebarData();
  }, [refreshSidebarData]);

  // Handle OAuth callback query params (?code=...&state=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    if (!code) return;

    window.history.replaceState({}, document.title, window.location.pathname);
    void (async () => {
      try {
        const { instance, accessToken } = await completeMastodonOAuth(code, state);
        const tempClient = new RestMastodonClient(instance, accessToken);
        const [info, account] = await Promise.all([
          tempClient.getInstance(),
          tempClient.verifyCredentials(true),
        ]);
        const id = `oauth:${instance}:${account.id}`;
        const session: AuthSession = {
          id,
          instance,
          accessToken,
          mode: 'oauth',
          account,
          instanceInfo: info,
        };
        setSessions((prev) => [...prev.filter((s) => s.id !== id), session]);
        setActiveSessionId(id);
        setRoute({ view: 'home' });
        window.history.replaceState({ solis: true, route: { view: 'home' }, inspectorStack: [], lightbox: false }, '', '/');
        setAuthModalOpen(false);
        announce(`Signed in as @${account.acct} on ${instance}`);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'OAuth sign-in failed.');
      }
    })();
  }, [announce]);

  const startDemoSession = useCallback(async () => {
    demoClientRef.current = new DemoMastodonClient();
    const [info, account] = await Promise.all([
      demoClientRef.current.getInstance(),
      demoClientRef.current.verifyCredentials(),
    ]);
    const session: AuthSession = {
      id: 'demo:solis.demo',
      instance: 'solis.demo',
      accessToken: 'demo-token',
      mode: 'demo',
      account,
      instanceInfo: info,
    };
    setSessions((prev) => [...prev.filter((s) => s.id !== session.id), session]);
    setActiveSessionId(session.id);
    setRoute({ view: 'home' });
    window.history.replaceState({ solis: true, route: { view: 'home' }, inspectorStack: [], lightbox: false }, '', '/');
    setInspectorStack([]);
    setAuthModalOpen(false);
    announce('Launched interactive Mastodon 5.0 demo workspace');
  }, [announce]);

  const startPublicSession = useCallback(
    async (rawInstance: string) => {
      const instance = normalizeInstanceHost(rawInstance);
      if (!instance || !instance.includes('.')) {
        throw new Error('Enter a valid Mastodon server domain, e.g. mastodon.social');
      }
      const tempClient = new RestMastodonClient(instance, null);
      const info = await tempClient.getInstance();
      const id = `public:${instance}`;
      const session: AuthSession = {
        id,
        instance,
        accessToken: null,
        mode: 'public',
        account: null,
        instanceInfo: info,
      };
      setSessions((prev) => [...prev.filter((s) => s.id !== id), session]);
      setActiveSessionId(id);
      setRoute({ view: 'local' });
      window.history.replaceState({ solis: true, route: { view: 'local' }, inspectorStack: [], lightbox: false }, '', '/local');
      setInspectorStack([]);
      setAuthModalOpen(false);
      announce(`Browsing public timeline on ${instance}`);
    },
    [announce],
  );

  const startOAuthFlow = useCallback(async (rawInstance: string, prompt?: 'login' | 'create') => {
    setAuthError(null);
    const authorizeUrl = await beginMastodonOAuth(rawInstance, { prompt });
    window.location.assign(authorizeUrl);
  }, []);

  const switchSession = useCallback(
    (sessionId: string) => {
      const target = sessions.find((s) => s.id === sessionId);
      if (!target) return;
      setActiveSessionId(sessionId);
      setInspectorStack([]);
      const nextRoute: RouteState = target.mode === 'public' ? { view: 'local' } : { view: 'home' };
      setRoute(nextRoute);
      window.history.replaceState(
        { solis: true, route: nextRoute, inspectorStack: [], lightbox: false },
        '',
        routeToPath(nextRoute),
      );
      announce(`Switched to ${target.account ? `@${target.account.acct}` : target.instance}`);
    },
    [sessions, announce],
  );

  const removeSession = useCallback(
    (sessionId: string) => {
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== sessionId);
        if (activeSessionId === sessionId) {
          setActiveSessionId(next[0]?.id ?? null);
        }
        return next;
      });
      setInspectorStack([]);
      announce('Signed out of account');
    },
    [activeSessionId, announce],
  );

  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const markNotificationsRead = useCallback(
    (latestId?: string) => {
      setUnreadNotifCount(0);
      if (sessionKey && latestId) {
        localStorage.setItem(notifReadStorageKey(sessionKey), latestId);
        void client?.setNotificationMarker(latestId);
      }
    },
    [client, sessionKey],
  );

  const navigate = useCallback((next: RouteState) => {
    setRoute(next);
    setMobileMenuOpen(false);
    setMobileSearchOpen(false);
    setLightbox(null);
    if (next.view === 'notifications') {
      setUnreadNotifCount(0);
    }
    const nextPath = routeToPath(next);
    const currentState = window.history.state as { solis?: boolean; solisOverlay?: string } | null;
    if (window.location.pathname !== nextPath || currentState?.solisOverlay) {
      window.history.pushState(
        { solis: true, route: next, inspectorStack: [], lightbox: false },
        '',
        nextPath,
      );
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const openInspector = useCallback((target: InspectorTarget) => {
    setMobileMenuOpen(false);
    setMobileSearchOpen(false);
    setInspectorStack((prev) => {
      const top = prev[prev.length - 1];
      if (top && JSON.stringify(top) === JSON.stringify(target)) return prev;
      const next = [...prev, target];
      window.history.pushState(
        {
          solis: true,
          solisOverlay: 'inspector',
          route: routeRef.current,
          inspectorStack: next,
          lightbox: false,
        },
        '',
        window.location.pathname,
      );
      return next;
    });
  }, []);

  const backInspector = useCallback(() => {
    const currentState = window.history.state as { solisOverlay?: string } | null;
    if (currentState?.solisOverlay === 'inspector' && inspectorStackRef.current.length > 0) {
      window.history.back();
      return;
    }
    setInspectorStack((prev) => prev.slice(0, -1));
  }, []);

  const closeInspector = useCallback(() => {
    const prevDepth = inspectorStackRef.current.length;
    setInspectorStack([]);
    const currentState = window.history.state as { solisOverlay?: string } | null;
    if (currentState?.solisOverlay === 'inspector' && prevDepth > 0) {
      ignoringPopRef.current = true;
      window.history.go(-prevDepth);
    }
  }, []);

  const openComposer = useCallback((opts?: Omit<ComposerState, 'open'>) => {
    setComposer({ open: true, ...opts });
  }, []);

  const closeComposer = useCallback(() => {
    setComposer({ open: false });
  }, []);

  const bumpTimeline = useCallback(() => {
    setTimelineVersion((v) => v + 1);
  }, []);

  const openLightbox = useCallback((media: MediaAttachment[], index: number) => {
    setLightbox({ media, index });
    window.history.pushState(
      {
        solis: true,
        solisOverlay: 'lightbox',
        route: routeRef.current,
        inspectorStack: inspectorStackRef.current,
        lightbox: true,
      },
      '',
      window.location.pathname,
    );
  }, []);

  const closeLightbox = useCallback(() => {
    setLightbox(null);
    const currentState = window.history.state as { solisOverlay?: string } | null;
    if (currentState?.solisOverlay === 'lightbox') {
      ignoringPopRef.current = true;
      window.history.back();
    }
  }, []);

  const value: AppContextValue = {
    sessions,
    activeSession,
    client,
    instanceInfo,
    capabilities,
    currentAccount,
    lists,
    collections,
    customEmojis,
    mentionDirectory,
    unreadNotifCount,
    unreadMessagesCount,
    setUnreadMessagesCount,
    markNotificationsRead,
    prefs,
    updatePrefs,
    route,
    navigate,
    inspector: inspectorStack[inspectorStack.length - 1] ?? null,
    inspectorHistory: inspectorStack,
    openInspector,
    backInspector,
    closeInspector,
    composer,
    openComposer,
    closeComposer,
    timelineVersion,
    bumpTimeline,
    refreshSidebarData,
    subscribeUserStream,
    lightbox,
    openLightbox,
    closeLightbox,
    shortcutsOpen,
    setShortcutsOpen,
    authModalOpen,
    setAuthModalOpen,
    mobileMenuOpen,
    setMobileMenuOpen,
    mobileSearchOpen,
    setMobileSearchOpen,
    startDemoSession,
    startPublicSession,
    startOAuthFlow,
    switchSession,
    removeSession,
    toast,
    announce,
    liveMessage,
    authError,
    clearAuthError: () => setAuthError(null),
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
