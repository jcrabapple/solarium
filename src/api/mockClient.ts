import {
  createAbortError,
  type IMastodonClient,
  type RequestOptions,
  type TopicsTimelineOptions,
} from './client';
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
  FilterContext,
  FilterKeyword,
  FilterResult,
  FilterStatus,
  FilterV2,
  GroupedNotificationsResults,
  InstanceRule,
  InstanceV2,
  List,
  MediaAttachment,
  MutedAccount,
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

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function makeAvatar(initials: string, bg1: string, bg2: string): string {
  const safeInitials = escapeXml(initials);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs><rect width="120" height="120" rx="28" fill="url(#g)"/><text x="60" y="72" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="44" fill="#fff">${safeInitials}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function makeSceneImage(title: string, subtitle: string, c1: string, c2: string, c3: string): string {
  const safeTitle = escapeXml(title);
  const safeSubtitle = escapeXml(subtitle);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 540"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="55%" stop-color="${c2}"/><stop offset="100%" stop-color="${c3}"/></linearGradient></defs><rect width="900" height="540" fill="url(#bg)"/><circle cx="690" cy="140" r="88" fill="#ffffff" fill-opacity="0.18"/><path d="M0 390 Q240 280 460 365 T900 330 L900 540 L0 540 Z" fill="#000000" fill-opacity="0.22"/><path d="M0 445 Q280 375 560 435 T900 410 L900 540 L0 540 Z" fill="#000000" fill-opacity="0.32"/><text x="48" y="458" font-family="Georgia,serif" font-size="34" fill="#ffffff" fill-opacity="0.95">${safeTitle}</text><text x="48" y="494" font-family="system-ui,sans-serif" font-size="18" fill="#ffffff" fill-opacity="0.78">${safeSubtitle}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

const DEMO_INSTANCE: InstanceV2 = {
  domain: 'solarium.demo',
  title: 'Solarium Demo Federation',
  version: '5.0.2',
  source_url: 'https://github.com/mastodon/mastodon',
  description:
    'Interactive Mastodon 5.0 (API v12) sandbox showcasing Quote Posts, Collections, Grouped Notifications v2, Notification Requests, and AccountState.',
  api_versions: { mastodon: 12 },
  usage: { users: { active_month: 14820 } },
  languages: ['en'],
  configuration: {
    statuses: {
      max_characters: 500,
      max_media_attachments: 4,
      characters_reserved_per_url: 23,
    },
    polls: {
      max_options: 4,
      max_characters_per_option: 50,
      min_expiration: 300,
      max_expiration: 2629746,
    },
    collections: {
      max_collections: 10,
      max_items_per_collection: 25,
    },
    translation: {
      enabled: true,
    },
  },
  registrations: {
    enabled: true,
    approval_required: false,
    min_age: 16,
  },
};

const ME: CredentialAccount = {
  id: 'me',
  username: 'alex',
  acct: 'alex@solarium.demo',
  display_name: 'Alex Rivera',
  locked: false,
  bot: false,
  discoverable: true,
  indexable: true,
  created_at: '2023-03-14T10:00:00Z',
  note: '<p>Design engineer &amp; open-web tinkerer. Building accessible interfaces and exploring the <a href="#tag-fediverse" class="mention hashtag">#<span>Fediverse</span></a>.</p>',
  url: 'https://solarium.demo/@alex',
  avatar: makeAvatar('AR', '#C85A32', '#6D2E46'),
  avatar_static: makeAvatar('AR', '#C85A32', '#6D2E46'),
  header: makeSceneImage('Studio Desk', 'Warm light & coffee', '#2C221E', '#7B3F2E', '#D88C6A'),
  header_static: makeSceneImage('Studio Desk', 'Warm light & coffee', '#2C221E', '#7B3F2E', '#D88C6A'),
  followers_count: 642,
  following_count: 218,
  statuses_count: 1409,
  emojis: [],
  fields: [
    { name: 'Website', value: '<a href="https://example.org" rel="me">example.org</a>', verified_at: '2025-02-01T00:00:00Z' },
    { name: 'Focus', value: 'Accessibility, Typography, Open Web', verified_at: null },
  ],
  source: {
    privacy: 'public',
    sensitive: false,
    language: 'en',
    quote_policy: 'public',
    note: 'Design engineer & open-web tinkerer. Building accessible interfaces and exploring the #Fediverse.',
    fields: [
      { name: 'Website', value: 'https://example.org' },
      { name: 'Focus', value: 'Accessibility, Typography, Open Web' },
    ],
    hide_collections: false,
    discoverable: true,
    indexable: true,
    attribution_domains: [],
  },
  state: {
    functional: true,
    confirmed: true,
    approved: true,
  },
};

const ELENA_NEW_ACCOUNT: Account = {
  id: 'elena-new',
  username: 'elena',
  acct: 'elena@typefoundry.social',
  display_name: 'Elena Rostova',
  locked: false,
  bot: false,
  discoverable: true,
  created_at: '2026-02-10T09:00:00Z',
  note: '<p>New home for my type design, editorial grid notes, and WCAG research. Same calm software energy, new server.</p>',
  url: 'https://typefoundry.social/@elena',
  avatar: makeAvatar('ER', '#3D5A80', '#293241'),
  avatar_static: makeAvatar('ER', '#3D5A80', '#293241'),
  header: makeSceneImage('Type Foundry', 'Variable fonts & readable grids', '#1D2D44', '#3E5C76', '#748CAB'),
  header_static: makeSceneImage('Type Foundry', 'Variable fonts & readable grids', '#1D2D44', '#3E5C76', '#748CAB'),
  followers_count: 2140,
  following_count: 295,
  statuses_count: 148,
  emojis: [],
  roles: [{ id: 'role-founder', name: 'Foundry Admin', color: '#4fd1a5' }],
  fields: [
    { name: 'Foundry', value: '<a href="https://typefoundry.social" rel="me">typefoundry.social</a>', verified_at: '2026-02-12T00:00:00Z' },
    { name: 'Pronouns', value: 'she/her', verified_at: null },
  ],
};

const ACCOUNTS: Record<string, Account> = {
  me: ME,
  elena: {
    id: 'elena',
    username: 'elena',
    acct: 'elena@typo.social',
    display_name: 'Elena Rostova',
    locked: true,
    bot: true,
    discoverable: true,
    created_at: '2022-11-04T08:30:00Z',
    note: '<p>Type designer &amp; WCAG specialist. Obsessed with readable line lengths, tabular numerals, and calm software.</p>',
    url: 'https://typo.social/@elena',
    avatar: makeAvatar('ER', '#3D5A80', '#293241'),
    avatar_static: makeAvatar('ER', '#3D5A80', '#293241'),
    header: makeSceneImage('Editorial Grid', 'Baselines & optical margins', '#1D2D44', '#3E5C76', '#748CAB'),
    header_static: makeSceneImage('Editorial Grid', 'Baselines & optical margins', '#1D2D44', '#3E5C76', '#748CAB'),
    followers_count: 4820,
    following_count: 312,
    statuses_count: 2910,
    emojis: [],
    roles: [{ id: 'role-mod', name: 'Moderator', color: '' }],
    moved: ELENA_NEW_ACCOUNT,
    fields: [
      { name: 'Foundry', value: '<a href="https://typo.social" rel="me">typo.social</a>', verified_at: '2025-05-12T00:00:00Z' },
      { name: 'Pronouns', value: 'she/her', verified_at: null },
    ],
  },
  'elena-new': ELENA_NEW_ACCOUNT,
  kai: {
    id: 'kai',
    username: 'kai',
    acct: 'kai@fedi.builders',
    display_name: 'Kai Takahashi',
    locked: false,
    bot: false,
    discoverable: true,
    created_at: '2022-10-29T18:10:00Z',
    note: '<p>ActivityPub protocol contributor. Working on FEP-044f Quote Posts, Collections, and Mastodon 5.0 tooling.</p>',
    url: 'https://fedi.builders/@kai',
    avatar: makeAvatar('KT', '#2D6A4F', '#1B4332'),
    avatar_static: makeAvatar('KT', '#2D6A4F', '#1B4332'),
    header: makeSceneImage('Protocol Notes', 'Federation & open standards', '#1B4332', '#40916C', '#95D5B2'),
    header_static: makeSceneImage('Protocol Notes', 'Federation & open standards', '#1B4332', '#40916C', '#95D5B2'),
    followers_count: 7310,
    following_count: 410,
    statuses_count: 5120,
    emojis: [],
    fields: [
      { name: 'Specs', value: '<a href="https://codeberg.org/fediverse/fep" rel="me">FEP Repository</a>', verified_at: '2026-01-20T00:00:00Z' },
    ],
  },
  mira: {
    id: 'mira',
    username: 'mira',
    acct: 'mira@fieldnotes.press',
    display_name: 'Mira Lindqvist',
    locked: false,
    bot: false,
    discoverable: true,
    created_at: '2023-01-12T12:00:00Z',
    note: '<p>Landscape photographer &amp; botanical illustrator. Every photo ships with thoughtful ALT text.</p>',
    url: 'https://fieldnotes.press/@mira',
    avatar: makeAvatar('ML', '#9B5DE5', '#5A189A'),
    avatar_static: makeAvatar('ML', '#9B5DE5', '#5A189A'),
    header: makeSceneImage('Nordic Dusk', 'Autumn coastal trails', '#240046', '#5A189A', '#C77DFF'),
    header_static: makeSceneImage('Nordic Dusk', 'Autumn coastal trails', '#240046', '#5A189A', '#C77DFF'),
    followers_count: 3190,
    following_count: 190,
    statuses_count: 980,
    emojis: [],
    fields: [
      { name: 'Portfolio', value: '<a href="https://fieldnotes.press" rel="me">fieldnotes.press</a>', verified_at: '2025-11-02T00:00:00Z' },
    ],
  },
  sam: {
    id: 'sam',
    username: 'sam',
    acct: 'sam@a11y.cafe',
    display_name: 'Samira Osei',
    locked: false,
    bot: false,
    discoverable: true,
    created_at: '2022-04-18T09:15:00Z',
    note: '<p>Screen-reader user, accessibility auditor, and coffee nerd. Keyboard navigation is not optional.</p>',
    url: 'https://a11y.cafe/@sam',
    avatar: makeAvatar('SO', '#B5651D', '#7F4F24'),
    avatar_static: makeAvatar('SO', '#B5651D', '#7F4F24'),
    header: makeSceneImage('A11y Café', 'Keyboard-first web apps', '#432818', '#99582A', '#DDB892'),
    header_static: makeAvatar('SO', '#B5651D', '#7F4F24'),
    followers_count: 6105,
    following_count: 540,
    statuses_count: 4230,
    emojis: [],
    fields: [
      { name: 'Checklist', value: 'WCAG 2.2 AA / AAA', verified_at: null },
    ],
  },
  devon: {
    id: 'devon',
    username: 'devon',
    acct: 'devon@indieweb.social',
    display_name: 'Devon Park',
    locked: false,
    bot: false,
    group: true,
    discoverable: true,
    created_at: '2023-07-02T14:40:00Z',
    note: '<p>RSS advocate, cozy web builder, and occasional synth musician.</p>',
    url: 'https://indieweb.social/@devon',
    avatar: makeAvatar('DP', '#0077B6', '#023E8A'),
    avatar_static: makeAvatar('DP', '#0077B6', '#023E8A'),
    header: makeSceneImage('Analog Tape', 'Warm synths & feeds', '#03045E', '#0077B6', '#90E0EF'),
    header_static: makeSceneImage('Analog Tape', 'Warm synths & feeds', '#03045E', '#0077B6', '#90E0EF'),
    followers_count: 1420,
    following_count: 380,
    statuses_count: 1765,
    emojis: [],
    fields: [],
  },
  nadia: {
    id: 'nadia',
    username: 'nadia',
    acct: 'nadia@typo.social',
    display_name: 'Nadia Sato',
    locked: false,
    bot: false,
    discoverable: true,
    created_at: '2023-05-11T10:20:00Z',
    note: '<p>Designing calm reading tools and accessible typography for the open web.</p>',
    url: 'https://typo.social/@nadia',
    avatar: makeAvatar('NS', '#3D5266', '#283847'),
    avatar_static: makeAvatar('NS', '#3D5266', '#283847'),
    header: makeSceneImage('Quiet Grids', 'Typography & reading tools', '#1E2A36', '#3D5266', '#6F89A2'),
    header_static: makeSceneImage('Quiet Grids', 'Typography & reading tools', '#1E2A36', '#3D5266', '#6F89A2'),
    followers_count: 2840,
    following_count: 310,
    statuses_count: 1120,
    emojis: [],
    fields: [],
  },
  priya: {
    id: 'priya',
    username: 'priya',
    acct: 'priya@fieldnotes.press',
    display_name: 'Priya Lal',
    locked: false,
    bot: false,
    discoverable: true,
    created_at: '2023-09-18T16:05:00Z',
    note: '<p>Field botanist sharing daily alpine sketches, moss photography, and print zines.</p>',
    url: 'https://fieldnotes.press/@priya',
    avatar: makeAvatar('PL', '#5C3A6E', '#3D244B'),
    avatar_static: makeAvatar('PL', '#5C3A6E', '#3D244B'),
    header: makeSceneImage('Alpine Flora', 'Sketches & moss studies', '#2D1A38', '#5C3A6E', '#9A6FB0'),
    header_static: makeSceneImage('Alpine Flora', 'Sketches & moss studies', '#2D1A38', '#5C3A6E', '#9A6FB0'),
    followers_count: 1960,
    following_count: 245,
    statuses_count: 740,
    emojis: [],
    fields: [],
  },
  owen: {
    id: 'owen',
    username: 'owen',
    acct: 'owen@civic.social',
    display_name: 'Owen Brooks',
    locked: false,
    bot: false,
    discoverable: true,
    created_at: '2022-12-03T08:45:00Z',
    note: '<p>Covering municipal transit, urban cycling infrastructure, and open public data.</p>',
    url: 'https://civic.social/@owen',
    avatar: makeAvatar('OB', '#6B4A2B', '#47301B'),
    avatar_static: makeAvatar('OB', '#6B4A2B', '#47301B'),
    header: makeSceneImage('Transit Atlas', 'Rails, bike lanes & civic data', '#2E1E10', '#6B4A2B', '#B58456'),
    header_static: makeSceneImage('Transit Atlas', 'Rails, bike lanes & civic data', '#2E1E10', '#6B4A2B', '#B58456'),
    followers_count: 4120,
    following_count: 490,
    statuses_count: 2340,
    emojis: [],
    fields: [],
  },
};

function createInitialData() {
  const baseQuoted: Status = {
    id: 'st-quoted-origin',
    created_at: minutesAgo(140),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://fedi.builders/users/kai/statuses/100',
    url: 'https://fedi.builders/@kai/100',
    replies_count: 14,
    reblogs_count: 42,
    favourites_count: 118,
    quotes_count: 9,
    edited_at: null,
    favourited: true,
    reblogged: false,
    bookmarked: false,
    content:
      '<p>Mastodon 5.0 bumps <code>api_versions.mastodon</code> to <strong>12</strong> — bringing OAuth <code>prompt=create</code> onboarding, <code>AccountState</code>, relay controls, Collections limits, and full FEP-044f Quote Post consent controls.</p><p>Clients can now feature-detect cleanly instead of guessing from version strings! <a href="#tag-mastodon5" class="mention hashtag">#<span>Mastodon5</span></a></p>',
    reblog: null,
    account: ACCOUNTS.kai,
    media_attachments: [],
    mentions: [],
    tags: [{ name: 'Mastodon5', url: '#tag-mastodon5' }],
    emojis: [],
    card: null,
    poll: null,
    quote: null,
    quote_approval: { automatic: ['public'], manual: [], current_user: 'automatic' },
  };

  const st1: Status = {
    id: 'st-1',
    created_at: minutesAgo(9),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://typo.social/users/elena/statuses/101',
    url: 'https://typo.social/@elena/101',
    replies_count: 3,
    reblogs_count: 19,
    favourites_count: 64,
    quotes_count: 2,
    edited_at: minutesAgo(5),
    favourited: false,
    reblogged: false,
    bookmarked: true,
    pinned: true,
    content:
      '<p>Single-column timelines read <em>dramatically</em> better when you keep the center measure around 620–660px and let the flanking rails do calm, useful work: navigation + view controls on the left, contextual thread &amp; profile inspection on the right.</p><p>Never lose your scroll position just to peek at replies. <a href="#tag-design" class="mention hashtag">#<span>Design</span></a> <a href="#tag-fediverse" class="mention hashtag">#<span>Fediverse</span></a> <a href="#tag-typography" class="mention hashtag">#<span>typography</span></a></p>',
    reblog: null,
    account: ACCOUNTS.elena,
    media_attachments: [],
    mentions: [],
    tags: [
      { name: 'Design', url: '#tag-design' },
      { name: 'Fediverse', url: '#tag-fediverse' },
      { name: 'typography', url: '#tag-typography' },
    ],
    emojis: [],
    card: null,
    poll: null,
    quote: {
      state: 'accepted',
      quoted_status: baseQuoted,
      quoted_status_id: baseQuoted.id,
    },
    quote_approval: { automatic: ['public'], manual: [], current_user: 'automatic' },
  };

  const stReply1: Status = {
    id: 'st-1-reply-1',
    created_at: minutesAgo(6),
    in_reply_to_id: 'st-1',
    in_reply_to_account_id: 'elena',
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://a11y.cafe/users/sam/statuses/1011',
    url: 'https://a11y.cafe/@sam/1011',
    replies_count: 1,
    reblogs_count: 4,
    favourites_count: 27,
    edited_at: null,
    content:
      '<p><span class="h-card"><a href="#account-elena" class="u-url mention">@<span>elena</span></a></span> Huge yes — especially when keyboard users can press <code>j</code>/<code>k</code> down the center column and hit <code>Enter</code> to inspect a thread in the right rail, then <code>Esc</code> right back to the exact post.</p>',
    reblog: null,
    account: ACCOUNTS.sam,
    media_attachments: [],
    mentions: [{ id: 'elena', username: 'elena', acct: 'elena@typo.social', url: '#account-elena' }],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };

  const stReply2: Status = {
    id: 'st-1-reply-2',
    created_at: minutesAgo(3),
    in_reply_to_id: 'st-1-reply-1',
    in_reply_to_account_id: 'sam',
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://fedi.builders/users/kai/statuses/1012',
    url: 'https://fedi.builders/@kai/1012',
    replies_count: 0,
    reblogs_count: 2,
    favourites_count: 15,
    edited_at: null,
    content:
      '<p><span class="h-card"><a href="#account-sam" class="u-url mention">@<span>sam</span></a></span> <span class="h-card"><a href="#account-elena" class="u-url mention">@<span>elena</span></a></span> Combining Elk’s editorial clarity with Phanpy’s Boosts Carousel is genuinely the sweet spot for desktop reading.</p>',
    reblog: null,
    account: ACCOUNTS.kai,
    media_attachments: [],
    mentions: [
      { id: 'sam', username: 'sam', acct: 'sam@a11y.cafe', url: '#account-sam' },
      { id: 'elena', username: 'elena', acct: 'elena@typo.social', url: '#account-elena' },
    ],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };

  // Three consecutive boosts to showcase Phanpy-style Boosts Carousel
  const boostOrigin1: Status = {
    id: 'st-b1-orig',
    created_at: minutesAgo(52),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://a11y.cafe/users/sam/statuses/201',
    url: 'https://a11y.cafe/@sam/201',
    replies_count: 6,
    reblogs_count: 58,
    favourites_count: 141,
    edited_at: null,
    content:
      '<p>Friendly reminder for web client authors: visible <code>:focus-visible</code> rings, real <code>&lt;button&gt;</code> elements, descriptive <code>ALT</code> text viewers, and respecting <code>prefers-reduced-motion</code> make your app feel 10× more polished for <em>everyone</em>. <a href="#tag-a11y" class="mention hashtag">#<span>Accessibility</span></a></p>',
    reblog: null,
    account: ACCOUNTS.sam,
    media_attachments: [],
    mentions: [],
    tags: [{ name: 'Accessibility', url: '#tag-a11y' }],
    emojis: [],
    card: null,
    poll: null,
  };

  const boostOrigin2: Status = {
    id: 'st-b2-orig',
    created_at: minutesAgo(68),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://indieweb.social/users/devon/statuses/202',
    url: 'https://indieweb.social/@devon/202',
    replies_count: 4,
    reblogs_count: 31,
    favourites_count: 92,
    edited_at: null,
    content:
      '<p>Just curated my first Mastodon <strong>Collection</strong> of independent web &amp; RSS tinkerers! Loving how consent-based discovery makes finding thoughtful voices effortless without an opaque algorithm. <a href="#tag-indieweb" class="mention hashtag">#<span>IndieWeb</span></a></p>',
    reblog: null,
    account: ACCOUNTS.devon,
    media_attachments: [],
    mentions: [],
    tags: [{ name: 'IndieWeb', url: '#tag-indieweb' }],
    emojis: [],
    card: null,
    poll: null,
  };

  const boostOrigin3: Status = {
    id: 'st-b3-orig',
    created_at: minutesAgo(95),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://fedi.builders/users/kai/statuses/203',
    url: 'https://fedi.builders/@kai/203',
    replies_count: 9,
    reblogs_count: 74,
    favourites_count: 205,
    edited_at: null,
    content:
      '<p>Tip for Mastodon 5.0 admins &amp; creators: you can now manage relay sharing preferences directly from account settings, and <code>/api/v2/instance</code> exposes exact Collection limits so clients never hit surprise validation errors.</p>',
    reblog: null,
    account: ACCOUNTS.kai,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };

  const stBoost1: Status = {
    ...boostOrigin1,
    id: 'st-boost-1',
    created_at: minutesAgo(18),
    account: ACCOUNTS.elena,
    content: '',
    reblog: boostOrigin1,
  };
  const stBoost2: Status = {
    ...boostOrigin2,
    id: 'st-boost-2',
    created_at: minutesAgo(21),
    account: ACCOUNTS.kai,
    content: '',
    reblog: boostOrigin2,
  };
  const stBoost3: Status = {
    ...boostOrigin3,
    id: 'st-boost-3',
    created_at: minutesAgo(24),
    account: ACCOUNTS.mira,
    content: '',
    reblog: boostOrigin3,
  };

  const stMedia: Status = {
    id: 'st-media',
    created_at: minutesAgo(37),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://fieldnotes.press/users/mira/statuses/301',
    url: 'https://fieldnotes.press/@mira/301',
    replies_count: 8,
    reblogs_count: 34,
    favourites_count: 186,
    edited_at: null,
    content:
      '<p>Morning light across the ridge after an overnight mist. Tap the <strong>ALT</strong> badge on either image to read the full photographic descriptions, or click an image to open the keyboard-accessible lightbox. <a href="#tag-photography" class="mention hashtag">#<span>Photography</span></a></p>',
    reblog: null,
    account: ACCOUNTS.mira,
    media_attachments: [
      {
        id: 'media-1',
        type: 'image',
        url: makeSceneImage('Amber Ridge', '06:14 — First light over pine valley', '#3D2618', '#A6522E', '#F2B880'),
        preview_url: makeSceneImage('Amber Ridge', '06:14 — First light over pine valley', '#3D2618', '#A6522E', '#F2B880'),
        description:
          'Layered mountain ridges bathed in warm amber sunrise light, with low mist drifting through the pine valley below and a pale golden sun above the right crest.',
        meta: { original: { width: 900, height: 540, aspect: 1.66 }, focus: { x: 0.2, y: 0.1 } },
      },
      {
        id: 'media-2',
        type: 'image',
        url: makeSceneImage('Fjord Mist', '06:42 — Still water & slate hills', '#14213D', '#2D4A6F', '#90B4CE'),
        preview_url: makeSceneImage('Fjord Mist', '06:42 — Still water & slate hills', '#14213D', '#2D4A6F', '#90B4CE'),
        description:
          'Cool blue-slate hills reflecting in calm coastal water under a pale morning sky, framed by soft layered silhouettes in the foreground.',
        meta: { original: { width: 900, height: 540, aspect: 1.66 }, focus: { x: -0.1, y: 0 } },
      },
    ],
    mentions: [],
    tags: [{ name: 'Photography', url: '#tag-photography' }],
    emojis: [],
    card: null,
    poll: null,
    quote_approval: { automatic: ['public'], manual: [], current_user: 'automatic' },
  };

  const stPoll: Status = {
    id: 'st-poll',
    created_at: minutesAgo(62),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://a11y.cafe/users/sam/statuses/401',
    url: 'https://a11y.cafe/@sam/401',
    replies_count: 11,
    reblogs_count: 15,
    favourites_count: 52,
    edited_at: null,
    content:
      '<p>Quick poll for desktop Mastodon folks: which feature makes the biggest difference in how calm your home timeline feels?</p>',
    reblog: null,
    account: ACCOUNTS.sam,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: {
      id: 'poll-1',
      expires_at: new Date(Date.now() + 18 * 3600_000).toISOString(),
      expired: false,
      multiple: false,
      votes_count: 348,
      voters_count: 348,
      voted: false,
      own_votes: [],
      options: [
        { title: 'Grouped Boosts Carousel (Phanpy-style)', votes_count: 146 },
        { title: 'Right-rail Thread Inspector (no scroll loss)', votes_count: 112 },
        { title: 'Grouped Notifications v2 & Requests', votes_count: 54 },
        { title: 'Native Quote Posts with consent controls', votes_count: 36 },
      ],
      emojis: [],
    },
    quote_approval: { automatic: ['followers'], manual: [], current_user: 'automatic' },
  };

  const stLinkCard: Status = {
    id: 'st-card',
    created_at: minutesAgo(88),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://fedi.builders/users/kai/statuses/501',
    url: 'https://fedi.builders/@kai/501',
    replies_count: 5,
    reblogs_count: 26,
    favourites_count: 89,
    edited_at: null,
    content:
      '<p>Wrote up a field guide on Mastodon 5.0’s API v12 upgrades — including author attribution on preview cards, Collections endpoints, and graceful fallback when federating with 4.x servers.</p>',
    reblog: null,
    account: ACCOUNTS.kai,
    media_attachments: [],
    mentions: [],
    tags: [{ name: 'Mastodon5', url: '#tag-mastodon5' }],
    emojis: [],
    card: {
      url: 'https://docs.joinmastodon.org/api/guidelines/',
      title: 'Building Calm, Future-Proof Mastodon 5.0 Clients',
      description:
        'A practical walkthrough of api_versions negotiation, FEP-044f quote states, Collections curation, and OAuth prompt=create onboarding.',
      type: 'link',
      provider_name: 'Fedi Builders Journal',
      image: makeSceneImage('API v12 Guide', 'docs.joinmastodon.org', '#1E293B', '#334155', '#64748B'),
      authors: [{ name: 'Kai Takahashi', url: 'https://fedi.builders/@kai', account: ACCOUNTS.kai }],
    },
    poll: null,
    quote_approval: { automatic: ['public'], manual: [], current_user: 'automatic' },
  };

  const stCW: Status = {
    id: 'st-cw',
    created_at: minutesAgo(115),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: true,
    spoiler_text: 'Coffee geekery + espresso dial-in notes',
    visibility: 'public',
    language: 'en',
    uri: 'https://indieweb.social/users/devon/statuses/601',
    url: 'https://indieweb.social/@devon/601',
    replies_count: 3,
    reblogs_count: 5,
    favourites_count: 41,
    edited_at: null,
    content:
      '<p>Dropped the grind two clicks finer on this washed Ethiopian natural and pulled 18g in → 40g out in 29 seconds. Tasting notes: bergamot, white peach, and zero bitterness.</p>',
    reblog: null,
    account: ACCOUNTS.devon,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    quote: {
      state: 'revoked',
      quoted_status: null,
      quoted_status_id: 'revoked-999',
    },
    quote_approval: { automatic: [], manual: [], current_user: 'denied' },
  };

  const stFiltered: Status = {
    id: 'st-filtered',
    created_at: minutesAgo(160),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://indieweb.social/users/devon/statuses/701',
    url: 'https://indieweb.social/@devon/701',
    replies_count: 1,
    reblogs_count: 3,
    favourites_count: 12,
    edited_at: null,
    filtered: [
      {
        filter: {
          id: 'flt-1',
          title: 'Spoiler-free TV chat',
          context: ['home'],
          expires_at: null,
          filter_action: 'warn',
        },
        keyword_matches: ['finale'],
      },
    ],
    content:
      '<p>Just finished the season finale and that closing synth score completely floored me. Best television writing of the year.</p>',
    reblog: null,
    account: ACCOUNTS.devon,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };

  const stSpanish: Status = {
    id: 'st-es-1',
    created_at: minutesAgo(130),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'es',
    uri: 'https://fieldnotes.press/users/mira/statuses/650',
    url: 'https://fieldnotes.press/@mira/650',
    replies_count: 2,
    reblogs_count: 9,
    favourites_count: 37,
    edited_at: null,
    content:
      '<p>Buenos días desde la costa norte — hoy la luz del amanecer sobre los pinos está espectacular. ¡Prueba el botón de traducción integrado de Mastodon!</p>',
    reblog: null,
    account: ACCOUNTS.mira,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };

  const stDm1: Status = {
    id: 'st-dm-1',
    created_at: minutesAgo(26),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'direct',
    language: 'en',
    uri: 'https://typo.social/users/elena/statuses/901',
    url: 'https://typo.social/@elena/901',
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    content:
      '<p><span class="h-card"><a href="#account-me" class="u-url mention">@<span>alex</span></a></span> Hey! Love the updated spacing on the right-rail inspector. Want to review the WCAG contrast notes later today?</p>',
    reblog: null,
    account: ACCOUNTS.elena,
    media_attachments: [],
    mentions: [{ id: 'me', username: 'alex', acct: 'alex@solarium.demo', url: '#account-me' }],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };

  const stDm2: Status = {
    id: 'st-dm-2',
    created_at: minutesAgo(210),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'direct',
    language: 'en',
    uri: 'https://fedi.builders/users/kai/statuses/902',
    url: 'https://fedi.builders/@kai/902',
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    content:
      '<p><span class="h-card"><a href="#account-me" class="u-url mention">@<span>alex</span></a></span> Heads up: we enabled LibreTranslate on the demo server so you can test inline post translation.</p>',
    reblog: null,
    account: ACCOUNTS.kai,
    media_attachments: [],
    mentions: [{ id: 'me', username: 'alex', acct: 'alex@solarium.demo', url: '#account-me' }],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };

  const statuses: Status[] = [
    st1,
    stBoost1,
    stBoost2,
    stBoost3,
    stMedia,
    stPoll,
    stLinkCard,
    stCW,
    stSpanish,
    baseQuoted,
    stFiltered,
  ];

  const stElenaA11y: Status = {
    id: 'st-elena-a11y',
    created_at: minutesAgo(190),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://typo.social/users/elena/statuses/102',
    url: 'https://typo.social/@elena/102',
    replies_count: 5,
    reblogs_count: 24,
    favourites_count: 89,
    edited_at: null,
    favourited: false,
    reblogged: false,
    bookmarked: false,
    content:
      '<p>Testing custom server role badges against both sunlit light and dusk dark surfaces: always enforce a 4.5:1 WCAG AA contrast floor and fall back to theme tokens when a color is too faint. <a href="#tag-accessibility" class="mention hashtag">#<span>accessibility</span></a> <a href="#tag-wcag" class="mention hashtag">#<span>wcag</span></a></p>',
    reblog: null,
    account: ACCOUNTS.elena,
    media_attachments: [],
    mentions: [],
    tags: [
      { name: 'accessibility', url: '#tag-accessibility' },
      { name: 'wcag', url: '#tag-wcag' },
    ],
    emojis: [],
    card: null,
    poll: null,
  };

  const stElenaNewWelcome: Status = {
    id: 'st-elena-new-1',
    created_at: minutesAgo(45),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://typefoundry.social/users/elena/statuses/1',
    url: 'https://typefoundry.social/@elena/1',
    replies_count: 2,
    reblogs_count: 8,
    favourites_count: 37,
    edited_at: null,
    favourited: false,
    reblogged: false,
    bookmarked: false,
    content:
      '<p>Settled in on <strong>typefoundry.social</strong>! All new posts on variable fonts, optical sizing, and WCAG contrast audits will land here. <a href="#tag-typography" class="mention hashtag">#<span>typography</span></a></p>',
    reblog: null,
    account: ELENA_NEW_ACCOUNT,
    media_attachments: [],
    mentions: [],
    tags: [{ name: 'typography', url: '#tag-typography' }],
    emojis: [],
    card: null,
    poll: null,
  };

  const allById = new Map<string, Status>();
  for (const s of [
    ...statuses,
    stReply1,
    stReply2,
    boostOrigin1,
    boostOrigin2,
    boostOrigin3,
    stDm1,
    stDm2,
    stElenaA11y,
    stElenaNewWelcome,
  ]) {
    allById.set(s.id, s);
  }

  const conversations: Conversation[] = [
    { id: 'conv-1', unread: true, accounts: [ACCOUNTS.elena], last_status: stDm1 },
    { id: 'conv-2', unread: false, accounts: [ACCOUNTS.kai], last_status: stDm2 },
  ];

  const contexts = new Map<string, StatusContext>([
    ['st-1', { ancestors: [], descendants: [stReply1, stReply2] }],
    ['st-1-reply-1', { ancestors: [st1], descendants: [stReply2] }],
    ['st-1-reply-2', { ancestors: [st1, stReply1], descendants: [] }],
  ]);

  const histories = new Map<string, StatusEdit[]>([
    [
      'st-1',
      [
        {
          content:
            '<p>Single-column timelines read better when you keep the center around 640px and use both sides well. <a href="#tag-design" class="mention hashtag">#<span>Design</span></a></p>',
          spoiler_text: '',
          sensitive: false,
          created_at: minutesAgo(9),
          account: ACCOUNTS.elena,
          media_attachments: [],
          emojis: [],
        },
        {
          content: st1.content,
          spoiler_text: '',
          sensitive: false,
          created_at: minutesAgo(5),
          account: ACCOUNTS.elena,
          media_attachments: [],
          emojis: [],
        },
      ],
    ],
  ]);

  const collections: Collection[] = [
    {
      id: 'col-1',
      name: 'Accessible Design & Type',
      description: 'Typographers, design engineers, and accessibility advocates building humane web software.',
      discoverable: true,
      sensitive: false,
      item_count: 3,
      created_at: minutesAgo(1440),
      account: ME,
      account_id: 'me',
      items: [
        { id: 'ci-1', account_id: 'elena', state: 'accepted', created_at: minutesAgo(1440) },
        { id: 'ci-2', account_id: 'sam', state: 'accepted', created_at: minutesAgo(1440) },
        { id: 'ci-3', account_id: 'mira', state: 'pending', created_at: minutesAgo(1200) },
      ],
    },
    {
      id: 'col-2',
      name: 'Fediverse Protocol Builders',
      description: 'Folks shipping ActivityPub FEPs, Mastodon 5.0 APIs, and open-source clients.',
      discoverable: true,
      sensitive: false,
      item_count: 2,
      created_at: minutesAgo(2880),
      account: ACCOUNTS.kai,
      account_id: 'kai',
      items: [
        { id: 'ci-4', account_id: 'kai', state: 'accepted', created_at: minutesAgo(2880) },
        { id: 'ci-5', account_id: 'devon', state: 'accepted', created_at: minutesAgo(2880) },
      ],
    },
  ];

  const lists: List[] = [
    { id: 'list-design', title: 'Design & Craft', replies_policy: 'list', exclusive: false },
    { id: 'list-fedi', title: 'Fediverse Builders', replies_policy: 'followed', exclusive: false },
  ];

  const notifRequests: NotificationRequest[] = [
    {
      id: 'nr-1',
      created_at: minutesAgo(45),
      updated_at: minutesAgo(45),
      account: ACCOUNTS.devon,
      notifications_count: 2,
      last_status: boostOrigin2,
    },
  ];

  const notifPolicy: NotificationPolicy = {
    for_not_following: 'filter',
    for_not_followers: 'accept',
    for_new_accounts: 'filter',
    for_private_mentions: 'filter',
    for_limited_accounts: 'drop',
    summary: { pending_requests_count: 1, pending_notifications_count: 2 },
  };

  return {
    statuses,
    allById,
    contexts,
    histories,
    collections,
    lists,
    conversations,
    notifRequests,
    notifPolicy,
  };
}

export class DemoMastodonClient implements IMastodonClient {
  readonly instance = 'solarium.demo';
  readonly isAuthenticated = true;
  readonly mode = 'demo' as const;

  private me: CredentialAccount = structuredClone(ME);
  private data = createInitialData();
  private relationships = new Map<string, Relationship>([
    ['elena', { id: 'elena', following: true, showing_reblogs: true, notifying: false, followed_by: true, blocking: false, blocked_by: false, muting: false, muting_notifications: false, requested: false, domain_blocking: false, endorsed: false, note: '' }],
    ['kai', { id: 'kai', following: true, showing_reblogs: true, notifying: false, followed_by: true, blocking: false, blocked_by: false, muting: false, muting_notifications: false, requested: false, domain_blocking: false, endorsed: false, note: '' }],
    ['mira', { id: 'mira', following: true, showing_reblogs: true, notifying: false, followed_by: false, blocking: false, blocked_by: false, muting: false, muting_notifications: false, requested: false, domain_blocking: false, endorsed: false, note: '' }],
    ['sam', { id: 'sam', following: true, showing_reblogs: true, notifying: false, followed_by: true, blocking: false, blocked_by: false, muting: false, muting_notifications: false, requested: false, domain_blocking: false, endorsed: false, note: '' }],
    ['devon', { id: 'devon', following: false, showing_reblogs: true, notifying: false, followed_by: false, blocking: false, blocked_by: false, muting: false, muting_notifications: false, requested: false, domain_blocking: false, endorsed: false, note: '' }],
  ]);
  private notificationsCleared = false;
  private notifMarkerId: string | null = null;
  private homeMarkerId: string | null = null;
  private followRequests: Account[] = [structuredClone(ACCOUNTS.devon)];
  private dismissedSuggestions = new Set<string>();
  private scheduledStatuses: ScheduledStatus[] = [];
  private domainBlocks: string[] = ['spam.example'];
  private filters: FilterV2[] = [
    {
      id: 'flt-demo-1',
      title: 'Spoiler / Movie Buzz',
      context: ['home', 'public'],
      expires_at: null,
      filter_action: 'warn',
      keywords: [{ id: 'kw-1', keyword: 'finale', whole_word: true }],
      statuses: [],
    },
  ];
  private filterStatusSeq = 0;
  private muteExpirations = new Map<string, string | null>();
  private pushSubscription: WebPushSubscription | null = null;
  private followedTags: Tag[] = [
    { name: 'Mastodon5', url: '#tag-mastodon5', following: true },
    { name: 'Design', url: '#tag-design', following: true },
    { name: 'Accessibility', url: '#tag-accessibility', following: true },
    { name: 'Photography', url: '#tag-photography', following: true },
    { name: 'IndieWeb', url: '#tag-indieweb', following: true },
  ];
  private uploadedMedia = new Map<string, MediaAttachment>();
  private listMembers = new Map<string, Set<string>>([
    ['list-design', new Set(['elena', 'mira', 'sam'])],
    ['list-fedi', new Set(['kai', 'devon'])],
  ]);
  private customEmojis: CustomEmoji[] = [
    {
      shortcode: 'solarium_sun',
      url: makeAvatar('☀', '#D97706', '#C85A32'),
      static_url: makeAvatar('☀', '#D97706', '#C85A32'),
      visible_in_picker: true,
      category: 'Solarium',
    },
    {
      shortcode: 'fedi_heart',
      url: makeAvatar('♥', '#E11D48', '#9D174D'),
      static_url: makeAvatar('♥', '#E11D48', '#9D174D'),
      visible_in_picker: true,
      category: 'Solarium',
    },
    {
      shortcode: 'a11y_spark',
      url: makeAvatar('✦', '#2563EB', '#1E40AF'),
      static_url: makeAvatar('✦', '#2563EB', '#1E40AF'),
      visible_in_picker: true,
      category: 'Community',
    },
    {
      shortcode: 'coffee_cup',
      url: makeAvatar('☕', '#92400E', '#451A03'),
      static_url: makeAvatar('☕', '#92400E', '#451A03'),
      visible_in_picker: true,
      category: 'Community',
    },
  ];

  private statusSeq = 0;
  private rebloggedBy = new Map<string, Account[]>();
  private favouritedBy = new Map<string, Account[]>();

  private isAccountHidden(accountId: string): boolean {
    const rel = this.relationships.get(accountId);
    return Boolean(rel?.muting || rel?.blocking);
  }

  private isStatusFromHiddenAccount(status: Status): boolean {
    return (
      this.isAccountHidden(status.account.id) ||
      Boolean(status.reblog && this.isAccountHidden(status.reblog.account.id))
    );
  }

  private getOrSeedReactionAccounts(statusId: string, kind: 'reblogs' | 'favourites'): Account[] {
    const target = this.data.allById.get(statusId);
    const actual = target ? (target.reblog ?? target) : null;
    const key = actual?.id ?? statusId;
    const store = kind === 'reblogs' ? this.rebloggedBy : this.favouritedBy;
    const existing = store.get(key);
    if (existing) return existing;

    if (!actual) {
      store.set(key, []);
      return [];
    }

    const count = kind === 'reblogs' ? actual.reblogs_count : actual.favourites_count;
    const selfReacted = Boolean(kind === 'reblogs' ? actual.reblogged : actual.favourited);
    if (count <= 0 && !selfReacted) {
      store.set(key, []);
      return [];
    }

    const pool =
      kind === 'reblogs'
        ? [ACCOUNTS.elena, ACCOUNTS.kai, ACCOUNTS.mira, ACCOUNTS.sam, ACCOUNTS.devon]
        : [ACCOUNTS.mira, ACCOUNTS.elena, ACCOUNTS.devon, ACCOUNTS.kai, ACCOUNTS.sam];
    const seeded: Account[] = [];
    if (selfReacted) {
      seeded.push(this.me);
    }
    const desired = Math.min(pool.length + (selfReacted ? 1 : 0), Math.max(count, selfReacted ? 1 : 0));
    for (const acc of pool) {
      if (seeded.length >= desired) break;
      if (acc.id === actual.account.id && pool.length > 1 && desired < pool.length) continue;
      if (!seeded.some((a) => a.id === acc.id)) {
        seeded.push(acc);
      }
    }
    for (const acc of pool) {
      if (seeded.length >= desired) break;
      if (!seeded.some((a) => a.id === acc.id)) {
        seeded.push(acc);
      }
    }
    store.set(key, seeded);
    return seeded;
  }

  private paginateAccounts(
    accounts: Account[],
    opts?: { max_id?: string; limit?: number },
  ): PaginatedResult<Account> {
    const limit = Math.max(1, opts?.limit ?? 40);
    let startIdx = 0;
    if (opts?.max_id) {
      const idx = accounts.findIndex((a) => a.id === opts.max_id);
      if (idx === -1) return { items: [], nextMaxId: null };
      startIdx = idx + 1;
    }
    const slice = accounts.slice(startIdx, startIdx + limit);
    const hasMore = startIdx + slice.length < accounts.length;
    const nextMaxId = hasMore && slice.length > 0 ? slice[slice.length - 1].id : null;
    return {
      items: structuredClone(slice),
      nextMaxId,
    };
  }

  private syncSelfReaction(statusId: string, kind: 'reblogs' | 'favourites', active: boolean): void {
    const list = this.getOrSeedReactionAccounts(statusId, kind);
    const target = this.data.allById.get(statusId);
    const key = (target?.reblog ?? target)?.id ?? statusId;
    const store = kind === 'reblogs' ? this.rebloggedBy : this.favouritedBy;
    const withoutMe = list.filter((a) => a.id !== this.me.id);
    store.set(key, active ? [this.me, ...withoutMe] : withoutMe);
  }

  async getInstance(): Promise<InstanceV2> {
    return DEMO_INSTANCE;
  }

  async verifyCredentials(): Promise<CredentialAccount> {
    return structuredClone(this.me);
  }

  async updateCredentials(patch: UpdateCredentialsPatch): Promise<CredentialAccount> {
    if (patch.display_name !== undefined) this.me.display_name = patch.display_name;
    if (patch.note !== undefined) {
      this.me.note = `<p>${patch.note}</p>`;
      this.me.source = { ...this.me.source, note: patch.note };
    }
    if (patch.avatar instanceof File) {
      const url = URL.createObjectURL(patch.avatar);
      this.me.avatar = url;
      this.me.avatar_static = url;
    }
    if (patch.header instanceof File) {
      const url = URL.createObjectURL(patch.header);
      this.me.header = url;
      this.me.header_static = url;
    }
    if (patch.locked !== undefined) this.me.locked = patch.locked;
    if (patch.bot !== undefined) this.me.bot = patch.bot;
    if (patch.discoverable !== undefined) {
      this.me.discoverable = patch.discoverable;
      this.me.source = { ...this.me.source, discoverable: patch.discoverable };
    }
    if (patch.indexable !== undefined) {
      this.me.indexable = patch.indexable;
      this.me.source = { ...this.me.source, indexable: patch.indexable };
    }
    if (patch.hide_collections !== undefined) {
      this.me.source = { ...this.me.source, hide_collections: patch.hide_collections };
    }
    if (patch.attribution_domains !== undefined) {
      this.me.source = { ...this.me.source, attribution_domains: patch.attribution_domains };
    }
    if (patch.fields_attributes) {
      this.me.fields = patch.fields_attributes
        .filter((f) => f.name.trim() || f.value.trim())
        .map((f) => ({ name: f.name, value: f.value, verified_at: null }));
      this.me.source = { ...this.me.source, fields: patch.fields_attributes };
    }
    if (patch.source) {
      this.me.source = {
        ...this.me.source,
        ...patch.source,
      };
    }
    ACCOUNTS.me = this.me;
    return structuredClone(this.me);
  }

  async deleteProfileAvatar(): Promise<CredentialAccount> {
    const fallback = makeAvatar('AR', '#C85A32', '#6D2E46');
    this.me.avatar = fallback;
    this.me.avatar_static = fallback;
    ACCOUNTS.me = this.me;
    return structuredClone(this.me);
  }

  async deleteProfileHeader(): Promise<CredentialAccount> {
    this.me.header = '';
    this.me.header_static = '';
    ACCOUNTS.me = this.me;
    return structuredClone(this.me);
  }

  async getPreferences(): Promise<UserAccountPreferences> {
    return {
      'posting:default:visibility': this.me.source?.privacy ?? 'public',
      'posting:default:sensitive': Boolean(this.me.source?.sensitive),
      'posting:default:language': this.me.source?.language ?? 'en',
      'posting:default:quote_policy': this.me.source?.quote_policy ?? 'public',
      'reading:expand:media': 'default',
      'reading:expand:spoilers': false,
      'reading:autoplay:gifs': true,
    };
  }

  async getTimeline(
    kind: 'home' | 'local' | 'federated' | 'bookmarks' | 'favourites' | 'list' | 'tag',
    opts?: TimelineQueryOptions & { listId?: string; tag?: string; anyTags?: string[] } & RequestOptions,
  ): Promise<Status[]> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    let items = [...this.data.statuses];
    if (kind === 'bookmarks') {
      items = items.filter((s) => (s.reblog ?? s).bookmarked);
    } else if (kind === 'favourites') {
      items = items.filter((s) => (s.reblog ?? s).favourited);
    } else {
      items = items.filter((s) => !this.isStatusFromHiddenAccount(s));
      if (kind === 'list') {
        const allowed = this.listMembers.get(opts?.listId ?? '') ?? new Set<string>();
        items = items.filter((s) => allowed.has((s.reblog ?? s).account.id));
      } else if (kind === 'tag' && opts?.tag) {
        const needle = opts.tag.toLowerCase();
        items = items.filter((s) =>
          (s.reblog ?? s).tags.some((t) => t.name.toLowerCase() === needle) ||
          (s.reblog ?? s).content.toLowerCase().includes(`#${needle}`),
        );
      } else if (kind === 'local') {
        items = items.filter((s) => !s.reblog);
      }
    }

    if (opts?.exclude_reblogs) items = items.filter((s) => !s.reblog);
    if (opts?.exclude_replies) items = items.filter((s) => !(s.reblog ?? s).in_reply_to_id);
    if (opts?.only_media) items = items.filter((s) => (s.reblog ?? s).media_attachments.length > 0);
    const filterContext: FilterContext =
      kind === 'local' || kind === 'federated' || kind === 'tag' ? 'public' : 'home';
    return items.map((s) => this.applyFiltersToStatus(structuredClone(s), filterContext));
  }

  async getTimelinePage(
    kind: 'home' | 'local' | 'federated' | 'bookmarks' | 'favourites' | 'list' | 'tag',
    opts?: TimelineQueryOptions & { listId?: string; tag?: string; anyTags?: string[] } & RequestOptions,
  ): Promise<PaginatedResult<Status>> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    const items = await this.getTimeline(kind, opts);
    return { items, nextMaxId: null };
  }

  async getStatus(id: string, opts?: RequestOptions): Promise<Status> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    const found = this.data.allById.get(id);
    if (!found) throw new Error('Status not found');
    return this.applyFiltersToStatus(structuredClone(found), 'thread');
  }

  async getStatusSource(id: string): Promise<StatusSource> {
    const found = this.data.allById.get(id);
    if (!found) throw new Error('Status not found');
    const plain = found.content
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>\s*<p>/gi, '\n\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .trim();
    return { id: found.id, text: plain, spoiler_text: found.spoiler_text };
  }

  async editStatus(id: string, params: EditStatusParams): Promise<Status> {
    const target = this.data.allById.get(id);
    if (!target) throw new Error('Status not found');
    const prevSnapshot: StatusEdit = {
      content: target.content,
      spoiler_text: target.spoiler_text,
      sensitive: target.sensitive,
      created_at: target.edited_at ?? target.created_at,
      account: target.account,
      media_attachments: target.media_attachments,
      emojis: target.emojis,
    };
    const escaped = params.status
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/(#[\w]+)/g, '<a href="#tag-$1" class="mention hashtag">$1</a>')
      .replace(/\n/g, '<br />');
    const now = new Date().toISOString();
    const updated = this.mutateStatus(id, (s) => {
      s.content = `<p>${escaped}</p>`;
      s.spoiler_text = params.spoiler_text ?? '';
      s.sensitive = Boolean(params.sensitive);
      s.edited_at = now;
      if (params.media_attributes) {
        for (const attr of params.media_attributes) {
          const media = s.media_attachments.find((m) => m.id === attr.id);
          if (media) {
            if (attr.description !== undefined) media.description = attr.description;
            if (attr.focus) {
              const [fx, fy] = attr.focus.split(',').map(Number);
              if (Number.isFinite(fx) && Number.isFinite(fy)) {
                media.meta = { ...media.meta, focus: { x: fx, y: fy } };
              }
            }
          }
        }
      }
    });
    const history = this.data.histories.get(id) ?? [prevSnapshot];
    history.push({
      content: updated.content,
      spoiler_text: updated.spoiler_text,
      sensitive: updated.sensitive,
      created_at: now,
      account: updated.account,
      media_attachments: updated.media_attachments,
      emojis: updated.emojis,
    });
    this.data.histories.set(id, history);
    return updated;
  }

  async getStatusContext(id: string): Promise<StatusContext> {
    const raw = structuredClone(this.data.contexts.get(id) ?? { ancestors: [], descendants: [] });
    return {
      ancestors: raw.ancestors.map((s) => this.applyFiltersToStatus(s, 'thread')),
      descendants: raw.descendants.map((s) => this.applyFiltersToStatus(s, 'thread')),
    };
  }

  private demoRemoteStatuses(): Map<string, Status> {
    const remotePart2: Status = {
      id: 'remote-typo-1012',
      created_at: minutesAgo(8),
      in_reply_to_id: '101',
      in_reply_to_account_id: 'elena',
      sensitive: false,
      spoiler_text: '',
      visibility: 'public',
      language: 'en',
      uri: 'https://typo.social/users/elena/statuses/1012',
      url: 'https://typo.social/@elena/1012',
      replies_count: 1,
      reblogs_count: 8,
      favourites_count: 39,
      edited_at: null,
      content:
        '<p>Part 2: The second win is keeping typography consistent across both the timeline and the thread rail — line height around 1.55, generous paragraph spacing, and clear OP badges so long threads stay effortless to scan.</p>',
      reblog: null,
      account: { ...ACCOUNTS.elena, acct: 'elena' },
      media_attachments: [],
      mentions: [],
      tags: [{ name: 'Design', url: '#tag-design' }],
      emojis: [],
      card: null,
      poll: null,
    };

    const remotePart3: Status = {
      id: 'remote-typo-1013',
      created_at: minutesAgo(7),
      in_reply_to_id: 'remote-typo-1012',
      in_reply_to_account_id: 'elena',
      sensitive: false,
      spoiler_text: '',
      visibility: 'public',
      language: 'en',
      uri: 'https://typo.social/users/elena/statuses/1013',
      url: 'https://typo.social/@elena/1013',
      replies_count: 0,
      reblogs_count: 12,
      favourites_count: 51,
      edited_at: null,
      content:
        '<p>Part 3: And when a multi-post thread gets deep, being able to unroll the author’s posts into a single clean article — without repeated headers or action bars — turns Mastodon into a genuinely pleasant reading surface.</p>',
      reblog: null,
      account: { ...ACCOUNTS.elena, acct: 'elena' },
      media_attachments: [],
      mentions: [],
      tags: [{ name: 'Fediverse', url: '#tag-fediverse' }],
      emojis: [],
      card: null,
      poll: null,
    };

    const remoteMiraReply: Status = {
      id: 'remote-typo-1014',
      created_at: minutesAgo(4),
      in_reply_to_id: '101',
      in_reply_to_account_id: 'elena',
      sensitive: false,
      spoiler_text: '',
      visibility: 'public',
      language: 'en',
      uri: 'https://fieldnotes.press/users/mira/statuses/8801',
      url: 'https://fieldnotes.press/@mira/8801',
      replies_count: 0,
      reblogs_count: 1,
      favourites_count: 11,
      edited_at: null,
      content:
        '<p><span class="h-card"><a href="#account-elena" class="u-url mention">@<span>elena</span></a></span> Catching missing replies directly from the origin server is such a lifesaver for smaller instances!</p>',
      reblog: null,
      account: ACCOUNTS.mira,
      media_attachments: [],
      mentions: [{ id: 'elena', username: 'elena', acct: 'elena', url: '#account-elena' }],
      tags: [],
      emojis: [],
      card: null,
      poll: null,
    };

    return new Map<string, Status>([
      [remotePart2.uri, remotePart2],
      [remotePart3.uri, remotePart3],
      [remoteMiraReply.uri, remoteMiraReply],
    ]);
  }

  async fetchRemoteContext(
    host: string,
    remoteStatusId: string,
    opts?: RequestOptions,
  ): Promise<StatusContext> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    if (host.toLowerCase() === 'typo.social' && remoteStatusId === '101') {
      const existingReply1 = this.data.allById.get('st-1-reply-1');
      const remotes = Array.from(this.demoRemoteStatuses().values());
      return {
        ancestors: [],
        descendants: [
          ...(existingReply1
            ? [{ ...structuredClone(existingReply1), id: 'remote-dup-1011', in_reply_to_id: '101' }]
            : []),
          ...remotes,
        ],
      };
    }
    return { ancestors: [], descendants: [] };
  }

  async resolveStatus(urlOrUri: string): Promise<Status | null> {
    const clean = urlOrUri.trim().replace(/\/+$/, '').toLowerCase();
    for (const st of this.data.allById.values()) {
      if (
        st.uri.replace(/\/+$/, '').toLowerCase() === clean ||
        (st.url && st.url.replace(/\/+$/, '').toLowerCase() === clean)
      ) {
        return structuredClone(st);
      }
    }
    for (const remote of this.demoRemoteStatuses().values()) {
      if (
        remote.uri.replace(/\/+$/, '').toLowerCase() === clean ||
        (remote.url && remote.url.replace(/\/+$/, '').toLowerCase() === clean)
      ) {
        const imported: Status = {
          ...structuredClone(remote),
          id: `imported-${remote.id}`,
          account:
            Object.values(ACCOUNTS).find((a) => a.username === remote.account.username) ??
            remote.account,
        };
        this.data.allById.set(imported.id, imported);
        return structuredClone(imported);
      }
    }
    return null;
  }

  async resolveAccount(acctOrUrl: string): Promise<Account | null> {
    const clean = acctOrUrl.trim().replace(/^@/, '').replace(/\/+$/, '').toLowerCase();
    const match = Object.values(ACCOUNTS).find(
      (a) =>
        a.acct.toLowerCase() === clean ||
        a.username.toLowerCase() === clean ||
        a.url.replace(/\/+$/, '').toLowerCase() === clean,
    );
    return match ? structuredClone(match) : null;
  }

  async getStatusHistory(id: string): Promise<StatusEdit[]> {
    const edits = this.data.histories.get(id);
    if (edits) return structuredClone(edits);
    const st = this.data.allById.get(id);
    if (!st) return [];
    return [
      {
        content: st.content,
        spoiler_text: st.spoiler_text,
        sensitive: st.sensitive,
        created_at: st.created_at,
        account: st.account,
        media_attachments: st.media_attachments,
        emojis: st.emojis,
      },
    ];
  }

  async getStatusRebloggedBy(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Account>> {
    const list = this.getOrSeedReactionAccounts(id, 'reblogs');
    return this.paginateAccounts(list, opts);
  }

  async getStatusFavouritedBy(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Account>> {
    const list = this.getOrSeedReactionAccounts(id, 'favourites');
    return this.paginateAccounts(list, opts);
  }

  async getStatusQuotes(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Status>> {
    const target = this.data.allById.get(id);
    const key = (target?.reblog ?? target)?.id ?? id;
    const quoting = Array.from(this.data.allById.values())
      .reverse()
      .filter((s) => {
        if (s.reblog) return false;
        const quotedId = s.quote?.quoted_status_id ?? s.quote?.quoted_status?.id;
        return quotedId === key && s.quote?.state === 'accepted';
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const limit = Math.max(1, opts?.limit ?? 40);
    let startIdx = 0;
    if (opts?.max_id) {
      const idx = quoting.findIndex((s) => s.id === opts.max_id);
      if (idx === -1) return { items: [], nextMaxId: null };
      startIdx = idx + 1;
    }
    const slice = quoting.slice(startIdx, startIdx + limit);
    const hasMore = startIdx + slice.length < quoting.length;
    const nextMaxId = hasMore && slice.length > 0 ? slice[slice.length - 1].id : null;
    return {
      items: structuredClone(slice),
      nextMaxId,
    };
  }

  async createStatus(params: CreateStatusParams): Promise<Status> {
    this.statusSeq += 1;
    const id = `st-new-${Date.now()}-${this.statusSeq}`;
    const escaped = params.status
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/(#[\w]+)/g, '<a href="#tag-$1" class="mention hashtag">$1</a>')
      .replace(/\n/g, '<br />');

    const quotedTarget = params.quoted_status_id ? this.data.allById.get(params.quoted_status_id) : null;
    const media = (params.media_ids ?? [])
      .map((mid) => this.uploadedMedia.get(mid))
      .filter((m): m is MediaAttachment => Boolean(m));

    const created: Status = {
      id,
      created_at: new Date().toISOString(),
      in_reply_to_id: params.in_reply_to_id ?? null,
      in_reply_to_account_id: null,
      sensitive: Boolean(params.sensitive),
      spoiler_text: params.spoiler_text ?? '',
      visibility: params.visibility ?? 'public',
      language: params.language ?? 'en',
      uri: `https://solarium.demo/users/alex/statuses/${id}`,
      url: `https://solarium.demo/@alex/${id}`,
      replies_count: 0,
      reblogs_count: 0,
      favourites_count: 0,
      quotes_count: 0,
      edited_at: null,
      favourited: false,
      reblogged: false,
      bookmarked: false,
      content: `<p>${escaped}</p>`,
      reblog: null,
      account: this.me,
      media_attachments: media,
      mentions: [],
      tags: Array.from(params.status.matchAll(/#(\w+)/g)).map((m) => ({
        name: m[1],
        url: `#tag-${m[1].toLowerCase()}`,
      })),
      emojis: [],
      card: null,
      poll: params.poll
        ? {
            id: `poll-${Date.now()}`,
            expires_at: new Date(Date.now() + params.poll.expires_in * 1000).toISOString(),
            expired: false,
            multiple: Boolean(params.poll.multiple),
            votes_count: 0,
            voters_count: 0,
            voted: false,
            own_votes: [],
            options: params.poll.options.map((title) => ({ title, votes_count: 0 })),
            emojis: [],
          }
        : null,
      quote: quotedTarget
        ? {
            state: 'accepted',
            quoted_status: quotedTarget,
            quoted_status_id: quotedTarget.id,
          }
        : null,
      quote_approval: {
        automatic: params.quote_approval_policy === 'nobody' ? [] : [params.quote_approval_policy ?? 'public'],
        manual: [],
        current_user: params.quote_approval_policy === 'nobody' ? 'denied' : 'automatic',
      },
    };

    this.me.statuses_count += 1;
    this.data.allById.set(id, created);

    if (params.visibility === 'direct') {
      const recipients = Object.values(ACCOUNTS).filter(
        (a) =>
          a.id !== 'me' &&
          (params.status.toLowerCase().includes(`@${a.acct.toLowerCase()}`) ||
            params.status.toLowerCase().includes(`@${a.username.toLowerCase()}`)),
      );
      if (recipients.length > 0) {
        const existing = this.data.conversations.find((c) =>
          c.accounts.some((a) => recipients.some((r) => r.id === a.id)),
        );
        if (existing) {
          existing.last_status = created;
          existing.unread = false;
        } else {
          this.data.conversations.unshift({
            id: `conv-${Date.now()}`,
            unread: false,
            accounts: recipients,
            last_status: created,
          });
        }
      }
    }

    if (params.in_reply_to_id) {
      const parent = this.data.allById.get(params.in_reply_to_id);
      if (parent) {
        parent.replies_count += 1;
        const ctx = this.data.contexts.get(parent.id) ?? { ancestors: [], descendants: [] };
        ctx.descendants.push(created);
        this.data.contexts.set(parent.id, ctx);
        for (const anc of ctx.ancestors) {
          const ancCtx = this.data.contexts.get(anc.id) ?? { ancestors: [], descendants: [] };
          ancCtx.descendants.push(created);
          this.data.contexts.set(anc.id, ancCtx);
        }
        this.data.contexts.set(created.id, {
          ancestors: [...ctx.ancestors, parent],
          descendants: [],
        });
      }
    } else {
      this.data.statuses.unshift(created);
    }

    if (quotedTarget) {
      quotedTarget.quotes_count = (quotedTarget.quotes_count ?? 0) + 1;
    }

    return structuredClone(created);
  }

  async scheduleStatus(
    params: CreateStatusParams & { scheduled_at: string },
  ): Promise<ScheduledStatus> {
    const media = (params.media_ids ?? [])
      .map((mid) => this.uploadedMedia.get(mid))
      .filter((m): m is MediaAttachment => Boolean(m));
    const item: ScheduledStatus = {
      id: `sched-${Date.now()}-${this.scheduledStatuses.length + 1}-${Math.random().toString(36).slice(2, 6)}`,
      scheduled_at: params.scheduled_at,
      params: {
        text: params.status,
        visibility: params.visibility ?? 'public',
        spoiler_text: params.spoiler_text ?? null,
        sensitive: Boolean(params.sensitive),
        language: params.language ?? 'en',
        in_reply_to_id: params.in_reply_to_id ?? null,
        quoted_status_id: params.quoted_status_id ?? null,
        quote_approval_policy: params.quote_approval_policy ?? 'public',
        poll: params.poll ?? null,
      },
      media_attachments: media,
    };
    this.scheduledStatuses.unshift(item);
    return structuredClone(item);
  }

  async getScheduledStatuses(
    opts?: { max_id?: string; limit?: number } & RequestOptions,
  ): Promise<PaginatedResult<ScheduledStatus>> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    const limit = opts?.limit ?? 20;
    let startIdx = 0;
    if (opts?.max_id) {
      const idx = this.scheduledStatuses.findIndex((s) => s.id === opts.max_id);
      startIdx = idx >= 0 ? idx + 1 : this.scheduledStatuses.length;
    }
    const slice = this.scheduledStatuses.slice(startIdx, startIdx + limit);
    const hasMore = startIdx + limit < this.scheduledStatuses.length;
    return {
      items: structuredClone(slice),
      nextMaxId: hasMore && slice.length > 0 ? slice[slice.length - 1].id : null,
    };
  }

  async updateScheduledStatus(id: string, scheduledAt: string): Promise<ScheduledStatus> {
    const found = this.scheduledStatuses.find((s) => s.id === id);
    if (!found) throw new Error('Scheduled post not found');
    found.scheduled_at = scheduledAt;
    return structuredClone(found);
  }

  async deleteScheduledStatus(id: string): Promise<void> {
    this.scheduledStatuses = this.scheduledStatuses.filter((s) => s.id !== id);
  }

  async deleteStatus(id: string, opts?: { deleteMedia?: boolean }): Promise<Status> {
    const existing =
      this.data.allById.get(id) ?? this.data.statuses.find((s) => s.id === id) ?? null;
    if (!existing) throw new Error('Status not found');
    const deleted = structuredClone(existing);
    if (opts?.deleteMedia === false) {
      for (const att of deleted.media_attachments) {
        if (!this.uploadedMedia.has(att.id)) {
          this.uploadedMedia.set(att.id, structuredClone(att));
        }
      }
    } else {
      for (const att of deleted.media_attachments) {
        this.uploadedMedia.delete(att.id);
      }
    }
    this.data.statuses = this.data.statuses.filter((s) => s.id !== id);
    this.data.allById.delete(id);
    return deleted;
  }

  private mutateStatus(id: string, fn: (st: Status) => void): Status {
    const target = this.data.allById.get(id);
    if (!target) throw new Error('Status not found');
    const actual = target.reblog ?? target;
    fn(actual);
    for (const s of this.data.statuses) {
      if (s.id === actual.id) fn(s);
      if (s.reblog?.id === actual.id) fn(s.reblog);
    }
    return structuredClone(actual);
  }

  async favouriteStatus(id: string, active: boolean): Promise<Status> {
    this.getOrSeedReactionAccounts(id, 'favourites');
    const updated = this.mutateStatus(id, (s) => {
      if (Boolean(s.favourited) === active) return;
      s.favourited = active;
      s.favourites_count = Math.max(0, s.favourites_count + (active ? 1 : -1));
    });
    this.syncSelfReaction(updated.id, 'favourites', active);
    return updated;
  }

  async reblogStatus(id: string, active: boolean, _visibility?: Visibility): Promise<Status> {
    this.getOrSeedReactionAccounts(id, 'reblogs');
    const updated = this.mutateStatus(id, (s) => {
      if (Boolean(s.reblogged) === active) return;
      s.reblogged = active;
      s.reblogs_count = Math.max(0, s.reblogs_count + (active ? 1 : -1));
    });
    this.syncSelfReaction(updated.id, 'reblogs', active);
    return updated;
  }

  async bookmarkStatus(id: string, active: boolean): Promise<Status> {
    return this.mutateStatus(id, (s) => {
      s.bookmarked = active;
    });
  }

  async muteStatus(id: string, mute: boolean): Promise<Status> {
    return this.mutateStatus(id, (s) => {
      s.muted = mute;
    });
  }

  async translateStatus(id: string): Promise<Translation> {
    const found = this.data.allById.get(id);
    if (!found) throw new Error('Status not found');
    const actual = found.reblog ?? found;
    if (actual.id === 'st-es-1') {
      return {
        content:
          '<p>Good morning from the north coast — today the sunrise light over the pines is spectacular. Try Mastodon’s built-in translation button!</p>',
        detected_source_language: 'es',
        provider: 'LibreTranslate (Demo)',
      };
    }
    return {
      content: actual.content,
      detected_source_language: actual.language ?? 'auto',
      provider: 'LibreTranslate (Demo)',
      spoiler_text: actual.spoiler_text || undefined,
    };
  }

  async votePoll(pollId: string, choices: number[]): Promise<Poll> {
    for (const s of this.data.allById.values()) {
      if (s.poll?.id === pollId) {
        s.poll.voted = true;
        s.poll.own_votes = choices;
        s.poll.votes_count += choices.length;
        s.poll.voters_count = (s.poll.voters_count ?? 0) + 1;
        for (const c of choices) {
          if (s.poll.options[c]) {
            s.poll.options[c].votes_count = (s.poll.options[c].votes_count ?? 0) + 1;
          }
        }
        return structuredClone(s.poll);
      }
    }
    throw new Error('Poll not found');
  }

  async uploadMedia(
    file: File,
    description?: string,
    opts?: { signal?: AbortSignal },
  ): Promise<MediaAttachment> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    const id = `media-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const url = URL.createObjectURL(file);
    const att: MediaAttachment = {
      id,
      type: file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'image',
      url,
      preview_url: url,
      description: description ?? null,
    };
    this.uploadedMedia.set(id, att);
    return att;
  }

  async updateMedia(
    id: string,
    patch: string | { description?: string; focus?: string },
  ): Promise<MediaAttachment> {
    const existing = this.uploadedMedia.get(id);
    if (!existing) throw new Error('Media not found');
    const opts = typeof patch === 'string' ? { description: patch } : patch;
    let meta = existing.meta;
    if (opts.focus) {
      const [fx, fy] = opts.focus.split(',').map(Number);
      if (Number.isFinite(fx) && Number.isFinite(fy)) {
        meta = { ...meta, focus: { x: fx, y: fy } };
      }
    }
    const updated: MediaAttachment = {
      ...existing,
      description: opts.description !== undefined ? opts.description : existing.description,
      meta,
    };
    this.uploadedMedia.set(id, updated);
    return updated;
  }

  async deleteMedia(id: string): Promise<void> {
    this.uploadedMedia.delete(id);
  }

  async getCustomEmojis(): Promise<CustomEmoji[]> {
    return structuredClone(this.customEmojis);
  }

  async getAccount(id: string): Promise<Account> {
    const acc = ACCOUNTS[id] ?? Object.values(ACCOUNTS).find((a) => a.acct === id || a.username === id);
    if (!acc) throw new Error('Account not found');
    return structuredClone(acc);
  }

  private getSocialGraphAccounts(id: string, kind: 'following' | 'followers'): Account[] {
    const targetId = ACCOUNTS[id]?.id ?? id;
    if (targetId === 'me') {
      return Object.values(ACCOUNTS).filter((a) =>
        a.id !== 'me' &&
        (kind === 'following'
          ? Boolean(this.relationships.get(a.id)?.following)
          : Boolean(this.relationships.get(a.id)?.followed_by)),
      );
    }

    const demoGraph: Record<string, { following: string[]; followers: string[] }> = {
      elena: {
        following: ['kai', 'mira', 'sam', 'elena-new'],
        followers: ['kai', 'mira', 'sam', 'devon'],
      },
      'elena-new': {
        following: ['kai', 'mira', 'sam'],
        followers: ['elena', 'kai', 'mira', 'sam'],
      },
      kai: {
        following: ['elena', 'sam', 'devon'],
        followers: ['elena', 'mira', 'sam', 'devon'],
      },
      mira: {
        following: ['elena', 'kai', 'devon'],
        followers: ['elena', 'kai', 'sam'],
      },
      sam: {
        following: ['elena', 'kai', 'mira'],
        followers: ['elena', 'kai', 'mira', 'devon'],
      },
      devon: {
        following: ['elena', 'kai', 'sam', 'mira'],
        followers: ['kai', 'mira', 'elena'],
      },
    };

    const entry = demoGraph[targetId];
    if (!entry) return [];

    const ids = [...entry[kind]];
    const rel = this.relationships.get(targetId);
    if (kind === 'followers' && rel?.following) {
      ids.push('me');
    } else if (kind === 'following' && rel?.followed_by) {
      ids.push('me');
    }

    const seen = new Set<string>();
    const result: Account[] = [];
    for (const accId of ids) {
      if (accId === targetId || seen.has(accId)) continue;
      const acc = accId === 'me' ? this.me : ACCOUNTS[accId];
      if (!acc) continue;
      seen.add(accId);
      result.push(acc);
    }
    return result;
  }

  async getFollowingPage(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Account>> {
    const list = this.getSocialGraphAccounts(id, 'following');
    return this.paginateAccounts(list, opts);
  }

  async getFollowersPage(
    id: string,
    opts?: { max_id?: string; limit?: number },
  ): Promise<PaginatedResult<Account>> {
    const list = this.getSocialGraphAccounts(id, 'followers');
    return this.paginateAccounts(list, opts);
  }

  async getFollowing(id = 'me', limit = 80): Promise<Account[]> {
    const page = await this.getFollowingPage(id, { limit });
    return page.items;
  }

  async getFollowers(id = 'me', limit = 80): Promise<Account[]> {
    const page = await this.getFollowersPage(id, { limit });
    return page.items;
  }

  async searchAccounts(
    q: string,
    opts?: { following?: boolean; limit?: number } & RequestOptions,
  ): Promise<Account[]> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    const needle = q.trim().replace(/^@/, '').toLowerCase();
    if (!needle) return [];
    let list = Object.values(ACCOUNTS).filter((a) => a.id !== 'me');
    if (opts?.following) {
      list = list.filter((a) => this.relationships.get(a.id)?.following);
    }
    return list
      .filter(
        (a) =>
          a.username.toLowerCase().includes(needle) ||
          a.acct.toLowerCase().includes(needle) ||
          a.display_name.toLowerCase().includes(needle),
      )
      .slice(0, opts?.limit ?? 8)
      .map((a) => structuredClone(a));
  }

  async getAccountStatuses(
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
      throw createAbortError();
    }
    let items = Array.from(this.data.allById.values()).filter(
      (s) => !s.reblog && s.account.id === id,
    );
    if (opts?.pinned) {
      items = items.filter((s) => Boolean(s.pinned));
    }
    if (opts?.exclude_replies) items = items.filter((s) => !s.in_reply_to_id);
    if (opts?.only_media) items = items.filter((s) => s.media_attachments.length > 0);
    if (opts?.tagged) {
      const targetTag = opts.tagged.trim().replace(/^#/, '').toLowerCase();
      if (targetTag) {
        items = items.filter(
          (s) =>
            s.tags.some((t) => t.name.toLowerCase() === targetTag) ||
            s.content.toLowerCase().includes(`#${targetTag}`),
        );
      }
    }
    if (opts?.max_id) {
      const idx = items.findIndex((s) => s.id === opts.max_id);
      items = idx >= 0 ? items.slice(idx + 1) : [];
    }
    return items.slice(0, 25).map((s) => this.applyFiltersToStatus(structuredClone(s), 'account'));
  }

  async getFamiliarFollowers(ids: string[]): Promise<FamiliarFollowers[]> {
    const mapById: Record<string, Account[]> = {
      elena: [ACCOUNTS.kai, ACCOUNTS.mira, ACCOUNTS.sam, ACCOUNTS.devon],
      'elena-new': [ACCOUNTS.kai, ACCOUNTS.sam],
      kai: [ACCOUNTS.elena, ACCOUNTS.sam],
      mira: [ACCOUNTS.elena, ACCOUNTS.kai],
      sam: [ACCOUNTS.elena, ACCOUNTS.kai, ACCOUNTS.mira],
      devon: [ACCOUNTS.kai],
    };
    return ids.map((id) => ({
      id,
      accounts: (mapById[id] ?? []).map((a) => structuredClone(a)),
    }));
  }

  async getFeaturedTags(id: string): Promise<FeaturedTag[]> {
    const tagsById: Record<string, FeaturedTag[]> = {
      elena: [
        { id: 'ft-1', name: 'typography', url: '#tag-typography', statuses_count: '42', last_status_at: minutesAgo(9) },
        { id: 'ft-2', name: 'accessibility', url: '#tag-accessibility', statuses_count: '28', last_status_at: minutesAgo(190) },
        { id: 'ft-3', name: 'wcag', url: '#tag-wcag', statuses_count: '19', last_status_at: minutesAgo(190) },
      ],
      'elena-new': [
        { id: 'ft-4', name: 'typography', url: '#tag-typography', statuses_count: '12', last_status_at: minutesAgo(45) },
      ],
      kai: [
        { id: 'ft-5', name: 'Mastodon5', url: '#tag-mastodon5', statuses_count: '34', last_status_at: minutesAgo(140) },
      ],
      sam: [
        { id: 'ft-6', name: 'Accessibility', url: '#tag-accessibility', statuses_count: '51', last_status_at: minutesAgo(52) },
      ],
    };
    return structuredClone(tagsById[id] ?? []);
  }

  async getEndorsements(id?: string): Promise<Account[]> {
    if (!id || id === 'me') {
      return Object.values(ACCOUNTS)
        .filter((a) => a.id !== 'me' && this.relationships.get(a.id)?.endorsed)
        .map((a) => structuredClone(a));
    }
    const endorsementsById: Record<string, Account[]> = {
      elena: [ACCOUNTS.kai, ACCOUNTS.sam],
      'elena-new': [ACCOUNTS.kai, ACCOUNTS.sam],
      kai: [ACCOUNTS.elena, ACCOUNTS.mira],
    };
    return (endorsementsById[id] ?? []).map((a) => structuredClone(a));
  }

  async endorseAccount(id: string, endorse: boolean): Promise<Relationship> {
    const rel = (await this.getRelationships([id]))[0];
    const next: Relationship = { ...rel, endorsed: endorse };
    this.relationships.set(id, next);
    return next;
  }

  async getRelationships(ids: string[]): Promise<Relationship[]> {
    return ids.map(
      (id) =>
        this.relationships.get(id) ?? {
          id,
          following: false,
          showing_reblogs: true,
          notifying: false,
          followed_by: false,
          blocking: false,
          blocked_by: false,
          muting: false,
          muting_notifications: false,
          requested: false,
          domain_blocking: false,
          endorsed: false,
          note: '',
        },
    );
  }

  async followAccount(
    id: string,
    follow: boolean,
    opts?: { reblogs?: boolean; notify?: boolean },
  ): Promise<Relationship> {
    const rel = (await this.getRelationships([id]))[0];
    const next: Relationship = {
      ...rel,
      following: follow,
      showing_reblogs: follow && opts?.reblogs !== undefined ? opts.reblogs : rel.showing_reblogs,
      notifying: follow && opts?.notify !== undefined ? opts.notify : follow ? rel.notifying : false,
    };
    this.relationships.set(id, next);
    return next;
  }

  async setAccountNote(id: string, comment: string): Promise<Relationship> {
    const rel = (await this.getRelationships([id]))[0];
    const next: Relationship = { ...rel, note: comment };
    this.relationships.set(id, next);
    return next;
  }

  async muteAccount(
    id: string,
    mute: boolean,
    opts?: { notifications?: boolean; duration?: number },
  ): Promise<Relationship> {
    const rel = (await this.getRelationships([id]))[0];
    const next = {
      ...rel,
      muting: mute,
      muting_notifications: mute ? (opts?.notifications ?? true) : false,
    };
    this.relationships.set(id, next);
    if (mute) {
      this.muteExpirations.set(
        id,
        opts?.duration && opts.duration > 0
          ? new Date(Date.now() + opts.duration * 1000).toISOString()
          : null,
      );
    } else {
      this.muteExpirations.delete(id);
    }
    return next;
  }

  async blockAccount(id: string, block: boolean): Promise<Relationship> {
    const rel = (await this.getRelationships([id]))[0];
    const next = { ...rel, blocking: block, following: block ? false : rel.following };
    this.relationships.set(id, next);
    return next;
  }

  async getFollowRequests(): Promise<PaginatedResult<Account>> {
    return { items: structuredClone(this.followRequests), nextMaxId: null };
  }

  async authorizeFollowRequest(id: string): Promise<Relationship> {
    this.followRequests = this.followRequests.filter((a) => a.id !== id);
    const rel = (await this.getRelationships([id]))[0];
    const next = { ...rel, followed_by: true, requested_by: false };
    this.relationships.set(id, next);
    return next;
  }

  async rejectFollowRequest(id: string): Promise<Relationship> {
    this.followRequests = this.followRequests.filter((a) => a.id !== id);
    const rel = (await this.getRelationships([id]))[0];
    const next = { ...rel, requested_by: false };
    this.relationships.set(id, next);
    return next;
  }

  async getBlocks(): Promise<PaginatedResult<Account>> {
    const items = Object.values(ACCOUNTS)
      .filter((a) => a.id !== 'me' && this.relationships.get(a.id)?.blocking)
      .map((a) => structuredClone(a));
    return { items, nextMaxId: null };
  }

  async getMutes(): Promise<PaginatedResult<MutedAccount>> {
    const items = Object.values(ACCOUNTS)
      .filter((a) => a.id !== 'me' && this.relationships.get(a.id)?.muting)
      .map((a) => ({
        ...structuredClone(a),
        mute_expires_at: this.muteExpirations.get(a.id) ?? null,
      }));
    return { items, nextMaxId: null };
  }

  async getDomainBlocks(): Promise<PaginatedResult<string>> {
    return { items: [...this.domainBlocks], nextMaxId: null };
  }

  async blockDomain(domain: string): Promise<void> {
    const clean = domain.trim().toLowerCase();
    if (clean && !this.domainBlocks.includes(clean)) {
      this.domainBlocks.unshift(clean);
    }
  }

  async unblockDomain(domain: string): Promise<void> {
    const clean = domain.trim().toLowerCase();
    this.domainBlocks = this.domainBlocks.filter((d) => d !== clean);
  }

  async getInstanceRules(): Promise<InstanceRule[]> {
    return [
      { id: '1', text: 'Be respectful; no harassment, dogpiling, or hate speech.' },
      { id: '2', text: 'Use content warnings for sensitive media or spoilers.' },
      { id: '3', text: 'No spam, scams, or automated scraping.' },
    ];
  }

  async createReport(params: ReportParams): Promise<Report> {
    return {
      id: `rep-${Date.now()}`,
      action_taken: false,
      category: params.category ?? 'other',
      comment: params.comment ?? '',
      forwarded: Boolean(params.forward),
      created_at: new Date().toISOString(),
      status_ids: params.status_ids,
      rule_ids: params.rule_ids,
    };
  }

  async getFilters(): Promise<FilterV2[]> {
    return structuredClone(this.filters);
  }

  async createFilter(params: CreateFilterParams): Promise<FilterV2> {
    const created: FilterV2 = {
      id: `flt-${Date.now()}`,
      title: params.title,
      context: params.context,
      expires_at: params.expires_in
        ? new Date(Date.now() + params.expires_in * 1000).toISOString()
        : null,
      filter_action: params.filter_action,
      keywords: (params.keywords_attributes ?? []).map((k, idx) => ({
        id: `kw-${Date.now()}-${idx}`,
        keyword: k.keyword,
        whole_word: Boolean(k.whole_word),
      })),
      statuses: [],
    };
    this.filters.unshift(created);
    return structuredClone(created);
  }

  async updateFilter(id: string, params: UpdateFilterParams): Promise<FilterV2> {
    const found = this.filters.find((f) => f.id === id);
    if (!found) throw new Error('Filter not found');
    if (params.title !== undefined) found.title = params.title;
    if (params.context !== undefined) found.context = params.context;
    if (params.filter_action !== undefined) found.filter_action = params.filter_action;
    if (params.expires_in !== undefined) {
      found.expires_at = params.expires_in
        ? new Date(Date.now() + params.expires_in * 1000).toISOString()
        : null;
    }
    if (params.keywords_attributes) {
      for (const ka of params.keywords_attributes) {
        if (ka._destroy && ka.id) {
          found.keywords = found.keywords.filter((k) => k.id !== ka.id);
        } else if (ka.id) {
          found.keywords = found.keywords.map((k) =>
            k.id === ka.id
              ? {
                  ...k,
                  keyword: ka.keyword ?? k.keyword,
                  whole_word: ka.whole_word ?? k.whole_word,
                }
              : k,
          );
        } else if (ka.keyword) {
          found.keywords.push({
            id: `kw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            keyword: ka.keyword,
            whole_word: Boolean(ka.whole_word),
          });
        }
      }
    }
    return structuredClone(found);
  }

  async deleteFilter(id: string): Promise<void> {
    this.filters = this.filters.filter((f) => f.id !== id);
  }

  async addFilterKeyword(
    filterId: string,
    params: { keyword: string; whole_word?: boolean },
  ): Promise<FilterKeyword> {
    const found = this.filters.find((f) => f.id === filterId);
    if (!found) throw new Error('Filter not found');
    const kw: FilterKeyword = {
      id: `kw-${Date.now()}`,
      keyword: params.keyword,
      whole_word: Boolean(params.whole_word),
    };
    found.keywords.push(kw);
    return structuredClone(kw);
  }

  async deleteFilterKeyword(keywordId: string): Promise<void> {
    for (const f of this.filters) {
      f.keywords = f.keywords.filter((k) => k.id !== keywordId);
    }
  }

  private applyFiltersToSingleStatus(status: Status, context: FilterContext): Status {
    const now = Date.now();
    const dynamicResults: FilterResult[] = [];
    for (const f of this.filters) {
      if (f.expires_at && Date.parse(f.expires_at) <= now) continue;
      if (!f.context.includes(context)) continue;
      if (f.statuses.some((entry) => entry.status_id === status.id)) {
        dynamicResults.push({
          filter: {
            id: f.id,
            title: f.title,
            context: [...f.context],
            expires_at: f.expires_at,
            filter_action: f.filter_action,
          },
          status_matches: [status.id],
        });
      }
    }
    const baseFiltered = (status.filtered ?? []).filter(
      (entry) => !dynamicResults.some((dyn) => dyn.filter.id === entry.filter.id),
    );
    const merged = [...baseFiltered, ...dynamicResults];
    return merged.length > 0 ? { ...status, filtered: merged } : { ...status, filtered: undefined };
  }

  private applyFiltersToStatus(status: Status, context: FilterContext): Status {
    const withOwn = this.applyFiltersToSingleStatus(status, context);
    if (withOwn.reblog) {
      return {
        ...withOwn,
        reblog: this.applyFiltersToSingleStatus(withOwn.reblog, context),
      };
    }
    return withOwn;
  }

  async addFilterStatus(filterId: string, statusId: string): Promise<FilterStatus> {
    const found = this.filters.find((f) => f.id === filterId);
    if (!found) throw new Error('Filter not found');
    const existing = found.statuses.find((s) => s.status_id === statusId);
    if (existing) return structuredClone(existing);
    this.filterStatusSeq += 1;
    const st: FilterStatus = {
      id: `fs-${Date.now()}-${this.filterStatusSeq}`,
      status_id: statusId,
    };
    found.statuses.push(st);
    return structuredClone(st);
  }

  async deleteFilterStatus(filterStatusId: string): Promise<void> {
    for (const f of this.filters) {
      f.statuses = f.statuses.filter((s) => s.id !== filterStatusId);
    }
  }

  async getConversations(): Promise<PaginatedResult<Conversation>> {
    return { items: structuredClone(this.data.conversations), nextMaxId: null };
  }

  async markConversationRead(id: string): Promise<Conversation> {
    const found = this.data.conversations.find((c) => c.id === id);
    if (!found) throw new Error('Conversation not found');
    found.unread = false;
    return structuredClone(found);
  }

  async deleteConversation(id: string): Promise<void> {
    this.data.conversations = this.data.conversations.filter((c) => c.id !== id);
  }

  async getGroupedNotifications(opts?: {
    types?: string[];
  }): Promise<GroupedNotificationsResults> {
    if (this.notificationsCleared) {
      return { accounts: [], statuses: [], collections: [], notification_groups: [] };
    }
    const allGroups: GroupedNotificationsResults['notification_groups'] = [
      {
        group_key: 'grp-fav-1',
        notifications_count: 3,
        type: 'favourite',
        most_recent_notification_id: 'n-1',
        latest_page_notification_at: minutesAgo(4),
        sample_account_ids: ['elena', 'sam', 'mira'],
        status_id: 'st-1',
      },
      {
        group_key: 'grp-quote-1',
        notifications_count: 1,
        type: 'quote',
        most_recent_notification_id: 'n-2',
        latest_page_notification_at: minutesAgo(14),
        sample_account_ids: ['elena'],
        status_id: 'st-1',
      },
      {
        group_key: 'grp-col-1',
        notifications_count: 1,
        type: 'added_to_collection',
        most_recent_notification_id: 'n-3',
        latest_page_notification_at: minutesAgo(32),
        sample_account_ids: ['kai'],
        collection_id: 'col-2',
      },
      {
        group_key: 'grp-mention-1',
        notifications_count: 1,
        type: 'mention',
        most_recent_notification_id: 'n-4',
        latest_page_notification_at: minutesAgo(48),
        sample_account_ids: ['sam'],
        status_id: 'st-1-reply-1',
      },
      {
        group_key: 'grp-reblog-1',
        notifications_count: 2,
        type: 'reblog',
        most_recent_notification_id: 'n-5',
        latest_page_notification_at: minutesAgo(75),
        sample_account_ids: ['kai', 'devon'],
        status_id: 'st-media',
      },
      {
        group_key: 'grp-follow-1',
        notifications_count: 2,
        type: 'follow',
        most_recent_notification_id: 'n-6',
        latest_page_notification_at: minutesAgo(125),
        sample_account_ids: ['mira', 'devon'],
      },
    ];

    const filtered = opts?.types?.length
      ? allGroups.filter((g) => opts.types!.includes(g.type))
      : allGroups;

    return {
      accounts: Object.values(ACCOUNTS),
      statuses: Array.from(this.data.allById.values()),
      collections: structuredClone(this.data.collections),
      notification_groups: filtered,
    };
  }

  async getNotificationRequests(): Promise<NotificationRequest[]> {
    return structuredClone(this.data.notifRequests);
  }

  async acceptNotificationRequest(id: string): Promise<void> {
    this.data.notifRequests = this.data.notifRequests.filter((r) => r.id !== id);
    if (this.data.notifPolicy.summary) {
      this.data.notifPolicy.summary.pending_requests_count = this.data.notifRequests.length;
    }
  }

  async dismissNotificationRequest(id: string): Promise<void> {
    this.data.notifRequests = this.data.notifRequests.filter((r) => r.id !== id);
    if (this.data.notifPolicy.summary) {
      this.data.notifPolicy.summary.pending_requests_count = this.data.notifRequests.length;
    }
  }

  async getNotificationPolicy(): Promise<NotificationPolicy> {
    return structuredClone(this.data.notifPolicy);
  }

  async updateNotificationPolicy(patch: Partial<NotificationPolicy>): Promise<NotificationPolicy> {
    this.data.notifPolicy = { ...this.data.notifPolicy, ...patch };
    return structuredClone(this.data.notifPolicy);
  }

  async clearNotifications(): Promise<void> {
    this.notificationsCleared = true;
  }

  async getNotificationMarker(): Promise<string | null> {
    return this.notifMarkerId;
  }

  async setNotificationMarker(lastReadId: string): Promise<void> {
    this.notifMarkerId = lastReadId;
  }

  async getHomeMarker(): Promise<string | null> {
    return this.homeMarkerId;
  }

  async setHomeMarker(lastReadId: string): Promise<void> {
    this.homeMarkerId = lastReadId;
  }

  async getPushSubscription(): Promise<WebPushSubscription | null> {
    return this.pushSubscription ? structuredClone(this.pushSubscription) : null;
  }

  async createPushSubscription(
    params: CreatePushSubscriptionParams,
  ): Promise<WebPushSubscription> {
    this.pushSubscription = {
      id: `push-${Date.now()}`,
      endpoint: params.subscription.endpoint,
      standard: params.subscription.standard ?? true,
      alerts: params.data?.alerts ?? {},
      server_key: 'DEMO_VAPID_PUBLIC_KEY',
      policy: params.data?.policy ?? 'all',
    };
    return structuredClone(this.pushSubscription);
  }

  async updatePushSubscription(
    params: UpdatePushSubscriptionParams,
  ): Promise<WebPushSubscription> {
    if (!this.pushSubscription) {
      throw new Error('No active push subscription');
    }
    this.pushSubscription = {
      ...this.pushSubscription,
      policy: params.data.policy ?? this.pushSubscription.policy,
      alerts: params.data.alerts
        ? { ...this.pushSubscription.alerts, ...params.data.alerts }
        : this.pushSubscription.alerts,
    };
    return structuredClone(this.pushSubscription);
  }

  async deletePushSubscription(): Promise<void> {
    this.pushSubscription = null;
  }

  async getLists(): Promise<List[]> {
    return structuredClone(this.data.lists);
  }

  async getAccountLists(accountId: string): Promise<List[]> {
    return structuredClone(
      this.data.lists.filter((l) => this.listMembers.get(l.id)?.has(accountId)),
    );
  }

  async createList(data: {
    title: string;
    replies_policy?: 'followed' | 'list' | 'none';
    exclusive?: boolean;
  }): Promise<List> {
    const created: List = {
      id: `list-${Date.now()}`,
      title: data.title,
      replies_policy: data.replies_policy ?? 'list',
      exclusive: Boolean(data.exclusive),
    };
    this.data.lists.unshift(created);
    this.listMembers.set(created.id, new Set());
    return structuredClone(created);
  }

  async updateList(
    id: string,
    data: {
      title: string;
      replies_policy?: 'followed' | 'list' | 'none';
      exclusive?: boolean;
    },
  ): Promise<List> {
    const found = this.data.lists.find((l) => l.id === id);
    if (!found) throw new Error('List not found');
    found.title = data.title;
    if (data.replies_policy) found.replies_policy = data.replies_policy;
    if (data.exclusive !== undefined) found.exclusive = data.exclusive;
    return structuredClone(found);
  }

  async deleteList(id: string): Promise<void> {
    this.data.lists = this.data.lists.filter((l) => l.id !== id);
    this.listMembers.delete(id);
  }

  async getListAccounts(listId: string): Promise<Account[]> {
    const ids = this.listMembers.get(listId);
    if (!ids) return [];
    return Array.from(ids)
      .map((id) => ACCOUNTS[id])
      .filter((a): a is Account => Boolean(a))
      .map((a) => structuredClone(a));
  }

  async addListAccounts(listId: string, accountIds: string[]): Promise<void> {
    const set = this.listMembers.get(listId) ?? new Set<string>();
    for (const id of accountIds) set.add(id);
    this.listMembers.set(listId, set);
  }

  async removeListAccounts(listId: string, accountIds: string[]): Promise<void> {
    const set = this.listMembers.get(listId);
    if (!set) return;
    for (const id of accountIds) set.delete(id);
  }

  async getTag(name: string): Promise<Tag | null> {
    const clean = name.trim().replace(/^#/, '');
    const lower = clean.toLowerCase();
    const existing = this.followedTags.find((t) => t.name.toLowerCase() === lower);
    if (existing) return structuredClone(existing);
    return { name: clean, url: `#tag-${lower}`, following: false };
  }

  async getFollowedTags(): Promise<Tag[]> {
    return structuredClone(this.followedTags);
  }

  async followTag(name: string, follow: boolean): Promise<Tag> {
    const clean = name.trim().replace(/^#/, '');
    const lower = clean.toLowerCase();
    if (follow) {
      const existing = this.followedTags.find((t) => t.name.toLowerCase() === lower);
      if (existing) {
        existing.following = true;
        return structuredClone(existing);
      }
      const added: Tag = { name: clean, url: `#tag-${lower}`, following: true };
      this.followedTags.unshift(added);
      return structuredClone(added);
    }
    this.followedTags = this.followedTags.filter((t) => t.name.toLowerCase() !== lower);
    return { name: clean, url: `#tag-${lower}`, following: false };
  }

  async getTopicsTimeline(tags: string[], opts?: TopicsTimelineOptions): Promise<Status[]> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    const allowed = new Set(tags.map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean));
    if (allowed.size === 0) return [];
    let items = this.data.statuses.filter((s) => {
      if (this.isStatusFromHiddenAccount(s)) return false;
      const actual = s.reblog ?? s;
      return actual.tags.some((t) => allowed.has(t.name.toLowerCase()));
    });
    if (opts?.exclude_reblogs) items = items.filter((s) => !s.reblog);
    if (opts?.exclude_replies) items = items.filter((s) => !(s.reblog ?? s).in_reply_to_id);
    if (opts?.only_media) items = items.filter((s) => (s.reblog ?? s).media_attachments.length > 0);
    return items.map((s) => structuredClone(s));
  }

  async getCollections(accountId?: string): Promise<Collection[]> {
    const list = accountId
      ? this.data.collections.filter((c) => c.account_id === accountId)
      : this.data.collections;
    return structuredClone(list);
  }

  async getInCollections(accountId: string): Promise<Collection[]> {
    return structuredClone(
      this.data.collections.filter((c) => c.items?.some((i) => i.account_id === accountId)),
    );
  }

  async getCollection(id: string): Promise<CollectionWithAccounts> {
    const col = this.data.collections.find((c) => c.id === id);
    if (!col) throw new Error('Collection not found');
    const accounts = (col.items ?? [])
      .map((i) => (i.account_id ? ACCOUNTS[i.account_id] : undefined))
      .filter((a): a is Account => Boolean(a));
    return { collection: structuredClone(col), accounts: structuredClone(accounts) };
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
    const items: CollectionItem[] = (data.account_ids ?? []).map((aid, idx) => ({
      id: `ci-${Date.now()}-${idx}`,
      account_id: aid,
      state: 'pending',
      created_at: new Date().toISOString(),
    }));
    const created: Collection = {
      id: `col-${Date.now()}`,
      name: data.name,
      description: data.description ?? '',
      language: data.language ?? null,
      tag: data.tag_name ? { name: data.tag_name, url: `#tag-${data.tag_name.toLowerCase()}` } : null,
      sensitive: Boolean(data.sensitive),
      discoverable: data.discoverable ?? true,
      item_count: items.length,
      created_at: new Date().toISOString(),
      account: this.me,
      account_id: this.me.id,
      items,
    };
    this.data.collections.unshift(created);
    return structuredClone(created);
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
    const col = this.data.collections.find((c) => c.id === id);
    if (!col) throw new Error('Collection not found');
    if (data.name !== undefined) col.name = data.name;
    if (data.description !== undefined) col.description = data.description;
    if (data.language !== undefined) col.language = data.language;
    if (data.sensitive !== undefined) col.sensitive = data.sensitive;
    if (data.discoverable !== undefined) col.discoverable = data.discoverable;
    if (data.tag_name !== undefined) {
      col.tag = data.tag_name ? { name: data.tag_name, url: `#tag-${data.tag_name.toLowerCase()}` } : null;
    }
    return structuredClone(col);
  }

  async deleteCollection(id: string): Promise<void> {
    this.data.collections = this.data.collections.filter((c) => c.id !== id);
  }

  async addCollectionItem(collectionId: string, accountId: string): Promise<CollectionItem> {
    const col = this.data.collections.find((c) => c.id === collectionId);
    if (!col) throw new Error('Collection not found');
    col.items = col.items ?? [];
    const existing = col.items.find((i) => i.account_id === accountId);
    if (existing) return structuredClone(existing);
    const item: CollectionItem = {
      id: `ci-${Date.now()}`,
      account_id: accountId,
      state: 'pending',
      created_at: new Date().toISOString(),
    };
    col.items.push(item);
    col.item_count = col.items.length;
    return structuredClone(item);
  }

  async removeCollectionItem(collectionId: string, itemId: string): Promise<void> {
    const col = this.data.collections.find((c) => c.id === collectionId);
    if (!col || !col.items) return;
    col.items = col.items.filter((i) => i.id !== itemId);
    col.item_count = col.items.length;
  }

  async revokeCollectionItem(collectionId: string, itemId: string): Promise<void> {
    const col = this.data.collections.find((c) => c.id === collectionId);
    if (!col || !col.items) return;
    col.items = col.items.filter((i) => i.id !== itemId);
    col.item_count = col.items.length;
  }

  async search(
    q: string,
    opts?: {
      type?: 'accounts' | 'hashtags' | 'statuses';
      limit?: number;
      offset?: number;
      account_id?: string;
      following?: boolean;
    } & RequestOptions,
  ): Promise<SearchResult> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    const raw = q.trim();
    if (!raw) return { accounts: [], statuses: [], hashtags: [] };

    const offset = Math.max(0, opts?.offset ?? 0);
    const limit = Math.max(1, opts?.limit ?? 20);
    const type = opts?.type;
    const accountIdFilter = opts?.account_id?.trim() || undefined;
    const followingOnly = Boolean(opts?.following);

    // Parse Mastodon search operators: from:, has:, is:, in:, language:, before:, after:, during:
    const fromFilters: string[] = [];
    const hasFilters: string[] = [];
    const isFilters: string[] = [];
    const inFilters: string[] = [];
    const languageFilters: string[] = [];
    const beforeFilters: string[] = [];
    const afterFilters: string[] = [];
    const duringFilters: string[] = [];
    const textTerms: string[] = [];

    for (const token of raw.split(/\s+/)) {
      const colonIdx = token.indexOf(':');
      if (colonIdx > 0) {
        const prefix = token.slice(0, colonIdx).toLowerCase();
        const value = token.slice(colonIdx + 1).trim();
        if (value) {
          if (prefix === 'from') {
            fromFilters.push(value.replace(/^@/, '').toLowerCase());
            continue;
          }
          if (prefix === 'has') {
            hasFilters.push(value.toLowerCase());
            continue;
          }
          if (prefix === 'is') {
            isFilters.push(value.toLowerCase());
            continue;
          }
          if (prefix === 'in') {
            inFilters.push(value.toLowerCase());
            continue;
          }
          if (prefix === 'language') {
            languageFilters.push(value.toLowerCase());
            continue;
          }
          if (prefix === 'before') {
            beforeFilters.push(value);
            continue;
          }
          if (prefix === 'after') {
            afterFilters.push(value);
            continue;
          }
          if (prefix === 'during') {
            duringFilters.push(value);
            continue;
          }
        }
      }
      const cleaned = token.toLowerCase().replace(/^#/, '');
      if (cleaned) {
        textTerms.push(cleaned);
      }
    }

    const needle = textTerms.join(' ');
    const hasOperators =
      fromFilters.length > 0 ||
      hasFilters.length > 0 ||
      isFilters.length > 0 ||
      inFilters.length > 0 ||
      languageFilters.length > 0 ||
      beforeFilters.length > 0 ||
      afterFilters.length > 0 ||
      duringFilters.length > 0;

    const accounts =
      !type || type === 'accounts'
        ? Object.values(ACCOUNTS)
            .filter((a) => {
              if (accountIdFilter && a.id !== accountIdFilter) return false;
              if (followingOnly && !this.relationships.get(a.id)?.following) return false;
              if (!needle) return false;
              return (
                a.display_name.toLowerCase().includes(needle) ||
                a.acct.toLowerCase().includes(needle) ||
                a.note.toLowerCase().includes(needle)
              );
            })
            .slice(offset, offset + limit)
        : [];

    const statuses =
      !type || type === 'statuses'
        ? Array.from(this.data.allById.values())
            .filter((s) => {
              if (s.reblog) return false;
              if (accountIdFilter && s.account.id !== accountIdFilter) return false;
              if (followingOnly && !this.relationships.get(s.account.id)?.following) return false;

              if (fromFilters.length > 0) {
                const matchesFrom = fromFilters.every((f) => {
                  if (f === 'me') return s.account.id === ME.id;
                  const acct = s.account.acct.toLowerCase();
                  const username = s.account.username.toLowerCase();
                  return acct === f || username === f || acct.startsWith(`${f}@`);
                });
                if (!matchesFrom) return false;
              }

              if (hasFilters.length > 0) {
                const matchesHas = hasFilters.every((h) => {
                  if (h === 'media') return s.media_attachments.length > 0;
                  if (h === 'image') return s.media_attachments.some((m) => m.type === 'image');
                  if (h === 'video') return s.media_attachments.some((m) => m.type === 'video' || m.type === 'gifv');
                  if (h === 'audio') return s.media_attachments.some((m) => m.type === 'audio');
                  if (h === 'poll') return Boolean(s.poll);
                  if (h === 'embed') return Boolean(s.card);
                  if (h === 'link') {
                    return (
                      Boolean(s.card) ||
                      /<a\b(?![^>]*\b(?:mention|hashtag)\b)[^>]*href=/i.test(s.content)
                    );
                  }
                  return true;
                });
                if (!matchesHas) return false;
              }

              if (isFilters.length > 0) {
                const matchesIs = isFilters.every((flag) => {
                  if (flag === 'reply') return Boolean(s.in_reply_to_id);
                  if (flag === 'sensitive') return Boolean(s.sensitive);
                  if (flag === 'quote') return Boolean(s.quote);
                  return true;
                });
                if (!matchesIs) return false;
              }

              if (inFilters.length > 0) {
                const matchesIn = inFilters.every((scope) => {
                  if (scope === 'library') {
                    return Boolean(
                      s.bookmarked || s.favourited || s.reblogged || s.account.id === ME.id,
                    );
                  }
                  if (scope === 'public') return s.visibility === 'public';
                  return true;
                });
                if (!matchesIn) return false;
              }

              if (languageFilters.length > 0) {
                const lang = (s.language ?? '').toLowerCase();
                if (!languageFilters.some((l) => lang === l || lang.startsWith(`${l}-`))) {
                  return false;
                }
              }

              const createdDay = s.created_at.slice(0, 10);
              if (beforeFilters.some((d) => createdDay >= d)) return false;
              if (afterFilters.some((d) => createdDay <= d)) return false;
              if (duringFilters.some((d) => createdDay !== d)) return false;

              if (textTerms.length === 0) {
                return hasOperators || Boolean(accountIdFilter);
              }

              const haystack = `${s.content} ${s.spoiler_text} ${s.account.display_name} ${s.account.acct} ${s.tags.map((t) => t.name).join(' ')}`.toLowerCase();
              return textTerms.every((term) => haystack.includes(term));
            })
            .slice(offset, offset + limit)
        : [];

    let hashtags: Tag[] = [];
    if ((!type || type === 'hashtags') && needle) {
      const tagMap = new Map<string, Tag>();
      for (const t of await this.getTrendingTags()) {
        tagMap.set(t.name.toLowerCase(), t);
      }
      for (const s of this.data.allById.values()) {
        for (const t of s.tags) {
          const key = t.name.toLowerCase();
          if (!tagMap.has(key)) {
            tagMap.set(key, { name: t.name, url: t.url });
          }
        }
      }
      hashtags = Array.from(tagMap.values())
        .filter((t) => t.name.toLowerCase().includes(needle))
        .slice(offset, offset + limit);
    }

    return { accounts, statuses, hashtags };
  }

  async getTrendingTags(opts?: RequestOptions): Promise<Tag[]> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    return [
      { name: 'Mastodon5', url: '#tag-mastodon5', history: [{ day: 'today', uses: '1842', accounts: '920' }] },
      { name: 'Accessibility', url: '#tag-accessibility', history: [{ day: 'today', uses: '940', accounts: '510' }] },
      { name: 'Design', url: '#tag-design', history: [{ day: 'today', uses: '785', accounts: '412' }] },
      { name: 'Photography', url: '#tag-photography', history: [{ day: 'today', uses: '1320', accounts: '690' }] },
      { name: 'IndieWeb', url: '#tag-indieweb', history: [{ day: 'today', uses: '512', accounts: '280' }] },
    ];
  }

  async getTrendingLinks(opts?: RequestOptions): Promise<TrendLink[]> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    return [
      {
        url: 'https://docs.joinmastodon.org/api/guidelines/',
        title: 'Building Calm, Future-Proof Mastodon 5.0 Clients',
        description: 'Negotiating api_versions v12, Quote Posts, and Collections cleanly.',
        type: 'link',
        provider_name: 'Fedi Builders Journal',
        image: null,
        history: [{ day: 'today', uses: '410', accounts: '295' }],
      },
      {
        url: 'https://www.w3.org/TR/WCAG22/',
        title: 'WCAG 2.2 Focus Appearance & Keyboard Navigation Patterns',
        description: 'Practical patterns for modern single-column social web apps.',
        type: 'link',
        provider_name: 'W3C Accessibility',
        image: null,
        history: [{ day: 'today', uses: '268', accounts: '190' }],
      },
    ];
  }

  async getTrendingStatuses(): Promise<Status[]> {
    return this.data.statuses
      .filter((s) => !s.reblog && !this.isStatusFromHiddenAccount(s))
      .slice(0, 6)
      .map((s) => structuredClone(s));
  }

  async getSuggestions(opts?: { limit?: number } & RequestOptions): Promise<Suggestion[]> {
    if (opts?.signal?.aborted) {
      throw createAbortError();
    }
    const candidates: Suggestion[] = [
      { source: 'staff', sources: ['featured'], account: ACCOUNTS.nadia },
      { source: 'global', sources: ['most_followed'], account: ACCOUNTS.devon },
      { source: 'past_interactions', sources: ['past_interactions'], account: ACCOUNTS.priya },
      { source: 'staff', sources: ['featured'], account: ACCOUNTS.owen },
      { source: 'global', sources: ['most_followed'], account: ACCOUNTS['elena-new'] },
    ];
    const limit = opts?.limit ?? 20;
    return candidates
      .filter((item) => !this.dismissedSuggestions.has(item.account.id))
      .slice(0, limit)
      .map((item) => structuredClone(item));
  }

  async dismissSuggestion(accountId: string): Promise<void> {
    this.dismissedSuggestions.add(accountId);
  }
}
