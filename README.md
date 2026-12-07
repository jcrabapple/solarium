# Solarium — Modern, Stylish & Accessible Mastodon 5.0 Web Client

**Solarium** is an open-source (MIT) Mastodon web client inspired by [**Elk**](https://github.com/elk-zone/elk) and [**Phanpy**](https://github.com/cheeaun/phanpy). It pairs a calm, readable **single-column timeline** with purposeful left and right flanking rails — giving desktop users full command of their Fediverse experience without cluttered multi-column decks or lost scroll positions.

## Highlights

- **Single-Column Focus, Purposeful Flanking Rails**
  - **Left Rail**: Multi-account switcher, primary navigation with unread badges, Compose button, **Timeline Lens** toggles (Boosts Carousel, Hide Boosts, Hide Replies, Media Only), and quick-jump Lists & Collections.
  - **Center Column**: Optimal 650px editorial reading measure with a **Phanpy-inspired Boosts Carousel** that groups consecutive boosts into a scannable horizontal strip.
  - **Adaptive Right Rail**: Shows instant search (`/`), a Quick Composer, live **Mastodon 5.0 API v12 capability badges**, and trending topics by default — then morphs into a live **Contextual Inspector** for threads, profiles, edit history, and collections without losing your scroll position.
- **Full Mastodon 5.0 (API v12) Compatibility**
  - Capability negotiation via `GET /api/v2/instance` → `api_versions.mastodon` (gracefully degrades for Mastodon 4.3–4.6 servers).
  - **OAuth 2.0 + PKCE** dynamic registration + Mastodon 5.0 **`prompt=create`** sign-up flow.
  - **AccountState** lifecycle warnings (`GET /api/v1/accounts/verify_credentials?allow_nonfunctional=true`).
  - **Native Quote Posts (FEP-044f)**: Full rendering for every quote state (`accepted`, `pending`, `revoked`, `deleted`, `unauthorized`, `blocked_account`, `blocked_domain`, `muted_account`), quote authoring (`quoted_status_id`), and per-post/default `quote_approval_policy`.
  - **Collections (Mastodon 4.6 / 5.0)**: Browse, create, edit, delete, and inspect curated profile collections with consent-based member invitations (`pending`/`accepted` state, item removal, and revoke) and `/api/v2/instance` limit awareness.
  - **Grouped Notifications v2** (`/api/v2/notifications` with v1 fallback), **Follow Requests** (authorize/reject), **Notification Requests**, **Notification Filter Policy** (`/api/v2/notifications/policy`), and Collection notifications (`added_to_collection`, `collection_update`).
  - **Browser Web Push Notifications**: Service Worker (`/sw.js`) with standard RFC 8291 VAPID encryption (`POST/PUT/DELETE /api/v1/push/subscription`), delivery policy (`all`, `followed`, `follower`, `none`), and individual toggles for all 17 Mastodon 5.0 notification types.
  - **Moderation & Content Filters v2**: Full Filters v2 management (contexts, actions, expirations, keywords), post/account reporting with server rules, muted accounts, blocked accounts, and domain blocks.
  - **Profile Editing, Scheduled Posts & Rich Settings**: Full profile editor (avatar/header upload and ALT text, metadata fields, attribution domains, privacy/discovery toggles), scheduled post queueing and rescheduling, link card author attribution, polls, edit history, WebSocket streaming, per-server preference overrides, and JSON backup/restore.
- **Sunroom Themes & WCAG 2.2 AA / AAA Accessibility**
  - **Sunroom Dusk** (warm medium-dark default) and **Sunroom Daylight** (sunlit conservatory light), alongside Deep Ink Dark, Warm Paper Light, and **High-Contrast AAA** themes + 5 accent palettes + typography scaling.
  - Full keyboard navigation (`j`/`k`, `Enter`/`o`, `n`, `/`, `r`, `b`, `f`, `q`, `Esc`, `?`), skip-to-content link, semantic landmarks, ARIA live announcements, `ALT` badge readers (plus optional always-visible captions), and automatic OS `prefers-reduced-motion` support.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173` and either click **Launch Interactive Mastodon 5.0 Demo**, browse any public instance, or sign in with OAuth on your Mastodon server.

## Scripts

- `npm run dev` — Start Vite development server
- `npm run test` — Run Vitest + React Testing Library suite
- `npm run typecheck` — Run TypeScript strict typecheck
- `npm run build` — Build static production bundle (`dist/`)

## Deploy on Netlify

Solarium is a 100% static client-side SPA with zero backend required — OAuth 2.0 + PKCE runs directly in the browser against whichever Mastodon server you connect to.

The repository includes [netlify.toml](./netlify.toml) and [public/_redirects](./public/_redirects) preconfigured for:

- **Build command:** `npm run build`
- **Publish directory:** `dist`
- **Node version:** `22`
- **SPA fallback (`/* -> /index.html 200`)** so clean path URLs (`/topics`, `/explore`, `/tags/:tag`, `/profile/:id`) and refreshes work cleanly
- **Security headers & immutable asset caching**

To deploy:

1. In Netlify, choose **Add new site → Import an existing project → GitHub** and select this repository.
2. Netlify will auto-detect the build command (`npm run build`) and publish directory (`dist`) from `netlify.toml` — no environment variables are required.
3. Click **Deploy site** (and optionally attach a custom domain under **Domain management**; Mastodon OAuth automatically uses your live site origin).

## License

MIT — see [LICENSE](./LICENSE).
