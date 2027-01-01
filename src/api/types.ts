// Full Mastodon 5.0 (API v12) TypeScript definitions with backwards compatibility for 4.x.

export type Visibility = 'public' | 'unlisted' | 'private' | 'direct';

export type QuoteApprovalPolicy = 'public' | 'followers' | 'nobody';

export type QuoteState =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'revoked'
  | 'deleted'
  | 'unauthorized'
  | 'blocked_account'
  | 'blocked_domain'
  | 'muted_account';

export interface CustomEmoji {
  shortcode: string;
  url: string;
  static_url: string;
  visible_in_picker: boolean;
  category?: string;
}

export interface AccountField {
  name: string;
  value: string;
  verified_at: string | null;
}

/** Mastodon 5.0 (API v12) AccountState entity on CredentialAccount */
export interface AccountState {
  functional: boolean;
  confirmed?: boolean;
  approved?: boolean;
  error?: string | null;
  error_code?: string | null;
}

export interface Account {
  id: string;
  username: string;
  acct: string;
  display_name: string;
  locked: boolean;
  bot: boolean;
  discoverable?: boolean | null;
  indexable?: boolean | null;
  group?: boolean;
  created_at: string;
  note: string;
  url: string;
  uri?: string;
  avatar: string;
  avatar_static: string;
  header: string;
  header_static: string;
  followers_count: number;
  following_count: number;
  statuses_count: number;
  last_status_at?: string | null;
  noindex?: boolean | null;
  emojis: CustomEmoji[];
  roles?: Array<{ id: string; name: string; color: string }>;
  fields: AccountField[];
  moved?: Account | null;
  suspended?: boolean;
}

export interface FamiliarFollowers {
  id: string;
  accounts: Account[];
}

export interface FeaturedTag {
  id: string;
  name: string;
  url: string;
  statuses_count: string | number;
  last_status_at: string | null;
}

export interface CredentialAccount extends Account {
  source?: {
    privacy?: Visibility;
    sensitive?: boolean;
    language?: string;
    note?: string;
    fields?: Array<{ name: string; value: string }>;
    follow_requests_count?: number;
    hide_collections?: boolean;
    discoverable?: boolean;
    indexable?: boolean;
    attribution_domains?: string[];
    quote_policy?: QuoteApprovalPolicy;
  };
  /** Mastodon 5.0 (API v12) */
  state?: AccountState;
  role?: { id: string; name: string; color?: string; permissions?: string };
}

export interface MediaAttachment {
  id: string;
  type: 'unknown' | 'image' | 'gifv' | 'video' | 'audio';
  url: string;
  preview_url: string | null;
  remote_url?: string | null;
  meta?: {
    original?: { width?: number; height?: number; aspect?: number; duration?: number };
    small?: { width?: number; height?: number; aspect?: number };
    focus?: { x: number; y: number };
  };
  description: string | null;
  blurhash?: string | null;
}

export interface PollOption {
  title: string;
  votes_count: number | null;
}

export interface Poll {
  id: string;
  expires_at: string | null;
  expired: boolean;
  multiple: boolean;
  votes_count: number;
  voters_count: number | null;
  voted?: boolean;
  own_votes?: number[];
  options: PollOption[];
  emojis: CustomEmoji[];
}

export interface PreviewCardAuthor {
  name: string;
  url: string;
  account: Account | null;
}

export interface PreviewCard {
  url: string;
  title: string;
  description: string;
  type: 'link' | 'photo' | 'video' | 'rich';
  author_name?: string;
  author_url?: string;
  /** Mastodon 4.3+ author attribution */
  authors?: PreviewCardAuthor[];
  provider_name?: string;
  provider_url?: string;
  image: string | null;
  blurhash?: string | null;
  width?: number;
  height?: number;
  published_at?: string | null;
}

export interface FilterResult {
  filter: {
    id: string;
    title: string;
    context: string[];
    expires_at: string | null;
    filter_action: 'warn' | 'hide' | 'blur';
  };
  keyword_matches?: string[] | null;
  status_matches?: string[] | null;
}

export interface Quote {
  state: QuoteState;
  quoted_status?: Status | null;
  quoted_status_id?: string | null;
}

export interface QuoteApproval {
  automatic: string[];
  manual: string[];
  current_user: 'automatic' | 'manual' | 'denied' | 'unknown';
}

