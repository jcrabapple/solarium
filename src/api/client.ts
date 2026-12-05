import type {
  Account,
  Collection,
  CollectionWithAccounts,
  Conversation,
  CreateStatusParams,
  CredentialAccount,
  CustomEmoji,
  EditStatusParams,
  GroupedNotificationsResults,
  InstanceV2,
  List,
  MediaAttachment,
  Notification,
  NotificationPolicy,
  NotificationRequest,
  PaginatedResult,
  Poll,
  Relationship,
  SearchResult,
  Status,
  StatusContext,
  StatusEdit,
  StatusSource,
  Tag,
  TimelineQueryOptions,
  Translation,
  TrendLink,
} from './types';

export interface IMastodonClient {
  readonly instance: string;
  readonly isAuthenticated: boolean;
  readonly mode: 'oauth' | 'public' | 'demo';

  getInstance(): Promise<InstanceV2>;
  verifyCredentials(allowNonfunctional?: boolean): Promise<CredentialAccount>;
  updateCredentials(patch: {
    display_name?: string;
    note?: string;
    source?: {
      privacy?: string;
      sensitive?: boolean;
      language?: string;
      quote_policy?: string;
      spoiler_field?: string;
      allow_relays?: boolean;
    };
  }): Promise<CredentialAccount>;

  getTimeline(
    kind: 'home' | 'local' | 'federated' | 'bookmarks' | 'favourites' | 'list' | 'tag',
    opts?: TimelineQueryOptions & { listId?: string; tag?: string; anyTags?: string[] },
  ): Promise<Status[]>;
  getTimelinePage(
    kind: 'home' | 'local' | 'federated' | 'bookmarks' | 'favourites' | 'list' | 'tag',
    opts?: TimelineQueryOptions & { listId?: string; tag?: string; anyTags?: string[] },
  ): Promise<PaginatedResult<Status>>;

  getTag(name: string): Promise<Tag | null>;
  getFollowedTags(): Promise<Tag[]>;
  followTag(name: string, follow: boolean): Promise<Tag>;
  getTopicsTimeline(tags: string[], opts?: TimelineQueryOptions): Promise<Status[]>;

  getStatus(id: string): Promise<Status>;
  getStatusSource(id: string): Promise<StatusSource>;
  getStatusContext(id: string): Promise<StatusContext>;
  fetchRemoteContext(host: string, remoteStatusId: string): Promise<StatusContext>;
  resolveStatus(urlOrUri: string): Promise<Status | null>;
  resolveAccount(acctOrUrl: string): Promise<Account | null>;
  getStatusHistory(id: string): Promise<StatusEdit[]>;
  createStatus(params: CreateStatusParams): Promise<Status>;
  editStatus(id: string, params: EditStatusParams): Promise<Status>;
  deleteStatus(id: string): Promise<void>;
  favouriteStatus(id: string, active: boolean): Promise<Status>;
  reblogStatus(id: string, active: boolean): Promise<Status>;
  bookmarkStatus(id: string, active: boolean): Promise<Status>;
  muteStatus(id: string, mute: boolean): Promise<Status>;
  translateStatus(id: string, lang?: string): Promise<Translation>;
  votePoll(pollId: string, choices: number[]): Promise<Poll>;
  uploadMedia(file: File, description?: string): Promise<MediaAttachment>;
  updateMedia(
    id: string,
    patch: string | { description?: string; focus?: string },
  ): Promise<MediaAttachment>;
  getCustomEmojis(): Promise<CustomEmoji[]>;

