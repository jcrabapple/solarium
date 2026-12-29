import type { Tag } from '../api/types';

export interface ActiveHashtag {
  /** Index of the opening `#` in the input string */
  start: number;
  /** Caret index (exclusive end of the active token) */
  end: number;
  /** Characters typed after `#` */
  query: string;
}

export interface HashtagCandidate {
  name: string;
  url?: string;
  following: boolean;
  trending: boolean;
  uses: number;
  accounts: number;
}

function hasUppercase(value: string): boolean {
  return value !== value.toLowerCase();
}

function parseCount(value: string | undefined): number {
  if (!value) return 0;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Sums weekly post and account usage counts from Mastodon's `Tag.history` array.
 */
export function summarizeTagHistory(tag: Pick<Tag, 'history'>): { uses: number; accounts: number } {
  if (!Array.isArray(tag.history) || tag.history.length === 0) {
    return { uses: 0, accounts: 0 };
  }
  let uses = 0;
  let accounts = 0;
  for (const entry of tag.history) {
    uses += parseCount(entry?.uses);
    accounts += parseCount(entry?.accounts);
  }
  return { uses, accounts };
}

/**
 * Detects an active `#hashtag` token immediately before the caret.
 * Triggers only at the start of text or after whitespace or opening punctuation
 * so URLs (`https://example.com/#section`) and mid-word `#` (`foo#bar`, `C#`) are ignored.
 */
export function findActiveHashtag(text: string, caret: number): ActiveHashtag | null {
  const before = text.slice(0, caret);
  const match = before.match(/(^|[\s([{"',;:!?)\]}>.])#([\p{L}\p{M}\p{N}_]*)$/u);
  if (!match) return null;
  const query = match[2] ?? '';
  // Hashtags cannot be all digits (e.g. `#123`).
  if (query.length > 0 && /^\d+$/u.test(query)) return null;
  const start = caret - query.length - 1; // index of '#'
  return { start, end: caret, query };
}

function mergeIntoMap(
  map: Map<string, HashtagCandidate>,
  candidate: HashtagCandidate,
): void {
  const cleanName = candidate.name.trim().replace(/^#/, '');
  if (!cleanName) return;
  const key = cleanName.toLowerCase();
  const existing = map.get(key);
  if (!existing) {
    map.set(key, {
      ...candidate,
      name: cleanName,
    });
    return;
  }

  // Prefer CamelCase / mixed-case display name over all-lowercase
  const preferredName =
    !hasUppercase(existing.name) && hasUppercase(cleanName) ? cleanName : existing.name;

  map.set(key, {
    name: preferredName,
    url: existing.url || candidate.url,
    following: existing.following || candidate.following,
    trending: existing.trending || candidate.trending,
    uses: Math.max(existing.uses, candidate.uses),
    accounts: Math.max(existing.accounts, candidate.accounts),
  });
}

/**
 * Builds a deduplicated tag directory from followed and trending tag lists.
 */
export function buildHashtagDirectory(
  followedTags: readonly Tag[],
  trendingTags: readonly Tag[],
): HashtagCandidate[] {
  const merged = new Map<string, HashtagCandidate>();

  for (const tag of followedTags) {
    const { uses, accounts } = summarizeTagHistory(tag);
    mergeIntoMap(merged, {
      name: tag.name,
      url: tag.url,
      following: true,
      trending: false,
      uses,
      accounts,
    });
  }

  for (const tag of trendingTags) {
    const { uses, accounts } = summarizeTagHistory(tag);
    mergeIntoMap(merged, {
      name: tag.name,
      url: tag.url,
      following: Boolean(tag.following),
      trending: true,
      uses,
      accounts,
    });
  }

  return Array.from(merged.values());
}

/**
 * Merges cached directory candidates with live server `Tag[]` search results case-insensitively.
 */
export function mergeHashtagCandidates(
  directory: readonly HashtagCandidate[],
  remoteTags: readonly Tag[],
): HashtagCandidate[] {
  const merged = new Map<string, HashtagCandidate>();
  for (const entry of directory) {
    mergeIntoMap(merged, entry);
  }
  for (const tag of remoteTags) {
    const { uses, accounts } = summarizeTagHistory(tag);
    mergeIntoMap(merged, {
      name: tag.name,
      url: tag.url,
      following: Boolean(tag.following),
      trending: false,
      uses,
      accounts,
    });
  }
  return Array.from(merged.values());
}

/**
 * Ranks hashtag candidates for autocomplete:
 * 1. Prefix matches ahead of substring matches
 * 2. Followed tags
 * 3. Trending tags
 * 4. Weekly post usage (`Tag.history`), then weekly accounts, then alphabetical
 */
export function rankHashtagCandidates(
  candidates: readonly HashtagCandidate[],
  rawQuery: string,
  limit = 7,
): HashtagCandidate[] {
  const q = rawQuery.trim().replace(/^#/, '').toLowerCase();

  // Deduplicate defensively in case callers pass unmerged arrays
  const deduped = new Map<string, HashtagCandidate>();
  for (const c of candidates) {
    mergeIntoMap(deduped, c);
  }

  const matched: Array<{ item: HashtagCandidate; lower: string; isPrefix: boolean }> = [];
  for (const item of deduped.values()) {
    const lower = item.name.toLowerCase();
    if (!q) {
      matched.push({ item, lower, isPrefix: true });
    } else if (lower.startsWith(q)) {
      matched.push({ item, lower, isPrefix: true });
    } else if (lower.includes(q)) {
      matched.push({ item, lower, isPrefix: false });
    }
  }

  matched.sort((a, b) => {
    if (a.isPrefix !== b.isPrefix) return a.isPrefix ? -1 : 1;
    if (a.item.following !== b.item.following) return a.item.following ? -1 : 1;
    if (a.item.trending !== b.item.trending) return a.item.trending ? -1 : 1;
    if (a.item.uses !== b.item.uses) return b.item.uses - a.item.uses;
    if (a.item.accounts !== b.item.accounts) return b.item.accounts - a.item.accounts;
    return a.lower.localeCompare(b.lower);
  });

  return matched.slice(0, limit).map((entry) => entry.item);
}

/**
 * Resolves the inserted hashtag name, preserving CamelCase from the tag name
 * or from the user's typed prefix when the server tag name is all-lowercase.
 */
export function resolveHashtagInsertionName(candidateName: string, typedQuery: string): string {
  const cleanCandidate = candidateName.trim().replace(/^#/, '');
  const cleanQuery = typedQuery.trim().replace(/^#/, '');
  if (
    cleanQuery &&
    !hasUppercase(cleanCandidate) &&
    hasUppercase(cleanQuery) &&
    cleanCandidate.toLowerCase().startsWith(cleanQuery.toLowerCase())
  ) {
    return cleanQuery + cleanCandidate.slice(cleanQuery.length);
  }
  return cleanCandidate;
}

/**
 * Formats weekly usage metadata for the hashtag autocomplete row subtitle.
 */
export function formatHashtagUsage(uses: number, accounts: number): string | null {
  if (uses <= 0 && accounts <= 0) return null;
  const parts: string[] = [];
  if (uses > 0) {
    parts.push(`${uses.toLocaleString()} ${uses === 1 ? 'post' : 'posts'}`);
  }
  if (accounts > 0) {
    parts.push(`${accounts.toLocaleString()} ${accounts === 1 ? 'person' : 'people'}`);
  }
  return `${parts.join(' · ')} this week`;
}