export interface Status {
  id: string;
  created_at: string;
  in_reply_to_id: string | null;
  in_reply_to_account_id: string | null;
  sensitive: boolean;
  spoiler_text: string;
  visibility: Visibility;
  language: string | null;
  uri: string;
  url: string | null;
  replies_count: number;
  reblogs_count: number;
  favourites_count: number;
  quotes_count?: number;
  edited_at: string | null;
  favourited?: boolean;
  reblogged?: boolean;
  muted?: boolean;
  bookmarked?: boolean;
  pinned?: boolean;
  filtered?: FilterResult[];
  content: string;
  reblog: Status | null;
  application?: { name: string; website?: string | null } | null;
  account: Account;
  media_attachments: MediaAttachment[];
  mentions: Array<{ id: string; username: string; url: string; acct: string }>;
  tags: Array<{ name: string; url: string }>;
  emojis: CustomEmoji[];
  card: PreviewCard | null;
  poll: Poll | null;
  /** Mastodon 4.4–5.0 Quote Post (FEP-044f) */
  quote?: Quote | null;
  quote_approval?: QuoteApproval;
}

export interface StatusEdit {
  content: string;
  spoiler_text: string;
  sensitive: boolean;
  created_at: string;
  account: Account;
  media_attachments: MediaAttachment[];
  emojis: CustomEmoji[];
  poll?: { options: Array<{ title: string }> } | null;
}

export interface StatusContext {
  ancestors: Status[];
  descendants: Status[];
}

export interface Relationship {
  id: string;
  following: boolean;
  showing_reblogs: boolean;
  notifying: boolean;
  followed_by: boolean;
  blocking: boolean;
  blocked_by: boolean;
  muting: boolean;
  muting_notifications: boolean;
  requested: boolean;
  requested_by?: boolean;
  domain_blocking: boolean;
  endorsed: boolean;
  note: string;
}

export type NotificationType =
  | 'mention'
  | 'status'
  | 'reblog'
  | 'follow'
  | 'follow_request'
  | 'favourite'
  | 'poll'
  | 'update'
  | 'quote'
  | 'quoted_update'
  | 'added_to_collection'
  | 'collection_update'
  | 'admin.sign_up'
  | 'admin.report'
  | 'moderation_warning'
  | 'severed_relationships';

export interface Notification {
  id: string;
  type: NotificationType;
  created_at: string;
  group_key?: string;
  account: Account;
  status?: Status | null;
  collection?: Collection | null;
}

/** Mastodon 4.3+ Grouped Notifications v2 */
export interface NotificationGroup {
  group_key: string;
  notifications_count: number;
  type: NotificationType;
  most_recent_notification_id: string;
  page_min_id?: string;
  page_max_id?: string;
  latest_page_notification_at: string;
  sample_account_ids: string[];
  status_id?: string | null;
  collection_id?: string | null;
}

export interface GroupedNotificationsResults {
  accounts: Account[];
  partial_accounts?: Array<{ id: string; acct: string; url: string; avatar: string; avatar_static: string; locked: boolean; bot: boolean }>;
  statuses: Status[];
  collections?: Collection[];
  notification_groups: NotificationGroup[];
}

export interface NotificationRequest {
  id: string;
  created_at: string;
  updated_at: string;
  account: Account;
  notifications_count: number;
  last_status?: Status | null;
}

export type NotificationPolicyRule = 'accept' | 'filter' | 'drop';

export interface NotificationPolicy {
  for_not_following: NotificationPolicyRule;
  for_not_followers: NotificationPolicyRule;
  for_new_accounts: NotificationPolicyRule;
  for_private_mentions: NotificationPolicyRule;
  for_limited_accounts: NotificationPolicyRule;
  summary?: {
    pending_requests_count: number;
    pending_notifications_count: number;
  };
}

export interface CollectionItem {
  id: string;
  state?: 'pending' | 'accepted' | 'rejected' | 'revoked' | string;
  created_at?: string;
  account_id?: string;
}

/** Mastodon 4.6 / 5.0 Collections API */
export interface Collection {
  id: string;
  uri?: string;
  url?: string;
  name: string;
  description?: string | null;
  language?: string | null;
  local?: boolean;
  sensitive?: boolean;
  discoverable?: boolean;
  item_count: number;
  items_count?: number;
  tag?: { name: string; url: string } | null;
  created_at: string;
  updated_at?: string;
  account?: Account;
  account_id?: string;
  items?: CollectionItem[];
}

export interface CollectionWithAccounts {
  collection: Collection;
  accounts: Account[];
}

export interface Translation {
  content: string;
  detected_source_language: string;
  provider: string;
  spoiler_text?: string;
  poll?: {
    id: string;
    options: Array<{ title: string }>;
  } | null;
  media_attachments?: Array<{
    id: string;
    description: string;
  }>;
}