  getAccount(id: string): Promise<Account>;
  getFollowing(id: string, limit?: number): Promise<Account[]>;
  getFollowers(id: string, limit?: number): Promise<Account[]>;
  searchAccounts(q: string, opts?: { following?: boolean; limit?: number }): Promise<Account[]>;
  getAccountStatuses(
    id: string,
    opts?: { exclude_replies?: boolean; only_media?: boolean; pinned?: boolean; max_id?: string },
  ): Promise<Status[]>;
  getRelationships(ids: string[]): Promise<Relationship[]>;
  followAccount(
    id: string,
    follow: boolean,
    opts?: { reblogs?: boolean; notify?: boolean },
  ): Promise<Relationship>;
  setAccountNote(id: string, comment: string): Promise<Relationship>;
  muteAccount(id: string, mute: boolean): Promise<Relationship>;
  blockAccount(id: string, block: boolean): Promise<Relationship>;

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
    sensitive?: boolean;
    discoverable?: boolean;
  }): Promise<Collection>;
  deleteCollection(id: string): Promise<void>;
  addCollectionItem(collectionId: string, accountId: string): Promise<void>;
  removeCollectionItem(collectionId: string, accountId: string): Promise<void>;

  search(q: string, opts?: { type?: 'accounts' | 'hashtags' | 'statuses'; limit?: number }): Promise<SearchResult>;
  getTrendingTags(): Promise<Tag[]>;
  getTrendingLinks(): Promise<TrendLink[]>;
  getTrendingStatuses(): Promise<Status[]>;

  connectStream?(
    stream: 'user' | 'public' | 'public:local',
    onEvent: (event: { type: 'update' | 'notification' | 'delete' | 'status.update'; payload: unknown }) => void,
  ): () => void;
}

export function normalizeInstanceHost(input: string): string {
  const trimmed = input.trim().toLowerCase();
  const stripped = trimmed.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return stripped;
}

const OAUTH_SCOPES = 'read write follow push';
const OAUTH_STORAGE_KEY = 'solis:oauth:pending';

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
 * Registers Solis dynamically with any Mastodon instance and initiates OAuth 2.0 + PKCE.
 * Supports Mastodon 5.0's `prompt=create` sign-up flow via OAuth.
 */
