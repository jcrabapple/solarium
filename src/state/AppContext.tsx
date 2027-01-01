import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  assertValidInstanceHost,
  beginMastodonOAuth,
  completeMastodonOAuth,
  consumePendingMastodonOAuthInstance,
  normalizeInstanceHost,
  readPendingMastodonOAuth,
  RestMastodonClient,
  revokeMastodonOAuthToken,
  type IMastodonClient,
  type StreamEventType,
} from '../api/client';
import { detectCapabilities, probeFullTextSearch } from '../api/capabilities';
import { areRoutesEqual, pathToRoute, routeToKey, routeToPath } from '../utils/routing';
import { createTimelineCache, type TimelineCache } from '../utils/timelineCache';
import { homeReadStorageKey, mergeHomeMarkerIds } from '../utils/homeMarker';
import { clearRecentSearches } from '../utils/recentSearches';
import { saveExploreSource } from '../utils/exploreSource';
import type { DraftMediaItem, DraftRecord } from '../utils/drafts';
import { deleteCatchupSnapshotsForSession } from '../utils/catchupStorage';
import type { HashtagCandidate } from '../utils/hashtagAutocomplete';
import type {
  Account,
  AuthSession,
  Collection,
  Conversation,
  CredentialAccount,
  CustomEmoji,
  InstanceV2,
  List,
  MastodonCapabilities,
  MediaAttachment,
  PaginatedResult,
  QuoteApprovalPolicy,
  Status,
  Tag,
  UserAccountPreferences,
  Visibility,
} from '../api/types';

const STANDARD_OAUTH_ERROR_CODES = new Set([
  'access_denied',
  'invalid_request',
  'unauthorized_client',
  'unsupported_response_type',
  'invalid_scope',
  'server_error',
  'temporarily_unavailable',
]);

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
  catchupEnabled: boolean;
  homeMarkerEnabled: boolean;
  fediscrobbleEnabled: boolean;
  fediscrobbleShowOnPosts: boolean;
  fediscrobbleOriginalPostsOnly: boolean;
  fediscrobbleShowOnProfiles: boolean;
  fediscrobbleShowArtwork: boolean;
  fediscrobbleRequireVerified: boolean;
  fediscrobbleFollowingOnly: boolean;
}

export type SearchTab = 'all' | 'posts' | 'accounts' | 'hashtags';
export type ExploreTab = 'suggestions' | 'posts' | 'tags' | 'links';

export type RouteState =
  | { view: 'home' }
  | { view: 'catchup' }
  | { view: 'notifications' }
  | { view: 'messages' }
  | { view: 'local' }
  | { view: 'federated' }
  | { view: 'explore'; tab?: ExploreTab }
  | {
      view: 'search';
      query?: string;
      tab?: SearchTab;
      accountId?: string;
      accountLabel?: string;
      following?: boolean;
    }
  | { view: 'bookmarks' }
  | { view: 'favourites' }
  | { view: 'lists'; createList?: boolean }
  | { view: 'list'; listId: string; title?: string }
  | { view: 'topics' }
  | { view: 'tag'; tag: string }
  | { view: 'profile'; accountId: string }
  | { view: 'thread'; statusId: string }
  | { view: 'settings'; tab?: 'preferences' | 'notifications' | 'account' | 'filters' | 'moderation' | 'about' };

const SERVER_ID_SCOPED_VIEWS = new Set<RouteState['view']>(['list', 'profile', 'thread']);
const AUTH_ONLY_VIEWS = new Set<RouteState['view']>([
  'home',
  'catchup',
  'notifications',
  'messages',
  'bookmarks',
  'favourites',
  'lists',
  'topics',
]);

export function resolveRouteForSessionSwitch(
  currentRoute: RouteState,
  targetMode: AuthSession['mode'],
): RouteState {
  if (SERVER_ID_SCOPED_VIEWS.has(currentRoute.view)) {
    return targetMode === 'public' ? { view: 'local' } : { view: 'home' };
  }
  if (targetMode === 'public' && AUTH_ONLY_VIEWS.has(currentRoute.view)) {
    return { view: 'local' };
  }
  if (
    targetMode === 'public' &&
    currentRoute.view === 'settings' &&
    (currentRoute.tab === 'account' ||
      currentRoute.tab === 'filters' ||
      currentRoute.tab === 'moderation')
  ) {
    return { view: 'settings', tab: 'preferences' };
  }
  if (currentRoute.view === 'search') {
    return {
      view: 'search',
      ...(currentRoute.query ? { query: currentRoute.query } : {}),
      ...(currentRoute.tab ? { tab: currentRoute.tab } : {}),
      ...(targetMode !== 'public' && currentRoute.following ? { following: true } : {}),
    };
  }
  return currentRoute;
}

export type ReactionsTab = 'reblogs' | 'favourites' | 'quotes';
export type SocialGraphTab = 'following' | 'followers';

export type InspectorTarget =
  | {
      kind: 'thread';
      statusId: string;
      focusReply?: boolean;
      replyFocusNonce?: number;
      focusNonce?: number;
    }
  | { kind: 'profile'; accountId: string }
  | { kind: 'socialGraph'; accountId: string; tab?: SocialGraphTab }
  | { kind: 'history'; statusId: string }
  | { kind: 'reactions'; statusId: string; tab?: ReactionsTab }
  | { kind: 'collection'; collectionId: string };

export interface ReplyCreatedEvent {
  reply: Status;
  inReplyToId: string;
}

export type StatusMutationEvent =
  | { type: 'updated'; status: Status }
  | { type: 'deleted'; statusId: string }
  | { type: 'accountHidden'; accountId: string };

export interface ComposerState {
  open: boolean;
  replyTo?: Status | null;
  quoteStatus?: Status | null;
  editStatus?: Status | null;
  directTo?: Account | null;
  initialVisibility?: Visibility;
  initialText?: string;
  initialSpoiler?: string;
  initialShowCW?: boolean;
  initialMedia?: DraftMediaItem[];
  initialLanguage?: string;
  initialSensitive?: boolean;
  initialReplyToId?: string | null;
  initialQuoteStatusId?: string | null;
  initialQuotePolicy?: QuoteApprovalPolicy;
  initialPoll?: {
    options: string[];
    expiresIn?: number;
    multiple?: boolean;
  } | null;
  redraftNotice?: string | null;
  draft?: DraftRecord | null;
  fromTransfer?: boolean;
  sourceDraftId?: string | null;
}

export interface StreamEvent {
  type: StreamEventType;
  payload: unknown;
}

export interface ReportTarget {
  account: Account;
  status?: Status;
}

export interface FilterPostTarget {
  status: Status;
  onApplied?: (updated: Status) => void;
}

export type GuestInteractionAction =
  | 'reply'
  | 'boost'
  | 'favourite'
  | 'quote'
  | 'bookmark'
  | 'compose';

export interface GuestInteractionPrompt {
  action: GuestInteractionAction;
  status?: Status | null;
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

export type ConfirmTone = 'default' | 'danger';

export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
}