export interface Conversation {
  id: string;
  unread: boolean;
  accounts: Account[];
  last_status: Status | null;
}

export interface List {
  id: string;
  title: string;
  replies_policy: 'followed' | 'list' | 'none';
  exclusive?: boolean;
}

export interface Tag {
  name: string;
  url: string;
  history?: Array<{ day: string; uses: string; accounts: string }>;
  following?: boolean;
}

export interface TrendLink extends PreviewCard {
  history?: Array<{ day: string; uses: string; accounts: string }>;
}

export type SuggestionSource =
  | 'staff'
  | 'past_interactions'
  | 'global'
  | 'featured'
  | 'most_followed'
  | 'most_interactions'
  | 'similar_to_recently_followed'
  | 'friends_of_friends'
  | (string & {});

export interface Suggestion {
  source: SuggestionSource;
  sources?: SuggestionSource[];
  account: Account;
}

export interface SearchResult {
  accounts: Account[];
  statuses: Status[];
  hashtags: Tag[];
}

export interface InstanceV2 {
  domain: string;
  title: string;
  version: string;
  source_url?: string;
  description: string;
  api_versions?: {
    mastodon?: number;
    [key: string]: number | undefined;
  };
  usage?: {
    users?: { active_month?: number };
  };
  thumbnail?: { url: string; blurhash?: string };
  languages?: string[];
  configuration?: {
    urls?: { streaming?: string };
    vapid?: {
      public_key?: string;
    };
    accounts?: {
      max_display_name_length?: number;
      max_note_length?: number;
      max_avatar_description_length?: number;
      max_header_description_length?: number;
      max_featured_tags?: number;
      max_pinned_statuses?: number;
      max_profile_fields?: number;
      profile_field_name_limit?: number;
      profile_field_value_limit?: number;
    };
    statuses?: {
      max_characters?: number;
      max_media_attachments?: number;
      characters_reserved_per_url?: number;
    };
    media_attachments?: {
      supported_mime_types?: string[];
      image_size_limit?: number;
      video_size_limit?: number;
    };
    polls?: {
      max_options?: number;
      max_characters_per_option?: number;
      min_expiration?: number;
      max_expiration?: number;
    };
    /** Mastodon 5.0 (API v12) collection limits */
    collections?: {
      max_collections?: number;
      max_items_per_collection?: number;
    };
    translation?: {
      enabled?: boolean;
    };
    search?: {
      enabled?: boolean;
    };
  };
  registrations?: {
    enabled: boolean;
    approval_required: boolean;
    message?: string | null;
    min_age?: number | null;
  };
}

export interface CreateStatusParams {
  status: string;
  in_reply_to_id?: string;
  quoted_status_id?: string;
  quote_approval_policy?: QuoteApprovalPolicy;
  media_ids?: string[];
  sensitive?: boolean;
  spoiler_text?: string;
  visibility?: Visibility;
  language?: string;
  scheduled_at?: string;
  poll?: {
    options: string[];
    expires_in: number;
    multiple?: boolean;
    hide_totals?: boolean;
  };
}

export interface EditStatusParams {
  status: string;
  spoiler_text?: string;
  sensitive?: boolean;
  media_ids?: string[];
  media_attributes?: Array<{ id: string; description?: string; focus?: string }>;
  quote_approval_policy?: QuoteApprovalPolicy;
  poll?: CreateStatusParams['poll'];
}

export interface StatusSource {
  id: string;
  text: string;
  spoiler_text: string;
}

export interface PaginatedResult<T> {
  items: T[];
  nextMaxId: string | null;
}

export interface TimelineQueryOptions {
  max_id?: string;
  since_id?: string;
  min_id?: string;
  limit?: number;
  local?: boolean;
  remote?: boolean;
  only_media?: boolean;
  /** Mastodon 5.0 timeline exclusions */
  exclude_reblogs?: boolean;
  exclude_replies?: boolean;
  /** Optional AbortSignal for cancelling in-flight timeline requests */
  signal?: AbortSignal;
}

export interface AuthSession {
  id: string;
  instance: string;
  accessToken: string | null;
  clientId?: string;
  clientSecret?: string;
  mode: 'oauth' | 'public' | 'demo';
  account: CredentialAccount | null;
  instanceInfo?: InstanceV2 | null;
}

