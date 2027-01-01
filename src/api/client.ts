import type {
  Account,
  Collection,
  CollectionItem,
  CollectionWithAccounts,
  Conversation,
  CreateFilterParams,
  CreatePushSubscriptionParams,
  CreateStatusParams,
  CredentialAccount,
  CustomEmoji,
  EditStatusParams,
  FamiliarFollowers,
  FeaturedTag,
  FilterKeyword,
  FilterStatus,
  FilterV2,
  GroupedNotificationsResults,
  InstanceRule,
  InstanceV2,
  List,
  MediaAttachment,
  MutedAccount,
  Notification,
  NotificationPolicy,
  NotificationRequest,
  PaginatedResult,
  Poll,
  Relationship,
  Report,
  ReportParams,
  ScheduledStatus,
  SearchResult,
  Status,
  StatusContext,
  StatusEdit,
  StatusSource,
  Suggestion,
  Tag,
  TimelineQueryOptions,
  Translation,
  TrendLink,
  UpdateCredentialsPatch,
  UpdateFilterParams,
  UpdatePushSubscriptionParams,
  UserAccountPreferences,
  Visibility,
  WebPushSubscription,
} from './types';
import { MAX_REMOTE_CONTEXT_ANCESTORS, MAX_REMOTE_CONTEXT_DESCENDANTS } from '../utils/thread';

export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const DEFAULT_REMOTE_CONTEXT_TIMEOUT_MS = 8_000;
export const DEFAULT_TOPICS_CONCURRENCY = 4;

export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export type TopicsTimelineOptions = TimelineQueryOptions &
  RequestOptions & {
    concurrency?: number;
  };

type InternalRequestInit = RequestInit & { timeoutMs?: number };

export function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function createTimeoutError(timeoutMs: number): Error {
  const err = new Error(`Request timed out after ${timeoutMs}ms`);
  err.name = 'TimeoutError';
  return err;
}