export interface ConfirmDialogState {
  id: number;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel: string;
  tone: ConfirmTone;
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
  catchupEnabled: true,
  homeMarkerEnabled: false,
  fediscrobbleEnabled: false,
  fediscrobbleShowOnPosts: true,
  fediscrobbleOriginalPostsOnly: false,
  fediscrobbleShowOnProfiles: true,
  fediscrobbleShowArtwork: true,
  fediscrobbleRequireVerified: true,
  fediscrobbleFollowingOnly: true,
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

export interface AppSessionContextValue {
  sessions: AuthSession[];
  activeSession: AuthSession | null;
  client: IMastodonClient | null;
  instanceInfo: InstanceV2 | null;
  capabilities: MastodonCapabilities;
  capabilitiesReady: boolean;
  currentAccount: CredentialAccount | null;
  serverPreferences: UserAccountPreferences | null;
  homeLastReadId: string | null;
  authError: string | null;
  isOnline: boolean;
}

export interface AppDirectoryContextValue {
  lists: List[];
  collections: Collection[];
  customEmojis: CustomEmoji[];
  mentionDirectory: MentionCandidate[];
  tagDirectory: HashtagCandidate[];
  followingAccountIds: ReadonlySet<string>;
}

export interface AppPrefsContextValue {
  prefs: UserPreferences;
  hasServerPrefOverride: boolean;
}

export interface AppNavigationContextValue {
  route: RouteState;
  previousRoute: RouteState | null;
  timelineVersion: number;
}

export interface AppCoreContextValue {
  sessions: AuthSession[];
  activeSession: AuthSession | null;
  client: IMastodonClient | null;
  instanceInfo: InstanceV2 | null;
  capabilities: MastodonCapabilities;
  capabilitiesReady: boolean;
  currentAccount: CredentialAccount | null;
  serverPreferences: UserAccountPreferences | null;
  homeLastReadId: string | null;
  lists: List[];
  collections: Collection[];
  customEmojis: CustomEmoji[];
  mentionDirectory: MentionCandidate[];
  tagDirectory: HashtagCandidate[];
  prefs: UserPreferences;
  hasServerPrefOverride: boolean;
  route: RouteState;
  previousRoute: RouteState | null;
  timelineVersion: number;
  authError: string | null;
  isOnline: boolean;
}

export interface AppActionsContextValue {
  syncCurrentAccount: (acc: CredentialAccount) => void;
  setUnreadMessagesCount: React.Dispatch<React.SetStateAction<number>>;
  markNotificationsRead: (latestId?: string) => void;
  saveHomeMarker: (lastReadId: string) => void;
  updatePrefs: (patch: Partial<UserPreferences>) => void;
  setServerPrefOverrideEnabled: (enabled: boolean) => void;
  exportPrefsJson: () => string;
  importPrefsJson: (raw: string) => void;
  resetPrefs: () => void;
  getPrefs: () => UserPreferences;
  navigate: (next: RouteState) => void;
  openInspector: (target: InspectorTarget) => void;
  backInspector: () => void;
  closeInspector: () => void;
  openComposer: (opts?: Omit<ComposerState, 'open'>) => void;
  closeComposer: () => void;
  bumpTimeline: () => void;
  timelineCache: TimelineCache;
  notifyReplyCreated: (reply: Status, inReplyToId: string) => void;
  subscribeReplyCreated: (listener: (ev: ReplyCreatedEvent) => void) => () => void;
  notifyStatusMutation: (event: StatusMutationEvent) => void;
  subscribeStatusMutation: (listener: (ev: StatusMutationEvent) => void) => () => void;
  refreshSidebarData: () => Promise<void>;
  refreshLists: () => Promise<void>;
  refreshCollections: () => Promise<void>;
  ensureCustomEmojis: () => Promise<CustomEmoji[]>;
  ensureMentionDirectory: () => Promise<MentionCandidate[]>;
  consumePrefetchedConversations: () =>
    | PaginatedResult<Conversation>
    | Promise<PaginatedResult<Conversation>>
    | null;
  ensureTagDirectory: () => Promise<HashtagCandidate[]>;
  ensureFullTextSearchCapability: () => Promise<boolean>;
  subscribeUserStream: (listener: (ev: StreamEvent) => void) => () => void;
  openLightbox: (media: MediaAttachment[], index: number) => void;
  closeLightbox: () => void;
  setShortcutsOpen: (open: boolean) => void;
  setAuthModalOpen: (open: boolean) => void;
  setMobileMenuOpen: (open: boolean) => void;
  setMobileSearchOpen: (open: boolean) => void;
  openReportModal: (target: ReportTarget) => void;
  closeReportModal: () => void;
  openFilterPostModal: (target: FilterPostTarget) => void;
  closeFilterPostModal: () => void;
  openGuestInteraction: (prompt: GuestInteractionPrompt) => void;
  closeGuestInteraction: () => void;
  setEditProfileOpen: (open: boolean) => void;
  setScheduledModalOpen: (open: boolean) => void;
  setDraftsModalOpen: (open: boolean) => void;
  refreshDraftCount: () => Promise<void>;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  resolveConfirm: (confirmed: boolean) => void;
  startDemoSession: () => Promise<void>;
  startPublicSession: (instance: string) => Promise<void>;
  startOAuthFlow: (instance: string, prompt?: 'login' | 'create') => Promise<void>;
  switchSession: (sessionId: string) => void;
  removeSession: (sessionId: string) => void;
  announce: (message: string, showToast?: boolean) => void;
  clearAuthError: () => void;
  checkConnectivity: () => boolean;
}

export interface AppFeedbackContextValue {
  toast: string | null;
  liveMessage: string;
}

export interface AppUnreadContextValue {
  unreadNotifCount: number;
  unreadMessagesCount: number;
}

export interface AppInspectorContextValue {
  inspector: InspectorTarget | null;
  inspectorHistory: InspectorTarget[];
}

export interface AppDrawersContextValue {
  mobileMenuOpen: boolean;
  mobileSearchOpen: boolean;
}

export interface AppDraftCountContextValue {
  draftCount: number;
}

export interface AppModalsContextValue {
  composer: ComposerState;
  lightbox: LightboxState | null;
  shortcutsOpen: boolean;
  authModalOpen: boolean;
  reportTarget: ReportTarget | null;
  filterPostTarget: FilterPostTarget | null;
  guestInteraction: GuestInteractionPrompt | null;
  editProfileOpen: boolean;
  scheduledModalOpen: boolean;
  draftsModalOpen: boolean;
  confirmDialog: ConfirmDialogState | null;
}

export type AppOverlaysContextValue = AppInspectorContextValue &
  AppDrawersContextValue &
  AppDraftCountContextValue &
  AppModalsContextValue;

export type AppContextValue = AppCoreContextValue &
  AppActionsContextValue &
  AppFeedbackContextValue &
  AppUnreadContextValue &
  AppOverlaysContextValue;

const AppSessionContext = createContext<AppSessionContextValue | null>(null);
const AppDirectoryContext = createContext<AppDirectoryContextValue | null>(null);
const AppPrefsContext = createContext<AppPrefsContextValue | null>(null);
const AppNavigationContext = createContext<AppNavigationContextValue | null>(null);
const AppActionsContext = createContext<AppActionsContextValue | null>(null);
const AppFeedbackContext = createContext<AppFeedbackContextValue | null>(null);
const AppUnreadContext = createContext<AppUnreadContextValue | null>(null);
const AppInspectorContext = createContext<AppInspectorContextValue | null>(null);
const AppDrawersContext = createContext<AppDrawersContextValue | null>(null);
const AppDraftCountContext = createContext<AppDraftCountContextValue | null>(null);
const AppModalsContext = createContext<AppModalsContextValue | null>(null);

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
    const storedGlobalPrefs = {
      ...DEFAULT_PREFS,
      ...loadStoredJson<Partial<UserPreferences>>(PREFS_KEY, {}, LEGACY_PREFS_KEY),
    };
    const storedServerPrefs = active
      ? loadStoredJson<Partial<UserPreferences> | null>(
          serverPrefsKey(active.instance),
          null,
          legacyServerPrefsKey(active.instance),
        )
      : null;
    const initialCatchupEnabled =
      (storedServerPrefs?.catchupEnabled ?? storedGlobalPrefs.catchupEnabled) !== false;
    const initialRoute = pathToRoute(window.location.pathname, authed, window.location.search);
    return !initialCatchupEnabled && initialRoute.view === 'catchup'
      ? authed
        ? { view: 'home' }
        : { view: 'local' }
      : initialRoute;
  });
  const [previousRoute, setPreviousRoute] = useState<RouteState | null>(null);
  const [inspectorStack, setInspectorStack] = useState<InspectorTarget[]>([]);
  const [composer, setComposer] = useState<ComposerState>({ open: false });
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [filterPostTarget, setFilterPostTarget] = useState<FilterPostTarget | null>(null);
  const [guestInteraction, setGuestInteraction] = useState<GuestInteractionPrompt | null>(null);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [scheduledModalOpen, setScheduledModalOpen] = useState(false);
  const [draftsModalOpen, setDraftsModalOpen] = useState(false);
  const [draftCount, setDraftCount] = useState(0);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [instanceState, setInstanceState] = useState<{
    sessionId: string | null;
    info: InstanceV2 | null;
    settled: boolean;
  }>(() => {
    const storedSessions = loadStoredJson<AuthSession[]>(SESSIONS_KEY, [], LEGACY_SESSIONS_KEY);
    const storedActiveId =
      localStorage.getItem(ACTIVE_SESSION_KEY) ?? localStorage.getItem(LEGACY_ACTIVE_SESSION_KEY);
    const initial = storedSessions.find((s) => s.id === storedActiveId) ?? storedSessions[0] ?? null;
    return {
      sessionId: initial?.id ?? null,
      info: initial?.instanceInfo ?? null,
      settled: Boolean(initial?.instanceInfo),
    };
  });
  const [accountState, setAccountState] = useState<{
    sessionId: string | null;
    account: CredentialAccount | null;
  }>(() => {
    const storedSessions = loadStoredJson<AuthSession[]>(SESSIONS_KEY, [], LEGACY_SESSIONS_KEY);
    const storedActiveId =
      localStorage.getItem(ACTIVE_SESSION_KEY) ?? localStorage.getItem(LEGACY_ACTIVE_SESSION_KEY);
    const initial = storedSessions.find((s) => s.id === storedActiveId) ?? storedSessions[0] ?? null;
    return {
      sessionId: initial?.id ?? null,
      account: initial?.account ?? null,
    };
  });
  const [serverPreferences, setServerPreferences] = useState<UserAccountPreferences | null>(null);
  const [lists, setLists] = useState<List[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [customEmojis, setCustomEmojis] = useState<CustomEmoji[]>([]);
  const [mentionDirectory, setMentionDirectory] = useState<MentionCandidate[]>([]);
  const [tagDirectory, setTagDirectory] = useState<HashtagCandidate[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const [homeMarkerState, setHomeMarkerState] = useState<{
    sessionId: string | null;
    lastReadId: string | null;
  }>(() => ({ sessionId: null, lastReadId: null }));
  const [timelineVersion, setTimelineVersion] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;

  const [demoClient, setDemoClient] = useState<IMastodonClient | null>(null);
  const demoClientRef = useRef<IMastodonClient | null>(null);
  const sessionGenRef = useRef(0);
  const refreshGenRef = useRef(0);
  const mentionDirectoryCacheRef = useRef<Map<string, MentionCandidate[]>>(new Map());
  const mentionDirectoryInFlightRef = useRef<Map<string, Promise<MentionCandidate[]>>>(new Map());
  const recentNotifActorsRef = useRef<{ sessionKey: string; accounts: Account[] } | null>(null);
  const prefetchedConversationsRef = useRef<{
    sessionKey: string;
    page: PaginatedResult<Conversation>;
  } | null>(null);
  const conversationsInFlightRef = useRef<{
    sessionKey: string;
    promise: Promise<PaginatedResult<Conversation>>;
  } | null>(null);
  const idleConversationsCancelRef = useRef<(() => void) | null>(null);
  const customEmojiCacheRef = useRef<Map<string, CustomEmoji[]>>(new Map());
  const customEmojiInFlightRef = useRef<Map<string, Promise<CustomEmoji[]>>>(new Map());
  const tagDirectoryCacheRef = useRef<Map<string, HashtagCandidate[]>>(new Map());
  const tagDirectoryInFlightRef = useRef<Map<string, Promise<HashtagCandidate[]>>>(new Map());
  const toastTimerRef = useRef<number | null>(null);
  const liveTimerRef = useRef<number | null>(null);
  const userStreamListenersRef = useRef<Set<(ev: StreamEvent) => void>>(new Set());
  const replyCreatedListenersRef = useRef<Set<(ev: ReplyCreatedEvent) => void>>(new Set());
  const statusMutationListenersRef = useRef<Set<(ev: StatusMutationEvent) => void>>(new Set());
  const replyFocusSeqRef = useRef(0);
  const confirmResolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const confirmSeqRef = useRef(0);
  const routeRef = useRef<RouteState>(route);
  routeRef.current = route;
  const inspectorStackRef = useRef<InspectorTarget[]>(inspectorStack);
  inspectorStackRef.current = inspectorStack;
  const lightboxRef = useRef<LightboxState | null>(lightbox);
  lightboxRef.current = lightbox;
  const ignoringPopRef = useRef(false);
  const timelineCacheRef = useRef<TimelineCache>(createTimelineCache());
  const historyEntrySeqRef = useRef(1);
  const currentEntryIdRef = useRef<string>('h1');
  const scrollByEntryIdRef = useRef<Map<string, number>>(new Map());
  const routeScrollPositionsRef = useRef<Map<string, number>>(new Map());
  const pendingScrollRef = useRef<{ targetY: number; token: number } | null>(null);
  const scrollTokenRef = useRef(0);
  const [scrollRestoreTick, setScrollRestoreTick] = useState(0);

  const scheduleScroll = useCallback((targetY: number) => {
    pendingScrollRef.current = {
      targetY: Math.max(0, Math.round(targetY)),
      token: ++scrollTokenRef.current,
    };
    setScrollRestoreTick((t) => t + 1);
  }, []);

  const saveOutgoingScroll = useCallback((updateHistoryState = true) => {
    const outgoingY = Math.max(0, Math.round(window.scrollY || 0));
    const entryId = currentEntryIdRef.current;
    scrollByEntryIdRef.current.set(entryId, outgoingY);
    routeScrollPositionsRef.current.set(routeToKey(routeRef.current), outgoingY);
    if (updateHistoryState) {
      const currentState = window.history.state as {
        solarium?: boolean;
        solariumOverlay?: 'inspector' | 'lightbox';
        entryId?: string;
        scrollY?: number;
        route?: RouteState;
        inspectorStack?: InspectorTarget[];
        lightbox?: boolean;
      } | null;
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      window.history.replaceState(
        {
          ...(currentState && typeof currentState === 'object' ? currentState : {}),
          solarium: true,
          entryId,
          scrollY: outgoingY,
          route: routeRef.current,
          inspectorStack: inspectorStackRef.current,
          lightbox: Boolean(lightboxRef.current),
        },
        '',
        currentUrl,
      );
    }
    return outgoingY;
  }, []);

  const resetSessionStateForNavigation = useCallback(
    (nextRoute?: RouteState, replaceHistory = false) => {
      timelineCacheRef.current.clear();
      scrollByEntryIdRef.current.clear();
      routeScrollPositionsRef.current.clear();
      setPreviousRoute(null);
      if (nextRoute && replaceHistory) {
        const entryId = `h${++historyEntrySeqRef.current}`;
        currentEntryIdRef.current = entryId;
        window.history.replaceState(
          {
            solarium: true,
            entryId,
            scrollY: 0,
            route: nextRoute,
            inspectorStack: [],
            lightbox: false,
          },
          '',
          routeToPath(nextRoute),
        );
      }
      scheduleScroll(0);
    },
    [scheduleScroll],
  );

  useLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    if (!pending) return;
    pendingScrollRef.current = null;
    const { targetY } = pending;
    window.scrollTo({ top: targetY, behavior: 'auto' });

    if (targetY <= 0 || typeof window.requestAnimationFrame !== 'function') {
      return;
    }

    let cancelled = false;
    let userScrolled = false;
    const onUserScroll = () => {
      if (Math.abs(window.scrollY - targetY) > 1) {
        userScrolled = true;
      }
    };
    window.addEventListener('wheel', onUserScroll, { passive: true, once: true });
    window.addEventListener('touchmove', onUserScroll, { passive: true, once: true });

    const rafId = window.requestAnimationFrame(() => {
      if (cancelled || userScrolled) return;
      if (Math.abs(window.scrollY - targetY) > 1) {
        window.scrollTo({ top: targetY, behavior: 'auto' });
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('wheel', onUserScroll);
      window.removeEventListener('touchmove', onUserScroll);
    };
  }, [scrollRestoreTick]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (liveTimerRef.current) window.clearTimeout(liveTimerRef.current);
      if (confirmResolverRef.current) {
        const prevResolve = confirmResolverRef.current;
        confirmResolverRef.current = null;
        prevResolve(false);
      }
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

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOffline = () => {
      if (!isOnlineRef.current) return;
      isOnlineRef.current = false;
      setIsOnline(false);
      announce('You are offline. Check your network connection.', false);
    };
    const handleOnline = () => {
      if (isOnlineRef.current) return;
      isOnlineRef.current = true;
      setIsOnline(true);
      announce('Back online', true);
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [announce]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? null,
    [sessions, activeSessionId],
  );
  const sessionsRef = useRef<AuthSession[]>(sessions);
  sessionsRef.current = sessions;
  const activeSessionIdRef = useRef<string | null>(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const activeSessionRef = useRef<AuthSession | null>(activeSession);
  activeSessionRef.current = activeSession;

  const sessionKey = activeSession?.id ?? null;
  const sessionMode = activeSession?.mode ?? null;
  const sessionInstance = activeSession?.instance ?? null;
  const sessionInstanceRef = useRef<string | null>(sessionInstance);
  sessionInstanceRef.current = sessionInstance;
  const sessionToken = activeSession?.accessToken ?? null;

  const instanceInfo =
    instanceState.sessionId === sessionKey
      ? instanceState.info
      : (activeSession?.instanceInfo ?? null);
  const capabilitiesReady =
    instanceState.sessionId === sessionKey
      ? instanceState.settled
      : Boolean(activeSession?.instanceInfo);
  const currentAccount =
    accountState.sessionId === sessionKey
      ? accountState.account
      : (activeSession?.account ?? null);
  const currentAccountRef = useRef<CredentialAccount | null>(currentAccount);
  currentAccountRef.current = currentAccount;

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
  const globalPrefsRef = useRef<UserPreferences>(globalPrefs);
  globalPrefsRef.current = globalPrefs;
  const serverPrefsOverrideRef = useRef<Partial<UserPreferences> | null>(serverPrefsOverride);
  serverPrefsOverrideRef.current = serverPrefsOverride;
  const prefsRef = useRef<UserPreferences>(prefs);
  prefsRef.current = prefs;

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
    const validInstance = normalizeInstanceHost(sessionInstance);
    if (!validInstance) return null;
    const cachedStreamingUrl =
      activeSessionRef.current?.id === sessionKey
        ? (activeSessionRef.current.instanceInfo?.configuration?.urls?.streaming ?? null)
        : null;
    return new RestMastodonClient(validInstance, sessionToken, {
      streamingBaseUrl: cachedStreamingUrl,
    });
  }, [sessionKey, sessionMode, sessionInstance, sessionToken, demoClient]);

  const fullTextSearchCacheRef = useRef<Map<string, boolean>>(new Map());
  const fullTextSearchInflightRef = useRef<Map<string, Promise<boolean>>>(new Map());
  const [fullTextSearchState, setFullTextSearchState] = useState<{
    sessionKey: string | null;
    enabled: boolean | null;
  }>({ sessionKey: null, enabled: null });

  const resolvedFullTextSearch = useMemo<boolean | null>(() => {
    if (!sessionKey) return null;
    if (sessionMode === 'demo') return true;
    if (sessionMode === 'public') return false;
    if (fullTextSearchState.sessionKey === sessionKey && fullTextSearchState.enabled !== null) {
      return fullTextSearchState.enabled;
    }
    const cached = fullTextSearchCacheRef.current.get(sessionKey);
    return cached !== undefined ? cached : null;
  }, [sessionKey, sessionMode, fullTextSearchState]);

  const capabilities = useMemo(
    () => detectCapabilities(instanceInfo, { fullTextSearch: resolvedFullTextSearch }),
    [instanceInfo, resolvedFullTextSearch],
  );
  const capabilitiesRef = useRef<MastodonCapabilities>(capabilities);
  capabilitiesRef.current = capabilities;

  const ensureFullTextSearchCapability = useCallback(async (): Promise<boolean> => {
    if (!sessionKey || !client) return false;
    if (sessionMode === 'demo') {
      fullTextSearchCacheRef.current.set(sessionKey, true);
      return true;
    }
    if (sessionMode === 'public' || !client.isAuthenticated) {
      fullTextSearchCacheRef.current.set(sessionKey, false);
      setFullTextSearchState({ sessionKey, enabled: false });
      return false;
    }
    const cached = fullTextSearchCacheRef.current.get(sessionKey);
    if (cached !== undefined) {
      setFullTextSearchState((prev) =>
        prev.sessionKey === sessionKey && prev.enabled === cached
          ? prev
          : { sessionKey, enabled: cached },
      );
      return cached;
    }
    const inflight = fullTextSearchInflightRef.current.get(sessionKey);
    if (inflight) return inflight;

    const sessionGen = sessionGenRef.current;
    const probeKey = sessionKey;
    const promise = probeFullTextSearch(client)
      .then((enabled) => {
        fullTextSearchCacheRef.current.set(probeKey, enabled);
        if (sessionGenRef.current === sessionGen) {
          setFullTextSearchState({ sessionKey: probeKey, enabled });
        }
        return enabled;
      })
      .finally(() => {
        if (fullTextSearchInflightRef.current.get(probeKey) === promise) {
          fullTextSearchInflightRef.current.delete(probeKey);
        }
      });

    fullTextSearchInflightRef.current.set(probeKey, promise);
    return promise;
  }, [client, sessionKey, sessionMode]);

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
    if (!client?.connectStream || !client.isAuthenticated || !prefs.streamingEnabled || !capabilitiesReady) return;
    return client.connectStream('user', (ev) => {
      if (ev.type === 'notification') {
        if (routeRef.current.view !== 'notifications') {
          setUnreadNotifCount((c) => c + 1);
        }
      } else if (ev.type === 'filters_changed') {
        timelineCacheRef.current.clear();
        setTimelineVersion((v) => v + 1);
      }
      for (const listener of userStreamListenersRef.current) {
        listener(ev);
      }
    });
  }, [client, prefs.streamingEnabled, capabilitiesReady]);

  const subscribeUserStream = useCallback((listener: (ev: StreamEvent) => void) => {
    userStreamListenersRef.current.add(listener);
    return () => {
      userStreamListenersRef.current.delete(listener);
    };
  }, []);

  // Sync clean path URLs & browser Back/Forward (including mobile swipe-back on overlays)
  useEffect(() => {
    const hadScrollRestoration = 'scrollRestoration' in window.history;
    const prevScrollRestoration = hadScrollRestoration ? window.history.scrollRestoration : undefined;
    if (hadScrollRestoration) {
      try {
        window.history.scrollRestoration = 'manual';
      } catch {
        // Ignore in restricted environments
      }
    }

    const initialSearchParams = new URLSearchParams(window.location.search);
    const hasOAuthParams = initialSearchParams.has('code') || initialSearchParams.has('error');
    const existingState = window.history.state as {
      solarium?: boolean;
      entryId?: string;
      scrollY?: number;
      route?: RouteState;
      inspectorStack?: InspectorTarget[];
      lightbox?: boolean;
    } | null;

    if (existingState?.solarium && typeof existingState.entryId === 'string') {
      currentEntryIdRef.current = existingState.entryId;
    } else if (!hasOAuthParams && !existingState?.solarium) {
      const entryId = `h${++historyEntrySeqRef.current}`;
      currentEntryIdRef.current = entryId;
      const targetPath = routeToPath(routeRef.current);
      window.history.replaceState(
        {
          solarium: true,
          entryId,
          scrollY: Math.max(0, Math.round(window.scrollY || 0)),
          route: routeRef.current,
          inspectorStack: [],
          lightbox: false,
        },
        '',
        targetPath,
      );
    }

    const onPopState = (ev: PopStateEvent) => {
      if (ignoringPopRef.current) {
        ignoringPopRef.current = false;
        return;
      }

      const outgoingRoute = routeRef.current;
      saveOutgoingScroll(false);

      const st = ev.state as {
        solarium?: boolean;
        entryId?: string;
        scrollY?: number;
        route?: RouteState;
        inspectorStack?: InspectorTarget[];
        lightbox?: boolean;
      } | null;

      setMobileMenuOpen(false);
      setMobileSearchOpen(false);

      let nextRoute: RouteState;
      let targetY = 0;

      if (st?.solarium) {
        const incomingEntryId =
          typeof st.entryId === 'string' ? st.entryId : `h${++historyEntrySeqRef.current}`;
        currentEntryIdRef.current = incomingEntryId;
        nextRoute =
          st.route ?? pathToRoute(window.location.pathname, sessionMode !== 'public', window.location.search);
        if (!prefsRef.current.catchupEnabled && nextRoute.view === 'catchup') {
          nextRoute = sessionMode === 'public' ? { view: 'local' } : { view: 'home' };
          setRoute(nextRoute);
          window.history.replaceState(
            { ...st, route: nextRoute },
            '',
            routeToPath(nextRoute),
          );
        } else if (st.route) {
          setRoute(st.route);
        }
        setInspectorStack(Array.isArray(st.inspectorStack) ? st.inspectorStack : []);
        if (!st.lightbox) setLightbox(null);
        if (scrollByEntryIdRef.current.has(incomingEntryId)) {
          targetY = scrollByEntryIdRef.current.get(incomingEntryId) ?? 0;
        } else if (typeof st.scrollY === 'number' && Number.isFinite(st.scrollY)) {
          targetY = st.scrollY;
        }
      } else {
        const authed = sessionMode !== 'public';
        const parsedRoute = pathToRoute(window.location.pathname, authed, window.location.search);
        nextRoute =
          !prefsRef.current.catchupEnabled && parsedRoute.view === 'catchup'
            ? authed
              ? { view: 'home' }
              : { view: 'local' }
            : parsedRoute;
        currentEntryIdRef.current = `h${++historyEntrySeqRef.current}`;
        setRoute(nextRoute);
        if (nextRoute !== parsedRoute) {
          window.history.replaceState(
            {
              solarium: true,
              entryId: currentEntryIdRef.current,
              scrollY: 0,
              route: nextRoute,
              inspectorStack: [],
              lightbox: false,
            },
            '',
            routeToPath(nextRoute),
          );
        }
        setInspectorStack([]);
        setLightbox(null);
        targetY = 0;
      }

      if (!areRoutesEqual(outgoingRoute, nextRoute)) {
        scheduleScroll(targetY);
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (hadScrollRestoration && prevScrollRestoration) {
        try {
          window.history.scrollRestoration = prevScrollRestoration;
        } catch {
          // Ignore in restricted environments
        }
      }
    };
  }, [sessionMode, saveOutgoingScroll, scheduleScroll]);

  // Enforce Catch-up disablement across route, browser URL, previousRoute, and cached snapshots
  useEffect(() => {
    if (prefs.catchupEnabled) return;

    if (sessionKey) {
      void deleteCatchupSnapshotsForSession(sessionKey);
    }

    setPreviousRoute((prev) => (prev?.view === 'catchup' ? null : prev));

    const fallbackRoute: RouteState =
      sessionMode === 'public' ? { view: 'local' } : { view: 'home' };
    const currentIsCatchupRoute = routeRef.current.view === 'catchup';
    const currentPathIsCatchup =
      window.location.pathname.replace(/\/+$/, '') === '/catchup';

    if (currentIsCatchupRoute) {
      setRoute(fallbackRoute);
      window.history.replaceState(
        {
          solarium: true,
          entryId: currentEntryIdRef.current,
          scrollY: 0,
          route: fallbackRoute,
          inspectorStack: inspectorStackRef.current,
          lightbox: false,
        },
        '',
        routeToPath(fallbackRoute),
      );
    } else if (currentPathIsCatchup) {
      const targetRoute = routeRef.current;
      window.history.replaceState(
        {
          solarium: true,
          entryId: currentEntryIdRef.current,
          scrollY: 0,
          route: targetRoute,
          inspectorStack: inspectorStackRef.current,
          lightbox: false,
        },
        '',
        routeToPath(targetRoute),
      );
    }
  }, [prefs.catchupEnabled, sessionKey, sessionMode]);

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

  const refreshDraftCount = useCallback(async () => {
    if (!sessionKey || sessionMode === 'public') {
      setDraftCount(0);
      return;
    }
    const { countDrafts } = await import('../utils/drafts');
    const next = await countDrafts(sessionKey);
    setDraftCount(next);
  }, [sessionKey, sessionMode]);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    if (!sessionKey || sessionMode === 'public') {
      setDraftCount(0);
      return;
    }
    void import('../utils/drafts')
      .then(({ countDrafts, subscribeDraftChanges }) => {
        if (cancelled) return;
        void countDrafts(sessionKey).then((n) => {
          if (!cancelled) setDraftCount(n);
        });
        const unsub = subscribeDraftChanges((ev) => {
          if (ev.sessionId === sessionKey) {
            void countDrafts(sessionKey).then((n) => {
              if (!cancelled) setDraftCount(n);
            });
          }
        });
        if (cancelled) {
          unsub();
        } else {
          unsubscribe = unsub;
        }
      })
      .catch(() => {
        // Ignore transient dynamic import failures
      });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [sessionKey, sessionMode]);

  const refreshSidebarData = useCallback(async () => {
    const sessionGen = sessionGenRef.current;
    const refreshGen = ++refreshGenRef.current;
    const isStale = () =>
      sessionGenRef.current !== sessionGen || refreshGenRef.current !== refreshGen;

    if (!client || !sessionKey) {
      setInstanceState({ sessionId: null, info: null, settled: false });
      setAccountState({ sessionId: null, account: null });
      setServerPreferences(null);
      setLists([]);
      setCollections([]);
      setCustomEmojis([]);
      setMentionDirectory([]);
      setTagDirectory([]);
      setUnreadNotifCount(0);
      setUnreadMessagesCount(0);
      setHomeMarkerState({ sessionId: null, lastReadId: null });
      recentNotifActorsRef.current = null;
      return;
    }

    const seededInfo = activeSessionRef.current?.instanceInfo ?? null;
    const instancePromise = client
      .getInstance()
      .then((info) => {
        if (isStale()) return null;
        setInstanceState({ sessionId: sessionKey, info, settled: true });
        return info;
      })
      .catch((err) => {
        if (isStale()) return null;
        setInstanceState((prev) => ({
          sessionId: sessionKey,
          info: prev.sessionId === sessionKey ? prev.info : seededInfo,
          settled: true,
        }));
        announce(err instanceof Error ? err.message : 'Failed to connect to server');
        return null;
      });

    if (!client.isAuthenticated) {
      setAccountState({ sessionId: sessionKey, account: null });
      setServerPreferences(null);
      setLists([]);
      setCollections([]);
      setMentionDirectory([]);
      setUnreadNotifCount(0);
      setUnreadMessagesCount(0);
      setHomeMarkerState({ sessionId: sessionKey, lastReadId: null });
      recentNotifActorsRef.current = null;
      const info = await instancePromise;
      if (!isStale() && info) {
        setSessions((prev) =>
          prev.map((s) => (s.id === sessionKey ? { ...s, instanceInfo: info } : s)),
        );
      }
      return;
    }

    const accountPromise = client
      .verifyCredentials(true)
      .catch(() => null)
      .then((acc) => {
        if (!isStale()) {
          setAccountState({ sessionId: sessionKey, account: acc });
        }
        return acc;
      });

    const prefsPromise = client
      .getPreferences()
      .catch(() => null)
      .then((serverPrefs) => {
        if (!isStale()) setServerPreferences(serverPrefs);
        return serverPrefs;
      });

    const listsPromise = client
      .getLists()
      .catch(() => [])
      .then((userLists) => {
        if (!isStale()) setLists(userLists);
        return userLists;
      });

    const groupedNotifsPromise = client.getGroupedNotifications({ limit: 20 }).catch(() => null);
    const serverMarkerPromise = client.getNotificationMarker().catch(() => null);
    const homeMarkerPromise =
      prefsRef.current.homeMarkerEnabled && typeof client.getHomeMarker === 'function'
        ? client
            .getHomeMarker()
            .catch(() => null)
            .then((serverHomeMarker) => {
              if (isStale()) return;
              let localHomeMarker: string | null = null;
              try {
                localHomeMarker = localStorage.getItem(homeReadStorageKey(sessionKey));
              } catch {
                localHomeMarker = null;
              }
              const merged = mergeHomeMarkerIds(serverHomeMarker, localHomeMarker);
              if (merged && merged !== localHomeMarker) {
                try {
                  localStorage.setItem(homeReadStorageKey(sessionKey), merged);
                } catch {
                  // ignore storage errors
                }
              }
              setHomeMarkerState((prev) => {
                const prevId = prev.sessionId === sessionKey ? prev.lastReadId : null;
                return {
                  sessionId: sessionKey,
                  lastReadId: mergeHomeMarkerIds(merged, prevId),
                };
              });
            })
        : Promise.resolve();

    const unreadNotifsPromise = Promise.all([groupedNotifsPromise, serverMarkerPromise]).then(
      ([groupedNotifs, serverMarker]) => {
        if (isStale()) return;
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
        recentNotifActorsRef.current = {
          sessionKey,
          accounts: groupedNotifs?.accounts ?? [],
        };
      },
    );

    const collectionsPromise = Promise.all([accountPromise, instancePromise]).then(
      async ([acc, info]) => {
        if (isStale()) return;
        const effectiveInfo = info ?? seededInfo;
        if (acc) {
          setSessions((prev) =>
            prev.map((s) =>
              s.id === sessionKey
                ? { ...s, account: acc, instanceInfo: effectiveInfo ?? s.instanceInfo }
                : s,
            ),
          );
        } else if (info) {
          setSessions((prev) =>
            prev.map((s) => (s.id === sessionKey ? { ...s, instanceInfo: info } : s)),
          );
        }
        const caps = detectCapabilities(effectiveInfo);
        if (!acc || !caps.collections) {
          setCollections([]);
          return;
        }
        const userCols = await client.getCollections(acc.id).catch(() => []);
        if (isStale()) return;
        setCollections(userCols);
      },
    );

    await Promise.all([
      instancePromise,
      accountPromise,
      prefsPromise,
      listsPromise,
      unreadNotifsPromise,
      homeMarkerPromise,
      collectionsPromise,
    ]);
  }, [client, sessionKey, announce]);

  // Hydrate Home reading marker if user enables it mid-session
  useEffect(() => {
    if (!prefs.homeMarkerEnabled || !sessionKey || !client?.isAuthenticated) return;
    if (typeof client.getHomeMarker !== 'function') return;
    const sessionGen = sessionGenRef.current;
    let cancelled = false;
    void client
      .getHomeMarker()
      .catch(() => null)
      .then((serverHomeMarker) => {
        if (cancelled || sessionGenRef.current !== sessionGen) return;
        let localHomeMarker: string | null = null;
        try {
          localHomeMarker = localStorage.getItem(homeReadStorageKey(sessionKey));
        } catch {
          localHomeMarker = null;
        }
        const merged = mergeHomeMarkerIds(serverHomeMarker, localHomeMarker);
        if (merged && merged !== localHomeMarker) {
          try {
            localStorage.setItem(homeReadStorageKey(sessionKey), merged);
          } catch {
            // ignore storage errors
          }
        }
        setHomeMarkerState((prev) => {
          const prevId = prev.sessionId === sessionKey ? prev.lastReadId : null;
          return {
            sessionId: sessionKey,
            lastReadId: mergeHomeMarkerIds(merged, prevId),
          };
        });
      });
    return () => {
      cancelled = true;
    };
  }, [prefs.homeMarkerEnabled, client, sessionKey]);

  const refreshLists = useCallback(async () => {
    if (!client || !sessionKey || !client.isAuthenticated) {
      setLists([]);
      return;
    }
    const sessionGen = sessionGenRef.current;
    try {
      const userLists = await client.getLists();
      if (sessionGenRef.current !== sessionGen) return;
      setLists(userLists);
    } catch {
      // Preserve current lists on transient refresh failure
    }
  }, [client, sessionKey]);

  const refreshCollections = useCallback(async () => {
    if (!client || !sessionKey || !client.isAuthenticated) {
      setCollections([]);
      return;
    }
    const accId = currentAccountRef.current?.id ?? activeSessionRef.current?.account?.id ?? null;
    if (!accId || !capabilitiesRef.current.collections) {
      setCollections([]);
      return;
    }
    const sessionGen = sessionGenRef.current;
    try {
      const userCols = await client.getCollections(accId);
      if (sessionGenRef.current !== sessionGen) return;
      setCollections(userCols);
    } catch {
      // Preserve current collections on transient refresh failure
    }
  }, [client, sessionKey]);

  const ensureCustomEmojis = useCallback(async (): Promise<CustomEmoji[]> => {
    if (!client || !sessionInstance) {
      return [];
    }
    const host = sessionInstance;
    const cached = customEmojiCacheRef.current.get(host);
    if (cached) {
      setCustomEmojis(cached);
      return cached;
    }
    const existing = customEmojiInFlightRef.current.get(host);
    if (existing) {
      return existing;
    }
    const sessionGen = sessionGenRef.current;
    const req = client
      .getCustomEmojis()
      .then((emojis) => {
        customEmojiCacheRef.current.set(host, emojis);
        customEmojiInFlightRef.current.delete(host);
        if (sessionGenRef.current === sessionGen) {
          setCustomEmojis(emojis);
        }
        return emojis;
      })
      .catch(() => {
        customEmojiInFlightRef.current.delete(host);
        return [] as CustomEmoji[];
      });
    customEmojiInFlightRef.current.set(host, req);
    return req;
  }, [client, sessionInstance]);

  const ensureMentionDirectory = useCallback(async (): Promise<MentionCandidate[]> => {
    if (!client || !sessionKey || !client.isAuthenticated) {
      return [];
    }
    const key = sessionKey;
    const cached = mentionDirectoryCacheRef.current.get(key);
    if (cached) {
      setMentionDirectory(cached);
      return cached;
    }
    const existing = mentionDirectoryInFlightRef.current.get(key);
    if (existing) {
      return existing;
    }
    const sessionGen = sessionGenRef.current;
    const req = (async () => {
      try {
        let accId = currentAccountRef.current?.id ?? activeSessionRef.current?.account?.id ?? null;
        if (!accId) {
          const acc = await client.verifyCredentials().catch(() => null);
          if (sessionGenRef.current !== sessionGen || !acc) {
            return [] as MentionCandidate[];
          }
          accId = acc.id;
        }
        const [followingResult, followersResult] = await Promise.allSettled([
          client.getFollowing(accId, 80),
          client.getFollowers(accId, 80),
        ]);
        if (sessionGenRef.current !== sessionGen) {
          return [] as MentionCandidate[];
        }
        // If both directory requests failed, do not poison the cache with an empty result.
        if (followingResult.status === 'rejected' && followersResult.status === 'rejected') {
          return [] as MentionCandidate[];
        }
        const followingList = followingResult.status === 'fulfilled' ? followingResult.value : [];
        const followersList = followersResult.status === 'fulfilled' ? followersResult.value : [];
        const byId = new Map<string, MentionCandidate>();
        for (const a of followingList) {
          if (a.id === accId) continue;
          byId.set(a.id, { account: a, following: true, followedBy: false });
        }
        for (const a of followersList) {
          if (a.id === accId) continue;
          const prev = byId.get(a.id);
          if (prev) prev.followedBy = true;
          else byId.set(a.id, { account: a, following: false, followedBy: true });
        }
        const notifActors =
          recentNotifActorsRef.current?.sessionKey === key
            ? recentNotifActorsRef.current.accounts
            : [];
        for (const a of notifActors) {
          if (a.id === accId || byId.has(a.id)) continue;
          byId.set(a.id, { account: a, following: false, followedBy: false });
        }
        const result = Array.from(byId.values());
        mentionDirectoryCacheRef.current.set(key, result);
        setMentionDirectory(result);
        return result;
      } catch {
        return [] as MentionCandidate[];
      } finally {
        mentionDirectoryInFlightRef.current.delete(key);
      }
    })();
    mentionDirectoryInFlightRef.current.set(key, req);
    return req;
  }, [client, sessionKey]);

  const consumePrefetchedConversations = useCallback(():
    | PaginatedResult<Conversation>
    | Promise<PaginatedResult<Conversation>>
    | null => {
    idleConversationsCancelRef.current?.();
    idleConversationsCancelRef.current = null;
    if (!sessionKey) return null;
    if (prefetchedConversationsRef.current?.sessionKey === sessionKey) {
      const { page } = prefetchedConversationsRef.current;
      prefetchedConversationsRef.current = null;
      return page;
    }
    if (conversationsInFlightRef.current?.sessionKey === sessionKey) {
      const { promise } = conversationsInFlightRef.current;
      conversationsInFlightRef.current = null;
      return promise;
    }
    return null;
  }, [sessionKey]);


  const ensureTagDirectory = useCallback(async (): Promise<HashtagCandidate[]> => {
    if (!client || !sessionKey) {
      return [];
    }
    const key = sessionKey;
    const cached = tagDirectoryCacheRef.current.get(key);
    if (cached) {
      setTagDirectory(cached);
      return cached;
    }
    const existing = tagDirectoryInFlightRef.current.get(key);
    if (existing) {
      return existing;
    }
    const sessionGen = sessionGenRef.current;
    const req = (async () => {
      try {
        const [followedResult, trendingResult, hashtagModule] = await Promise.allSettled([
          client.isAuthenticated
            ? client.getFollowedTags()
            : Promise.resolve([] as Tag[]),
          client.getTrendingTags(),
          import('../utils/hashtagAutocomplete'),
        ]);
        if (sessionGenRef.current !== sessionGen) {
          return [] as HashtagCandidate[];
        }
        if (hashtagModule.status !== 'fulfilled') {
          return [] as HashtagCandidate[];
        }
        const followed =
          followedResult.status === 'fulfilled' ? followedResult.value : ([] as Tag[]);
        const trending =
          trendingResult.status === 'fulfilled' ? trendingResult.value : ([] as Tag[]);
        const merged = hashtagModule.value.buildHashtagDirectory(followed, trending);
        // Only cache a real result: an empty/failed directory must stay retryable.
        if (merged.length > 0) {
          tagDirectoryCacheRef.current.set(key, merged);
        }
        setTagDirectory(merged);
        return merged;
      } catch {
        return [] as HashtagCandidate[];
      } finally {
        tagDirectoryInFlightRef.current.delete(key);
      }
    })();

    tagDirectoryInFlightRef.current.set(key, req);
    return req;
  }, [client, sessionKey]);

  useEffect(() => {
    setServerPreferences(null);
    setLists([]);
    setCollections([]);
    setMentionDirectory([]);
    setUnreadNotifCount(0);
    setUnreadMessagesCount(0);
    recentNotifActorsRef.current = null;
    prefetchedConversationsRef.current = null;
    conversationsInFlightRef.current = null;
    idleConversationsCancelRef.current?.();
    idleConversationsCancelRef.current = null;
    setCustomEmojis(
      sessionInstance ? (customEmojiCacheRef.current.get(sessionInstance) ?? []) : [],
    );
    setTagDirectory(
      sessionKey ? (tagDirectoryCacheRef.current.get(sessionKey) ?? []) : [],
    );
    void refreshSidebarData();

    if (client && sessionKey && client.isAuthenticated) {
      const sessionGen = sessionGenRef.current;
      const runIdleConversationsFetch = () => {
        idleConversationsCancelRef.current = null;
        if (sessionGenRef.current !== sessionGen) return;
        if (
          prefetchedConversationsRef.current?.sessionKey === sessionKey ||
          conversationsInFlightRef.current?.sessionKey === sessionKey
        ) {
          return;
        }
        const req = client
          .getConversations({ limit: 25 })
          .then((convs) => {
            // If consumePrefetchedConversations() already took this in-flight request,
            // do not re-cache the result behind the consumer's back.
            if (conversationsInFlightRef.current?.promise !== req) return convs;
            conversationsInFlightRef.current = null;
            if (sessionGenRef.current !== sessionGen) return convs;
            prefetchedConversationsRef.current = { sessionKey, page: convs };
            setUnreadMessagesCount(convs.items.filter((c) => c.unread).length);
            return convs;
          })
          .catch(() => {
            if (conversationsInFlightRef.current?.promise === req) {
              conversationsInFlightRef.current = null;
            }
            return { items: [] as Conversation[], nextMaxId: null };
          });
        conversationsInFlightRef.current = { sessionKey, promise: req };
      };

      const win = window as Window & {
        requestIdleCallback?: (cb: IdleRequestCallback, opts?: IdleRequestOptions) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === 'function') {
        const idleId = win.requestIdleCallback(() => runIdleConversationsFetch(), { timeout: 2500 });
        idleConversationsCancelRef.current = () => win.cancelIdleCallback?.(idleId);
      } else {
        const timerId = window.setTimeout(runIdleConversationsFetch, 1500);
        idleConversationsCancelRef.current = () => window.clearTimeout(timerId);
      }
    }

    return () => {
      idleConversationsCancelRef.current?.();
      idleConversationsCancelRef.current = null;
      sessionGenRef.current += 1;
    };
  }, [refreshSidebarData, client, sessionKey, sessionInstance]);

  // Handle OAuth callback query params (?error=... or ?code=...&state=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get('error');
    const oauthErrorDescription = params.get('error_description');
    const code = params.get('code');
    const state = params.get('state');

    const stripOAuthCallbackParams = () => {
      const cleanParams = new URLSearchParams(window.location.search);
      cleanParams.delete('code');
      cleanParams.delete('state');
      cleanParams.delete('error');
      cleanParams.delete('error_description');
      cleanParams.delete('error_uri');
      const nextSearch = cleanParams.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState(window.history.state ?? {}, document.title, nextUrl);
    };

    const sanitizeOAuthText = (value: string | null, maxLength = 200): string => {
      if (!value) return '';
      const cleaned = value
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f\u200e-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleaned) return '';
      if (cleaned.length <= maxLength) return cleaned;
      return `${cleaned.slice(0, maxLength - 1).trimEnd()}…`;
    };

    if (oauthError !== null) {
      stripOAuthCallbackParams();
      const pending = readPendingMastodonOAuth();
      if (!pending) {
        return;
      }
      const stateMatchesPending = Boolean(state && pending.state === state);

      let alertMessage: string;
      let toastMessage: string;
      if (!stateMatchesPending) {
        // A sign-in is pending, but the callback state is missing or mismatched.
        // Keep the pending session intact and never surface attacker-supplied text.
        alertMessage =
          'Sign-in could not be completed because the request could not be verified. Please try signing in again.';
        toastMessage = alertMessage;
      } else {
        const pendingInstance = consumePendingMastodonOAuthInstance() ?? pending.instance;
        const normalizedError = sanitizeOAuthText(oauthError, 80);
        const normalizedErrorCode = normalizedError.toLowerCase();
        const allowedErrorCode = STANDARD_OAUTH_ERROR_CODES.has(normalizedErrorCode)
          ? normalizedErrorCode
          : '';
        const description = sanitizeOAuthText(oauthErrorDescription, 200);

        if (allowedErrorCode === 'access_denied') {
          alertMessage = `Sign-in was canceled on ${pendingInstance}. Click Sign in below to try again.`;
          toastMessage = `Sign-in canceled on ${pendingInstance}`;
        } else if (description) {
          alertMessage = `Sign-in failed on ${pendingInstance}: ${description}`;
          toastMessage = alertMessage;
        } else if (allowedErrorCode) {
          alertMessage = `Sign-in failed on ${pendingInstance} (${allowedErrorCode}). Please try again.`;
          toastMessage = `Sign-in failed on ${pendingInstance} (${allowedErrorCode})`;
        } else {
          alertMessage = `Sign-in failed on ${pendingInstance}. Please try again.`;
          toastMessage = alertMessage;
        }
      }

      setAuthError(alertMessage);
      announce(toastMessage);
      if (activeSessionRef.current) {
        setAuthModalOpen(true);
      }
      return;
    }

    if (!code) return;

    stripOAuthCallbackParams();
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
        resetSessionStateForNavigation({ view: 'home' }, true);
        setAuthError(null);
        setAuthModalOpen(false);
        setGuestInteraction(null);
        announce(`Signed in as @${account.acct} on ${instance}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'OAuth sign-in failed.';
        setAuthError(message);
        announce(message);
        if (activeSessionRef.current) {
          setAuthModalOpen(true);
        }
      }
    })();
  }, [announce, resetSessionStateForNavigation]);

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
    resetSessionStateForNavigation({ view: 'home' }, true);
    setInspectorStack([]);
    setAuthModalOpen(false);
    setGuestInteraction(null);
    announce('Launched interactive Mastodon 5.0 demo workspace');
  }, [announce, resetSessionStateForNavigation]);

  const startPublicSession = useCallback(
    async (rawInstance: string) => {
      const instance = assertValidInstanceHost(
        rawInstance,
        'Enter a valid Mastodon server domain, e.g. mastodon.social',
      );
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
      resetSessionStateForNavigation({ view: 'local' }, true);
      setInspectorStack([]);
      setAuthModalOpen(false);
      setGuestInteraction(null);
      announce(`Browsing public timeline on ${instance}`);
    },
    [announce, resetSessionStateForNavigation],
  );

  const startOAuthFlow = useCallback(async (rawInstance: string, prompt?: 'login' | 'create') => {
    setAuthError(null);
    const authorizeUrl = await beginMastodonOAuth(rawInstance, { prompt });
    window.location.assign(authorizeUrl);
  }, []);

  const switchSession = useCallback(
    (sessionId: string) => {
      if (sessionId === activeSessionIdRef.current) return;
      const target = sessionsRef.current.find((s) => s.id === sessionId);
      if (!target) return;
      setActiveSessionId(sessionId);
      setInspectorStack([]);
      setDraftsModalOpen(false);
      setGuestInteraction(null);
      setMobileMenuOpen(false);
      setMobileSearchOpen(false);
      const nextRoute = resolveRouteForSessionSwitch(routeRef.current, target.mode);
      setRoute(nextRoute);
      resetSessionStateForNavigation(nextRoute, true);
      const handle = target.account
        ? `@${target.account.username}@${target.instance}`
        : target.instance;
      announce(`Switched to ${handle}`);
    },
    [announce, resetSessionStateForNavigation],
  );

  const removeSession = useCallback(
    (sessionId: string) => {
      const currentSessions = sessionsRef.current;
      const currentActiveSessionId = activeSessionIdRef.current;
      const target = currentSessions.find((s) => s.id === sessionId);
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
      clearRecentSearches(sessionId);
      try {
        localStorage.removeItem(homeReadStorageKey(sessionId));
      } catch {
        // ignore storage errors
      }
      tagDirectoryCacheRef.current.delete(sessionId);
      tagDirectoryInFlightRef.current.delete(sessionId);
      saveExploreSource(sessionId, null);
      void import('../utils/drafts')
        .then(({ deleteDraftsForSession }) => deleteDraftsForSession(sessionId))
        .catch(() => {
          // Ignore transient dynamic import failures
        });
      void deleteCatchupSnapshotsForSession(sessionId);
      mentionDirectoryCacheRef.current.delete(sessionId);
      mentionDirectoryInFlightRef.current.delete(sessionId);
      if (prefetchedConversationsRef.current?.sessionKey === sessionId) {
        prefetchedConversationsRef.current = null;
      }
      if (conversationsInFlightRef.current?.sessionKey === sessionId) {
        conversationsInFlightRef.current = null;
      }
      const removingActive =
        activeSessionRef.current?.id === sessionId || currentActiveSessionId === sessionId;
      const remaining = currentSessions.filter((s) => s.id !== sessionId);
      const fallback = remaining[0] ?? null;
      if (removingActive) {
        if (fallback) {
          const nextRoute: RouteState = fallback.mode === 'public' ? { view: 'local' } : { view: 'home' };
          setRoute(nextRoute);
          resetSessionStateForNavigation(nextRoute, true);
        } else {
          resetSessionStateForNavigation(undefined, false);
        }
      } else {
        timelineCacheRef.current.clearSession(sessionId);
      }
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== sessionId);
        if (currentActiveSessionId === sessionId) {
          setActiveSessionId(next[0]?.id ?? null);
        }
        return next;
      });
      setInspectorStack([]);
      setDraftsModalOpen(false);
      announce('Signed out of account');
    },
    [announce, resetSessionStateForNavigation],
  );

  const syncCurrentAccount = useCallback(
    (acc: CredentialAccount) => {
      setAccountState({ sessionId: sessionKey, account: acc });
      if (acc.source) {
        setServerPreferences((prev) =>
          prev
            ? {
                ...prev,
                ...(acc.source?.privacy !== undefined
                  ? { 'posting:default:visibility': acc.source.privacy }
                  : {}),
                ...(acc.source?.sensitive !== undefined
                  ? { 'posting:default:sensitive': acc.source.sensitive }
                  : {}),
                ...(acc.source?.language !== undefined
                  ? { 'posting:default:language': acc.source.language }
                  : {}),
                ...(acc.source?.quote_policy !== undefined
                  ? { 'posting:default:quote_policy': acc.source.quote_policy }
                  : {}),
              }
            : prev,
        );
      }
      if (sessionKey) {
        setSessions((prev) =>
          prev.map((s) => (s.id === sessionKey ? { ...s, account: acc } : s)),
        );
      }
    },
    [sessionKey],
  );

  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    if (serverPrefsOverrideRef.current !== null) {
      setServerPrefsOverride((prev) => ({ ...(prev ?? {}), ...patch }));
    } else {
      setGlobalPrefs((prev) => ({ ...prev, ...patch }));
    }
  }, []);

  const setServerPrefOverrideEnabled = useCallback((enabled: boolean) => {
    const instance = sessionInstanceRef.current;
    if (!instance) return;
    if (enabled) {
      const snapshot: Partial<UserPreferences> = {
        ...globalPrefsRef.current,
        ...(serverPrefsOverrideRef.current ?? {}),
      };
      setServerPrefsOverride(snapshot);
      localStorage.setItem(serverPrefsKey(instance), JSON.stringify(snapshot));
    } else {
      setServerPrefsOverride(null);
      localStorage.removeItem(serverPrefsKey(instance));
    }
  }, []);

  const exportPrefsJson = useCallback(() => JSON.stringify(prefsRef.current, null, 2), []);

  const getPrefs = useCallback(() => prefsRef.current, []);

  const importPrefsJson = useCallback((raw: string) => {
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
    if (serverPrefsOverrideRef.current !== null) {
      setServerPrefsOverride((prev) => ({ ...(prev ?? {}), ...clean }));
    } else {
      setGlobalPrefs((prev) => ({ ...prev, ...clean }));
    }
  }, []);

  const resetPrefs = useCallback(() => {
    const instance = sessionInstanceRef.current;
    if (serverPrefsOverrideRef.current !== null && instance) {
      setServerPrefsOverride(null);
      localStorage.removeItem(serverPrefsKey(instance));
    }
    setGlobalPrefs(DEFAULT_PREFS);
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

  const saveHomeMarker = useCallback(
    (lastReadId: string) => {
      if (!prefsRef.current.homeMarkerEnabled || !sessionKey || !client?.isAuthenticated || !lastReadId) return;
      try {
        localStorage.setItem(homeReadStorageKey(sessionKey), lastReadId);
      } catch {
        // ignore storage errors
      }
      setHomeMarkerState({ sessionId: sessionKey, lastReadId });
      if (typeof client.setHomeMarker === 'function') {
        void client.setHomeMarker(lastReadId);
      }
    },
    [client, sessionKey],
  );

  const navigate = useCallback(
    (requestedNext: RouteState) => {
      const next: RouteState =
        !prefsRef.current.catchupEnabled && requestedNext.view === 'catchup'
          ? activeSessionRef.current?.mode === 'public'
            ? { view: 'local' }
            : { view: 'home' }
          : requestedNext;
      const prevRoute = routeRef.current;
      if (prevRoute.view !== 'thread' && next.view === 'thread') {
        setPreviousRoute(prevRoute);
      }
      const sameRoute = areRoutesEqual(prevRoute, next);
      const nextPath = routeToPath(next);
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      const currentState = window.history.state as {
        solarium?: boolean;
        solariumOverlay?: string;
      } | null;

      saveOutgoingScroll(true);

      setRoute(next);
      setMobileMenuOpen(false);
      setMobileSearchOpen(false);
      setLightbox(null);
      if (next.view === 'notifications') {
        setUnreadNotifCount(0);
      }

      if (sameRoute) {
        const key = routeToKey(next);
        routeScrollPositionsRef.current.set(key, 0);
        scrollByEntryIdRef.current.set(currentEntryIdRef.current, 0);
        if (currentUrl !== nextPath || currentState?.solariumOverlay) {
          const entryId = `h${++historyEntrySeqRef.current}`;
          currentEntryIdRef.current = entryId;
          window.history.pushState(
            {
              solarium: true,
              entryId,
              scrollY: 0,
              route: next,
              inspectorStack: [],
              lightbox: false,
            },
            '',
            nextPath,
          );
        } else {
          window.history.replaceState(
            {
              solarium: true,
              entryId: currentEntryIdRef.current,
              scrollY: 0,
              route: next,
              inspectorStack: inspectorStackRef.current,
              lightbox: false,
            },
            '',
            currentUrl,
          );
        }
        scheduleScroll(0);
        return;
      }

      const nextKey = routeToKey(next);
      const targetY = routeScrollPositionsRef.current.has(nextKey)
        ? (routeScrollPositionsRef.current.get(nextKey) ?? 0)
        : 0;

      if (currentUrl !== nextPath || currentState?.solariumOverlay) {
        const entryId = `h${++historyEntrySeqRef.current}`;
        currentEntryIdRef.current = entryId;
        scrollByEntryIdRef.current.set(entryId, targetY);
        window.history.pushState(
          {
            solarium: true,
            entryId,
            scrollY: targetY,
            route: next,
            inspectorStack: [],
            lightbox: false,
          },
          '',
          nextPath,
        );
      }
      scheduleScroll(targetY);
    },
    [saveOutgoingScroll, scheduleScroll],
  );

  const openInspector = useCallback((target: InspectorTarget) => {
    setMobileMenuOpen(false);
    setMobileSearchOpen(false);
    const prev = inspectorStackRef.current;
    const top = prev[prev.length - 1];
    const sameTarget =
      top &&
      top.kind === target.kind &&
      ((top.kind === 'thread' && target.kind === 'thread' && top.statusId === target.statusId) ||
        (top.kind === 'profile' && target.kind === 'profile' && top.accountId === target.accountId) ||
        (top.kind === 'socialGraph' &&
          target.kind === 'socialGraph' &&
          top.accountId === target.accountId) ||
        (top.kind === 'history' && target.kind === 'history' && top.statusId === target.statusId) ||
        (top.kind === 'reactions' && target.kind === 'reactions' && top.statusId === target.statusId) ||
        (top.kind === 'collection' && target.kind === 'collection' && top.collectionId === target.collectionId));
    if (sameTarget) {
      if (target.kind === 'thread' && target.focusReply) {
        const next = [...prev.slice(0, -1), { ...target, replyFocusNonce: ++replyFocusSeqRef.current }];
        inspectorStackRef.current = next;
        setInspectorStack(next);
        return;
      }
      if (top.kind === 'thread' && target.kind === 'thread') {
        const next = [
          ...prev.slice(0, -1),
          { ...target, focusReply: false, focusNonce: ++replyFocusSeqRef.current },
        ];
        inspectorStackRef.current = next;
        setInspectorStack(next);
        return;
      }
      if (top.kind === 'reactions' && target.kind === 'reactions') {
        const prevTab = top.tab ?? 'reblogs';
        const nextTab = target.tab ?? 'reblogs';
        if (prevTab !== nextTab) {
          const next = [...prev.slice(0, -1), { ...top, tab: nextTab }];
          inspectorStackRef.current = next;
          setInspectorStack(next);
        }
      }
      if (top.kind === 'socialGraph' && target.kind === 'socialGraph') {
        const prevTab = top.tab ?? 'followers';
        const nextTab = target.tab ?? 'followers';
        if (prevTab !== nextTab) {
          const next = [...prev.slice(0, -1), { ...top, tab: nextTab }];
          inspectorStackRef.current = next;
          setInspectorStack(next);
        }
      }
      return;
    }
    const nextTarget: InspectorTarget =
      target.kind === 'thread' && target.focusReply
        ? { ...target, replyFocusNonce: target.replyFocusNonce ?? ++replyFocusSeqRef.current }
        : target;
    const next = [...prev, nextTarget];
    inspectorStackRef.current = next;
    setInspectorStack(next);
    window.history.pushState(
      {
        solarium: true,
        solariumOverlay: 'inspector',
        entryId: currentEntryIdRef.current,
        scrollY: Math.max(0, Math.round(window.scrollY || 0)),
        route: routeRef.current,
        inspectorStack: next,
        lightbox: false,
      },
      '',
      window.location.pathname,
    );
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
    timelineCacheRef.current.clear();
    prefetchedConversationsRef.current = null;
    setTimelineVersion((v) => v + 1);
  }, []);

  const checkConnectivity = useCallback(() => {
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    isOnlineRef.current = online;
    setIsOnline(online);
    if (online) {
      announce('Back online', true);
      bumpTimeline();
    } else {
      announce('Still offline. Check your network connection.', true);
    }
    return online;
  }, [announce, bumpTimeline]);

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

  const notifyStatusMutation = useCallback((event: StatusMutationEvent) => {
    if (event.type === 'accountHidden' || event.type === 'deleted') {
      timelineCacheRef.current.clear();
    } else if (event.type === 'updated') {
      timelineCacheRef.current.patchStatus(event.status);
    }
    for (const listener of statusMutationListenersRef.current) {
      listener(event);
    }
  }, []);

  const subscribeStatusMutation = useCallback((listener: (ev: StatusMutationEvent) => void) => {
    statusMutationListenersRef.current.add(listener);
    return () => {
      statusMutationListenersRef.current.delete(listener);
    };
  }, []);

  const openLightbox = useCallback((media: MediaAttachment[], index: number) => {
    setLightbox({ media, index });
    window.history.pushState(
      {
        solarium: true,
        solariumOverlay: 'lightbox',
        entryId: currentEntryIdRef.current,
        scrollY: Math.max(0, Math.round(window.scrollY || 0)),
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

  const openReportModal = useCallback((target: ReportTarget) => {
    setReportTarget(target);
  }, []);

  const closeReportModal = useCallback(() => {
    setReportTarget(null);
  }, []);

  const openFilterPostModal = useCallback((target: FilterPostTarget) => {
    setFilterPostTarget(target);
  }, []);

  const closeFilterPostModal = useCallback(() => {
    setFilterPostTarget(null);
  }, []);

  const openGuestInteraction = useCallback((prompt: GuestInteractionPrompt) => {
    setGuestInteraction(prompt);
  }, []);

  const closeGuestInteraction = useCallback(() => {
    setGuestInteraction(null);
  }, []);

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    if (confirmResolverRef.current) {
      const prevResolve = confirmResolverRef.current;
      confirmResolverRef.current = null;
      prevResolve(false);
    }
    return new Promise<boolean>((resolve) => {
      confirmResolverRef.current = resolve;
      confirmSeqRef.current += 1;
      setConfirmDialog({
        id: confirmSeqRef.current,
        title: options.title,
        description: options.description,
        confirmLabel: options.confirmLabel,
        cancelLabel: options.cancelLabel ?? 'Cancel',
        tone: options.tone ?? 'default',
      });
    });
  }, []);

  const resolveConfirm = useCallback((confirmed: boolean) => {
    const resolve = confirmResolverRef.current;
    confirmResolverRef.current = null;
    setConfirmDialog(null);
    resolve?.(confirmed);
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const followingAccountIds = useMemo<ReadonlySet<string>>(() => {
    const ids = new Set<string>();
    for (const entry of mentionDirectory) {
      if (entry.following) {
        ids.add(entry.account.id);
      }
    }
    return ids;
  }, [mentionDirectory]);

  const homeLastReadId = useMemo(() => {
    if (!sessionKey || !client?.isAuthenticated) return null;
    if (homeMarkerState.sessionId === sessionKey) {
      return homeMarkerState.lastReadId;
    }
    try {
      return localStorage.getItem(homeReadStorageKey(sessionKey));
    } catch {
      return null;
    }
  }, [sessionKey, client, homeMarkerState]);

  const sessionValue = useMemo<AppSessionContextValue>(
    () => ({
      sessions,
      activeSession,
      client,
      instanceInfo,
      capabilities,
      capabilitiesReady,
      currentAccount,
      serverPreferences,
      homeLastReadId,

      authError,
      isOnline,
    }),
    [
      sessions,
      activeSession,
      client,
      instanceInfo,
      capabilities,
      capabilitiesReady,
      currentAccount,
      serverPreferences,
      homeLastReadId,
      authError,
      isOnline,
    ],
  );

  const directoryValue = useMemo<AppDirectoryContextValue>(
    () => ({
      lists,
      collections,
      customEmojis,
      mentionDirectory,
      tagDirectory,
      followingAccountIds,
    }),
    [lists, collections, customEmojis, mentionDirectory, tagDirectory, followingAccountIds],
  );

  const prefsValue = useMemo<AppPrefsContextValue>(
    () => ({
      prefs,
      hasServerPrefOverride,
    }),
    [prefs, hasServerPrefOverride],
  );

  const navigationValue = useMemo<AppNavigationContextValue>(
    () => ({
      route,
      previousRoute,
      timelineVersion,
    }),
    [route, previousRoute, timelineVersion],
  );

  const actionsValue = useMemo<AppActionsContextValue>(
    () => ({
      syncCurrentAccount,
      setUnreadMessagesCount,
      markNotificationsRead,
      saveHomeMarker,
      updatePrefs,
      setServerPrefOverrideEnabled,
      exportPrefsJson,
      importPrefsJson,
      resetPrefs,
      getPrefs,
      navigate,
      openInspector,
      backInspector,
      closeInspector,
      openComposer,
      closeComposer,
      bumpTimeline,
      timelineCache: timelineCacheRef.current,
      notifyReplyCreated,
      subscribeReplyCreated,
      notifyStatusMutation,
      subscribeStatusMutation,
      refreshSidebarData,
      refreshLists,
      refreshCollections,
      ensureCustomEmojis,
      ensureMentionDirectory,
      consumePrefetchedConversations,
      ensureTagDirectory,
      ensureFullTextSearchCapability,
      subscribeUserStream,
      openLightbox,
      closeLightbox,
      setShortcutsOpen,
      setAuthModalOpen,
      setMobileMenuOpen,
      setMobileSearchOpen,
      openReportModal,
      closeReportModal,
      openFilterPostModal,
      closeFilterPostModal,
      openGuestInteraction,
      closeGuestInteraction,
      setEditProfileOpen,
      setScheduledModalOpen,
      setDraftsModalOpen,
      refreshDraftCount,
      confirm,
      resolveConfirm,
      startDemoSession,
      startPublicSession,
      startOAuthFlow,
      switchSession,
      removeSession,
      announce,
      clearAuthError,
      checkConnectivity,
    }),
    [
      syncCurrentAccount,
      setUnreadMessagesCount,
      markNotificationsRead,
      saveHomeMarker,
      updatePrefs,
      setServerPrefOverrideEnabled,
      exportPrefsJson,
      importPrefsJson,
      resetPrefs,
      getPrefs,
      navigate,
      openInspector,
      backInspector,
      closeInspector,
      openComposer,
      closeComposer,
      bumpTimeline,
      notifyReplyCreated,
      subscribeReplyCreated,
      notifyStatusMutation,
      subscribeStatusMutation,
      refreshSidebarData,
      refreshLists,
      refreshCollections,
      ensureCustomEmojis,
      ensureMentionDirectory,
      consumePrefetchedConversations,
      ensureTagDirectory,
      ensureFullTextSearchCapability,
      subscribeUserStream,
      openLightbox,
      closeLightbox,
      setShortcutsOpen,
      setAuthModalOpen,
      setMobileMenuOpen,
      setMobileSearchOpen,
      openReportModal,
      closeReportModal,
      openFilterPostModal,
      closeFilterPostModal,
      openGuestInteraction,
      closeGuestInteraction,
      setEditProfileOpen,
      setScheduledModalOpen,
      setDraftsModalOpen,
      refreshDraftCount,
      confirm,
      resolveConfirm,
      startDemoSession,
      startPublicSession,
      startOAuthFlow,
      switchSession,
      removeSession,
      announce,
      clearAuthError,
      checkConnectivity,
    ],
  );

  const feedbackValue = useMemo<AppFeedbackContextValue>(
    () => ({
      toast,
      liveMessage,
    }),
    [toast, liveMessage],
  );

  const unreadValue = useMemo<AppUnreadContextValue>(
    () => ({
      unreadNotifCount,
      unreadMessagesCount,
    }),
    [unreadNotifCount, unreadMessagesCount],
  );

  const inspectorValue = useMemo<AppInspectorContextValue>(
    () => ({
      inspector: inspectorStack[inspectorStack.length - 1] ?? null,
      inspectorHistory: inspectorStack,
    }),
    [inspectorStack],
  );

  const drawersValue = useMemo<AppDrawersContextValue>(
    () => ({
      mobileMenuOpen,
      mobileSearchOpen,
    }),
    [mobileMenuOpen, mobileSearchOpen],
  );

  const draftCountValue = useMemo<AppDraftCountContextValue>(
    () => ({
      draftCount,
    }),
    [draftCount],
  );

  const modalsValue = useMemo<AppModalsContextValue>(
    () => ({
      composer,
      lightbox,
      shortcutsOpen,
      authModalOpen,
      reportTarget,
      filterPostTarget,
      guestInteraction,
      editProfileOpen,
      scheduledModalOpen,
      draftsModalOpen,
      confirmDialog,
    }),
    [
      composer,
      lightbox,
      shortcutsOpen,
      authModalOpen,
      reportTarget,
      filterPostTarget,
      guestInteraction,
      editProfileOpen,
      scheduledModalOpen,
      draftsModalOpen,
      confirmDialog,
    ],
  );

  return (
    <AppActionsContext.Provider value={actionsValue}>
      <AppSessionContext.Provider value={sessionValue}>
        <AppDirectoryContext.Provider value={directoryValue}>
          <AppPrefsContext.Provider value={prefsValue}>
            <AppNavigationContext.Provider value={navigationValue}>
              <AppInspectorContext.Provider value={inspectorValue}>
                <AppDrawersContext.Provider value={drawersValue}>
                  <AppDraftCountContext.Provider value={draftCountValue}>
                    <AppModalsContext.Provider value={modalsValue}>
                      <AppUnreadContext.Provider value={unreadValue}>
                        <AppFeedbackContext.Provider value={feedbackValue}>{children}</AppFeedbackContext.Provider>
                      </AppUnreadContext.Provider>
                    </AppModalsContext.Provider>
                  </AppDraftCountContext.Provider>
                </AppDrawersContext.Provider>
              </AppInspectorContext.Provider>
            </AppNavigationContext.Provider>
          </AppPrefsContext.Provider>
        </AppDirectoryContext.Provider>
      </AppSessionContext.Provider>
    </AppActionsContext.Provider>
  );
};

export function useAppSession(): AppSessionContextValue {
  const ctx = useContext(AppSessionContext);
  if (!ctx) throw new Error('useAppSession must be used inside AppProvider');
  return ctx;
}

export function useAppDirectory(): AppDirectoryContextValue {
  const ctx = useContext(AppDirectoryContext);
  if (!ctx) throw new Error('useAppDirectory must be used inside AppProvider');
  return ctx;
}

export function useAppPrefs(): AppPrefsContextValue {
  const ctx = useContext(AppPrefsContext);
  if (!ctx) throw new Error('useAppPrefs must be used inside AppProvider');
  return ctx;
}

export function useAppNavigation(): AppNavigationContextValue {
  const ctx = useContext(AppNavigationContext);
  if (!ctx) throw new Error('useAppNavigation must be used inside AppProvider');
  return ctx;
}

/**
 * @deprecated Subscribe to the narrowest domain hook instead
 * (`useAppSession`, `useAppDirectory`, `useAppPrefs`, or `useAppNavigation`)
 * so unrelated domain updates do not trigger component re-renders.
 */
export function useAppCore(): AppCoreContextValue {
  const session = useContext(AppSessionContext);
  const directory = useContext(AppDirectoryContext);
  const prefsCtx = useContext(AppPrefsContext);
  const navigation = useContext(AppNavigationContext);
  if (!session || !directory || !prefsCtx || !navigation) {
    throw new Error('useAppCore must be used inside AppProvider');
  }
  return useMemo(
    () => ({
      ...session,
      lists: directory.lists,
      collections: directory.collections,
      customEmojis: directory.customEmojis,
      mentionDirectory: directory.mentionDirectory,
      tagDirectory: directory.tagDirectory,
      ...prefsCtx,
      ...navigation,
    }),
    [session, directory, prefsCtx, navigation],
  );
}

export function useAppActions(): AppActionsContextValue {
  const ctx = useContext(AppActionsContext);
  if (!ctx) throw new Error('useAppActions must be used inside AppProvider');
  return ctx;
}

export function useAppFeedback(): AppFeedbackContextValue {
  const ctx = useContext(AppFeedbackContext);
  if (!ctx) throw new Error('useAppFeedback must be used inside AppProvider');
  return ctx;
}

export function useAppUnread(): AppUnreadContextValue {
  const ctx = useContext(AppUnreadContext);
  if (!ctx) throw new Error('useAppUnread must be used inside AppProvider');
  return ctx;
}

export function useAppInspector(): AppInspectorContextValue {
  const ctx = useContext(AppInspectorContext);
  if (!ctx) throw new Error('useAppInspector must be used inside AppProvider');
  return ctx;
}

export function useAppDrawers(): AppDrawersContextValue {
  const ctx = useContext(AppDrawersContext);
  if (!ctx) throw new Error('useAppDrawers must be used inside AppProvider');
  return ctx;
}

export function useAppDraftCount(): AppDraftCountContextValue {
  const ctx = useContext(AppDraftCountContext);
  if (!ctx) throw new Error('useAppDraftCount must be used inside AppProvider');
  return ctx;
}

export function useAppModals(): AppModalsContextValue {
  const ctx = useContext(AppModalsContext);
  if (!ctx) throw new Error('useAppModals must be used inside AppProvider');
  return ctx;
}

/**
 * @deprecated Subscribe to the narrowest overlay hook instead
 * (`useAppInspector`, `useAppDrawers`, `useAppDraftCount`, or `useAppModals`)
 * so unrelated overlay updates do not trigger component re-renders.
 */
export function useAppOverlays(): AppOverlaysContextValue {
  const inspectorCtx = useContext(AppInspectorContext);
  const drawers = useContext(AppDrawersContext);
  const draftCountCtx = useContext(AppDraftCountContext);
  const modals = useContext(AppModalsContext);
  if (!inspectorCtx || !drawers || !draftCountCtx || !modals) {
    throw new Error('useAppOverlays must be used inside AppProvider');
  }
  return useMemo(
    () => ({
      ...inspectorCtx,
      ...drawers,
      ...draftCountCtx,
      ...modals,
    }),
    [inspectorCtx, drawers, draftCountCtx, modals],
  );
}

/**
 * @deprecated For production components, subscribe to the narrowest split hook instead
 * (`useAppSession`, `useAppDirectory`, `useAppPrefs`, `useAppNavigation`,
 * `useAppActions`, `useAppFeedback`, `useAppUnread`, `useAppInspector`,
 * `useAppDrawers`, `useAppDraftCount`, or `useAppModals`)
 * so unrelated updates do not trigger subtree re-renders.
 */
export function useApp(): AppContextValue {
  const session = useContext(AppSessionContext);
  const directory = useContext(AppDirectoryContext);
  const prefsCtx = useContext(AppPrefsContext);
  const navigation = useContext(AppNavigationContext);
  const actions = useContext(AppActionsContext);
  const feedback = useContext(AppFeedbackContext);
  const unread = useContext(AppUnreadContext);
  const inspectorCtx = useContext(AppInspectorContext);
  const drawers = useContext(AppDrawersContext);
  const draftCountCtx = useContext(AppDraftCountContext);
  const modals = useContext(AppModalsContext);
  if (
    !session ||
    !directory ||
    !prefsCtx ||
    !navigation ||
    !actions ||
    !feedback ||
    !unread ||
    !inspectorCtx ||
    !drawers ||
    !draftCountCtx ||
    !modals
  ) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return useMemo(
    () => ({
      ...session,
      lists: directory.lists,
      collections: directory.collections,
      customEmojis: directory.customEmojis,
      mentionDirectory: directory.mentionDirectory,
      tagDirectory: directory.tagDirectory,
      ...prefsCtx,
      ...navigation,
      ...actions,
      ...feedback,
      ...unread,
      ...inspectorCtx,
      ...drawers,
      ...draftCountCtx,
      ...modals,
    }),
    [
      session,
      directory,
      prefsCtx,
      navigation,
      actions,
      feedback,
      unread,
      inspectorCtx,
      drawers,
      draftCountCtx,
      modals,
    ],
  );
}
