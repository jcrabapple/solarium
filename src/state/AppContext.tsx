import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  beginMastodonOAuth,
  completeMastodonOAuth,
  normalizeInstanceHost,
  RestMastodonClient,
  revokeMastodonOAuthToken,
  type IMastodonClient,
  type StreamEventType,
} from '../api/client';
import { detectCapabilities } from '../api/capabilities';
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
  UserAccountPreferences,
  Visibility,
} from '../api/types';

export type ThemeMode = 'system' | 'sunroom' | 'sunroom-light' | 'light' | 'dark' | 'high-contrast';
export type AccentName = 'terracotta' | 'indigo' | 'forest' | 'plum' | 'amber';
export type FontScale = 'sm' | 'md' | 'lg';
export type TimeFormatMode = 'relative' | '24h' | '12h';
export type NewPostsBehavior = 'bar' | 'auto';
export type DefaultNotifTab = 'all' | 'mentions' | 'quotes' | 'requests';

export interface UserPreferences {
  theme: ThemeMode;
  accent: AccentName;
  fontScale: FontScale;
  groupBoosts: boolean;
  hideBoosts: boolean;
  hideReplies: boolean;
  onlyMedia: boolean;
  reduceMotion: boolean;
  followSystemMotion: boolean;
  enableKeyboardShortcuts: boolean;
  requireAltReminder: boolean;
  alwaysShowAltText: boolean;
  autoExpandCW: boolean;
  confirmBeforeBoost: boolean;
  defaultBoostVisibility: Visibility;
  translationTargetLang: string;
  alwaysOfferTranslate: boolean;
  timeFormat: TimeFormatMode;
  streamingEnabled: boolean;
  newPostsBehavior: NewPostsBehavior;
  infiniteScroll: boolean;
  autoplayGifs: boolean;
  defaultNotifTab: DefaultNotifTab;
  defaultMuteDuration: number;
  defaultMuteNotifications: boolean;
  pinTrending: boolean;
  fediscrobbleEnabled: boolean;
  fediscrobbleShowOnPosts: boolean;
  fediscrobbleOriginalPostsOnly: boolean;
  fediscrobbleShowOnProfiles: boolean;
  fediscrobbleShowArtwork: boolean;
  fediscrobbleRequireVerified: boolean;
  fediscrobbleFollowingOnly: boolean;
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
  | { view: 'settings'; tab?: 'preferences' | 'notifications' | 'account' | 'filters' | 'moderation' };

export type InspectorTarget =
  | { kind: 'thread'; statusId: string; focusReply?: boolean; replyFocusNonce?: number }
  | { kind: 'profile'; accountId: string }
  | { kind: 'history'; statusId: string }
  | { kind: 'collection'; collectionId: string };

export interface ReplyCreatedEvent {
  reply: Status;
  inReplyToId: string;
}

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
  type: StreamEventType;
  payload: unknown;
}

export interface ReportTarget {
  account: Account;
  status?: Status;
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
  theme: 'sunroom',
  accent: 'amber',
  fontScale: 'md',
  groupBoosts: true,
  hideBoosts: false,
  hideReplies: false,
  onlyMedia: false,
  reduceMotion: false,
  followSystemMotion: true,
  enableKeyboardShortcuts: true,
  requireAltReminder: true,
  alwaysShowAltText: false,
  autoExpandCW: false,
  confirmBeforeBoost: false,
  defaultBoostVisibility: 'public',
  translationTargetLang: '',
  alwaysOfferTranslate: false,
  timeFormat: 'relative',
  streamingEnabled: true,
  newPostsBehavior: 'bar',
  infiniteScroll: false,
  autoplayGifs: true,
  defaultNotifTab: 'all',
  defaultMuteDuration: 0,
  defaultMuteNotifications: true,
  pinTrending: false,
  fediscrobbleEnabled: true,
  fediscrobbleShowOnPosts: true,
  fediscrobbleOriginalPostsOnly: false,
  fediscrobbleShowOnProfiles: true,
  fediscrobbleShowArtwork: true,
  fediscrobbleRequireVerified: false,
  fediscrobbleFollowingOnly: false,
};