export async function beginMastodonOAuth(
  rawInstance: string,
  options?: { prompt?: 'login' | 'create' },
): Promise<string> {
  const instance = normalizeInstanceHost(rawInstance);
  if (!instance || !instance.includes('.')) {
    throw new Error('Please enter a valid Mastodon server domain (e.g. mastodon.social).');
  }

  const redirectUri = `${window.location.origin}/`;
  const appRes = await fetch(`https://${instance}/api/v1/apps`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Solis',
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

  return `https://${instance}/oauth/authorize?${params.toString()}`;
}

export async function completeMastodonOAuth(
  code: string,
  returnedState: string | null,
): Promise<{ instance: string; accessToken: string }> {
  const raw = sessionStorage.getItem(OAUTH_STORAGE_KEY);
  if (!raw) throw new Error('OAuth session expired. Please try signing in again.');
  const pending = JSON.parse(raw) as PendingOAuth;
  if (returnedState && returnedState !== pending.state) {
    throw new Error('OAuth state mismatch. Please retry signing in.');
  }
  sessionStorage.removeItem(OAUTH_STORAGE_KEY);

  const tokenRes = await fetch(`https://${pending.instance}/oauth/token`, {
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
    throw new Error(`Token exchange failed on ${pending.instance} (HTTP ${tokenRes.status}).`);
  }

  const data = (await tokenRes.json()) as { access_token: string };
  return { instance: pending.instance, accessToken: data.access_token };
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

export class RestMastodonClient implements IMastodonClient {
  readonly instance: string;
  readonly mode: 'oauth' | 'public';
  private readonly token: string | null;
  private streamingBaseUrl: string | null = null;

  constructor(instance: string, accessToken: string | null) {
    this.instance = normalizeInstanceHost(instance);
    this.token = accessToken;
    this.mode = accessToken ? 'oauth' : 'public';
  }

  get isAuthenticated(): boolean {
    return Boolean(this.token);
  }

  private async requestWithMeta<T>(
    path: string,
    init?: RequestInit,
  ): Promise<{ data: T; status: number; link: string | null }> {
    const headers = new Headers(init?.headers);
    if (this.token) {
      headers.set('Authorization', `Bearer ${this.token}`);
    }
    if (!(init?.body instanceof FormData) && init?.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(`https://${this.instance}${path}`, {
      ...init,
      headers,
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
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const { data } = await this.requestWithMeta<T>(path, init);
    return data;
  }

  async getInstance(): Promise<InstanceV2> {
    try {
      const v2 = await this.request<InstanceV2>('/api/v2/instance');
      this.streamingBaseUrl = v2.configuration?.urls?.streaming ?? null;
      return v2;
    } catch {
      const v1 = await this.request<{
        uri: string;
        title: string;
        version: string;
        short_description?: string;
        description?: string;
      }>('/api/v1/instance');
      return {
        domain: v1.uri || this.instance,
        title: v1.title || this.instance,
        version: v1.version || '4.0.0',
        description: v1.short_description || v1.description || '',
      };
    }
  }

  async verifyCredentials(allowNonfunctional = true): Promise<CredentialAccount> {
    const qs = allowNonfunctional ? '?allow_nonfunctional=true' : '';
    return this.request<CredentialAccount>(`/api/v1/accounts/verify_credentials${qs}`);
  }

  async updateCredentials(patch: {
    display_name?: string;
    note?: string;
    source?: {
      privacy?: string;
      sensitive?: boolean;
      language?: string;
      quote_policy?: string;
      spoiler_field?: string;
      allow_relays?: boolean;
    };
  }): Promise<CredentialAccount> {
    return this.request<CredentialAccount>('/api/v1/accounts/update_credentials', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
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
    opts: TimelineQueryOptions & { listId?: string; tag?: string; anyTags?: string[] } = {},
  ): Promise<PaginatedResult<Status>> {
    const path = this.buildTimelinePath(kind, opts);
    const { data, link } = await this.requestWithMeta<Status[]>(path);
    const linkNext = parseNextMaxId(link);
    const isLinkOnlyPagination = kind === 'bookmarks' || kind === 'favourites';
    const nextMaxId = linkNext ?? (isLinkOnlyPagination ? null : (data[data.length - 1]?.id ?? null));
    return { items: data, nextMaxId };
  }

  async getTimeline(
    kind: 'home' | 'local' | 'federated' | 'bookmarks' | 'favourites' | 'list' | 'tag',
    opts: TimelineQueryOptions & { listId?: string; tag?: string; anyTags?: string[] } = {},
  ): Promise<Status[]> {
    const { items } = await this.getTimelinePage(kind, opts);
    return items;
  }

  getStatus(id: string): Promise<Status> {
    return this.request<Status>(`/api/v1/statuses/${encodeURIComponent(id)}`);
  }

  getStatusSource(id: string): Promise<StatusSource> {
    return this.request<StatusSource>(`/api/v1/statuses/${encodeURIComponent(id)}/source`);
  }

  getStatusContext(id: string): Promise<StatusContext> {
    return this.request<StatusContext>(`/api/v1/statuses/${encodeURIComponent(id)}/context`);
  }

  async fetchRemoteContext(host: string, remoteStatusId: string): Promise<StatusContext> {
    const cleanHost = normalizeInstanceHost(host);
    const url = `https://${cleanHost}/api/v1/statuses/${encodeURIComponent(remoteStatusId)}/context`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      throw new Error(`Remote server ${cleanHost} returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as Partial<StatusContext>;
    return {
      ancestors: Array.isArray(data.ancestors) ? data.ancestors : [],
      descendants: Array.isArray(data.descendants) ? data.descendants : [],
    };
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
    return this.request<Status>('/api/v1/statuses', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  editStatus(id: string, params: EditStatusParams): Promise<Status> {
    return this.request<Status>(`/api/v1/statuses/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(params),
    });
  }

  async deleteStatus(id: string): Promise<void> {
    await this.request(`/api/v1/statuses/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  favouriteStatus(id: string, active: boolean): Promise<Status> {
    return this.request<Status>(
      `/api/v1/statuses/${encodeURIComponent(id)}/${active ? 'favourite' : 'unfavourite'}`,
      { method: 'POST' },
    );
  }

  async reblogStatus(id: string, active: boolean): Promise<Status> {
    const res = await this.request<Status>(
      `/api/v1/statuses/${encodeURIComponent(id)}/${active ? 'reblog' : 'unreblog'}`,
      { method: 'POST' },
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

  async uploadMedia(file: File, description?: string): Promise<MediaAttachment> {
    const form = new FormData();
    form.append('file', file);
    if (description) form.append('description', description);
    const { data, status } = await this.requestWithMeta<MediaAttachment>('/api/v2/media', {
      method: 'POST',
      body: form,
    });
    // Mastodon returns 202 Accepted (url: null) while transcoding video/GIFV/large images
    if (status === 202 || !data.url) {
      let latest = data;
      for (let attempt = 0; attempt < 12; attempt++) {
        await new Promise((resolve) => window.setTimeout(resolve, Math.min(2000, 400 + attempt * 250)));
        try {
          const poll = await this.requestWithMeta<MediaAttachment>(
            `/api/v1/media/${encodeURIComponent(data.id)}`,
          );
          latest = poll.data;
          if (poll.status === 200 && latest.url) {
            return latest;
          }
        } catch {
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

  async searchAccounts(
    q: string,
    opts?: { following?: boolean; limit?: number },
  ): Promise<Account[]> {
    const trimmed = q.trim().replace(/^@/, '');
    if (!trimmed) return [];
    const query = buildQuery({
      q: trimmed,
      following: opts?.following ? true : undefined,
      limit: opts?.limit ?? 8,
    });
    try {
      return await this.request<Account[]>(`/api/v1/accounts/search${query}`);
    } catch {
      return [];
    }
  }

  getAccountStatuses(
    id: string,
    opts?: { exclude_replies?: boolean; only_media?: boolean; pinned?: boolean; max_id?: string },
  ): Promise<Status[]> {
    const query = buildQuery({
      exclude_replies: opts?.exclude_replies,
      only_media: opts?.only_media,
      pinned: opts?.pinned,
      max_id: opts?.max_id,
      limit: 25,
    });
    return this.request<Status[]>(`/api/v1/accounts/${encodeURIComponent(id)}/statuses${query}`);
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

  muteAccount(id: string, mute: boolean): Promise<Relationship> {
    return this.request<Relationship>(
      `/api/v1/accounts/${encodeURIComponent(id)}/${mute ? 'mute' : 'unmute'}`,
      { method: 'POST' },
    );
  }

  blockAccount(id: string, block: boolean): Promise<Relationship> {
    return this.request<Relationship>(
      `/api/v1/accounts/${encodeURIComponent(id)}/${block ? 'block' : 'unblock'}`,
      { method: 'POST' },
    );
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
    try {
      return await this.request<GroupedNotificationsResults>(`/api/v2/notifications${query}`);
    } catch {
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
    try {
      return await this.request<Tag[]>('/api/v1/followed_tags?limit=200');
    } catch {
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

  async getTopicsTimeline(tags: string[], opts: TimelineQueryOptions = {}): Promise<Status[]> {
    const clean = Array.from(
      new Set(tags.map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean)),
    );
    if (clean.length === 0) return [];

    // Mastodon's /api/v1/timelines/tag/:tag supports up to 4 additional tags in `any[]` (5 total per call)
    const chunks: string[][] = [];
    for (let i = 0; i < clean.length; i += 5) {
      chunks.push(clean.slice(i, i + 5));
    }

    const batches = await Promise.all(
      chunks.map((chunk) =>
        this.getTimeline('tag', {
          ...opts,
          tag: chunk[0],
          anyTags: chunk.slice(1),
          limit: opts.limit ?? 30,
        }).catch(() => [] as Status[]),
      ),
    );

    const byId = new Map<string, Status>();
    for (const list of batches) {
      for (const st of list) {
        if (!byId.has(st.id)) byId.set(st.id, st);
      }
    }

    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
  }

  async getCollections(accountId?: string): Promise<Collection[]> {
    try {
      if (accountId) {
        return await this.request<Collection[]>(`/api/v1/${encodeURIComponent(accountId)}/collections`);
      }
      return await this.request<Collection[]>('/api/v1/collections');
    } catch {
      return [];
    }
  }

  async getInCollections(accountId: string): Promise<Collection[]> {
    try {
      return await this.request<Collection[]>(`/api/v1/${encodeURIComponent(accountId)}/in_collections`);
    } catch {
      return [];
    }
  }

  getCollection(id: string): Promise<CollectionWithAccounts> {
    return this.request<CollectionWithAccounts>(`/api/v1/collections/${encodeURIComponent(id)}`);
  }

  createCollection(data: {
    name: string;
    description?: string;
    sensitive?: boolean;
    discoverable?: boolean;
  }): Promise<Collection> {
    return this.request<Collection>('/api/v1/collections', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async deleteCollection(id: string): Promise<void> {
    await this.request(`/api/v1/collections/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async addCollectionItem(collectionId: string, accountId: string): Promise<void> {
    await this.request(`/api/v1/collections/${encodeURIComponent(collectionId)}/items`, {
      method: 'POST',
      body: JSON.stringify({ account_id: accountId }),
    });
  }

  async removeCollectionItem(collectionId: string, accountId: string): Promise<void> {
    await this.request(
      `/api/v1/collections/${encodeURIComponent(collectionId)}/items/${encodeURIComponent(accountId)}`,
      { method: 'DELETE' },
    );
  }

  search(
    q: string,
    opts?: { type?: 'accounts' | 'hashtags' | 'statuses'; limit?: number },
  ): Promise<SearchResult> {
    const query = buildQuery({
      q,
      type: opts?.type,
      limit: opts?.limit ?? 10,
      resolve: this.isAuthenticated ? true : undefined,
    });
    return this.request<SearchResult>(`/api/v2/search${query}`);
  }

  async getTrendingTags(): Promise<Tag[]> {
    try {
      return await this.request<Tag[]>('/api/v1/trends/tags?limit=8');
    } catch {
      return [];
    }
  }

  async getTrendingLinks(): Promise<TrendLink[]> {
    try {
      return await this.request<TrendLink[]>('/api/v1/trends/links?limit=6');
    } catch {
      return [];
    }
  }

  async getTrendingStatuses(): Promise<Status[]> {
    try {
      return await this.request<Status[]>('/api/v1/trends/statuses?limit=15');
    } catch {
      return [];
    }
  }

  connectStream(
    stream: 'user' | 'public' | 'public:local',
    onEvent: (event: { type: 'update' | 'notification' | 'delete' | 'status.update'; payload: unknown }) => void,
  ): () => void {
    const base = (this.streamingBaseUrl ?? `wss://${this.instance}`).replace(/\/$/, '');
    const qs = new URLSearchParams({ stream });
    if (this.token) qs.set('access_token', this.token);
    let closed = false;
    let ws: WebSocket | null = null;

    try {
      ws = new WebSocket(`${base}/api/v1/streaming?${qs.toString()}`);
      ws.onmessage = (ev) => {
        if (closed) return;
        try {
          const msg = JSON.parse(String(ev.data)) as { event: string; payload: string };
          if (msg.event === 'update' || msg.event === 'notification' || msg.event === 'status.update') {
            onEvent({ type: msg.event, payload: JSON.parse(msg.payload) });
          } else if (msg.event === 'delete') {
            onEvent({ type: 'delete', payload: msg.payload });
          }
        } catch {
          // ignore malformed event
        }
      };
    } catch {
      // streaming optional
    }

    return () => {
      closed = true;
      ws?.close();
    };
  }
}
