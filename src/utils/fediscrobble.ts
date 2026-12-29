/**
 * FediScrobble — Zero-dependency client SDK for displaying post-time
 * ("Listening to...") and live Now Playing pills in Fediverse clients
 * (Solarium, Elk, Phanpy, Mammut, etc.).
 *
 * MIT License — safe to vendor as a single file or install as a package.
 */

export interface MastodonAccountField {
	name: string;
	value: string;
	verified_at?: string | null;
}

export interface DiscoveredFediScrobbleProfile {
	origin: string;
	handle: string;
	profileUrl: string;
	verified: boolean;
	source: 'field' | 'bio';
}

export interface ListeningTrack {
	matched: boolean;
	live: boolean;
	track: string | null;
	artist: string | null;
	album: string | null;
	cover_url: string | null;
	listened_at: string | null;
	delta_seconds: number | null;
	url: string;
}

export interface DiscoverOptions {
	/** Require Mastodon rel="me" verification (`verified_at` present). Default: false */
	requireVerified?: boolean;
	/** Additional hostnames or origins known to run FediScrobble (matched even without a label hint). */
	knownHosts?: string[];
	/** Optional Mastodon/GoToSocial `account.note` (bio HTML) fallback when no metadata field matches. */
	note?: string | null;
}

export interface FediScrobbleUserPreferences {
	/** Master toggle. When false, zero FediScrobble requests are made. Default: false */
	enabled: boolean;
	/** Show post-time listening pills on timeline/thread statuses. Default: true */
	showOnPosts: boolean;
	/** When true, only show post pills on original top-level posts (hide on replies and quote posts). Default: false */
	originalPostsOnly: boolean;
	/** Show live "Listening now" pill on user profiles. Default: true */
	showOnProfiles: boolean;
	/** Render remote album cover artwork (when false, falls back to a local icon). Default: true */
	showArtwork: boolean;
	/** Only trust Mastodon rel="me" verified metadata fields (ignores bios & unverified fields). Default: true */
	requireVerified: boolean;
	/** Only query FediScrobble servers for the current user and accounts they follow. Default: true */
	followingOnly: boolean;
}

export const DEFAULT_FEDISCROBBLE_PREFERENCES: FediScrobbleUserPreferences = {
	enabled: false,
	showOnPosts: true,
	originalPostsOnly: false,
	showOnProfiles: true,
	showArtwork: true,
	requireVerified: true,
	followingOnly: true
};

export interface StatusEligibilityInput {
	visibility?: string | null;
	in_reply_to_id?: string | null;
	in_reply_to_account_id?: string | null;
	quote?: unknown;
	quote_id?: string | null;
}

export interface ClientOptions {
	fetchImpl?: typeof fetch;
	/** Default match window in seconds (60..900). Default: 300 */
	windowSeconds?: number;
	/** Micro-batching delay in ms to coalesce timeline card lookups. Default: 25 */
	batchDelayMs?: number;
	/** TTL for historical timestamp lookups in ms. Default: 1 hour */
	historicalCacheTtlMs?: number;
	/** TTL for recent/live lookups in ms. Default: 30s */
	liveCacheTtlMs?: number;
	/** Per-request network timeout in ms so offline servers never stall timelines. Default: 2500 */
	timeoutMs?: number;
	/** Backoff window in ms after a network/timeout/5xx failure for an origin. Default: 60s */
	originBackoffMs?: number;
}

const FIELD_LABEL_HINT_RE = /\b(fediscrobble|scrobbl\w*|listening|now\s*playing|music)\b/i;
/**
 * Tighter hint for bio text immediately preceding a link: must end with a FediScrobble/scrobble
 * label within the same clause/line so unrelated mentions never false-positive.
 */
