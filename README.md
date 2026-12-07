# Solarium

**A calm, sunlit room for the Fediverse.**

**Solarium** is an open-source (MIT) Mastodon 5.0 web client inspired by [**Elk**](https://github.com/elk-zone/elk) and [**Phanpy**](https://github.com/cheeaun/phanpy). Try it live at **[solarium.social](https://solarium.social)** or run your own static build against any Mastodon server.

It pairs a focused single-column reading lane with purposeful left and right rails so threads, profiles, lists, collections, and moderation tools stay within reach without multi-column clutter or lost scroll positions.

## Sunroom Themes & Accessibility

Solarium defaults to a warm, medium-dark **Sunroom** palette built for comfortable long-form reading, with a matching sunlit day theme and all classic modes kept available in **Settings → Appearance** (or via the quick switcher in the right rail):

- **Sunroom Dusk (Default):** Medium-dark umber-slate surfaces with warm golden-amber accents and a soft overhead sunlight wash.
- **Sunroom Daylight:** Sunlit conservatory cream and linen surfaces with espresso ink.
- **Deep Ink Dark:** Cool slate-black dark theme.
- **Warm Paper Light:** Editorial warm-paper light theme.
- **High Contrast (AAA):** Pure black background with maximum-contrast text and yellow focus highlights.
- **Match System:** Follows your OS light/dark preference using Sunroom Daylight and Sunroom Dusk.

Every theme pairs with 5 WCAG AA+ accent palettes (**Amber**, **Terracotta**, **Indigo**, **Forest**, **Plum**) and 3 typography scales (**Compact**, **Standard**, **Large / Comfortable**), plus full keyboard navigation (`j`/`k`, `Enter`/`o`, `n`, `/`, `r`, `b`, `f`, `q`, `Esc`, `?`), skip-to-content link, semantic landmarks, ARIA live announcements, `ALT` badge readers (with optional always-visible captions), and automatic `prefers-reduced-motion` support.

## Highlights

- **Single-Column Focus, Smart Flanking Rails**
  - **Left Rail:** Multi-account switcher, primary navigation with unread badges, Compose button, **Timeline Lens** toggles (Boosts Carousel, Hide Boosts, Hide Replies, Media Only), and quick-jump Lists & Collections.
  - **Center Column:** Comfortable reading measure with a **Phanpy-inspired Boosts Carousel** that groups consecutive boosts into a scannable strip.
  - **Adaptive Right Rail:** Instant search (`/`), Quick Composer, live **Mastodon 5.0 API v12 capability badges**, and a collapsible **Trending** widget (pinnable open from its header). Selecting any post, profile, edit history, or collection opens it in a live **Contextual Inspector** without losing your timeline position.
- **Full Mastodon 5.0 (API v12) Compatibility**
  - Capability negotiation via `GET /api/v2/instance` -> `api_versions.mastodon` (gracefully degrades for Mastodon 4.3 through 4.6 servers).
  - **OAuth 2.0 + PKCE** dynamic registration + Mastodon 5.0 **`prompt=create`** sign-up flow.
  - **AccountState** lifecycle warnings (`GET /api/v1/accounts/verify_credentials?allow_nonfunctional=true`).
  - **Native Quote Posts (FEP-044f):** Full rendering for every quote state (`accepted`, `pending`, `revoked`, `deleted`, `unauthorized`, `blocked_account`, `blocked_domain`, `muted_account`), quote authoring (`quoted_status_id`), and per-post/default `quote_approval_policy`.
  - **Collections (Mastodon 4.6 / 5.0):** Browse, create, edit, delete, and inspect curated profile collections with consent-based member invitations (`pending`/`accepted` state, item removal, and revoke) and `/api/v2/instance` limit awareness.
  - **Grouped Notifications v2** (`/api/v2/notifications` with v1 fallback), **Follow Requests** (authorize/reject), **Notification Requests**, **Notification Filter Policy** (`/api/v2/notifications/policy`), and Collection notifications (`added_to_collection`, `collection_update`).
  - **Browser Web Push Notifications:** Service Worker (`/sw.js`) with standard RFC 8291 VAPID encryption (`POST/PUT/DELETE /api/v1/push/subscription`), delivery policy (`all`, `followed`, `follower`, `none`), and individual toggles for all 17 Mastodon 5.0 notification types.
  - **Moderation & Content Filters v2:** Full Filters v2 management (contexts, actions, expirations, keywords), post/account reporting with server rules, muted accounts, blocked accounts, and domain blocks.
  - **Profile Editing, Scheduled Posts & Rich Settings:** Full profile editor (avatar/header upload and ALT text, metadata fields, attribution domains, privacy/discovery toggles), scheduled post queueing and rescheduling, link card author attribution, polls, edit history, WebSocket streaming, per-server preference overrides, and JSON backup/restore.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173` and click **Launch Interactive Mastodon 5.0 Demo**, browse any public instance, or sign in with OAuth on your Mastodon server.

## Scripts

- `npm run dev`: Start Vite development server
- `npm run test`: Run Vitest + React Testing Library suite
- `npm run typecheck`: Run TypeScript strict typecheck
- `npm run build`: Build static production bundle (`dist/`)

## Deploy on Netlify

Solarium is a 100% static client-side SPA with zero backend required: OAuth 2.0 + PKCE runs directly in the browser against whichever Mastodon server you connect to.

The repository includes [netlify.toml](./netlify.toml) and [public/_redirects](./public/_redirects) preconfigured for:

- **Build command:** `npm run build`
- **Publish directory:** `dist`
- **Node version:** `22`
- **SPA fallback (`/* -> /index.html 200`)** so clean path URLs (`/topics`, `/explore`, `/tags/:tag`, `/profile/:id`) and refreshes work cleanly
- **Security headers & immutable asset caching**

To deploy:

1. In Netlify, choose **Add new site -> Import an existing project -> GitHub** and select this repository.
2. Netlify will auto-detect the build command (`npm run build`) and publish directory (`dist`) from `netlify.toml` with no environment variables required.
3. Click **Deploy site** (and optionally attach a custom domain under **Domain management**; Mastodon OAuth automatically uses your live site origin).

## License

MIT ([LICENSE](./LICENSE)).
