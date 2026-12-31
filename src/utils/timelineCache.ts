import type { Status } from '../api/types';
import { mapStatusPages } from './timeline';

export type TimelineCacheKind =
  | 'home'
  | 'local'
  | 'federated'
  | 'bookmarks'
  | 'favourites'
  | 'list'
  | 'tag';

export const DEFAULT_MAX_CACHED_TIMELINES = 8;
export const DEFAULT_MAX_CACHED_PAGES = 10;
export const MAX_CACHED_QUEUED_STATUSES = 250;

export interface TimelineCacheKeyParams {
  sessionId: string;
  kind: TimelineCacheKind;
  listId?: string;
  tag?: string;
  hideBoosts: boolean;
  hideReplies: boolean;
  onlyMedia: boolean;
  serverExcludeReblogs: boolean;
  serverExcludeReplies: boolean;
}

export interface TimelineCacheEntry {
  pages: Status[][];
  nextMaxId: string | null;
  queuedNew: Status[];
  kbdSelectedId: string | null;
  timelineVersion: number;
  savedAt: number;
}

export interface TimelineCache {
  get: (key: string, timelineVersion: number) => TimelineCacheEntry | undefined;
  set: (key: string, entry: TimelineCacheEntry) => void;
  patchStatus: (status: Status) => void;
  delete: (key: string) => void;
  clearSession: (sessionId: string) => void;
  clear: () => void;
  readonly size: number;
}

export interface TimelineCacheOptions {
  maxEntries?: number;
  maxPages?: number;
}

export function buildTimelineCacheKey(params: TimelineCacheKeyParams): string {
  const scope =
    params.kind === 'list'
      ? `list:${params.listId ?? ''}`
      : params.kind === 'tag'
        ? `tag:${params.tag ?? ''}`
        : params.kind;
  const filters = [
    params.hideBoosts ? '1' : '0',
    params.hideReplies ? '1' : '0',
    params.onlyMedia ? '1' : '0',
    params.serverExcludeReblogs ? '1' : '0',
    params.serverExcludeReplies ? '1' : '0',
  ].join('');
  return `${encodeURIComponent(params.sessionId)}|${scope}|${filters}`;
}

function getCacheKeyScope(key: string): string | null {
  const parts = key.split('|');
  return parts.length >= 2 ? parts[1] : null;
}

function patchStatusList(list: Status[], mapper: (status: Status) => Status): Status[] {
  let changed = false;
  let next: Status[] | null = null;
  for (let i = 0; i < list.length; i += 1) {
    const current = list[i];
    const mapped = mapper(current);
    if (mapped !== current) {
      if (!next) next = list.slice(0, i);
      next.push(mapped);
      changed = true;
    } else if (next) {
      next.push(current);
    }
  }
  return changed && next ? next : list;
}

export function createTimelineCache(options: TimelineCacheOptions = {}): TimelineCache {
  const maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_CACHED_TIMELINES);
  const maxPages = Math.max(1, options.maxPages ?? DEFAULT_MAX_CACHED_PAGES);
  const entries = new Map<string, TimelineCacheEntry>();

  const get = (key: string, timelineVersion: number): TimelineCacheEntry | undefined => {
    const entry = entries.get(key);
    if (!entry) return undefined;
    if (entry.timelineVersion !== timelineVersion) {
      entries.delete(key);
      return undefined;
    }
    // Refresh LRU recency
    entries.delete(key);
    entries.set(key, entry);
    return entry;
  };

  const set = (key: string, entry: TimelineCacheEntry): void => {
    let boundedPages = entry.pages;
    let boundedNextMaxId = entry.nextMaxId;

    if (boundedPages.length > maxPages) {
      boundedPages = boundedPages.slice(0, maxPages);
      const lastPage = boundedPages[boundedPages.length - 1];
      const lastStatus = lastPage?.[lastPage.length - 1];
      if (lastStatus?.id) {
        boundedNextMaxId = lastStatus.id;
      }
    }

    const boundedQueued =
      entry.queuedNew.length > MAX_CACHED_QUEUED_STATUSES
        ? entry.queuedNew.slice(0, MAX_CACHED_QUEUED_STATUSES)
        : entry.queuedNew;

    const normalized: TimelineCacheEntry = {
      pages: boundedPages,
      nextMaxId: boundedNextMaxId,
      queuedNew: boundedQueued,
      kbdSelectedId: entry.kbdSelectedId,
      timelineVersion: entry.timelineVersion,
      savedAt: entry.savedAt,
    };

    entries.delete(key);
    entries.set(key, normalized);

    while (entries.size > maxEntries) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) break;
      entries.delete(oldestKey);
    }
  };

  const patchStatus = (status: Status): void => {
    const unwrapped = status.reblog ?? status;
    for (const [key, entry] of Array.from(entries.entries())) {
      let matched = false;
      const patchItem = (s: Status): Status => {
        if (s.id === unwrapped.id) {
          matched = true;
          return unwrapped;
        }
        if (s.reblog?.id === unwrapped.id) {
          matched = true;
          return { ...s, reblog: unwrapped };
        }
        return s;
      };

      const nextPages = mapStatusPages(entry.pages, patchItem);
      const nextQueued = patchStatusList(entry.queuedNew, patchItem);

      const scope = getCacheKeyScope(key);
      if (
        (scope === 'bookmarks' &&
          ((matched && unwrapped.bookmarked === false) ||
            (!matched && unwrapped.bookmarked === true))) ||
        (scope === 'favourites' &&
          ((matched && unwrapped.favourited === false) ||
            (!matched && unwrapped.favourited === true)))
      ) {
        entries.delete(key);
        continue;
      }

      if (nextPages !== entry.pages || nextQueued !== entry.queuedNew) {
        entries.set(key, {
          ...entry,
          pages: nextPages,
          queuedNew: nextQueued,
        });
      }
    }
  };

  const del = (key: string): void => {
    entries.delete(key);
  };

  const clearSession = (sessionId: string): void => {
    const prefix = `${encodeURIComponent(sessionId)}|`;
    for (const key of Array.from(entries.keys())) {
      if (key.startsWith(prefix)) {
        entries.delete(key);
      }
    }
  };

  const clear = (): void => {
    entries.clear();
  };

  return {
    get,
    set,
    patchStatus,
    delete: del,
    clearSession,
    clear,
    get size() {
      return entries.size;
    },
  };
}