const BIO_LABEL_HINT_RE =
	/(?:^|[\s(>])(?:fediscrobble|scrobbl\w*)(?:\s+(?:at|on|profile))?\s*(?:[:—–\-@]\s*)?$/i;
const BIO_BOUNDARY_SPLIT_RE = /(?:<\/a>|<\/p>|<p\b[^>]*>|<br\s*\/?>|<\/?li\b[^>]*>|\r?\n|[|•·])/i;
const HOST_HINT_RE = /(?:^|\.)fediscrobble\./i;
const HREF_RE = /href=["'](https?:\/\/[^"']+)["']/i;
const ANCHOR_TAG_RE = /<a\b[^>]*\bhref=["'](https?:\/\/[^"']+)["'][^>]*>/gi;
const PLAIN_URL_RE = /(https?:\/\/[^\s<"']+)/gi;
const USER_PATH_RE = /^\/(?:users\/|@)([^/?#]+)\/?$/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f-\u009f]/;
const MAX_CACHE_ENTRIES = 2000;

const IPV4_DOTTED_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isNonPublicIpv4Octets(a: number, b: number, c: number, d: number): boolean {
	if (
		!Number.isInteger(a) ||
		!Number.isInteger(b) ||
		!Number.isInteger(c) ||
		!Number.isInteger(d) ||
		a < 0 ||
		a > 255 ||
		b < 0 ||
		b > 255 ||
		c < 0 ||
		c > 255 ||
		d < 0 ||
		d > 255
	) {
		return true;
	}
	if (a === 0) return true; // 0.0.0.0/8 (this network / unspecified)
	if (a === 10) return true; // 10.0.0.0/8 (RFC 1918)
	if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
	if (a === 127) return true; // 127.0.0.0/8 (loopback)
	if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / metadata)
	if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC 1918)
	if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC 1918)
	if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
	if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved
	return false;
}

function parseIpv6Groups(raw: string): number[] | null {
	const cleaned = raw.split('%')[0]?.toLowerCase() ?? '';
	if (!cleaned) return null;

	let working = cleaned;
	const lastColon = working.lastIndexOf(':');
	if (lastColon !== -1 && working.slice(lastColon + 1).includes('.')) {
		const ipv4Part = working.slice(lastColon + 1);
		const m = ipv4Part.match(IPV4_DOTTED_RE);
		if (!m) return null;
		const octets = m.slice(1).map((v) => Number(v));
		if (octets.some((o) => o < 0 || o > 255)) return null;
		const hi = ((octets[0] << 8) | octets[1]).toString(16);
		const lo = ((octets[2] << 8) | octets[3]).toString(16);
		working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
	}

	const halves = working.split('::');
	if (halves.length > 2) return null;

	const parseSide = (part: string): number[] | null => {
		if (!part) return [];
		const tokens = part.split(':');
		const out: number[] = [];
		for (const tok of tokens) {
			if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
			out.push(Number.parseInt(tok, 16));
		}
		return out;
	};

	const left = parseSide(halves[0] ?? '');
	if (!left) return null;

	if (halves.length === 1) {
		return left.length === 8 ? left : null;
	}

	const right = parseSide(halves[1] ?? '');
	if (!right) return null;
	const missing = 8 - (left.length + right.length);
	if (missing < 1) return null;
	return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isNonPublicIpv6(rawIpv6: string): boolean {
	const groups = parseIpv6Groups(rawIpv6);
	if (!groups) return true;

	const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
	const firstSixZero = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0;
	// Unspecified (::) and loopback (::1)
	if (firstSixZero && g6 === 0 && (g7 === 0 || g7 === 1)) return true;
	// Deprecated IPv4-compatible (::/96)
	if (firstSixZero) return true;
	// IPv4-mapped (::ffff:0:0/96)
	if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
		return isNonPublicIpv4Octets((g6 >> 8) & 0xff, g6 & 0xff, (g7 >> 8) & 0xff, g7 & 0xff);
	}
	// NAT64 well-known / local-use prefixes (64:ff9b::/96 and 64:ff9b:1::/48)
	if (g0 === 0x0064 && g1 === 0xff9b && (g2 === 0 || g2 === 1)) {
		return isNonPublicIpv4Octets((g6 >> 8) & 0xff, g6 & 0xff, (g7 >> 8) & 0xff, g7 & 0xff);
	}
	// Unique Local Address (fc00::/7)
	if ((g0 & 0xfe00) === 0xfc00) return true;
	// Link-local (fe80::/10)
	if ((g0 & 0xffc0) === 0xfe80) return true;
	// Deprecated site-local (fec0::/10)
	if ((g0 & 0xffc0) === 0xfec0) return true;
	// Multicast (ff00::/8)
	if ((g0 & 0xff00) === 0xff00) return true;
	// Discard-Only (100::/64)
	if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true;
	return false;
}

function isNonPublicHostname(rawHostname: string): boolean {
	const hostname = rawHostname.trim().toLowerCase().replace(/\.+$/, '');
	if (!hostname) return true;

	// IPv6 literal (URL.hostname wraps IPv6 in brackets)
	if (hostname.startsWith('[') && hostname.endsWith(']')) {
		return isNonPublicIpv6(hostname.slice(1, -1));
	}
	if (hostname.includes(':')) {
		return isNonPublicIpv6(hostname);
	}

	// IPv4 literal (new URL() normalizes decimal/octal/hex/shorthand forms to dotted-quad)
	const ipv4Match = hostname.match(IPV4_DOTTED_RE);
	if (ipv4Match) {
		return isNonPublicIpv4Octets(
			Number(ipv4Match[1]),
			Number(ipv4Match[2]),
			Number(ipv4Match[3]),
			Number(ipv4Match[4])
		);
	}

	// Local / internal / single-label hostnames
	if (
		hostname === 'localhost' ||
		hostname.endsWith('.localhost') ||
		hostname === 'localhost.localdomain' ||
		hostname.endsWith('.localhost.localdomain') ||
		hostname.endsWith('.local') ||
		hostname.endsWith('.internal') ||
		hostname.endsWith('.home.arpa') ||
		!hostname.includes('.')
	) {
		return true;
	}

	return false;
}

/**
 * Parse and validate a URL, requiring `https:` and a public (non-loopback, non-private,
 * non-link-local, non-.local/.internal) host. Returns `null` if invalid or disallowed.
 */
export function parsePublicHttpsUrl(rawUrl: unknown): URL | null {
	if (typeof rawUrl !== 'string') return null;
	const trimmed = rawUrl.trim();
	if (!trimmed) return null;
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol !== 'https:') return null;
		if (parsed.username || parsed.password) return null;
		if (isNonPublicHostname(parsed.hostname)) return null;
		return parsed;
	} catch {
		return null;
	}
}