export function isAbortError(err: unknown): boolean {
  return (
    (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export type StreamEventType =
  | 'update'
  | 'notification'
  | 'delete'
  | 'status.update'
  | 'filters_changed'
  | 'conversation';

export interface IMastodonClient {
  readonly instance: string;
  readonly isAuthenticated: boolean;
  readonly mode: 'oauth' | 'public' | 'demo';

  getInstance(): Promise<InstanceV2>;
  verifyCredentials(allowNonfunctional?: boolean): Promise<CredentialAccount>;
  updateCredentials(patch: UpdateCredentialsPatch): Promise<CredentialAccount>;
  deleteProfileAvatar(): Promise<CredentialAccount>;
  deleteProfileHeader(): Promise<CredentialAccount>;
  getPreferences(): Promise<UserAccountPreferences>;

  getTimeline(
    kind: 'home' | 'local' | 'federated' | 'bookmarks' | 'favourites' | 'list' | 'tag',
    opts?: TimelineQueryOptions & { listId?: string; tag?: string; anyTags?: string[] } & RequestOptions,
  ): Promise<Status[]>;
  getTimelinePage(
    kind: 'home' | 'local' | 'federated' | 'bookmarks' | 'favourites' | 'list' | 'tag',
    opts?: TimelineQueryOptions & { listId?: string; tag?: string; anyTags?: string[] } & RequestOptions,
  ): Promise<PaginatedResult<Status>>;

  getTag(name: string): Promise<Tag | null>;
  getFollowedTags(): Promise<Tag[]>;
  followTag(name: string, follow: boolean): Promise<Tag>;
  getTopicsTimeline(tags: string[], opts?: TopicsTimelineOptions): Promise<Status[]>;

  getStatus(id: string, opts?: RequestOptions): Promise<Status>;
  getStatusSource(id: string): Promise<StatusSource>;
  getStatusContext(id: string): Promise<StatusContext>;
  getStatusRebloggedBy(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Account>>;
  getStatusFavouritedBy(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Account>>;
  getStatusQuotes(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Status>>;
  fetchRemoteContext(
    host: string,
    remoteStatusId: string,
    opts?: RequestOptions,
  ): Promise<StatusContext>;
  resolveStatus(urlOrUri: string): Promise<Status | null>;
  resolveAccount(acctOrUrl: string): Promise<Account | null>;
  getStatusHistory(id: string): Promise<StatusEdit[]>;
  createStatus(params: CreateStatusParams): Promise<Status>;
  scheduleStatus(params: CreateStatusParams & { scheduled_at: string }): Promise<ScheduledStatus>;
  getScheduledStatuses(
    opts?: { max_id?: string; limit?: number } & RequestOptions,
  ): Promise<PaginatedResult<ScheduledStatus>>;
  updateScheduledStatus(id: string, scheduledAt: string): Promise<ScheduledStatus>;
  deleteScheduledStatus(id: string): Promise<void>;
  editStatus(id: string, params: EditStatusParams): Promise<Status>;
  deleteStatus(id: string, opts?: { deleteMedia?: boolean }): Promise<Status>;
  favouriteStatus(id: string, active: boolean): Promise<Status>;
  reblogStatus(id: string, active: boolean, visibility?: Visibility): Promise<Status>;
  bookmarkStatus(id: string, active: boolean): Promise<Status>;
  muteStatus(id: string, mute: boolean): Promise<Status>;
  translateStatus(id: string, lang?: string): Promise<Translation>;
  votePoll(pollId: string, choices: number[]): Promise<Poll>;
  uploadMedia(
    file: File,
    description?: string,
    opts?: RequestOptions,
  ): Promise<MediaAttachment>;
  updateMedia(
    id: string,
    patch: string | { description?: string; focus?: string },
  ): Promise<MediaAttachment>;
  deleteMedia(id: string): Promise<void>;
  getCustomEmojis(): Promise<CustomEmoji[]>;

  getAccount(id: string): Promise<Account>;
  getFollowing(id: string, limit?: number): Promise<Account[]>;
  getFollowers(id: string, limit?: number): Promise<Account[]>;
  getFollowingPage(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Account>>;
  getFollowersPage(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Account>>;
  searchAccounts(
    q: string,
    opts?: { following?: boolean; limit?: number } & RequestOptions,
  ): Promise<Account[]>;
  getAccountStatuses(
    id: string,
    opts?: {
      exclude_replies?: boolean;
      only_media?: boolean;
      pinned?: boolean;
      tagged?: string;
      max_id?: string;
    } & RequestOptions,
  ): Promise<Status[]>;
  getFamiliarFollowers(ids: string[]): Promise<FamiliarFollowers[]>;
  getFeaturedTags(id: string): Promise<FeaturedTag[]>;
  getEndorsements(id?: string): Promise<Account[]>;
  endorseAccount(id: string, endorse: boolean): Promise<Relationship>;
  getRelationships(ids: string[]): Promise<Relationship[]>;
  followAccount(
    id: string,
    follow: boolean,
    opts?: { reblogs?: boolean; notify?: boolean },
  ): Promise<Relationship>;
  setAccountNote(id: string, comment: string): Promise<Relationship>;
  muteAccount(
    id: string,
    mute: boolean,
    opts?: { notifications?: boolean; duration?: number },
  ): Promise<Relationship>;
  blockAccount(id: string, block: boolean): Promise<Relationship>;

  getFollowRequests(opts?: { max_id?: string; limit?: number }): Promise<PaginatedResult<Account>>;
  authorizeFollowRequest(id: string): Promise<Relationship>;
  rejectFollowRequest(id: string): Promise<Relationship>;
  getBlocks(opts?: { max_id?: string; limit?: number }): Promise<PaginatedResult<Account>>;
  getMutes(opts?: { max_id?: string; limit?: number }): Promise<PaginatedResult<MutedAccount>>;
  getDomainBlocks(opts?: { max_id?: string; limit?: number }): Promise<PaginatedResult<string>>;
  blockDomain(domain: string): Promise<void>;
  unblockDomain(domain: string): Promise<void>;
  getInstanceRules(): Promise<InstanceRule[]>;
  createReport(params: ReportParams): Promise<Report>;

  getFilters(): Promise<FilterV2[]>;
  createFilter(params: CreateFilterParams): Promise<FilterV2>;
  updateFilter(id: string, params: UpdateFilterParams): Promise<FilterV2>;
  deleteFilter(id: string): Promise<void>;
  addFilterKeyword(
    filterId: string,
    params: { keyword: string; whole_word?: boolean },
  ): Promise<FilterKeyword>;
  deleteFilterKeyword(keywordId: string): Promise<void>;
  addFilterStatus(filterId: string, statusId: string): Promise<FilterStatus>;
  deleteFilterStatus(filterStatusId: string): Promise<void>;

  getConversations(opts?: { max_id?: string; limit?: number }): Promise<PaginatedResult<Conversation>>;
  markConversationRead(id: string): Promise<Conversation>;
  deleteConversation(id: string): Promise<void>;

  getGroupedNotifications(opts?: {
    max_id?: string;
    types?: string[];
    exclude_types?: string[];
    limit?: number;
  }): Promise<GroupedNotificationsResults>;
  getNotificationRequests(): Promise<NotificationRequest[]>;
  acceptNotificationRequest(id: string): Promise<void>;
  dismissNotificationRequest(id: string): Promise<void>;
  getNotificationPolicy(): Promise<NotificationPolicy>;
  updateNotificationPolicy(patch: Partial<NotificationPolicy>): Promise<NotificationPolicy>;
  clearNotifications(): Promise<void>;
  getNotificationMarker(): Promise<string | null>;
  setNotificationMarker(lastReadId: string): Promise<void>;
  getHomeMarker(): Promise<string | null>;
  setHomeMarker(lastReadId: string): Promise<void>;

  getPushSubscription(): Promise<WebPushSubscription | null>;
  createPushSubscription(params: CreatePushSubscriptionParams): Promise<WebPushSubscription>;
  updatePushSubscription(params: UpdatePushSubscriptionParams): Promise<WebPushSubscription>;
  deletePushSubscription(): Promise<void>;

  getLists(): Promise<List[]>;
  getAccountLists(accountId: string): Promise<List[]>;
  createList(data: {
    title: string;
    replies_policy?: 'followed' | 'list' | 'none';
    exclusive?: boolean;
  }): Promise<List>;
  updateList(
    id: string,
    data: {
      title: string;
      replies_policy?: 'followed' | 'list' | 'none';
      exclusive?: boolean;
    },
  ): Promise<List>;
  deleteList(id: string): Promise<void>;
  getListAccounts(listId: string): Promise<Account[]>;
  addListAccounts(listId: string, accountIds: string[]): Promise<void>;
  removeListAccounts(listId: string, accountIds: string[]): Promise<void>;
  getCollections(accountId?: string): Promise<Collection[]>;
  getInCollections(accountId: string): Promise<Collection[]>;
  getCollection(id: string): Promise<CollectionWithAccounts>;
  createCollection(data: {
    name: string;
    description?: string;
    language?: string;
    tag_name?: string;
    account_ids?: string[];
    sensitive?: boolean;
    discoverable?: boolean;
  }): Promise<Collection>;
  updateCollection(
    id: string,
    data: {
      name?: string;
      description?: string;
      language?: string;
      tag_name?: string;
      sensitive?: boolean;
      discoverable?: boolean;
    },
  ): Promise<Collection>;
  deleteCollection(id: string): Promise<void>;
  addCollectionItem(collectionId: string, accountId: string): Promise<CollectionItem>;
  removeCollectionItem(collectionId: string, itemId: string): Promise<void>;
  revokeCollectionItem(collectionId: string, itemId: string): Promise<void>;

  search(
    q: string,
    opts?: {
      type?: 'accounts' | 'hashtags' | 'statuses';
      limit?: number;
      offset?: number;
      account_id?: string;
      following?: boolean;
    } & RequestOptions,
  ): Promise<SearchResult>;
  getTrendingTags(opts?: RequestOptions): Promise<Tag[]>;
  getTrendingLinks(opts?: RequestOptions): Promise<TrendLink[]>;
  getTrendingStatuses(): Promise<Status[]>;
  getSuggestions(opts?: { limit?: number } & RequestOptions): Promise<Suggestion[]>;
  dismissSuggestion(accountId: string): Promise<void>;

  connectStream?(
    stream: 'user' | 'public' | 'public:local',
    onEvent: (event: { type: StreamEventType; payload: unknown }) => void,
  ): () => void;
}

const FORBIDDEN_HOST_CHARS_RE = /[\u0000-\u001F\u007F\s@\\?#]/;
const EXPLICIT_HTTP_SCHEME_RE = /^https?:\/\/[^/]/i;
const RFC1123_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DEFAULT_INVALID_HOST_MESSAGE =
  'Please enter a valid Mastodon server domain (e.g. mastodon.social).';

function isValidRfc1123Hostname(hostname: string): boolean {
  if (!hostname || hostname.length > 253 || !hostname.includes('.')) {
    return false;
  }
  const labels = hostname.split('.');
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!RFC1123_LABEL_RE.test(label)) {
      return false;
    }
  }
  // Reject all-numeric TLDs (e.g., IPv4 literals like 127.0.0.1)
  if (/^\d+$/.test(labels[labels.length - 1])) {
    return false;
  }
  return true;
}

export function normalizeInstanceHost(input: string): string {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim();
  if (!trimmed || FORBIDDEN_HOST_CHARS_RE.test(trimmed)) {
    return '';
  }

  let candidate: string;
  if (EXPLICIT_HTTP_SCHEME_RE.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return '';
    }
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      parsed.port !== '' ||
      parsed.search !== '' ||
      parsed.hash !== ''
    ) {
      return '';
    }
    candidate = parsed.hostname;
  } else {
    if (trimmed.startsWith('/') || trimmed.includes(':')) {
      return '';
    }
    candidate = trimmed;
  }

  if (!candidate || FORBIDDEN_HOST_CHARS_RE.test(candidate)) {
    return '';
  }

  let url: URL;
  try {
    url = new URL(`https://${candidate}`);
  } catch {
    return '';
  }

  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== '' ||
    url.port !== ''
  ) {
    return '';
  }

  const host = url.hostname.toLowerCase();
  if (FORBIDDEN_HOST_CHARS_RE.test(host) || !isValidRfc1123Hostname(host)) {
    return '';
  }

  return host;
}

export function assertValidInstanceHost(
  input: string,
  message = DEFAULT_INVALID_HOST_MESSAGE,
): string {
  const host = normalizeInstanceHost(input);
  if (!host) {
    throw new Error(message);
  }
  return host;
}

function buildInstanceUrl(host: string, path: string): URL {
  const validHost = assertValidInstanceHost(host);
  const origin = `https://${validHost}`;
  const url = new URL(path, origin);
  if (url.origin !== origin) {
    throw new Error(DEFAULT_INVALID_HOST_MESSAGE);
  }
  return url;
}

export function validateStreamingBaseUrl(
  rawUrl: string | null | undefined,
  instance: string,
): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const normalizedInstance = normalizeInstanceHost(instance);
  if (!normalizedInstance) return null;

  let instanceHost: string;
  try {
    instanceHost = new URL(`wss://${normalizedInstance}`).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (!instanceHost) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'wss:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.search || parsed.hash) return null;

  const host = parsed.hostname.toLowerCase();
  if (host !== instanceHost && !host.endsWith(`.${instanceHost}`)) {
    return null;
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.protocol}//${parsed.host}${normalizedPath}`;
}

const OAUTH_SCOPES = 'read write follow push';
const OAUTH_STORAGE_KEY = 'solarium:oauth:pending';
const LEGACY_OAUTH_STORAGE_KEY = 'solis:oauth:pending';

interface PendingOAuth {
  instance: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  state: string;
  codeVerifier: string;
}

async function sha256Base64Url(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const arr = Array.from(new Uint8Array(digest));
  return btoa(String.fromCharCode(...arr))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function randomToken(len = 32): string {
  const buf = new Uint8Array(len);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Registers Solarium dynamically with any Mastodon instance and initiates OAuth 2.0 + PKCE.
 * Supports Mastodon 5.0's `prompt=create` sign-up flow via OAuth.
 */
export async function beginMastodonOAuth(
  rawInstance: string,
  options?: { prompt?: 'login' | 'create' },
): Promise<string> {
  const instance = assertValidInstanceHost(rawInstance);

  const redirectUri = `${window.location.origin}/`;
  const appUrl = buildInstanceUrl(instance, '/api/v1/apps');
  const appRes = await fetch(appUrl.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Solarium',
      redirect_uris: redirectUri,
      scopes: OAUTH_SCOPES,
      website: window.location.origin,
    }),
  });

  if (!appRes.ok) {
    throw new Error(`Could not register OAuth app on ${instance} (HTTP ${appRes.status}).`);
  }

  const app = (await appRes.json()) as { client_id: string; client_secret: string };
  const state = randomToken(16);
  const codeVerifier = randomToken(32);
  const codeChallenge = await sha256Base64Url(codeVerifier);

  const pending: PendingOAuth = {
    instance,
    clientId: app.client_id,
    clientSecret: app.client_secret,
    redirectUri,
    state,
    codeVerifier,
  };
  sessionStorage.setItem(OAUTH_STORAGE_KEY, JSON.stringify(pending));

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: app.client_id,
    redirect_uri: redirectUri,
    scope: OAUTH_SCOPES,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });
  if (options?.prompt) {
    params.set('prompt', options.prompt);
  }

  const authorizeUrl = buildInstanceUrl(instance, '/oauth/authorize');
  authorizeUrl.search = params.toString();
  return authorizeUrl.toString();
}

export function clearPendingMastodonOAuth(): void {
  try {
    sessionStorage.removeItem(OAUTH_STORAGE_KEY);
    sessionStorage.removeItem(LEGACY_OAUTH_STORAGE_KEY);
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

export interface PendingMastodonOAuthInfo {
  instance: string;
  state: string;
}

/**
 * Reads the pending OAuth session without consuming it so callers can verify
 * the callback `state` before trusting any error description or clearing it.
 */
export function readPendingMastodonOAuth(): PendingMastodonOAuthInfo | null {
  let raw: string | null = null;
  try {
    raw =
      sessionStorage.getItem(OAUTH_STORAGE_KEY) ?? sessionStorage.getItem(LEGACY_OAUTH_STORAGE_KEY);
  } catch {
    raw = null;
  }
  if (!raw) return null;
  try {
    const pending = JSON.parse(raw) as Partial<PendingOAuth>;
    if (!pending.instance || typeof pending.state !== 'string' || !pending.state) return null;
    return {
      instance: normalizeInstanceHost(pending.instance),
      state: pending.state,
    };
  } catch {
    return null;
  }
}

export function consumePendingMastodonOAuthInstance(): string | null {
  let raw: string | null = null;
  try {
    raw =
      sessionStorage.getItem(OAUTH_STORAGE_KEY) ?? sessionStorage.getItem(LEGACY_OAUTH_STORAGE_KEY);
  } catch {
    raw = null;
  }
  clearPendingMastodonOAuth();
  if (!raw) return null;
  try {
    const pending = JSON.parse(raw) as Partial<PendingOAuth>;
    return pending.instance ? normalizeInstanceHost(pending.instance) : null;
  } catch {
    return null;
  }
}

export async function completeMastodonOAuth(
  code: string,
  returnedState: string | null,
): Promise<{ instance: string; accessToken: string; clientId: string; clientSecret: string }> {
  const raw =
    sessionStorage.getItem(OAUTH_STORAGE_KEY) ?? sessionStorage.getItem(LEGACY_OAUTH_STORAGE_KEY);
  if (!raw) throw new Error('OAuth session expired. Please try signing in again.');
  const pending = JSON.parse(raw) as PendingOAuth;
  if (!returnedState || returnedState !== pending.state) {
    clearPendingMastodonOAuth();
    throw new Error('OAuth state missing or mismatched. Please retry signing in.');
  }
  clearPendingMastodonOAuth();

  const instance = assertValidInstanceHost(
    pending.instance,
    'OAuth session contains an invalid server domain. Please retry signing in.',
  );
  const tokenUrl = buildInstanceUrl(instance, '/oauth/token');
  const tokenRes = await fetch(tokenUrl.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      code,
      client_id: pending.clientId,
      client_secret: pending.clientSecret,
      redirect_uri: pending.redirectUri,
      scope: OAUTH_SCOPES,
      code_verifier: pending.codeVerifier,
    }),
  });

  if (!tokenRes.ok) {
    throw new Error(`Token exchange failed on ${instance} (HTTP ${tokenRes.status}).`);
  }

  const data = (await tokenRes.json()) as { access_token: string };
  return {
    instance,
    accessToken: data.access_token,
    clientId: pending.clientId,
    clientSecret: pending.clientSecret,
  };
}

