# Solis — Modern, Stylish & Accessible Mastodon 5.0 Web Client

**Solis** is an open-source (MIT) Mastodon web client inspired by **Elk** and **Phanpy**. It pairs a calm, readable **single-column timeline** with purposeful left and right flanking rails — giving desktop users full command of their Fediverse experience without cluttered multi-column decks or lost scroll positions.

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
  - **Collections (Mastodon 4.6 / 5.0)**: Browse, create, delete, and inspect curated profile collections with `/api/v2/instance` collection limit awareness.
  - **Grouped Notifications v2** (`/api/v2/notifications` with v1 fallback), **Notification Requests**, **Notification Filter Policy** (`/api/v2/notifications/policy`), and Collection notifications (`added_to_collection`, `collection_update`).
  - **Server-side Filters v2**, **Link Card Author Attribution**, **Polls**, **Edit History**, **Relay Controls**, and **WebSocket Streaming**.
- **WCAG 2.2 AA / AAA Accessibility**
  - Deep Ink Dark, Warm Paper Light, and **High-Contrast AAA** themes + 5 accent palettes + typography scaling.
  - Full keyboard navigation (`j`/`k`, `Enter`/`o`, `n`, `/`, `r`, `b`, `f`, `q`, `Esc`, `?`), skip-to-content link, semantic landmarks, ARIA live announcements, `ALT` badge readers, and `prefers-reduced-motion` support.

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

## License

MIT — see [LICENSE](./LICENSE).