const SESSIONS_KEY = 'solarium:sessions:v1';
const ACTIVE_SESSION_KEY = 'solarium:active-session:v1';
const PREFS_KEY = 'solarium:prefs:v1';

const LEGACY_SESSIONS_KEY = 'solis:sessions:v1';
const LEGACY_ACTIVE_SESSION_KEY = 'solis:active-session:v1';
const LEGACY_PREFS_KEY = 'solis:prefs:v1';

function serverPrefsKey(instance: string): string {
  return `solarium:prefs:server:${instance}`;
}

function legacyServerPrefsKey(instance: string): string {
  return `solis:prefs:server:${instance}`;
}

interface AppContextValue {
  sessions: AuthSession[];
  activeSession: AuthSession | null;
  client: IMastodonClient | null;
  instanceInfo: InstanceV2 | null;
  capabilities: MastodonCapabilities;
  currentAccount: CredentialAccount | null;
  syncCurrentAccount: (acc: CredentialAccount) => void;
  serverPreferences: UserAccountPreferences | null;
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
  hasServerPrefOverride: boolean;
  setServerPrefOverrideEnabled: (enabled: boolean) => void;
  exportPrefsJson: () => string;
  importPrefsJson: (raw: string) => void;
  resetPrefs: () => void;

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
  notifyReplyCreated: (reply: Status, inReplyToId: string) => void;
  subscribeReplyCreated: (listener: (ev: ReplyCreatedEvent) => void) => () => void;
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
  reportTarget: ReportTarget | null;
  openReportModal: (target: ReportTarget) => void;
  closeReportModal: () => void;
  editProfileOpen: boolean;
  setEditProfileOpen: (open: boolean) => void;
  scheduledModalOpen: boolean;
  setScheduledModalOpen: (open: boolean) => void;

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

function loadStoredJson<T>(key: string, fallback: T, legacyKey?: string): T {
  try {
    const raw = localStorage.getItem(key) ?? (legacyKey ? localStorage.getItem(legacyKey) : null);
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
  return `solarium:notif-read:${sessionKey}`;
}

function legacyNotifReadStorageKey(sessionKey: string): string {
  return `solis:notif-read:${sessionKey}`;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [sessions, setSessions] = useState<AuthSession[]>(() =>
    loadStoredJson(SESSIONS_KEY, [], LEGACY_SESSIONS_KEY),
  );
  const [activeSessionId, setActiveSessionId] = useState<string | null>(
    () => localStorage.getItem(ACTIVE_SESSION_KEY) ?? localStorage.getItem(LEGACY_ACTIVE_SESSION_KEY),
  );
  const [globalPrefs, setGlobalPrefs] = useState<UserPreferences>(() => ({
    ...DEFAULT_PREFS,
    ...loadStoredJson<Partial<UserPreferences>>(PREFS_KEY, {}, LEGACY_PREFS_KEY),
  }));
  const [serverPrefsOverride, setServerPrefsOverride] = useState<Partial<UserPreferences> | null>(
    null,
  );

  const [route, setRoute] = useState<RouteState>(() => {
    const storedSessions = loadStoredJson<AuthSession[]>(SESSIONS_KEY, [], LEGACY_SESSIONS_KEY);
    const storedActiveId =
      localStorage.getItem(ACTIVE_SESSION_KEY) ?? localStorage.getItem(LEGACY_ACTIVE_SESSION_KEY);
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
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [scheduledModalOpen, setScheduledModalOpen] = useState(false);
  const [instanceInfo, setInstanceInfo] = useState<InstanceV2 | null>(null);
  const [currentAccount, setCurrentAccount] = useState<CredentialAccount | null>(null);
  const [serverPreferences, setServerPreferences] = useState<UserAccountPreferences | null>(null);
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

  const [demoClient, setDemoClient] = useState<IMastodonClient | null>(null);
  const demoClientRef = useRef<IMastodonClient | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const liveTimerRef = useRef<number | null>(null);
  const userStreamListenersRef = useRef<Set<(ev: StreamEvent) => void>>(new Set());
  const replyCreatedListenersRef = useRef<Set<(ev: ReplyCreatedEvent) => void>>(new Set());
  const replyFocusSeqRef = useRef(0);
  const routeRef = useRef<RouteState>(route);
  routeRef.current = route;
  const inspectorStackRef = useRef<InspectorTarget[]>(inspectorStack);
  inspectorStackRef.current = inspectorStack;
  const ignoringPopRef = useRef(false);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (liveTimerRef.current) window.clearTimeout(liveTimerRef.current);
    };
  }, []);

  const announce = useCallback((message: string, showToast = true) => {
    setLiveMessage('');
    if (liveTimerRef.current) window.clearTimeout(liveTimerRef.current);
    liveTimerRef.current = window.setTimeout(() => setLiveMessage(message), 20);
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

  useEffect(() => {
    if (!sessionInstance) {
      setServerPrefsOverride(null);
      return;
    }
    const stored = loadStoredJson<Partial<UserPreferences> | null>(
      serverPrefsKey(sessionInstance),
      null,
      legacyServerPrefsKey(sessionInstance),
    );
    setServerPrefsOverride(stored);
  }, [sessionInstance]);

  const prefs = useMemo<UserPreferences>(
    () => ({
      ...globalPrefs,
      ...(serverPrefsOverride ?? {}),
    }),
    [globalPrefs, serverPrefsOverride],
  );

  const hasServerPrefOverride = serverPrefsOverride !== null;

  useEffect(() => {
    if (sessionMode !== 'demo' || demoClientRef.current) return;
    let cancelled = false;
    void import('../api/mockClient')
      .then(({ DemoMastodonClient }) => {
        if (cancelled) return;
        if (!demoClientRef.current) {
          demoClientRef.current = new DemoMastodonClient();
        }
        setDemoClient(demoClientRef.current);
      })
      .catch((err) => {
        if (cancelled) return;
        announce(err instanceof Error ? err.message : 'Failed to load demo workspace');
      });
    return () => {
      cancelled = true;
    };
  }, [sessionMode, announce]);

  const client = useMemo<IMastodonClient | null>(() => {
    if (!sessionKey || !sessionMode || !sessionInstance) return null;
    if (sessionMode === 'demo') {
      return demoClient;
    }
    return new RestMastodonClient(sessionInstance, sessionToken);
  }, [sessionKey, sessionMode, sessionInstance, sessionToken, demoClient]);

  const capabilities = useMemo(() => detectCapabilities(instanceInfo), [instanceInfo]);

  // Apply theme, accent, font scale, reduced motion to document root + listen to OS theme & motion changes
  useEffect(() => {
    const root = document.documentElement;
    const themeMql = window.matchMedia('(prefers-color-scheme: light)');
    const motionMql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => {
      let resolvedTheme = prefs.theme;
      if (resolvedTheme === 'system') {
        resolvedTheme = themeMql.matches ? 'sunroom-light' : 'sunroom';
      }
      const effectiveReduceMotion =
        prefs.reduceMotion || (prefs.followSystemMotion && motionMql.matches);
      root.dataset.theme = resolvedTheme;
      root.dataset.accent = prefs.accent;
      root.dataset.fontScale = prefs.fontScale;
      root.dataset.reduceMotion = effectiveReduceMotion ? 'true' : 'false';

      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta) {
        const bgByTheme: Record<Exclude<ThemeMode, 'system'>, string> = {
          sunroom: '#1f1c17',
          'sunroom-light': '#fcf7e8',
          dark: '#0f1116',
          light: '#f7f4ee',
          'high-contrast': '#000000',
        };
        themeMeta.setAttribute('content', bgByTheme[resolvedTheme] ?? '#1f1c17');
      }
    };
    apply();
    localStorage.setItem(PREFS_KEY, JSON.stringify(globalPrefs));
    if (sessionInstance && serverPrefsOverride !== null) {
      localStorage.setItem(serverPrefsKey(sessionInstance), JSON.stringify(serverPrefsOverride));
    }
    themeMql.addEventListener?.('change', apply);
    motionMql.addEventListener?.('change', apply);
    return () => {
      themeMql.removeEventListener?.('change', apply);
      motionMql.removeEventListener?.('change', apply);
    };
  }, [prefs, globalPrefs, serverPrefsOverride, sessionInstance]);

  // Keep a single authenticated `user` WebSocket stream for live notifications & Home updates
  useEffect(() => {
    if (!client?.connectStream || !client.isAuthenticated || !prefs.streamingEnabled) return;
    return client.connectStream('user', (ev) => {
      if (ev.type === 'notification') {
        if (routeRef.current.view !== 'notifications') {
          setUnreadNotifCount((c) => c + 1);
        }
      } else if (ev.type === 'filters_changed') {
        setTimelineVersion((v) => v + 1);
      }
      for (const listener of userStreamListenersRef.current) {
        listener(ev);
      }
    });
  }, [client, prefs.streamingEnabled]);

  const subscribeUserStream = useCallback((listener: (ev: StreamEvent) => void) => {
    userStreamListenersRef.current.add(listener);
    return () => {
      userStreamListenersRef.current.delete(listener);
    };
  }, []);

  // Sync clean path URLs & browser Back/Forward (including mobile swipe-back on overlays)
  useEffect(() => {
    const hasOAuthParams = new URLSearchParams(window.location.search).has('code');
    if (!hasOAuthParams && !window.history.state?.solarium) {
      const targetPath = routeToPath(routeRef.current);
      window.history.replaceState(
        { solarium: true, route: routeRef.current, inspectorStack: [], lightbox: false },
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
        solarium?: boolean;
        route?: RouteState;
        inspectorStack?: InspectorTarget[];
        lightbox?: boolean;
      } | null;

      setMobileMenuOpen(false);
      setMobileSearchOpen(false);
      if (st?.solarium) {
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
      setServerPreferences(null);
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
      const caps = detectCapabilities(info);

      if (client.isAuthenticated) {
        const [acc, serverPrefs, userLists, groupedNotifs, serverMarker, convs] = await Promise.all([
          client.verifyCredentials(true).catch(() => null),
          client.getPreferences().catch(() => null),
          client.getLists().catch(() => []),
          client.getGroupedNotifications({ limit: 20 }).catch(() => null),
          client.getNotificationMarker().catch(() => null),
          client.getConversations({ limit: 25 }).catch(() => ({ items: [], nextMaxId: null })),
        ]);
        const userCols =
          acc && caps.collections
            ? await client.getCollections(acc.id).catch(() => [])
            : [];
        setCurrentAccount(acc);
        setServerPreferences(serverPrefs);
        setLists(userLists);
        setCollections(userCols);
        setUnreadMessagesCount(convs.items.filter((c) => c.unread).length);

        const localMarker =
          localStorage.getItem(notifReadStorageKey(sessionKey)) ??
          localStorage.getItem(legacyNotifReadStorageKey(sessionKey));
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
        setServerPreferences(null);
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
        const { instance, accessToken, clientId, clientSecret } = await completeMastodonOAuth(
          code,
          state,
        );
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
          clientId,
          clientSecret,
          mode: 'oauth',
          account,
          instanceInfo: info,
        };
        setSessions((prev) => [...prev.filter((s) => s.id !== id), session]);
        setActiveSessionId(id);
        setRoute({ view: 'home' });
        window.history.replaceState({ solarium: true, route: { view: 'home' }, inspectorStack: [], lightbox: false }, '', '/');
        setAuthModalOpen(false);
        announce(`Signed in as @${account.acct} on ${instance}`);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'OAuth sign-in failed.');
      }
    })();
  }, [announce]);

