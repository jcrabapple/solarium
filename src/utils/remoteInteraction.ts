import { normalizeInstanceHost } from '../api/client';
import { safeExternalUrl } from './html';

const EXPLICIT_HTTP_SCHEME_RE = /^https?:\/\//i;
const FORBIDDEN_INPUT_CHARS_RE = /[\s\\?#\u0000-\u001F\u007F]/;
const VALID_HANDLE_USERNAME_RE = /^[a-zA-Z0-9._-]+$/;

/**
 * Extracts and validates a Fediverse instance hostname from either:
 * - a Fediverse handle (`you@mastodon.social` or `@you@mastodon.social`)
 * - a bare server domain (`mastodon.social`)
 * - an explicit http(s) server URL (`https://mastodon.social`)
 *
 * Returns the canonical lowercase hostname or `null` if invalid.
 */
export function extractRemoteInstanceHost(input: string): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed || FORBIDDEN_INPUT_CHARS_RE.test(trimmed)) {
    return null;
  }

  if (EXPLICIT_HTTP_SCHEME_RE.test(trimmed)) {
    const host = normalizeInstanceHost(trimmed);
    return host || null;
  }

  if (trimmed.includes('@')) {
    const withoutLeadingAt = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
    const parts = withoutLeadingAt.split('@');
    if (parts.length !== 2) {
      return null;
    }
    const [username, domain] = parts;
    if (!username || !VALID_HANDLE_USERNAME_RE.test(username) || !domain) {
      return null;
    }
    const host = normalizeInstanceHost(domain);
    return host || null;
  }

  const host = normalizeInstanceHost(trimmed);
  return host || null;
}

export interface RemoteInteractionTarget {
  host: string;
  url: string;
}

/**
 * Constructs a validated `https://<host>/authorize_interaction?uri=<postUrl>` URL
 * for redirecting a guest to interact with a post on their home Fediverse server.
 */
export function buildRemoteInteractionUrl(
  remoteInput: string,
  postUrl: string | null | undefined,
): RemoteInteractionTarget | null {
  const host = extractRemoteInstanceHost(remoteInput);
  if (!host) return null;

  const canonicalPostUrl = safeExternalUrl(postUrl);
  if (!canonicalPostUrl) return null;

  const origin = `https://${host}`;
  let target: URL;
  try {
    target = new URL('/authorize_interaction', origin);
  } catch {
    return null;
  }
  if (target.origin !== origin) {
    return null;
  }
  target.searchParams.set('uri', canonicalPostUrl);

  return {
    host,
    url: target.toString(),
  };
}
