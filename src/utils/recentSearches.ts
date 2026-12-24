const MAX_RECENT_SEARCHES = 10;
export const RECENT_SEARCHES_EVENT = 'solarium:recent-searches-changed';

function storageKey(sessionKey: string): string {
  return `solarium:recent-searches:${sessionKey}`;
}

function notifyChanged(sessionKey: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(RECENT_SEARCHES_EVENT, { detail: { sessionKey } }));
  }
}

export function loadRecentSearches(sessionKey: string | null | undefined): string[] {
  if (!sessionKey) return [];
  try {
    const raw = localStorage.getItem(storageKey(sessionKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

export function saveRecentSearch(sessionKey: string | null | undefined, rawQuery: string): string[] {
  const query = rawQuery.trim();
  if (!sessionKey || !query) return loadRecentSearches(sessionKey);

  const existing = loadRecentSearches(sessionKey);
  const lower = query.toLowerCase();
  const next = [query, ...existing.filter((item) => item.toLowerCase() !== lower)].slice(
    0,
    MAX_RECENT_SEARCHES,
  );
  try {
    localStorage.setItem(storageKey(sessionKey), JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  notifyChanged(sessionKey);
  return next;
}

export function removeRecentSearch(sessionKey: string | null | undefined, query: string): string[] {
  if (!sessionKey) return [];
  const lower = query.trim().toLowerCase();
  const next = loadRecentSearches(sessionKey).filter((item) => item.toLowerCase() !== lower);
  try {
    if (next.length === 0) {
      localStorage.removeItem(storageKey(sessionKey));
    } else {
      localStorage.setItem(storageKey(sessionKey), JSON.stringify(next));
    }
  } catch {
    // Ignore storage errors
  }
  notifyChanged(sessionKey);
  return next;
}

export function clearRecentSearches(sessionKey: string | null | undefined): void {
  if (!sessionKey) return;
  try {
    localStorage.removeItem(storageKey(sessionKey));
  } catch {
    // Ignore storage errors
  }
  notifyChanged(sessionKey);
}