  const startDemoSession = useCallback(async () => {
    const { DemoMastodonClient } = await import('../api/mockClient');
    const freshDemoClient = new DemoMastodonClient();
    const [info, account] = await Promise.all([
      freshDemoClient.getInstance(),
      freshDemoClient.verifyCredentials(),
    ]);
    demoClientRef.current = freshDemoClient;
    setDemoClient(freshDemoClient);
    const session: AuthSession = {
      id: 'demo:solarium.demo',
      instance: 'solarium.demo',
      accessToken: 'demo-token',
      mode: 'demo',
      account,
      instanceInfo: info,
    };
    setSessions((prev) => [...prev.filter((s) => s.id !== session.id), session]);
    setActiveSessionId(session.id);
    setRoute({ view: 'home' });
    window.history.replaceState({ solarium: true, route: { view: 'home' }, inspectorStack: [], lightbox: false }, '', '/');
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
      window.history.replaceState({ solarium: true, route: { view: 'local' }, inspectorStack: [], lightbox: false }, '', '/local');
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
        { solarium: true, route: nextRoute, inspectorStack: [], lightbox: false },
        '',
        routeToPath(nextRoute),
      );
      announce(`Switched to ${target.account ? `@${target.account.acct}` : target.instance}`);
    },
    [sessions, announce],
  );

  const removeSession = useCallback(
    (sessionId: string) => {
      const target = sessions.find((s) => s.id === sessionId);
      if (
        target?.mode === 'oauth' &&
        target.accessToken &&
        target.clientId &&
        target.clientSecret
      ) {
        void revokeMastodonOAuthToken(
          target.instance,
          target.clientId,
          target.clientSecret,
          target.accessToken,
        );
      }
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
    [sessions, activeSessionId, announce],
  );

  const syncCurrentAccount = useCallback(
    (acc: CredentialAccount) => {
      setCurrentAccount(acc);
      if (sessionKey) {
        setSessions((prev) =>
          prev.map((s) => (s.id === sessionKey ? { ...s, account: acc } : s)),
        );
      }
    },
    [sessionKey],
  );

  const updatePrefs = useCallback(
    (patch: Partial<UserPreferences>) => {
      if (serverPrefsOverride !== null) {
        setServerPrefsOverride((prev) => ({ ...(prev ?? {}), ...patch }));
      } else {
        setGlobalPrefs((prev) => ({ ...prev, ...patch }));
      }
    },
    [serverPrefsOverride],
  );

  const setServerPrefOverrideEnabled = useCallback(
    (enabled: boolean) => {
      if (!sessionInstance) return;
      if (enabled) {
        const snapshot: Partial<UserPreferences> = { ...globalPrefs, ...(serverPrefsOverride ?? {}) };
        setServerPrefsOverride(snapshot);
        localStorage.setItem(serverPrefsKey(sessionInstance), JSON.stringify(snapshot));
      } else {
        setServerPrefsOverride(null);
        localStorage.removeItem(serverPrefsKey(sessionInstance));
      }
    },
    [sessionInstance, globalPrefs, serverPrefsOverride],
  );

  const exportPrefsJson = useCallback(() => JSON.stringify(prefs, null, 2), [prefs]);

  const importPrefsJson = useCallback(
    (raw: string) => {
      const parsed = JSON.parse(raw) as Partial<UserPreferences>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid preferences JSON');
      }
      const allowedKeys = new Set(Object.keys(DEFAULT_PREFS));
      const clean: Partial<UserPreferences> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (allowedKeys.has(k)) {
          (clean as Record<string, unknown>)[k] = v;
        }
      }
      if (serverPrefsOverride !== null) {
        setServerPrefsOverride((prev) => ({ ...(prev ?? {}), ...clean }));
      } else {
        setGlobalPrefs((prev) => ({ ...prev, ...clean }));
      }
    },
    [serverPrefsOverride],
  );

  const resetPrefs = useCallback(() => {
    if (serverPrefsOverride !== null && sessionInstance) {
      setServerPrefsOverride(null);
      localStorage.removeItem(serverPrefsKey(sessionInstance));
    }
    setGlobalPrefs(DEFAULT_PREFS);
  }, [serverPrefsOverride, sessionInstance]);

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
    const currentState = window.history.state as { solarium?: boolean; solariumOverlay?: string } | null;
    if (window.location.pathname !== nextPath || currentState?.solariumOverlay) {
      window.history.pushState(
        { solarium: true, route: next, inspectorStack: [], lightbox: false },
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
      const sameTarget =
        top &&
        top.kind === target.kind &&
        ((top.kind === 'thread' && target.kind === 'thread' && top.statusId === target.statusId) ||
          (top.kind === 'profile' && target.kind === 'profile' && top.accountId === target.accountId) ||
          (top.kind === 'history' && target.kind === 'history' && top.statusId === target.statusId) ||
          (top.kind === 'collection' && target.kind === 'collection' && top.collectionId === target.collectionId));
      if (sameTarget) {
        if (target.kind === 'thread' && target.focusReply) {
          return [...prev.slice(0, -1), { ...target, replyFocusNonce: ++replyFocusSeqRef.current }];
        }
        return prev;
      }
      const nextTarget: InspectorTarget =
        target.kind === 'thread' && target.focusReply
          ? { ...target, replyFocusNonce: target.replyFocusNonce ?? ++replyFocusSeqRef.current }
          : target;
      const next = [...prev, nextTarget];
      window.history.pushState(
        {
          solarium: true,
          solariumOverlay: 'inspector',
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
    const currentState = window.history.state as { solariumOverlay?: string } | null;
    if (currentState?.solariumOverlay === 'inspector' && inspectorStackRef.current.length > 0) {
      window.history.back();
      return;
    }
    setInspectorStack((prev) => prev.slice(0, -1));
  }, []);

  const closeInspector = useCallback(() => {
    const prevDepth = inspectorStackRef.current.length;
    setInspectorStack([]);
    const currentState = window.history.state as { solariumOverlay?: string } | null;
    if (currentState?.solariumOverlay === 'inspector' && prevDepth > 0) {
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

  const notifyReplyCreated = useCallback((reply: Status, inReplyToId: string) => {
    const ev: ReplyCreatedEvent = { reply, inReplyToId };
    for (const listener of replyCreatedListenersRef.current) {
      listener(ev);
    }
  }, []);

  const subscribeReplyCreated = useCallback((listener: (ev: ReplyCreatedEvent) => void) => {
    replyCreatedListenersRef.current.add(listener);
    return () => {
      replyCreatedListenersRef.current.delete(listener);
    };
  }, []);

  const openLightbox = useCallback((media: MediaAttachment[], index: number) => {
    setLightbox({ media, index });
    window.history.pushState(
      {
        solarium: true,
        solariumOverlay: 'lightbox',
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
    const currentState = window.history.state as { solariumOverlay?: string } | null;
    if (currentState?.solariumOverlay === 'lightbox') {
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
    syncCurrentAccount,
    serverPreferences,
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
    hasServerPrefOverride,
    setServerPrefOverrideEnabled,
    exportPrefsJson,
    importPrefsJson,
    resetPrefs,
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
    notifyReplyCreated,
    subscribeReplyCreated,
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
    reportTarget,
    openReportModal: (target: ReportTarget) => setReportTarget(target),
    closeReportModal: () => setReportTarget(null),
    editProfileOpen,
    setEditProfileOpen,
    scheduledModalOpen,
    setScheduledModalOpen,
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
