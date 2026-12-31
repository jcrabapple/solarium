import { createAbortError, isAbortError, type IMastodonClient } from '../api/client';
import type { Account, Status } from '../api/types';

export type CatchupWindow =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 'beyond';

export type CatchupCategory =
  | 'all'
  | 'posts'
  | 'boosts'
  | 'replies'
  | 'media'
  | 'links'
  | 'polls';

export type CatchupSort =
  | 'chronological'
  | 'replies'
  | 'favourites'
  | 'boosts'
  | 'density';

export interface CatchupWindowOption {
  value: CatchupWindow;
  label: string;
}

export interface CatchupCategoryOption {
  value: CatchupCategory;
  label: string;
}

export interface CatchupSortOption {
  value: CatchupSort;
  label: string;
}

export const CATCHUP_WINDOW_OPTIONS: readonly CatchupWindowOption[] = [
  { value: 1, label: 'Last 1 hour' },
  { value: 2, label: 'Last 2 hours' },
  { value: 3, label: 'Last 3 hours' },
  { value: 4, label: 'Last 4 hours' },
  { value: 5, label: 'Last 5 hours' },
  { value: 6, label: 'Last 6 hours' },
  { value: 7, label: 'Last 7 hours' },
  { value: 8, label: 'Last 8 hours' },
  { value: 9, label: 'Last 9 hours' },
  { value: 10, label: 'Last 10 hours' },
  { value: 11, label: 'Last 11 hours' },
  { value: 12, label: 'Last 12 hours' },
  { value: 'beyond', label: 'Beyond 12 hours' },
];

export const CATCHUP_CATEGORY_OPTIONS: readonly CatchupCategoryOption[] = [
  { value: 'all', label: 'All' },
  { value: 'posts', label: 'Posts' },
  { value: 'boosts', label: 'Boosts' },
  { value: 'replies', label: 'Replies' },
  { value: 'media', label: 'Media' },
  { value: 'links', label: 'Links' },
  { value: 'polls', label: 'Polls' },
];

export const CATCHUP_SORT_OPTIONS: readonly CatchupSortOption[] = [
  { value: 'chronological', label: 'Chronological' },
  { value: 'replies', label: 'Most Replies' },
  { value: 'favourites', label: 'Most Favorites' },
  { value: 'boosts', label: 'Most Boosts' },
  { value: 'density', label: 'Density' },
];

export const DEFAULT_CATCHUP_WINDOW: CatchupWindow = 12;
export const CATCHUP_PAGE_DELAY_MS = 1000;
export const CATCHUP_MAX_PAGES = 20;
export const CATCHUP_PAGE_LIMIT = 40;

export interface CatchupFetchProgress {
  page: number;
  maxPages: number;
  count: number;
  waiting: boolean;
  oldestCreatedAt: string | null;
}

export interface CatchupFetchOptions {
  window: CatchupWindow;
  signal?: AbortSignal;
  delayMs?: number;
  maxPages?: number;
  pageLimit?: number;
  nowMs?: number;
  onProgress?: (progress: CatchupFetchProgress) => void;
}

export interface CatchupFetchResult {
  statuses: Status[];
  pagesFetched: number;
  truncated: boolean;
  fetchedAt: number;
}

export interface CatchupAuthorGroup {
  account: Account;
  statuses: Status[];
}

export type CatchupCategoryCounts = Record<CatchupCategory, number>;

export function getCatchupWindowLabel(windowValue: CatchupWindow): string {
  return (
    CATCHUP_WINDOW_OPTIONS.find((opt) => opt.value === windowValue)?.label ??
    'Last 12 hours'
  );
}