export function isPublicHttpsUrl(rawUrl: unknown): boolean {
	return parsePublicHttpsUrl(rawUrl) !== null;
}

function sanitizeHttpUrl(rawUrl: unknown, fallback: string): string {
	const parsed = parsePublicHttpsUrl(rawUrl);
	return parsed ? parsed.href : fallback;
}

function normalizeHostEntry(entry: string): string {
	const trimmed = entry.trim().toLowerCase();
	if (!trimmed) return '';
	try {
		if (trimmed.includes('://')) {
			return new URL(trimmed).host.toLowerCase();
		}
		return new URL(`https://${trimmed}`).host.toLowerCase();
	} catch {
		return trimmed.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
	}
}

function decodeHandleSegment(raw: string): string | null {
	let decoded: string;
	try {
		decoded = decodeURIComponent(raw);
	} catch {
		return null;
	}
	if (!decoded.trim() || CONTROL_CHAR_RE.test(decoded)) {
		return null;
	}
	return decoded;
}

function extractUrlFromFieldValue(rawValue: string): string | null {
	const hrefMatch = rawValue.match(HREF_RE);
	if (hrefMatch?.[1]) return hrefMatch[1];
	const plainMatch = rawValue.match(/(https?:\/\/[^\s<"']+)/i);
	return plainMatch?.[1] ?? null;
}

function stripTags(html: string): string {
	return html
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

interface BioLinkCandidate {
	url: string;
	precedingText: string;
}

function extractImmediatePrecedingClause(htmlBeforeLink: string): string {
	const segments = htmlBeforeLink.split(BIO_BOUNDARY_SPLIT_RE);
	const tail = segments[segments.length - 1] ?? '';
	return stripTags(tail).slice(-60);
}

function extractBioLinkCandidates(html: string): BioLinkCandidate[] {
	const candidates: BioLinkCandidate[] = [];
	for (const match of html.matchAll(ANCHOR_TAG_RE)) {
		const url = match[1];
		if (!url) continue;
		const idx = match.index ?? 0;
		const precedingRaw = html.slice(Math.max(0, idx - 160), idx);
		candidates.push({ url, precedingText: extractImmediatePrecedingClause(precedingRaw) });
	}
	if (candidates.length === 0) {
		for (const match of html.matchAll(PLAIN_URL_RE)) {
			const url = match[1];
			if (!url) continue;
			const idx = match.index ?? 0;
			const precedingRaw = html.slice(Math.max(0, idx - 160), idx);
			candidates.push({ url, precedingText: extractImmediatePrecedingClause(precedingRaw) });
		}
	}
	return candidates;
}

/**
 * Determine whether a Fediverse status is eligible for a post-time listening pill
 * given the viewer's preferences.
 *
 * Always returns `false` for direct messages (`visibility === 'direct'`) so private
 * conversations never trigger external network requests.
 */
export function shouldShowPostListeningPill(
	status: StatusEligibilityInput,
	prefs: Pick<
		FediScrobbleUserPreferences,
		'enabled' | 'showOnPosts' | 'originalPostsOnly'
	> = DEFAULT_FEDISCROBBLE_PREFERENCES
): boolean {
	if (!prefs.enabled || !prefs.showOnPosts) return false;
	if (status.visibility === 'direct') return false;
	if (prefs.originalPostsOnly) {
		const isReply = Boolean(status.in_reply_to_id || status.in_reply_to_account_id);
		const isQuote = Boolean(status.quote || status.quote_id);
		if (isReply || isQuote) return false;
	}
	return true;
}

/**
 * Inspect Mastodon / GoToSocial `account.fields` (and optional `options.note` bio HTML)
 * to discover a linked FediScrobble profile.
 *
 * Works purely from data clients already fetch — zero extra server endpoints required.
 * Recognizes:
 * - Profile metadata fields labeled with FediScrobble / Scrobble / Listening / Music (any custom domain)
 * - Profile metadata fields or bio links pointing to a `fediscrobble.*` host or `knownHosts`
 * - Bio links on arbitrary custom domains when immediately preceded by a `FediScrobble:` / `Scrobbling:` label
 */
export function discoverFediScrobbleProfile(
	fields: readonly MastodonAccountField[] | null | undefined,
	options: DiscoverOptions = {}
): DiscoveredFediScrobbleProfile | null {
	const knownHostSet = new Set(
		(options.knownHosts ?? []).map(normalizeHostEntry).filter((h) => h.length > 0)
	);

	if (fields && fields.length > 0) {
		for (const field of fields) {
			const verified = Boolean(field.verified_at);
			if (options.requireVerified && !verified) continue;

			const rawUrl = extractUrlFromFieldValue(field.value || '');
			if (!rawUrl) continue;

			const parsed = parsePublicHttpsUrl(rawUrl);
			if (!parsed) continue;

			const pathMatch = parsed.pathname.match(USER_PATH_RE);
			if (!pathMatch?.[1]) continue;

			const hostLower = parsed.host.toLowerCase();
			const matchesHint =
				FIELD_LABEL_HINT_RE.test(field.name || '') ||
				HOST_HINT_RE.test(hostLower) ||
				knownHostSet.has(hostLower);

			if (!matchesHint) continue;

			const handle = decodeHandleSegment(pathMatch[1]);
			if (!handle) continue;
			return {
				origin: parsed.origin,
				handle,
				profileUrl: `${parsed.origin}/users/${encodeURIComponent(handle)}`,
				verified,
				source: 'field'
			};
		}
	}

	// Fallback: check account.note (bio HTML) when rel="me" verification isn't required
	if (!options.requireVerified && options.note) {
		for (const candidate of extractBioLinkCandidates(options.note)) {
			const parsed = parsePublicHttpsUrl(candidate.url);
			if (!parsed) continue;

			const pathMatch = parsed.pathname.match(USER_PATH_RE);
			if (!pathMatch?.[1]) continue;

			const hostLower = parsed.host.toLowerCase();
			const matchesHost = HOST_HINT_RE.test(hostLower) || knownHostSet.has(hostLower);
			const matchesPrecedingLabel = BIO_LABEL_HINT_RE.test(candidate.precedingText);
			if (!matchesHost && !matchesPrecedingLabel) continue;

			const handle = decodeHandleSegment(pathMatch[1]);
			if (!handle) continue;
			return {
				origin: parsed.origin,
				handle,
				profileUrl: `${parsed.origin}/users/${encodeURIComponent(handle)}`,
				verified: false,
				source: 'bio'
			};
		}
	}

	return null;
}

interface CacheEntry<T> {
	value: T;
	expiresAt: number;
}

interface PendingBatchItem {
	ts: string;
	resolve: (val: ListeningTrack | null) => void;
}

/**
 * Caching, auto-batching, resilient client for FediScrobble's CORS read API.
 * Instantiate once per app (e.g., a singleton in Solarium/Elk/Phanpy) so timeline cards
 * automatically coalesce into 1 HTTP request per author.
 */
export class FediScrobbleClient {
	private readonly fetchImpl: typeof fetch;
	private readonly windowSeconds: number;
	private readonly batchDelayMs: number;
	private readonly historicalCacheTtlMs: number;
	private readonly liveCacheTtlMs: number;
	private readonly timeoutMs: number;
	private readonly originBackoffMs: number;

	private readonly atCache = new Map<string, CacheEntry<ListeningTrack | null>>();
	private readonly nowPlayingCache = new Map<string, CacheEntry<ListeningTrack | null>>();
	private readonly originBackoffUntil = new Map<string, number>();
	private readonly pendingBatches = new Map<
		string,
		{
			profile: Pick<DiscoveredFediScrobbleProfile, 'origin' | 'handle'>;
			items: PendingBatchItem[];
			timer: ReturnType<typeof setTimeout>;
		}
	>();

	constructor(options: ClientOptions = {}) {
		this.fetchImpl = options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
		this.windowSeconds = options.windowSeconds ?? 300;
		this.batchDelayMs = options.batchDelayMs ?? 25;
		this.historicalCacheTtlMs = options.historicalCacheTtlMs ?? 60 * 60 * 1000;
		this.liveCacheTtlMs = options.liveCacheTtlMs ?? 30 * 1000;
		this.timeoutMs = options.timeoutMs ?? 2500;
		this.originBackoffMs = options.originBackoffMs ?? 60 * 1000;
	}

	private isBackedOff(origin: string): boolean {
		const until = this.originBackoffUntil.get(origin);
		if (!until) return false;
		if (until <= Date.now()) {
			this.originBackoffUntil.delete(origin);
			return false;
		}
		return true;
	}

	private recordOriginFailure(origin: string) {
		if (this.originBackoffMs > 0) {
			this.originBackoffUntil.set(origin, Date.now() + this.originBackoffMs);
		}
	}

	private async fetchWithTimeout(input: string, init?: RequestInit): Promise<Response> {
		const requestInit: RequestInit = {
			...init,
			credentials: 'omit',
			referrerPolicy: 'no-referrer'
		};
		if (this.timeoutMs <= 0 || typeof AbortController === 'undefined') {
			return this.fetchImpl(input, requestInit);
		}
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), this.timeoutMs);
		try {
			return await this.fetchImpl(input, { ...requestInit, signal: controller.signal });
		} finally {
			clearTimeout(timer);
		}
	}

	/** Fetch live Now Playing status for a user profile header. */
	async getNowPlaying(
		profile: Pick<DiscoveredFediScrobbleProfile, 'origin' | 'handle'>
	): Promise<ListeningTrack | null> {
		const parsedOrigin = parsePublicHttpsUrl(profile.origin);
		if (!parsedOrigin) return null;
		const origin = parsedOrigin.origin;
		const key = `${origin}::${profile.handle}`;
		const cached = this.nowPlayingCache.get(key);
		if (cached && cached.expiresAt > Date.now()) {
			return cached.value;
		}
		if (this.isBackedOff(origin)) return null;

		try {
			const url = `${origin}/api/v1/actors/${encodeURIComponent(profile.handle)}/now-playing`;
			const res = await this.fetchWithTimeout(url);
			if (!res.ok) {
				if (res.status >= 500) this.recordOriginFailure(origin);
				return null;
			}
			const data = (await res.json()) as {
				playing?: boolean;
				track?: string | null;
				artist?: string | null;
				album?: string | null;
				cover_url?: string | null;
				url?: string;
			};
			const fallbackProfileUrl = `${origin}/users/${encodeURIComponent(profile.handle)}`;
			const value: ListeningTrack | null =
				data.playing && data.track && data.artist
					? {
							matched: true,
							live: true,
							track: data.track,
							artist: data.artist,
							album: data.album ?? null,
							cover_url: data.cover_url ? (parsePublicHttpsUrl(data.cover_url)?.href ?? null) : null,
							listened_at: null,
							delta_seconds: 0,
							url: sanitizeHttpUrl(data.url, fallbackProfileUrl)
						}
					: null;

			if (this.nowPlayingCache.size >= MAX_CACHE_ENTRIES) {
				const oldestKey = this.nowPlayingCache.keys().next().value;
				if (oldestKey !== undefined) this.nowPlayingCache.delete(oldestKey);
			}
			this.nowPlayingCache.set(key, { value, expiresAt: Date.now() + this.liveCacheTtlMs });
			return value;
		} catch {
			this.recordOriginFailure(origin);
			return null;
		}
	}

	/**
	 * Fetch what the author was listening to at `timestamp` (e.g., `status.created_at`).
	 * Concurrent calls for the same author are automatically coalesced into a single batch request.
	 */
	getListeningAt(
		profile: Pick<DiscoveredFediScrobbleProfile, 'origin' | 'handle'>,
		timestamp: string | Date
	): Promise<ListeningTrack | null> {
		const parsedOrigin = parsePublicHttpsUrl(profile.origin);
		if (!parsedOrigin) {
			return Promise.resolve(null);
		}
		const origin = parsedOrigin.origin;
		const ts = timestamp instanceof Date ? timestamp.toISOString() : timestamp.trim();
		const cacheKey = `${origin}::${profile.handle}::${ts}`;
		const cached = this.atCache.get(cacheKey);
		if (cached && cached.expiresAt > Date.now()) {
			return Promise.resolve(cached.value);
		}
		if (this.isBackedOff(origin)) {
			return Promise.resolve(null);
		}

		return new Promise((resolve) => {
			const batchKey = `${origin}::${profile.handle}`;
			let batch = this.pendingBatches.get(batchKey);
			if (!batch) {
				const timer = setTimeout(() => {
					void this.flushBatch(batchKey);
				}, this.batchDelayMs);
				batch = { profile: { origin, handle: profile.handle }, items: [], timer };
				this.pendingBatches.set(batchKey, batch);
			}
			batch.items.push({ ts, resolve });
		});
	}

	/** Explicitly batch-fetch multiple post timestamps for a single author in one HTTP request. */
	async getListeningBatch(
		profile: Pick<DiscoveredFediScrobbleProfile, 'origin' | 'handle'>,
		timestamps: readonly (string | Date)[]
	): Promise<Map<string, ListeningTrack | null>> {
		const out = new Map<string, ListeningTrack | null>();
		const normalized = timestamps.map((t) => (t instanceof Date ? t.toISOString() : t.trim()));
		const parsedOrigin = parsePublicHttpsUrl(profile.origin);
		if (!parsedOrigin) {
			for (const ts of normalized) out.set(ts, null);
			return out;
		}
		const origin = parsedOrigin.origin;
		const missing: string[] = [];

		for (const ts of normalized) {
			const cacheKey = `${origin}::${profile.handle}::${ts}`;
			const cached = this.atCache.get(cacheKey);
			if (cached && cached.expiresAt > Date.now()) {
				out.set(ts, cached.value);
			} else if (!missing.includes(ts)) {
				missing.push(ts);
			}
		}

		if (missing.length === 0) return out;
		if (this.isBackedOff(origin)) {
			for (const ts of missing) out.set(ts, null);
			return out;
		}

		const profileUrl = `${origin}/users/${encodeURIComponent(profile.handle)}`;

		for (let i = 0; i < missing.length; i += 50) {
			const chunk = missing.slice(i, i + 50);
			try {
				const endpoint = `${origin}/api/v1/actors/${encodeURIComponent(profile.handle)}/at`;
				let res: Response;
				if (chunk.length === 1) {
					const qs = new URLSearchParams({
						ts: chunk[0],
						window: String(this.windowSeconds)
					});
					res = await this.fetchWithTimeout(`${endpoint}?${qs.toString()}`);
				} else {
					res = await this.fetchWithTimeout(endpoint, {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ timestamps: chunk, window: this.windowSeconds })
					});
				}

				if (!res.ok) {
					if (res.status >= 500) this.recordOriginFailure(origin);
					for (const ts of chunk) out.set(ts, null);
					continue;
				}

				if (chunk.length === 1) {
					const single = (await res.json()) as ListeningTrack;
					const val =
						single.matched && single.track && single.artist
							? {
									...single,
									cover_url: single.cover_url ? (parsePublicHttpsUrl(single.cover_url)?.href ?? null) : null,
									url: sanitizeHttpUrl(single.url, profileUrl)
								}
							: null;
					this.cacheAt(origin, profile.handle, chunk[0], val);
					out.set(chunk[0], val);
				} else {
					const batchBody = (await res.json()) as {
						actor?: { url?: string };
						results?: Record<string, ListeningTrack | null>;
					};
					const baseUrl = sanitizeHttpUrl(batchBody.actor?.url, profileUrl);
					for (const ts of chunk) {
						const item = batchBody.results?.[ts] ?? null;
						const val =
							item && item.matched && item.track && item.artist
								? {
										...item,
										cover_url: item.cover_url ? (parsePublicHttpsUrl(item.cover_url)?.href ?? null) : null,
										url: sanitizeHttpUrl(item.url, baseUrl)
									}
								: null;
						this.cacheAt(origin, profile.handle, ts, val);
						out.set(ts, val);
					}
				}
			} catch {
				this.recordOriginFailure(origin);
				for (const ts of chunk) out.set(ts, null);
			}
		}

		return out;
	}

	private cacheAt(origin: string, handle: string, ts: string, value: ListeningTrack | null) {
		const parsedMs = Date.parse(ts);
		const isHistorical = !Number.isNaN(parsedMs) && Date.now() - parsedMs > 10 * 60 * 1000;
		const ttl = isHistorical ? this.historicalCacheTtlMs : this.liveCacheTtlMs;
		if (this.atCache.size >= MAX_CACHE_ENTRIES) {
			const oldestKey = this.atCache.keys().next().value;
			if (oldestKey !== undefined) this.atCache.delete(oldestKey);
		}
		this.atCache.set(`${origin}::${handle}::${ts}`, {
			value,
			expiresAt: Date.now() + ttl
		});
	}

	private async flushBatch(batchKey: string) {
		const batch = this.pendingBatches.get(batchKey);
		if (!batch) return;
		this.pendingBatches.delete(batchKey);
		clearTimeout(batch.timer);

		const uniqueTs = [...new Set(batch.items.map((item) => item.ts))];
		const results = await this.getListeningBatch(batch.profile, uniqueTs);

		for (const item of batch.items) {
			item.resolve(results.get(item.ts) ?? null);
		}
	}
}
