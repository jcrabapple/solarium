import { normalizeInstanceHost } from '../api/client';

export const EXPLORE_SOURCE_EVENT = 'solarium:explore-source-changed';

export const SUGGESTED_EXPLORE_SERVERS = [
  'mastodon.social',
  'hachyderm.io',
  'fosstodon.org',
  'mas.to',
] as const;

function storageKey(scopeId: string): string {
  return `solarium:explore-source:v1:${scopeId}`;
}

export function loadExploreSource(scopeId: string | null | undefined): string | null {
  if (!scopeId) return null;
  try {
    const raw = localStorage.getItem(storageKey(scopeId));
    if (!raw) return null;
    const normalized = normalizeInstanceHost(raw);
    return normalized && normalized.includes('.') ? normalized : null;
  } catch {
    return null;
  }
}

export function saveExploreSource(
  scopeId: string | null | undefined,
  host: string | null,
): string | null {
  if (!scopeId) return null;
  const normalized = host ? normalizeInstanceHost(host) : null;
  const valid = normalized && normalized.includes('.') ? normalized : null;
  try {
    if (valid) {
      localStorage.setItem(storageKey(scopeId), valid);
    } else {
      localStorage.removeItem(storageKey(scopeId));
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EXPLORE_SOURCE_EVENT, { detail: { scopeId, host: valid } }));
  }
  return valid;
}

export function isTrendsUnsupportedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: number }).status;
  if (status === 404 || status === 405 || status === 501) return true;
  if (err instanceof Error) {
    return /\b(404|405|501)\b|not found|not implemented/i.test(err.message);
  }
  return false;
}