export function parseCatchupWindow(raw: string): CatchupWindow {
  if (raw === 'beyond') return 'beyond';
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 12) {
    return parsed as CatchupWindow;
  }
  return DEFAULT_CATCHUP_WINDOW;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function parseTimestampMs(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Deduplicates statuses by raw ID and deduplicates boosts targeting the same
 * underlying status. If both an original post and a boost of that post appear
 * in the digest window, the original post is preferred while preserving order.
 */
export function deduplicateCatchupStatuses(statuses: readonly Status[]): Status[] {
  const seenRawIds = new Set<string>();
  const targetIndexById = new Map<string, number>();
  const result: Status[] = [];

  for (const status of statuses) {
    if (seenRawIds.has(status.id)) continue;
    seenRawIds.add(status.id);

    const targetId = status.reblog ? status.reblog.id : status.id;
    const existingIdx = targetIndexById.get(targetId);

    if (existingIdx === undefined) {
      targetIndexById.set(targetId, result.length);
      result.push(status);
    } else if (!status.reblog && result[existingIdx]?.reblog) {
      // Replace an earlier boost with the original post when both exist in the window
      result[existingIdx] = status;
    }
  }

  return result;
}

export function formatCatchupError(err: unknown): string {
  if (err instanceof Error) {
    const msg = err.message || '';
    if (/\b429\b|rate.?limit|too many requests/i.test(msg)) {
      return 'Your server rate-limited Catch-up requests. Wait a moment and try again, or choose a shorter time window.';
    }
    return msg || 'Could not load your Catch-up digest.';
  }
  return 'Could not load your Catch-up digest.';
}

/**
 * Paginates `/api/v1/timelines/home` via `client.getTimelinePage` with a
 * rate-limit-safe inter-page delay, hard page cap, abort support, and boost
 * deduplication.
 */
export async function fetchCatchupDigest(
  client: Pick<IMastodonClient, 'getTimelinePage'>,
  options: CatchupFetchOptions,
): Promise<CatchupFetchResult> {
  const {
    window: windowValue,
    signal,
    delayMs = CATCHUP_PAGE_DELAY_MS,
    maxPages = CATCHUP_MAX_PAGES,
    pageLimit = CATCHUP_PAGE_LIMIT,
    nowMs = Date.now(),
    onProgress,
  } = options;

  if (signal?.aborted) {
    throw createAbortError();
  }

  const cutoffMs =
    typeof windowValue === 'number' ? nowMs - windowValue * 3_600_000 : null;
  const collected: Status[] = [];
  const seenCursors = new Set<string>();
  let maxId: string | undefined;
  let pagesFetched = 0;
  let truncated = false;
  let oldestCreatedAt: string | null = null;

  while (pagesFetched < maxPages) {
    if (signal?.aborted) {
      throw createAbortError();
    }

    if (pagesFetched > 0) {
      onProgress?.({
        page: pagesFetched,
        maxPages,
        count: collected.length,
        waiting: true,
        oldestCreatedAt,
      });
      await sleepWithAbort(delayMs, signal);
    }

    pagesFetched += 1;
    onProgress?.({
      page: pagesFetched,
      maxPages,
      count: collected.length,
      waiting: false,
      oldestCreatedAt,
    });

    const page = await client.getTimelinePage('home', {
      max_id: maxId,
      limit: pageLimit,
      signal,
    });

    if (signal?.aborted) {
      throw createAbortError();
    }

    if (!page.items.length) {
      break;
    }

    let crossedCutoff = false;
    for (const item of page.items) {
      const createdMs = parseTimestampMs(item.created_at);
      if (cutoffMs !== null && createdMs > 0 && createdMs < cutoffMs) {
        crossedCutoff = true;
        continue;
      }
      collected.push(item);
      oldestCreatedAt = item.created_at;
    }

    onProgress?.({
      page: pagesFetched,
      maxPages,
      count: collected.length,
      waiting: false,
      oldestCreatedAt,
    });

    if (crossedCutoff) {
      break;
    }

    if (!page.nextMaxId || seenCursors.has(page.nextMaxId)) {
      break;
    }

    if (pagesFetched >= maxPages) {
      truncated = true;
      break;
    }

    seenCursors.add(page.nextMaxId);
    maxId = page.nextMaxId;
  }

  return {
    statuses: deduplicateCatchupStatuses(collected),
    pagesFetched,
    truncated,
    fetchedAt: nowMs,
  };
}

const EXTERNAL_LINK_RE = /<a\b[^>]*href=["']https?:\/\/[^"']+["'][^>]*>/gi;
const MENTION_OR_TAG_CLASS_RE = /\bclass=["'][^"']*\b(mention|hashtag|u-url)\b/i;

export function statusHasExternalLink(status: Status): boolean {
  const actual = status.reblog ?? status;
  if (actual.card?.url) return true;
  if (!actual.content) return false;
  EXTERNAL_LINK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = EXTERNAL_LINK_RE.exec(actual.content)) !== null) {
    if (!MENTION_OR_TAG_CLASS_RE.test(match[0])) {
      return true;
    }
  }
  return false;
}