export interface MastodonCapabilities {
  apiVersion: number;
  serverVersion: string;
  isMastodon5: boolean;
  groupedNotifications: boolean;
  notificationRequests: boolean;
  quoteDisplay: boolean;
  quoteAuthoring: boolean;
  mediaRedraft: boolean;
  collections: boolean;
  oauthPromptCreate: boolean;
  accountState: boolean;
  timelineExclusions: boolean;
  translation: boolean;
  fullTextSearch: boolean | null;
  maxCharacters: number;
  charactersReservedPerUrl: number;
  maxMediaAttachments: number;
  maxCollections: number;
  maxItemsPerCollection: number;
  maxPollOptions: number;
  minPollExpiration: number;
  maxPollExpiration: number;
  maxProfileFields: number;
  vapidPublicKey: string | null;
}

export type PushPolicy = 'all' | 'followed' | 'follower' | 'none';

export type PushAlertType =
  | 'mention'
  | 'quote'
  | 'quoted_update'
  | 'reblog'
  | 'favourite'
  | 'follow'
  | 'follow_request'
  | 'status'
  | 'poll'
  | 'update'
  | 'added_to_collection'
  | 'collection_update'
  | 'moderation_warning'
  | 'severed_relationships'
  | 'annual_report'
  | 'admin.sign_up'
  | 'admin.report';

export type PushAlerts = Partial<Record<PushAlertType, boolean>>;

export interface WebPushSubscription {
  id: string;
  endpoint: string;
  standard: boolean;
  alerts: PushAlerts;
  server_key: string;
  policy: PushPolicy;
}

export interface CreatePushSubscriptionParams {
  subscription: {
    endpoint: string;
    standard?: boolean;
    keys: {
      p256dh: string;
      auth: string;
    };
  };
  data?: {
    policy?: PushPolicy;
    alerts?: PushAlerts;
  };
}

export interface UpdatePushSubscriptionParams {
  data: {
    policy?: PushPolicy;
    alerts?: PushAlerts;
  };
}

export interface InstanceRule {
  id: string;
  text: string;
  hint?: string;
  translations?: Record<string, { text: string; hint?: string }>;
}

export type ReportCategory = 'spam' | 'legal' | 'violation' | 'other';

export interface ReportParams {
  account_id: string;
  comment?: string;
  category?: ReportCategory;
  forward?: boolean;
  status_ids?: string[];
  rule_ids?: string[];
}

export interface Report {
  id: string;
  action_taken: boolean;
  category: string;
  comment: string;
  forwarded: boolean;
  created_at: string;
  status_ids?: string[];
  rule_ids?: string[];
}

export interface MutedAccount extends Account {
  mute_expires_at?: string | null;
}

export interface ScheduledStatus {
  id: string;
  scheduled_at: string;
  params: Record<string, unknown>;
  media_attachments: MediaAttachment[];
}

export type FilterContext = 'home' | 'notifications' | 'public' | 'thread' | 'account';
export type FilterAction = 'warn' | 'hide' | 'blur';

export interface FilterKeyword {
  id: string;
  keyword: string;
  whole_word: boolean;
}

export interface FilterStatus {
  id: string;
  status_id: string;
}

export interface FilterV2 {
  id: string;
  title: string;
  context: FilterContext[];
  expires_at: string | null;
  filter_action: FilterAction;
  keywords: FilterKeyword[];
  statuses: FilterStatus[];
}

export interface CreateFilterParams {
  title: string;
  context: FilterContext[];
  filter_action: FilterAction;
  expires_in?: number | null;
  keywords_attributes?: Array<{ keyword: string; whole_word?: boolean }>;
}

export interface UpdateFilterParams {
  title?: string;
  context?: FilterContext[];
  filter_action?: FilterAction;
  expires_in?: number | null;
  keywords_attributes?: Array<{ id?: string; keyword?: string; whole_word?: boolean; _destroy?: boolean }>;
}

export interface UserAccountPreferences {
  'posting:default:visibility'?: Visibility;
  'posting:default:sensitive'?: boolean;
  'posting:default:language'?: string | null;
  'posting:default:quote_policy'?: QuoteApprovalPolicy;
  'reading:expand:media'?: 'default' | 'show_all' | 'hide_all';
  'reading:expand:spoilers'?: boolean;
  'reading:autoplay:gifs'?: boolean;
  [key: string]: unknown;
}

export interface UpdateCredentialsPatch {
  display_name?: string;
  note?: string;
  avatar?: File;
  avatar_description?: string;
  header?: File;
  header_description?: string;
  locked?: boolean;
  bot?: boolean;
  discoverable?: boolean;
  indexable?: boolean;
  hide_collections?: boolean;
  attribution_domains?: string[];
  fields_attributes?: Array<{ name: string; value: string }>;
  source?: {
    privacy?: Visibility;
    sensitive?: boolean;
    language?: string;
    quote_policy?: QuoteApprovalPolicy;
  };
}