export async function revokeMastodonOAuthToken(
  instance: string,
  clientId: string,
  clientSecret: string,
  token: string,
): Promise<void> {
  const host = normalizeInstanceHost(instance);
  if (!host || !clientId || !clientSecret || !token) return;
  try {
    const revokeUrl = buildInstanceUrl(host, '/oauth/revoke');
    await fetch(revokeUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        token,
      }),
    });
  } catch {
    // best-effort token revocation on sign-out
  }
}

export function parseNextMaxId(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  const parts = linkHeader.split(',');
  for (const part of parts) {
    if (!/;\s*rel=["']?next["']?/i.test(part)) continue;
    const urlMatch = part.match(/<([^>]+)>/);
    if (!urlMatch) continue;
    try {
      const url = new URL(urlMatch[1]);
      const maxId = url.searchParams.get('max_id');
      if (maxId) return maxId;
    } catch {
      const m = urlMatch[1].match(/[?&]max_id=([^&]+)/);
      if (m) return decodeURIComponent(m[1]);
    }
  }
  return null;
}

function buildQuery(params: Record<string, string | number | boolean | string[] | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val === undefined) continue;
    if (Array.isArray(val)) {
      for (const item of val) qs.append(`${key}[]`, item);
    } else {
      qs.set(key, String(val));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

function convertV1NotificationsToGrouped(notifs: Notification[]): GroupedNotificationsResults {
  const accountsMap = new Map<string, Account>();
  const statusesMap = new Map<string, Status>();
  const groups: GroupedNotificationsResults['notification_groups'] = [];

  for (const n of notifs) {
    accountsMap.set(n.account.id, n.account);
    if (n.status) statusesMap.set(n.status.id, n.status);
    groups.push({
      group_key: n.group_key ?? `v1-${n.id}`,
      notifications_count: 1,
      type: n.type,
      most_recent_notification_id: n.id,
      latest_page_notification_at: n.created_at,
      sample_account_ids: [n.account.id],
      status_id: n.status?.id ?? null,
      collection_id: n.collection?.id ?? null,
    });
  }

  return {
    accounts: Array.from(accountsMap.values()),
    statuses: Array.from(statusesMap.values()),
    notification_groups: groups,
  };
}

const STREAM_RECONNECT_BASE_MS = 1000;
const STREAM_RECONNECT_MAX_MS = 30_000;
const STREAM_USER_HIDDEN_GRACE_MS = 15_000;
const STREAM_TERMINAL_AUTH_CLOSE_CODES = new Set([1008, 4001, 4003, 4401, 4403]);

const UNSUPPORTED_ENDPOINT_STATUSES = new Set([404, 405, 410, 501]);
const REJECTED_QUERY_PARAM_STATUSES = new Set([400, 422]);

function getErrorHttpStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const status = (err as { status?: unknown }).status;
  return typeof status === 'number' ? status : undefined;
}

function isUnsupportedEndpointError(err: unknown): boolean {
  const status = getErrorHttpStatus(err);
  return status !== undefined && UNSUPPORTED_ENDPOINT_STATUSES.has(status);
}

function isRejectedQueryParamError(err: unknown): boolean {
  const status = getErrorHttpStatus(err);
  return status !== undefined && REJECTED_QUERY_PARAM_STATUSES.has(status);
}

export class RestMastodonClient implements IMastodonClient {
  readonly instance: string;
  readonly mode: 'oauth' | 'public';
  private readonly token: string | null;
  private streamingBaseUrl: string | null = null;
  private streamingHostResolved = false;
  private instanceInFlight: Promise<InstanceV2> | null = null;
  private selfAccountId: string | null = null;
  private supportsV2Instance = true;
  private supportsV2GroupedNotifications = true;
  private supportsFollowedTagsLimit = true;

  constructor(
    instance: string,
    accessToken: string | null,
    options?: { streamingBaseUrl?: string | null },
  ) {
    this.instance = assertValidInstanceHost(instance);
    this.token = accessToken;
    this.mode = accessToken ? 'oauth' : 'public';
    const seededStreamingUrl = validateStreamingBaseUrl(
      options?.streamingBaseUrl,
      this.instance,
    );
    this.streamingBaseUrl = seededStreamingUrl;
    this.streamingHostResolved = Boolean(seededStreamingUrl);
  }

  get isAuthenticated(): boolean {
    return Boolean(this.token);
  }

  private async runWithSignalAndTimeout<T>(
    callerSignal: AbortSignal | undefined,
    timeoutMs: number,
    task: (signal?: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (callerSignal?.aborted) {
      throw createAbortError();
    }

    const useTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0;
    if (!useTimeout || typeof AbortController === 'undefined') {
      return task(callerSignal);
    }

    const controller = new AbortController();
    let timedOut = false;

    const onCallerAbort = () => {
      controller.abort();
    };
    callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

    const timer = globalThis.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      return await task(controller.signal);
    } catch (err) {
      if (timedOut && !callerSignal?.aborted) {
        throw createTimeoutError(timeoutMs);
      }
      if (callerSignal?.aborted) {
        throw isAbortError(err) ? err : createAbortError();
      }
      throw err;
    } finally {
      globalThis.clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    }
  }

  private async requestWithMeta<T>(
    path: string,
    init?: InternalRequestInit,
  ): Promise<{ data: T; status: number; link: string | null }> {
    const { timeoutMs, signal: rawSignal, ...fetchInit } = init ?? {};
    const callerSignal = rawSignal ?? undefined;
    const effectiveTimeoutMs = timeoutMs === undefined ? DEFAULT_REQUEST_TIMEOUT_MS : timeoutMs;

    const headers = new Headers(fetchInit.headers);
    if (this.token) {
      headers.set('Authorization', `Bearer ${this.token}`);
    }
    if (!(fetchInit.body instanceof FormData) && fetchInit.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const requestUrl = buildInstanceUrl(this.instance, path);
    return this.runWithSignalAndTimeout(callerSignal, effectiveTimeoutMs, async (signal) => {
      const res = await fetch(requestUrl.toString(), {
        ...fetchInit,
        headers,
        ...(signal ? { signal } : {}),
      });

      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        if (res.status === 429) {
          const reset = res.headers.get('X-RateLimit-Reset') || res.headers.get('Retry-After');
          detail = reset
            ? `Rate limited by ${this.instance} (HTTP 429). Please wait before retrying.`
            : `Rate limited by ${this.instance} (HTTP 429).`;
        } else {
          try {
            const err = (await res.json()) as { error?: string; error_description?: string };
            if (err.error) detail = err.error;
          } catch {
            // ignore parse failure
          }
        }
        const error = new Error(detail) as Error & { status?: number };
        error.status = res.status;
        throw error;
      }

      const link = res.headers.get('Link');
      if (res.status === 204) return { data: undefined as T, status: res.status, link };
      const text = await res.text();
      if (!text) return { data: undefined as T, status: res.status, link };
      return { data: JSON.parse(text) as T, status: res.status, link };
    });
  }

  private async request<T>(path: string, init?: InternalRequestInit): Promise<T> {
    const { data } = await this.requestWithMeta<T>(path, init);
    return data;
  }

  getInstance(): Promise<InstanceV2> {
    if (this.instanceInFlight) {
      return this.instanceInFlight;
    }
    const fetchV1Instance = async (): Promise<InstanceV2> => {
      try {
        const v1 = await this.request<{
          uri: string;
          title: string;
          version: string;
          short_description?: string;
          description?: string;
          urls?: { streaming_api?: string };
        }>('/api/v1/instance');
        this.streamingBaseUrl = validateStreamingBaseUrl(
          v1.urls?.streaming_api,
          this.instance,
        );
        this.streamingHostResolved = true;
        return {
          domain: v1.uri || this.instance,
          title: v1.title || this.instance,
          version: v1.version || '4.0.0',
          description: v1.short_description || v1.description || '',
        };
      } catch (err) {
        this.streamingHostResolved = true;
        throw err;
      }
    };
    let req!: Promise<InstanceV2>;
    req = (async () => {
      try {
        if (!this.supportsV2Instance) {
          return await fetchV1Instance();
        }
        try {
          const v2 = await this.request<InstanceV2>('/api/v2/instance');
          this.streamingBaseUrl = validateStreamingBaseUrl(
            v2.configuration?.urls?.streaming,
            this.instance,
          );
          this.streamingHostResolved = true;
          return v2;
        } catch (err) {
          if (!isUnsupportedEndpointError(err)) {
            this.streamingHostResolved = true;
            throw err;
          }
          this.supportsV2Instance = false;
          return await fetchV1Instance();
        }
      } finally {
        if (this.instanceInFlight === req) {
          this.instanceInFlight = null;
        }
      }
    })();
    this.instanceInFlight = req;
    return req;
  }

  async verifyCredentials(allowNonfunctional = true): Promise<CredentialAccount> {
    const qs = allowNonfunctional ? '?allow_nonfunctional=true' : '';
    const acc = await this.request<CredentialAccount>(`/api/v1/accounts/verify_credentials${qs}`);
    if (acc?.id) this.selfAccountId = acc.id;
    return acc;
  }

  async updateCredentials(patch: UpdateCredentialsPatch): Promise<CredentialAccount> {
    const hasFiles = patch.avatar instanceof File || patch.header instanceof File;
    if (hasFiles) {
      const form = new FormData();
      if (patch.display_name !== undefined) form.append('display_name', patch.display_name);
      if (patch.note !== undefined) form.append('note', patch.note);
      if (patch.avatar instanceof File) form.append('avatar', patch.avatar);
      if (patch.avatar_description !== undefined) form.append('avatar_description', patch.avatar_description);
      if (patch.header instanceof File) form.append('header', patch.header);
      if (patch.header_description !== undefined) form.append('header_description', patch.header_description);
      if (patch.locked !== undefined) form.append('locked', String(patch.locked));
      if (patch.bot !== undefined) form.append('bot', String(patch.bot));
      if (patch.discoverable !== undefined) form.append('discoverable', String(patch.discoverable));
      if (patch.indexable !== undefined) form.append('indexable', String(patch.indexable));
      if (patch.hide_collections !== undefined) form.append('hide_collections', String(patch.hide_collections));
      if (patch.attribution_domains) {
        if (patch.attribution_domains.length === 0) {
          form.append('attribution_domains[]', '');
        } else {
          for (const d of patch.attribution_domains) form.append('attribution_domains[]', d);
        }
      }
      if (patch.fields_attributes) {
        patch.fields_attributes.forEach((f, idx) => {
          form.append(`fields_attributes[${idx}][name]`, f.name);
          form.append(`fields_attributes[${idx}][value]`, f.value);
        });
      }
      if (patch.source) {
        if (patch.source.privacy !== undefined) form.append('source[privacy]', patch.source.privacy);
        if (patch.source.sensitive !== undefined) form.append('source[sensitive]', String(patch.source.sensitive));
        if (patch.source.language !== undefined) form.append('source[language]', patch.source.language);
        if (patch.source.quote_policy !== undefined) form.append('source[quote_policy]', patch.source.quote_policy);
      }
      const updated = await this.request<CredentialAccount>('/api/v1/accounts/update_credentials', {
        method: 'PATCH',
        body: form,
      });
      if (updated?.id) this.selfAccountId = updated.id;
      return updated;
    }

    const updated = await this.request<CredentialAccount>('/api/v1/accounts/update_credentials', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (updated?.id) this.selfAccountId = updated.id;
    return updated;
  }

  deleteProfileAvatar(): Promise<CredentialAccount> {
    return this.request<CredentialAccount>('/api/v1/profile/avatar', { method: 'DELETE' });
  }

  deleteProfileHeader(): Promise<CredentialAccount> {
    return this.request<CredentialAccount>('/api/v1/profile/header', { method: 'DELETE' });
  }

  getPreferences(): Promise<UserAccountPreferences> {
    return this.request<UserAccountPreferences>('/api/v1/preferences');
  }

  private buildTimelinePath(
    kind: 'home' | 'local' | 'federated' | 'bookmarks' | 'favourites' | 'list' | 'tag',
    opts: TimelineQueryOptions & { listId?: string; tag?: string; anyTags?: string[] } = {},
  ): string {
    const query = buildQuery({
      max_id: opts.max_id,
      since_id: opts.since_id,
      min_id: opts.min_id,
      limit: opts.limit ?? 30,
      local: kind === 'local' ? true : opts.local,
      only_media: opts.only_media || undefined,
      exclude_reblogs: opts.exclude_reblogs || undefined,
      exclude_replies: opts.exclude_replies || undefined,
      any: opts.anyTags && opts.anyTags.length > 0 ? opts.anyTags : undefined,
    });

    switch (kind) {
      case 'home':
        return `/api/v1/timelines/home${query}`;
      case 'local':
      case 'federated':
        return `/api/v1/timelines/public${query}`;
      case 'bookmarks':
        return `/api/v1/bookmarks${query}`;
      case 'favourites':
        return `/api/v1/favourites${query}`;
      case 'list':
        return `/api/v1/timelines/list/${encodeURIComponent(opts.listId ?? '')}${query}`;
      case 'tag':
        return `/api/v1/timelines/tag/${encodeURIComponent(opts.tag ?? '')}${query}`;
    }
  }

  async getTimelinePage(
    kind: 'home' | 'local' | 'federated' | 'bookmarks' | 'favourites' | 'list' | 'tag',
    opts: TimelineQueryOptions & { listId?: string; tag?: string; anyTags?: string[] } & RequestOptions = {},
  ): Promise<PaginatedResult<Status>> {
    const path = this.buildTimelinePath(kind, opts);
    const { data, link } = await this.requestWithMeta<Status[]>(path, {
      signal: opts.signal,
      timeoutMs: opts.timeoutMs,
    });
    const linkNext = parseNextMaxId(link);
    const isLinkOnlyPagination = kind === 'bookmarks' || kind === 'favourites';
    const nextMaxId = linkNext ?? (isLinkOnlyPagination ? null : (data[data.length - 1]?.id ?? null));
    return { items: data, nextMaxId };
  }

  async getTimeline(
    kind: 'home' | 'local' | 'federated' | 'bookmarks' | 'favourites' | 'list' | 'tag',
    opts: TimelineQueryOptions & { listId?: string; tag?: string; anyTags?: string[] } & RequestOptions = {},
  ): Promise<Status[]> {
    const { items } = await this.getTimelinePage(kind, opts);
    return items;
  }

  getStatus(id: string, opts?: RequestOptions): Promise<Status> {
    return this.request<Status>(`/api/v1/statuses/${encodeURIComponent(id)}`, {
      signal: opts?.signal,
      timeoutMs: opts?.timeoutMs,
    });
  }

  getStatusSource(id: string): Promise<StatusSource> {
    return this.request<StatusSource>(`/api/v1/statuses/${encodeURIComponent(id)}/source`);
  }

  getStatusContext(id: string): Promise<StatusContext> {
    return this.request<StatusContext>(`/api/v1/statuses/${encodeURIComponent(id)}/context`);
  }

  async getStatusRebloggedBy(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Account>> {
    const query = buildQuery({ max_id: opts?.max_id, limit: opts?.limit ?? 40 });
    const { data, link } = await this.requestWithMeta<Account[]>(
      `/api/v1/statuses/${encodeURIComponent(id)}/reblogged_by${query}`,
    );
    return { items: data, nextMaxId: parseNextMaxId(link) };
  }

  async getStatusFavouritedBy(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Account>> {
    const query = buildQuery({ max_id: opts?.max_id, limit: opts?.limit ?? 40 });
    const { data, link } = await this.requestWithMeta<Account[]>(
      `/api/v1/statuses/${encodeURIComponent(id)}/favourited_by${query}`,
    );
    return { items: data, nextMaxId: parseNextMaxId(link) };
  }

  async getStatusQuotes(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Status>> {
    const query = buildQuery({ max_id: opts?.max_id, limit: opts?.limit ?? 40 });
    const { data, link } = await this.requestWithMeta<Status[]>(
      `/api/v1/statuses/${encodeURIComponent(id)}/quotes${query}`,
    );
    return { items: data, nextMaxId: parseNextMaxId(link) };
  }

  async fetchRemoteContext(
    host: string,
    remoteStatusId: string,
    opts?: RequestOptions,
  ): Promise<StatusContext> {
    const cleanHost = assertValidInstanceHost(host, 'Invalid remote Mastodon server domain.');
    const url = buildInstanceUrl(
      cleanHost,
      `/api/v1/statuses/${encodeURIComponent(remoteStatusId)}/context`,
    );
    const effectiveTimeoutMs =
      opts?.timeoutMs === undefined ? DEFAULT_REMOTE_CONTEXT_TIMEOUT_MS : opts.timeoutMs;
    return this.runWithSignalAndTimeout(opts?.signal, effectiveTimeoutMs, async (signal) => {
      const res = await fetch(url.toString(), {
        headers: { Accept: 'application/json' },
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) {
        throw new Error(`Remote server ${cleanHost} returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as Partial<StatusContext>;
      return {
        ancestors: Array.isArray(data.ancestors)
          ? data.ancestors.slice(-MAX_REMOTE_CONTEXT_ANCESTORS)
          : [],
        descendants: Array.isArray(data.descendants)
          ? data.descendants.slice(0, MAX_REMOTE_CONTEXT_DESCENDANTS)
          : [],
      };
    });
  }

  async resolveStatus(urlOrUri: string): Promise<Status | null> {
    if (!this.isAuthenticated || !urlOrUri.trim()) return null;
    try {
      const res = await this.search(urlOrUri.trim(), { type: 'statuses', limit: 1 });
      return res.statuses[0] ?? null;
    } catch {
      return null;
    }
  }

  async resolveAccount(acctOrUrl: string): Promise<Account | null> {
    if (!this.isAuthenticated || !acctOrUrl.trim()) return null;
    try {
      const res = await this.search(acctOrUrl.trim(), { type: 'accounts', limit: 1 });
      return res.accounts[0] ?? null;
    } catch {
      return null;
    }
  }

  getStatusHistory(id: string): Promise<StatusEdit[]> {
    return this.request<StatusEdit[]>(`/api/v1/statuses/${encodeURIComponent(id)}/history`);
  }

  createStatus(params: CreateStatusParams): Promise<Status> {
    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : randomToken(16);
    return this.request<Status>('/api/v1/statuses', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(params),
    });
  }

  scheduleStatus(params: CreateStatusParams & { scheduled_at: string }): Promise<ScheduledStatus> {
    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : randomToken(16);
    return this.request<ScheduledStatus>('/api/v1/statuses', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(params),
    });
  }

  async getScheduledStatuses(
    opts?: {
      max_id?: string;
      limit?: number;
    } & RequestOptions,
  ): Promise<PaginatedResult<ScheduledStatus>> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    if (!this.isAuthenticated) return { items: [], nextMaxId: null };
    const query = buildQuery({ max_id: opts?.max_id, limit: opts?.limit ?? 20 });
    const { data, link } = await this.requestWithMeta<ScheduledStatus[]>(
      `/api/v1/scheduled_statuses${query}`,
      { signal: opts?.signal, timeoutMs: opts?.timeoutMs },
    );
    return { items: data, nextMaxId: parseNextMaxId(link) };
  }

  updateScheduledStatus(id: string, scheduledAt: string): Promise<ScheduledStatus> {
    return this.request<ScheduledStatus>(`/api/v1/scheduled_statuses/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ scheduled_at: scheduledAt }),
    });
  }

  async deleteScheduledStatus(id: string): Promise<void> {
    await this.request(`/api/v1/scheduled_statuses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  editStatus(id: string, params: EditStatusParams): Promise<Status> {
    return this.request<Status>(`/api/v1/statuses/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(params),
    });
  }

  async deleteStatus(id: string, opts?: { deleteMedia?: boolean }): Promise<Status> {
    const query = buildQuery({ delete_media: opts?.deleteMedia !== false });
    return this.request<Status>(`/api/v1/statuses/${encodeURIComponent(id)}${query}`, {
      method: 'DELETE',
    });
  }

  favouriteStatus(id: string, active: boolean): Promise<Status> {
    return this.request<Status>(
      `/api/v1/statuses/${encodeURIComponent(id)}/${active ? 'favourite' : 'unfavourite'}`,
      { method: 'POST' },
    );
  }

  async reblogStatus(id: string, active: boolean, visibility?: Visibility): Promise<Status> {
    const body = active && visibility ? JSON.stringify({ visibility }) : undefined;
    const res = await this.request<Status>(
      `/api/v1/statuses/${encodeURIComponent(id)}/${active ? 'reblog' : 'unreblog'}`,
      { method: 'POST', body },
    );
    // Mastodon's /reblog endpoint returns a wrapper Status whose `.reblog` is the updated original post.
    return res.reblog ?? res;
  }

  bookmarkStatus(id: string, active: boolean): Promise<Status> {
    return this.request<Status>(
      `/api/v1/statuses/${encodeURIComponent(id)}/${active ? 'bookmark' : 'unbookmark'}`,
      { method: 'POST' },
    );
  }

  muteStatus(id: string, mute: boolean): Promise<Status> {
    return this.request<Status>(
      `/api/v1/statuses/${encodeURIComponent(id)}/${mute ? 'mute' : 'unmute'}`,
      { method: 'POST' },
    );
  }

  translateStatus(id: string, lang?: string): Promise<Translation> {
    return this.request<Translation>(`/api/v1/statuses/${encodeURIComponent(id)}/translate`, {
      method: 'POST',
      body: lang ? JSON.stringify({ lang }) : undefined,
    });
  }

  votePoll(pollId: string, choices: number[]): Promise<Poll> {
    return this.request<Poll>(`/api/v1/polls/${encodeURIComponent(pollId)}/votes`, {
      method: 'POST',
      body: JSON.stringify({ choices }),
    });
  }

  async uploadMedia(
    file: File,
    description?: string,
    opts?: RequestOptions,
  ): Promise<MediaAttachment> {
    const signal = opts?.signal;
    if (signal?.aborted) {
      throw createAbortError();
    }
    const form = new FormData();
    form.append('file', file);
    if (description) form.append('description', description);
    const { data, status } = await this.requestWithMeta<MediaAttachment>('/api/v2/media', {
      method: 'POST',
      body: form,
      signal,
      timeoutMs: opts?.timeoutMs ?? 0,
    });
    // Mastodon returns 202 Accepted (url: null) while transcoding video/GIFV/large images
    if (status === 202 || !data.url) {
      let latest = data;
      for (let attempt = 0; attempt < 12; attempt++) {
        await sleepWithSignal(Math.min(2000, 400 + attempt * 250), signal);
        try {
          const poll = await this.requestWithMeta<MediaAttachment>(
            `/api/v1/media/${encodeURIComponent(data.id)}`,
            { signal },
          );
          latest = poll.data;
          if (poll.status === 200 && latest.url) {
            return latest;
          }
        } catch (err) {
          if (signal?.aborted || isAbortError(err)) {
            throw err;
          }
          break;
        }
      }
      return latest;
    }
    return data;
  }

  async updateMedia(
    id: string,
    patch: string | { description?: string; focus?: string },
  ): Promise<MediaAttachment> {
    const body = typeof patch === 'string' ? { description: patch } : patch;
    return this.request<MediaAttachment>(`/api/v1/media/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  }

  async deleteMedia(id: string): Promise<void> {
    await this.request(`/api/v1/media/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async getCustomEmojis(): Promise<CustomEmoji[]> {
    try {
      return await this.request<CustomEmoji[]>('/api/v1/custom_emojis');
    } catch {
      return [];
    }
  }

  getAccount(id: string): Promise<Account> {
    return this.request<Account>(`/api/v1/accounts/${encodeURIComponent(id)}`);
  }

  async getFollowing(id: string, limit = 80): Promise<Account[]> {
    if (!this.isAuthenticated) return [];
    try {
      return await this.request<Account[]>(
        `/api/v1/accounts/${encodeURIComponent(id)}/following?limit=${limit}`,
      );
    } catch {
      return [];
    }
  }

  async getFollowers(id: string, limit = 80): Promise<Account[]> {
    if (!this.isAuthenticated) return [];
    try {
      return await this.request<Account[]>(
        `/api/v1/accounts/${encodeURIComponent(id)}/followers?limit=${limit}`,
      );
    } catch {
      return [];
    }
  }

  async getFollowingPage(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Account>> {
    const query = buildQuery({ max_id: opts?.max_id, limit: opts?.limit ?? 40 });
    const { data, link } = await this.requestWithMeta<Account[]>(
      `/api/v1/accounts/${encodeURIComponent(id)}/following${query}`,
    );
    return { items: data, nextMaxId: parseNextMaxId(link) };
  }

  async getFollowersPage(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Account>> {
    const query = buildQuery({ max_id: opts?.max_id, limit: opts?.limit ?? 40 });
    const { data, link } = await this.requestWithMeta<Account[]>(
      `/api/v1/accounts/${encodeURIComponent(id)}/followers${query}`,
    );
    return { items: data, nextMaxId: parseNextMaxId(link) };
  }

  async searchAccounts(
    q: string,
    opts?: { following?: boolean; limit?: number } & RequestOptions,
  ): Promise<Account[]> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    const trimmed = q.trim().replace(/^@/, '');
    if (!trimmed) return [];
    const query = buildQuery({
      q: trimmed,
      following: opts?.following ? true : undefined,
      limit: opts?.limit ?? 8,
    });
    try {
      return await this.request<Account[]>(`/api/v1/accounts/search${query}`, {
        signal: opts?.signal,
        timeoutMs: opts?.timeoutMs,
      });
    } catch (err) {
      if (opts?.signal?.aborted || isAbortError(err)) {
        throw err;
      }
      return [];
    }
  }

  getAccountStatuses(
    id: string,
    opts?: {
      exclude_replies?: boolean;
      only_media?: boolean;
      pinned?: boolean;
      tagged?: string;
      max_id?: string;
    } & RequestOptions,
  ): Promise<Status[]> {
    if (opts?.signal?.aborted) {
      return Promise.reject(createAbortError());
    }
    const query = buildQuery({
      exclude_replies: opts?.exclude_replies,
      only_media: opts?.only_media,
      pinned: opts?.pinned,
      tagged: opts?.tagged,
      max_id: opts?.max_id,
      limit: 25,
    });
    return this.request<Status[]>(`/api/v1/accounts/${encodeURIComponent(id)}/statuses${query}`, {
      signal: opts?.signal,
      timeoutMs: opts?.timeoutMs,
    });
  }

  async getFamiliarFollowers(ids: string[]): Promise<FamiliarFollowers[]> {
    if (!this.isAuthenticated || ids.length === 0) return [];
    const query = buildQuery({ id: ids });
    try {
      return await this.request<FamiliarFollowers[]>(`/api/v1/accounts/familiar_followers${query}`);
    } catch {
      return [];
    }
  }

  async getFeaturedTags(id: string): Promise<FeaturedTag[]> {
    try {
      return await this.request<FeaturedTag[]>(
        `/api/v1/accounts/${encodeURIComponent(id)}/featured_tags`,
      );
    } catch {
      return [];
    }
  }

  async getEndorsements(id?: string): Promise<Account[]> {
    if (!id && !this.isAuthenticated) return [];
    const path = id
      ? `/api/v1/accounts/${encodeURIComponent(id)}/endorsements`
      : '/api/v1/endorsements';
    try {
      return await this.request<Account[]>(path);
    } catch {
      return [];
    }
  }

  endorseAccount(id: string, endorse: boolean): Promise<Relationship> {
    return this.request<Relationship>(
      `/api/v1/accounts/${encodeURIComponent(id)}/${endorse ? 'pin' : 'unpin'}`,
      { method: 'POST' },
    );
  }

  getRelationships(ids: string[]): Promise<Relationship[]> {
    if (!this.isAuthenticated || ids.length === 0) return Promise.resolve([]);
    const query = buildQuery({ id: ids });
    return this.request<Relationship[]>(`/api/v1/accounts/relationships${query}`);
  }

  followAccount(
    id: string,
    follow: boolean,
    opts?: { reblogs?: boolean; notify?: boolean },
  ): Promise<Relationship> {
    const body =
      follow && opts && (opts.reblogs !== undefined || opts.notify !== undefined)
        ? JSON.stringify(opts)
        : undefined;
    return this.request<Relationship>(
      `/api/v1/accounts/${encodeURIComponent(id)}/${follow ? 'follow' : 'unfollow'}`,
      { method: 'POST', body },
    );
  }

  setAccountNote(id: string, comment: string): Promise<Relationship> {
    return this.request<Relationship>(`/api/v1/accounts/${encodeURIComponent(id)}/note`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    });
  }

  muteAccount(
    id: string,
    mute: boolean,
    opts?: { notifications?: boolean; duration?: number },
  ): Promise<Relationship> {
    const body =
      mute && opts && (opts.notifications !== undefined || opts.duration !== undefined)
        ? JSON.stringify({
            ...(opts.notifications !== undefined ? { notifications: opts.notifications } : {}),
            ...(opts.duration && opts.duration > 0 ? { duration: opts.duration } : {}),
          })
        : undefined;
    return this.request<Relationship>(
      `/api/v1/accounts/${encodeURIComponent(id)}/${mute ? 'mute' : 'unmute'}`,
      { method: 'POST', body },
    );
  }

  blockAccount(id: string, block: boolean): Promise<Relationship> {
    return this.request<Relationship>(
      `/api/v1/accounts/${encodeURIComponent(id)}/${block ? 'block' : 'unblock'}`,
      { method: 'POST' },
    );
  }

  async getFollowRequests(opts?: {
    max_id?: string;
    limit?: number;
  }): Promise<PaginatedResult<Account>> {
    if (!this.isAuthenticated) return { items: [], nextMaxId: null };
    const query = buildQuery({ max_id: opts?.max_id, limit: opts?.limit ?? 40 });
    const { data, link } = await this.requestWithMeta<Account[]>(`/api/v1/follow_requests${query}`);
    return { items: data, nextMaxId: parseNextMaxId(link) };
  }

  authorizeFollowRequest(id: string): Promise<Relationship> {
    return this.request<Relationship>(`/api/v1/follow_requests/${encodeURIComponent(id)}/authorize`, {
      method: 'POST',
    });
  }

  rejectFollowRequest(id: string): Promise<Relationship> {
    return this.request<Relationship>(`/api/v1/follow_requests/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
    });
  }

  async getBlocks(opts?: { max_id?: string; limit?: number }): Promise<PaginatedResult<Account>> {
    if (!this.isAuthenticated) return { items: [], nextMaxId: null };
    const query = buildQuery({ max_id: opts?.max_id, limit: opts?.limit ?? 40 });
    const { data, link } = await this.requestWithMeta<Account[]>(`/api/v1/blocks${query}`);
    return { items: data, nextMaxId: parseNextMaxId(link) };
  }

  async getMutes(opts?: {
    max_id?: string;
    limit?: number;
  }): Promise<PaginatedResult<MutedAccount>> {
    if (!this.isAuthenticated) return { items: [], nextMaxId: null };
    const query = buildQuery({ max_id: opts?.max_id, limit: opts?.limit ?? 40 });
    const { data, link } = await this.requestWithMeta<MutedAccount[]>(`/api/v1/mutes${query}`);
    return { items: data, nextMaxId: parseNextMaxId(link) };
  }

  async getDomainBlocks(opts?: {
    max_id?: string;
    limit?: number;
  }): Promise<PaginatedResult<string>> {
    if (!this.isAuthenticated) return { items: [], nextMaxId: null };
    const query = buildQuery({ max_id: opts?.max_id, limit: opts?.limit ?? 100 });
    const { data, link } = await this.requestWithMeta<string[]>(`/api/v1/domain_blocks${query}`);
    return { items: data, nextMaxId: parseNextMaxId(link) };
  }

  async blockDomain(domain: string): Promise<void> {
    await this.request('/api/v1/domain_blocks', {
      method: 'POST',
      body: JSON.stringify({ domain: domain.trim().toLowerCase() }),
    });
  }

  async unblockDomain(domain: string): Promise<void> {
    await this.request('/api/v1/domain_blocks', {
      method: 'DELETE',
      body: JSON.stringify({ domain: domain.trim().toLowerCase() }),
    });
  }

  async getInstanceRules(): Promise<InstanceRule[]> {
    try {
      return await this.request<InstanceRule[]>('/api/v1/instance/rules');
    } catch {
      return [];
    }
  }

  createReport(params: ReportParams): Promise<Report> {
    return this.request<Report>('/api/v1/reports', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  getFilters(): Promise<FilterV2[]> {
    return this.request<FilterV2[]>('/api/v2/filters');
  }

  createFilter(params: CreateFilterParams): Promise<FilterV2> {
    return this.request<FilterV2>('/api/v2/filters', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  updateFilter(id: string, params: UpdateFilterParams): Promise<FilterV2> {
    return this.request<FilterV2>(`/api/v2/filters/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(params),
    });
  }

  async deleteFilter(id: string): Promise<void> {
    await this.request(`/api/v2/filters/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  addFilterKeyword(
    filterId: string,
    params: { keyword: string; whole_word?: boolean },
  ): Promise<FilterKeyword> {
    return this.request<FilterKeyword>(
      `/api/v2/filters/${encodeURIComponent(filterId)}/keywords`,
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
    );
  }

  async deleteFilterKeyword(keywordId: string): Promise<void> {
    await this.request(`/api/v2/filters/keywords/${encodeURIComponent(keywordId)}`, {
      method: 'DELETE',
    });
  }

  addFilterStatus(filterId: string, statusId: string): Promise<FilterStatus> {
    return this.request<FilterStatus>(
      `/api/v2/filters/${encodeURIComponent(filterId)}/statuses`,
      {
        method: 'POST',
        body: JSON.stringify({ status_id: statusId }),
      },
    );
  }

  async deleteFilterStatus(filterStatusId: string): Promise<void> {
    await this.request(`/api/v2/filters/statuses/${encodeURIComponent(filterStatusId)}`, {
      method: 'DELETE',
    });
  }

  async getConversations(opts?: {
    max_id?: string;
    limit?: number;
  }): Promise<PaginatedResult<Conversation>> {
    if (!this.isAuthenticated) return { items: [], nextMaxId: null };
    const query = buildQuery({ max_id: opts?.max_id, limit: opts?.limit ?? 25 });
    const { data, link } = await this.requestWithMeta<Conversation[]>(
      `/api/v1/conversations${query}`,
    );
    return { items: data, nextMaxId: parseNextMaxId(link) };
  }

  markConversationRead(id: string): Promise<Conversation> {
    return this.request<Conversation>(`/api/v1/conversations/${encodeURIComponent(id)}/read`, {
      method: 'POST',
    });
  }

  async deleteConversation(id: string): Promise<void> {
    await this.request(`/api/v1/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async getGroupedNotifications(opts?: {
    max_id?: string;
    types?: string[];
    exclude_types?: string[];
    limit?: number;
  }): Promise<GroupedNotificationsResults> {
    const query = buildQuery({
      max_id: opts?.max_id,
      types: opts?.types,
      exclude_types: opts?.exclude_types,
      limit: opts?.limit ?? 30,
    });
    if (!this.supportsV2GroupedNotifications) {
      const v1 = await this.request<Notification[]>(`/api/v1/notifications${query}`);
      return convertV1NotificationsToGrouped(v1);
    }
    try {
      return await this.request<GroupedNotificationsResults>(`/api/v2/notifications${query}`);
    } catch (err) {
      if (!isUnsupportedEndpointError(err)) {
        throw err;
      }
      this.supportsV2GroupedNotifications = false;
      const v1 = await this.request<Notification[]>(`/api/v1/notifications${query}`);
      return convertV1NotificationsToGrouped(v1);
    }
  }

  async getNotificationRequests(): Promise<NotificationRequest[]> {
    try {
      return await this.request<NotificationRequest[]>('/api/v1/notifications/requests');
    } catch {
      return [];
    }
  }

  async acceptNotificationRequest(id: string): Promise<void> {
    await this.request(`/api/v1/notifications/requests/${encodeURIComponent(id)}/accept`, {
      method: 'POST',
    });
  }

  async dismissNotificationRequest(id: string): Promise<void> {
    await this.request(`/api/v1/notifications/requests/${encodeURIComponent(id)}/dismiss`, {
      method: 'POST',
    });
  }

  getNotificationPolicy(): Promise<NotificationPolicy> {
    return this.request<NotificationPolicy>('/api/v2/notifications/policy');
  }

  updateNotificationPolicy(patch: Partial<NotificationPolicy>): Promise<NotificationPolicy> {
    return this.request<NotificationPolicy>('/api/v2/notifications/policy', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  async clearNotifications(): Promise<void> {
    await this.request('/api/v1/notifications/clear', { method: 'POST' });
  }

  async getNotificationMarker(): Promise<string | null> {
    if (!this.isAuthenticated) return null;
    try {
      const res = await this.request<{ notifications?: { last_read_id?: string } }>(
        '/api/v1/markers?timeline[]=notifications',
      );
      return res?.notifications?.last_read_id ?? null;
    } catch {
      return null;
    }
  }

  async setNotificationMarker(lastReadId: string): Promise<void> {
    if (!this.isAuthenticated || !lastReadId) return;
    try {
      await this.request('/api/v1/markers', {
        method: 'POST',
        body: JSON.stringify({ notifications: { last_read_id: lastReadId } }),
      });
    } catch {
      // marker endpoint optional on some forks
    }
  }

  async getHomeMarker(): Promise<string | null> {
    if (!this.isAuthenticated) return null;
    try {
      const res = await this.request<{ home?: { last_read_id?: string } }>(
        '/api/v1/markers?timeline[]=home',
      );
      return res?.home?.last_read_id ?? null;
    } catch {
      return null;
    }
  }

  async setHomeMarker(lastReadId: string): Promise<void> {
    if (!this.isAuthenticated || !lastReadId) return;
    try {
      await this.request('/api/v1/markers', {
        method: 'POST',
        body: JSON.stringify({ home: { last_read_id: lastReadId } }),
      });
    } catch {
      // marker endpoint optional on some forks
    }
  }

  async getPushSubscription(): Promise<WebPushSubscription | null> {
    if (!this.isAuthenticated) return null;
    try {
      return await this.request<WebPushSubscription>('/api/v1/push/subscription');
    } catch (err) {
      const status = (err as Error & { status?: number })?.status;
      if (status === 404) return null;
      throw err;
    }
  }

  createPushSubscription(
    params: CreatePushSubscriptionParams,
  ): Promise<WebPushSubscription> {
    return this.request<WebPushSubscription>('/api/v1/push/subscription', {
      method: 'POST',
      body: JSON.stringify({
        subscription: {
          ...params.subscription,
          standard: params.subscription.standard ?? true,
        },
        data: params.data,
      }),
    });
  }

  updatePushSubscription(
    params: UpdatePushSubscriptionParams,
  ): Promise<WebPushSubscription> {
    return this.request<WebPushSubscription>('/api/v1/push/subscription', {
      method: 'PUT',
      body: JSON.stringify(params),
    });
  }

  async deletePushSubscription(): Promise<void> {
    try {
      await this.request('/api/v1/push/subscription', { method: 'DELETE' });
    } catch (err) {
      const status = (err as Error & { status?: number })?.status;
      if (status === 404) return;
      throw err;
    }
  }

  async getLists(): Promise<List[]> {
    if (!this.isAuthenticated) return [];
    try {
      return await this.request<List[]>('/api/v1/lists');
    } catch {
      return [];
    }
  }

  async getAccountLists(accountId: string): Promise<List[]> {
    if (!this.isAuthenticated) return [];
    try {
      return await this.request<List[]>(
        `/api/v1/accounts/${encodeURIComponent(accountId)}/lists`,
      );
    } catch {
      return [];
    }
  }

  createList(data: {
    title: string;
    replies_policy?: 'followed' | 'list' | 'none';
    exclusive?: boolean;
  }): Promise<List> {
    return this.request<List>('/api/v1/lists', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  updateList(
    id: string,
    data: {
      title: string;
      replies_policy?: 'followed' | 'list' | 'none';
      exclusive?: boolean;
    },
  ): Promise<List> {
    return this.request<List>(`/api/v1/lists/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteList(id: string): Promise<void> {
    await this.request(`/api/v1/lists/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async getListAccounts(listId: string): Promise<Account[]> {
    if (!this.isAuthenticated) return [];
    try {
      return await this.request<Account[]>(
        `/api/v1/lists/${encodeURIComponent(listId)}/accounts?limit=80`,
      );
    } catch {
      return [];
    }
  }

  async addListAccounts(listId: string, accountIds: string[]): Promise<void> {
    await this.request(`/api/v1/lists/${encodeURIComponent(listId)}/accounts`, {
      method: 'POST',
      body: JSON.stringify({ account_ids: accountIds }),
    });
  }

  async removeListAccounts(listId: string, accountIds: string[]): Promise<void> {
    await this.request(`/api/v1/lists/${encodeURIComponent(listId)}/accounts`, {
      method: 'DELETE',
      body: JSON.stringify({ account_ids: accountIds }),
    });
  }

  async getTag(name: string): Promise<Tag | null> {
    const clean = name.trim().replace(/^#/, '');
    if (!clean) return null;
    try {
      return await this.request<Tag>(`/api/v1/tags/${encodeURIComponent(clean)}`);
    } catch {
      return null;
    }
  }

  async getFollowedTags(): Promise<Tag[]> {
    if (!this.isAuthenticated) return [];
    if (!this.supportsFollowedTagsLimit) {
      try {
        return await this.request<Tag[]>('/api/v1/followed_tags');
      } catch {
        return [];
      }
    }
    try {
      return await this.request<Tag[]>('/api/v1/followed_tags?limit=200');
    } catch (err) {
      if (!isUnsupportedEndpointError(err) && !isRejectedQueryParamError(err)) {
        return [];
      }
      this.supportsFollowedTagsLimit = false;
      try {
        return await this.request<Tag[]>('/api/v1/followed_tags');
      } catch {
        return [];
      }
    }
  }

  async followTag(name: string, follow: boolean): Promise<Tag> {
    const clean = name.trim().replace(/^#/, '');
    return this.request<Tag>(
      `/api/v1/tags/${encodeURIComponent(clean)}/${follow ? 'follow' : 'unfollow'}`,
      { method: 'POST' },
    );
  }

  async getTopicsTimeline(tags: string[], opts: TopicsTimelineOptions = {}): Promise<Status[]> {
    const { concurrency: rawConcurrency, ...timelineOpts } = opts;
    if (timelineOpts.signal?.aborted) {
      throw createAbortError();
    }

    const clean = Array.from(
      new Set(tags.map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean)),
    );
    if (clean.length === 0) return [];

    // Mastodon's /api/v1/timelines/tag/:tag supports up to 4 additional tags in `any[]` (5 total per call)
    const chunks: string[][] = [];
    for (let i = 0; i < clean.length; i += 5) {
      chunks.push(clean.slice(i, i + 5));
    }

    const normalizedConcurrency =
      rawConcurrency !== undefined && Number.isFinite(rawConcurrency) && rawConcurrency >= 1
        ? Math.floor(rawConcurrency)
        : DEFAULT_TOPICS_CONCURRENCY;
    const workerCount = Math.min(chunks.length, normalizedConcurrency);

    const batches: Status[][] = new Array(chunks.length);
    let nextIndex = 0;

    const worker = async (): Promise<void> => {
      while (true) {
        if (timelineOpts.signal?.aborted) {
          throw createAbortError();
        }
        const idx = nextIndex++;
        if (idx >= chunks.length) return;
        const chunk = chunks[idx];
        try {
          batches[idx] = await this.getTimeline('tag', {
            ...timelineOpts,
            tag: chunk[0],
            anyTags: chunk.slice(1),
            limit: timelineOpts.limit ?? 30,
          });
        } catch (err) {
          if (timelineOpts.signal?.aborted || isAbortError(err)) {
            throw isAbortError(err) ? err : createAbortError();
          }
          batches[idx] = [];
        }
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    if (timelineOpts.signal?.aborted) {
      throw createAbortError();
    }

    const byId = new Map<string, Status>();
    for (const list of batches) {
      if (!list) continue;
      for (const st of list) {
        if (!byId.has(st.id)) byId.set(st.id, st);
      }
    }

    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
  }

  private normalizeCollection(raw: Collection): Collection {
    return {
      ...raw,
      item_count: raw.item_count ?? raw.items_count ?? raw.items?.length ?? 0,
    };
  }

  private unwrapCollectionsResponse(res: { collections?: Collection[] } | Collection[]): Collection[] {
    const arr = Array.isArray(res) ? res : Array.isArray(res?.collections) ? res.collections : [];
    return arr.map((c) => this.normalizeCollection(c));
  }

  async getCollections(accountId?: string): Promise<Collection[]> {
    let targetId = accountId ?? this.selfAccountId;
    if (!targetId && this.isAuthenticated) {
      try {
        const me = await this.verifyCredentials(true);
        targetId = me.id;
      } catch {
        return [];
      }
    }
    if (!targetId) return [];
    try {
      const res = await this.request<{ collections?: Collection[] } | Collection[]>(
        `/api/v1/accounts/${encodeURIComponent(targetId)}/collections`,
      );
      return this.unwrapCollectionsResponse(res);
    } catch (err) {
      const status = (err as Error & { status?: number })?.status;
      if (status === 404 || status === 403 || status === 401) return [];
      throw err;
    }
  }

  async getInCollections(accountId: string): Promise<Collection[]> {
    if (!this.isAuthenticated || !accountId) return [];
    try {
      const res = await this.request<{ collections?: Collection[] } | Collection[]>(
        `/api/v1/accounts/${encodeURIComponent(accountId)}/in_collections`,
      );
      return this.unwrapCollectionsResponse(res);
    } catch (err) {
      const status = (err as Error & { status?: number })?.status;
      if (status === 404 || status === 403 || status === 401) return [];
      throw err;
    }
  }

  async getCollection(id: string): Promise<CollectionWithAccounts> {
    const res = await this.request<CollectionWithAccounts>(
      `/api/v1/collections/${encodeURIComponent(id)}`,
    );
    return {
      collection: this.normalizeCollection(res.collection),
      accounts: Array.isArray(res.accounts) ? res.accounts : [],
    };
  }

  async createCollection(data: {
    name: string;
    description?: string;
    language?: string;
    tag_name?: string;
    account_ids?: string[];
    sensitive?: boolean;
    discoverable?: boolean;
  }): Promise<Collection> {
    const res = await this.request<{ collection?: Collection } | Collection>('/api/v1/collections', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    const col = 'collection' in res && res.collection ? res.collection : (res as Collection);
    return this.normalizeCollection(col);
  }

  async updateCollection(
    id: string,
    data: {
      name?: string;
      description?: string;
      language?: string;
      tag_name?: string;
      sensitive?: boolean;
      discoverable?: boolean;
    },
  ): Promise<Collection> {
    const res = await this.request<{ collection?: Collection } | Collection>(
      `/api/v1/collections/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(data),
      },
    );
    const col = 'collection' in res && res.collection ? res.collection : (res as Collection);
    return this.normalizeCollection(col);
  }

  async deleteCollection(id: string): Promise<void> {
    await this.request(`/api/v1/collections/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async addCollectionItem(collectionId: string, accountId: string): Promise<CollectionItem> {
    const res = await this.request<{ collection_item?: CollectionItem } | CollectionItem>(
      `/api/v1/collections/${encodeURIComponent(collectionId)}/items`,
      {
        method: 'POST',
        body: JSON.stringify({ account_id: accountId }),
      },
    );
    return 'collection_item' in res && res.collection_item
      ? res.collection_item
      : (res as CollectionItem);
  }

  async removeCollectionItem(collectionId: string, itemId: string): Promise<void> {
    await this.request(
      `/api/v1/collections/${encodeURIComponent(collectionId)}/items/${encodeURIComponent(itemId)}`,
      { method: 'DELETE' },
    );
  }

  async revokeCollectionItem(collectionId: string, itemId: string): Promise<void> {
    await this.request(
      `/api/v1/collections/${encodeURIComponent(collectionId)}/items/${encodeURIComponent(itemId)}/revoke`,
      { method: 'POST' },
    );
  }

  search(
    q: string,
    opts?: {
      type?: 'accounts' | 'hashtags' | 'statuses';
      limit?: number;
      offset?: number;
      account_id?: string;
      following?: boolean;
    } & RequestOptions,
  ): Promise<SearchResult> {
    const sanitizedQuery = this.isAuthenticated
      ? q
      : q.replace(/(?:^|\s)in:library(?=\s|$)/gi, ' ').replace(/\s+/g, ' ').trim();
    const query = buildQuery({
      q: sanitizedQuery,
      type: opts?.type,
      limit: opts?.limit ?? 10,
      offset: opts?.offset && opts.offset > 0 ? opts.offset : undefined,
      account_id: opts?.account_id?.trim() || undefined,
      following: this.isAuthenticated && opts?.following ? true : undefined,
      resolve: this.isAuthenticated ? true : undefined,
    });
    return this.request<SearchResult>(`/api/v2/search${query}`, {
      signal: opts?.signal,
      timeoutMs: opts?.timeoutMs,
    });
  }

  getTrendingTags(opts?: RequestOptions): Promise<Tag[]> {
    return this.request<Tag[]>('/api/v1/trends/tags?limit=8', {
      signal: opts?.signal,
      timeoutMs: opts?.timeoutMs,
    });
  }

  getTrendingLinks(opts?: RequestOptions): Promise<TrendLink[]> {
    return this.request<TrendLink[]>('/api/v1/trends/links?limit=6', {
      signal: opts?.signal,
      timeoutMs: opts?.timeoutMs,
    });
  }

  getTrendingStatuses(): Promise<Status[]> {
    return this.request<Status[]>('/api/v1/trends/statuses?limit=15');
  }

  getSuggestions(opts?: { limit?: number } & RequestOptions): Promise<Suggestion[]> {
    const query = buildQuery({
      limit: opts?.limit ?? 20,
    });
    return this.request<Suggestion[]>(`/api/v2/suggestions${query}`, {
      signal: opts?.signal,
      timeoutMs: opts?.timeoutMs,
    });
  }

  dismissSuggestion(accountId: string): Promise<void> {
    return this.request<void>(`/api/v1/suggestions/${encodeURIComponent(accountId)}`, {
      method: 'DELETE',
    });
  }

  connectStream(
    stream: 'user' | 'public' | 'public:local',
    onEvent: (event: { type: StreamEventType; payload: unknown }) => void,
  ): () => void {
    let disposed = false;
    let terminated = false;
    let pausedForVisibility = false;
    let isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    let retryAttempt = 0;
    let connecting = false;
    let activeWs: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let visibilityTimer: ReturnType<typeof setTimeout> | null = null;

    const hiddenGraceMs = stream === 'user' ? STREAM_USER_HIDDEN_GRACE_MS : 0;

    const isDocumentHidden = () => typeof document !== 'undefined' && document.hidden === true;

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const clearVisibilityTimer = () => {
      if (visibilityTimer !== null) {
        clearTimeout(visibilityTimer);
        visibilityTimer = null;
      }
    };

    const detachAndCloseSocket = (socket: WebSocket | null) => {
      if (!socket) return;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      try {
        socket.close();
      } catch {
        // ignore close errors
      }
    };

    const computeReconnectDelay = (attempt: number) => {
      const base = Math.min(STREAM_RECONNECT_MAX_MS, STREAM_RECONNECT_BASE_MS * 2 ** attempt);
      const jitter = Math.round(base * 0.2 * Math.random());
      return Math.min(STREAM_RECONNECT_MAX_MS, base + jitter);
    };

    const scheduleReconnect = () => {
      if (disposed || terminated || pausedForVisibility || isOffline || reconnectTimer !== null) {
        return;
      }
      const delay = computeReconnectDelay(retryAttempt);
      retryAttempt += 1;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    };

    const openSocketNow = () => {
      if (disposed || terminated || pausedForVisibility || isOffline || activeWs) {
        return;
      }
      if (typeof WebSocket === 'undefined') {
        return;
      }
      const base =
        validateStreamingBaseUrl(this.streamingBaseUrl, this.instance) ?? `wss://${this.instance}`;
      const qs = new URLSearchParams({ stream });
      const url = `${base}/api/v1/streaming?${qs.toString()}`;

      let socket: WebSocket;
      try {
        socket = this.token ? new WebSocket(url, [this.token]) : new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }

      activeWs = socket;

      socket.onopen = () => {
        if (disposed || socket !== activeWs) return;
        retryAttempt = 0;
        clearReconnectTimer();
      };

      socket.onmessage = (ev) => {
        if (disposed || pausedForVisibility || socket !== activeWs) return;
        try {
          const msg = JSON.parse(String(ev.data)) as { event: string; payload?: string };
          if (
            msg.event === 'update' ||
            msg.event === 'notification' ||
            msg.event === 'status.update' ||
            msg.event === 'conversation'
          ) {
            onEvent({
              type: msg.event,
              payload: msg.payload ? JSON.parse(msg.payload) : null,
            });
          } else if (msg.event === 'delete' || msg.event === 'filters_changed') {
            onEvent({ type: msg.event, payload: msg.payload ?? null });
          }
        } catch {
          // ignore malformed event
        }
      };

      socket.onerror = () => {
        if (disposed || socket !== activeWs) return;
        if (socket.readyState !== 2 && socket.readyState !== 3) {
          try {
            socket.close();
          } catch {
            // ignore close errors
          }
        }
      };

      socket.onclose = (ev) => {
        if (socket !== activeWs) return;
        activeWs = null;
        if (disposed || pausedForVisibility) return;
        if (typeof ev?.code === 'number' && STREAM_TERMINAL_AUTH_CLOSE_CODES.has(ev.code)) {
          terminated = true;
          clearReconnectTimer();
          return;
        }
        if (isOffline) return;
        scheduleReconnect();
      };
    };

    const connect = () => {
      if (disposed || terminated || pausedForVisibility || isOffline || activeWs || connecting) {
        return;
      }
      if (!this.streamingHostResolved) {
        connecting = true;
        void this.getInstance()
          .catch(() => null)
          .finally(() => {
            connecting = false;
            if (!disposed && !terminated && !pausedForVisibility && !isOffline && !activeWs) {
              openSocketNow();
            }
          });
        return;
      }
      openSocketNow();
    };

    const pauseForVisibility = () => {
      if (disposed || pausedForVisibility) return;
      pausedForVisibility = true;
      clearVisibilityTimer();
      clearReconnectTimer();
      const socket = activeWs;
      activeWs = null;
      detachAndCloseSocket(socket);
    };

    const handleVisibilityChange = () => {
      if (disposed) return;
      if (isDocumentHidden()) {
        if (pausedForVisibility) return;
        if (hiddenGraceMs <= 0) {
          pauseForVisibility();
        } else if (visibilityTimer === null) {
          visibilityTimer = setTimeout(() => {
            visibilityTimer = null;
            if (!disposed && isDocumentHidden()) {
              pauseForVisibility();
            }
          }, hiddenGraceMs);
        }
      } else {
        clearVisibilityTimer();
        if (pausedForVisibility) {
          pausedForVisibility = false;
          if (!terminated && !isOffline) {
            retryAttempt = 0;
            clearReconnectTimer();
            connect();
          }
        }
      }
    };

    const handleOffline = () => {
      isOffline = true;
      clearReconnectTimer();
    };

    const handleOnline = () => {
      isOffline = false;
      if (disposed || terminated || pausedForVisibility) return;
      clearReconnectTimer();
      retryAttempt = 0;
      if (!activeWs) {
        connect();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    if (isDocumentHidden()) {
      if (hiddenGraceMs <= 0) {
        pausedForVisibility = true;
      } else {
        connect();
        visibilityTimer = setTimeout(() => {
          visibilityTimer = null;
          if (!disposed && isDocumentHidden()) {
            pauseForVisibility();
          }
        }, hiddenGraceMs);
      }
    } else {
      connect();
    }

    return () => {
      disposed = true;
      clearReconnectTimer();
      clearVisibilityTimer();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      const socket = activeWs;
      activeWs = null;
      detachAndCloseSocket(socket);
    };
  }
}