export function isReplyToOther(status: Status): boolean {
  if (status.reblog) return false;
  if (!status.in_reply_to_id) return false;
  return status.in_reply_to_account_id !== status.account.id;
}

export function matchesCatchupCategory(
  status: Status,
  category: CatchupCategory,
): boolean {
  const actual = status.reblog ?? status;
  switch (category) {
    case 'all':
      return true;
    case 'posts':
      return !status.reblog && !isReplyToOther(status);
    case 'boosts':
      return Boolean(status.reblog);
    case 'replies':
      return isReplyToOther(status);
    case 'media':
      return actual.media_attachments.length > 0;
    case 'links':
      return statusHasExternalLink(status);
    case 'polls':
      return Boolean(actual.poll);
  }
}

export function computeCategoryCounts(
  statuses: readonly Status[],
): CatchupCategoryCounts {
  const counts: CatchupCategoryCounts = {
    all: statuses.length,
    posts: 0,
    boosts: 0,
    replies: 0,
    media: 0,
    links: 0,
    polls: 0,
  };

  for (const status of statuses) {
    const actual = status.reblog ?? status;
    if (status.reblog) {
      counts.boosts += 1;
    } else if (isReplyToOther(status)) {
      counts.replies += 1;
    } else {
      counts.posts += 1;
    }
    if (actual.media_attachments.length > 0) {
      counts.media += 1;
    }
    if (statusHasExternalLink(status)) {
      counts.links += 1;
    }
    if (actual.poll) {
      counts.polls += 1;
    }
  }

  return counts;
}

export function filterCatchupStatuses(
  statuses: readonly Status[],
  category: CatchupCategory,
): Status[] {
  if (category === 'all') return [...statuses];
  return statuses.filter((s) => matchesCatchupCategory(s, category));
}

function computeDensityScore(status: Status, referenceTimeMs: number): number {
  const actual = status.reblog ?? status;
  const engagement =
    actual.replies_count * 2 + actual.reblogs_count * 1.5 + actual.favourites_count;
  const createdMs = parseTimestampMs(actual.created_at);
  const ageHours = Math.max(0.25, (referenceTimeMs - createdMs) / 3_600_000);
  return engagement / ageHours;
}

export function sortCatchupStatuses(
  statuses: readonly Status[],
  sort: CatchupSort,
  referenceTimeMs: number,
): Status[] {
  const copy = [...statuses];
  copy.sort((a, b) => {
    const actualA = a.reblog ?? a;
    const actualB = b.reblog ?? b;
    const timeDiff = parseTimestampMs(b.created_at) - parseTimestampMs(a.created_at);

    switch (sort) {
      case 'chronological':
        return timeDiff;
      case 'replies':
        return actualB.replies_count - actualA.replies_count || timeDiff;
      case 'favourites':
        return actualB.favourites_count - actualA.favourites_count || timeDiff;
      case 'boosts':
        return actualB.reblogs_count - actualA.reblogs_count || timeDiff;
      case 'density': {
        const densityDiff =
          computeDensityScore(b, referenceTimeMs) -
          computeDensityScore(a, referenceTimeMs);
        return densityDiff !== 0 ? densityDiff : timeDiff;
      }
    }
  });
  return copy;
}

export function groupCatchupByAuthor(
  statuses: readonly Status[],
): CatchupAuthorGroup[] {
  const groups: CatchupAuthorGroup[] = [];
  const groupByAccountId = new Map<string, CatchupAuthorGroup>();

  for (const status of statuses) {
    const author = status.account;
    let group = groupByAccountId.get(author.id);
    if (!group) {
      group = { account: author, statuses: [] };
      groupByAccountId.set(author.id, group);
      groups.push(group);
    }
    group.statuses.push(status);
  }

  return groups;
}

export function formatSnapshotLabel(
  fetchedAt: number,
  nowMs: number = Date.now(),
): string {
  const date = new Date(fetchedAt);
  const now = new Date(nowMs);
  const timeStr = date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isSameDay) {
    return `Today ${timeStr}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  if (isYesterday) {
    return `Yesterday ${timeStr}`;
  }

  const dateStr = date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
  return `${dateStr}, ${timeStr}`;
}

export { isAbortError };
