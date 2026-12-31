import type { Status } from '../api/types';

export type TimelineEntry =
  | { type: 'status'; key: string; status: Status }
  | { type: 'boosts-carousel'; key: string; items: Status[] };

export interface TimelineTransformOptions {
  groupBoosts: boolean;
  hideBoosts: boolean;
  hideReplies: boolean;
  onlyMedia: boolean;
}

export function isStatusHiddenByFilter(status: Status): boolean {
  const actual = status.reblog ?? status;
  const filters = [...(status.filtered ?? []), ...(actual.filtered ?? [])];
  return filters.some((f) => f.filter.filter_action === 'hide');
}

export function getStatusFilterWarning(status: Status): string | null {
  const actual = status.reblog ?? status;
  const filters = [...(status.filtered ?? []), ...(actual.filtered ?? [])];
  const warn = filters.find((f) => f.filter.filter_action === 'warn' || f.filter.filter_action === 'blur');
  return warn ? warn.filter.title : null;
}

export function matchesTimelineFilters(
  st: Status,
  opts: Pick<TimelineTransformOptions, 'hideBoosts' | 'hideReplies' | 'onlyMedia'>,
): boolean {
  if (isStatusHiddenByFilter(st)) return false;
  const actual = st.reblog ?? st;
  if (opts.hideBoosts && st.reblog) return false;
  if (opts.hideReplies && actual.in_reply_to_id) return false;
  if (opts.onlyMedia && actual.media_attachments.length === 0) return false;
  return true;
}

export const MAX_SINGLE_CHUNK = 35;

export interface LoadedStatusIndex {
  statusIds: Set<string>;
  reblogTargetIds: Set<string>;
}

export interface MutableLoadedStatusIndex extends LoadedStatusIndex {
  statusIdToReblogTarget: Map<string, string>;
  reblogTargetToStatusIds: Map<string, Set<string>>;
}

export function createMutableLoadedStatusIndex(
  statuses: readonly Status[] = [],
): MutableLoadedStatusIndex {
  const index: MutableLoadedStatusIndex = {
    statusIds: new Set<string>(),
    reblogTargetIds: new Set<string>(),
    statusIdToReblogTarget: new Map<string, string>(),
    reblogTargetToStatusIds: new Map<string, Set<string>>(),
  };
  addStatusesToLoadedIndex(index, statuses);
  return index;
}

export function createMutableLoadedStatusIndexFromPages(
  pages: readonly (readonly Status[])[],
): MutableLoadedStatusIndex {
  const index = createMutableLoadedStatusIndex();
  for (const page of pages) {
    addStatusesToLoadedIndex(index, page);
  }
  return index;
}

export function addStatusesToLoadedIndex(
  index: MutableLoadedStatusIndex,
  statuses: readonly Status[],
): boolean {
  let changed = false;
  for (const s of statuses) {
    if (!index.statusIds.has(s.id)) {
      index.statusIds.add(s.id);
      changed = true;
    }
    if (s.reblog) {
      const targetId = s.reblog.id;
      index.statusIdToReblogTarget.set(s.id, targetId);
      let wrappers = index.reblogTargetToStatusIds.get(targetId);
      if (!wrappers) {
        wrappers = new Set<string>();
        index.reblogTargetToStatusIds.set(targetId, wrappers);
      }
      if (!wrappers.has(s.id)) {
        wrappers.add(s.id);
        index.reblogTargetIds.add(targetId);
        changed = true;
      }
    }
  }
  return changed;
}

function unlinkStatusFromLoadedIndex(
  index: MutableLoadedStatusIndex,
  statusId: string,
): boolean {
  const removed = index.statusIds.delete(statusId);
  const targetId = index.statusIdToReblogTarget.get(statusId);
  if (targetId !== undefined) {
    index.statusIdToReblogTarget.delete(statusId);
    const wrappers = index.reblogTargetToStatusIds.get(targetId);
    if (wrappers) {
      wrappers.delete(statusId);
      if (wrappers.size === 0) {
        index.reblogTargetToStatusIds.delete(targetId);
        index.reblogTargetIds.delete(targetId);
      }
    }
  }
  return removed;
}

export function removeStatusIdFromLoadedIndex(
  index: MutableLoadedStatusIndex,
  deletedId: string,
): boolean {
  let changed = unlinkStatusFromLoadedIndex(index, deletedId);
  const wrappers = index.reblogTargetToStatusIds.get(deletedId);
  if (wrappers) {
    for (const wrapperId of Array.from(wrappers)) {
      if (unlinkStatusFromLoadedIndex(index, wrapperId)) {
        changed = true;
      }
    }
    index.reblogTargetToStatusIds.delete(deletedId);
    index.reblogTargetIds.delete(deletedId);
  }
  return changed;
}

export function removeStatusesFromLoadedIndex(
  index: MutableLoadedStatusIndex,
  removedStatuses: readonly Status[],
): boolean {
  let changed = false;
  for (const s of removedStatuses) {
    if (unlinkStatusFromLoadedIndex(index, s.id)) {
      changed = true;
    }
  }
  return changed;
}

export function snapshotLoadedStatusIndex(index: LoadedStatusIndex): LoadedStatusIndex {
  return {
    statusIds: new Set(index.statusIds),
    reblogTargetIds: new Set(index.reblogTargetIds),
  };
}

export function buildLoadedStatusIndex(statuses: readonly Status[]): LoadedStatusIndex {
  const statusIds = new Set<string>();
  const reblogTargetIds = new Set<string>();
  for (const s of statuses) {
    statusIds.add(s.id);
    if (s.reblog) {
      reblogTargetIds.add(s.reblog.id);
    }
  }
  return { statusIds, reblogTargetIds };
}

export function mapStatusPages(
  pages: Status[][],
  mapper: (status: Status) => Status,
): Status[][] {
  let pagesChanged = false;
  const nextPages = pages.map((page) => {
    let pageChanged = false;
    let nextPage: Status[] | null = null;
    for (let i = 0; i < page.length; i += 1) {
      const current = page[i];
      const mapped = mapper(current);
      if (mapped !== current) {
        if (!nextPage) {
          nextPage = page.slice(0, i);
        }
        nextPage.push(mapped);
        pageChanged = true;
      } else if (nextPage) {
        nextPage.push(current);
      }
    }
    if (pageChanged && nextPage) {
      pagesChanged = true;
      return nextPage;
    }
    return page;
  });
  return pagesChanged ? nextPages : pages;
}

export function filterStatusPages(
  pages: Status[][],
  predicate: (status: Status) => boolean,
): { pages: Status[][]; removed: Status[]; changed: boolean } {
  let changed = false;
  const removed: Status[] = [];
  const nextPages: Status[][] = [];

  for (const page of pages) {
    let pageChanged = false;
    let nextPage: Status[] | null = null;
    for (let i = 0; i < page.length; i += 1) {
      const st = page[i];
      if (predicate(st)) {
        if (nextPage) nextPage.push(st);
      } else {
        if (!nextPage) nextPage = page.slice(0, i);
        removed.push(st);
        pageChanged = true;
      }
    }
    if (pageChanged) {
      changed = true;
      if (nextPage && nextPage.length > 0) {
        nextPages.push(nextPage);
      }
    } else if (page.length > 0) {
      nextPages.push(page);
    }
  }

  return {
    pages: changed ? nextPages : pages,
    removed,
    changed,
  };
}

export function prependStatusesToPages(
  prev: Status[][],
  incoming: Status[],
  maxPageSize = MAX_SINGLE_CHUNK,
): Status[][] {
  if (incoming.length === 0) return prev;

  const chunkedIncoming: Status[][] = [];
  if (incoming.length <= maxPageSize) {
    chunkedIncoming.push(incoming);
  } else {
    for (let i = 0; i < incoming.length; i += maxPageSize) {
      chunkedIncoming.push(incoming.slice(i, i + maxPageSize));
    }
  }

  if (prev.length === 0) {
    return chunkedIncoming;
  }

  const lastIncomingChunk = chunkedIncoming[chunkedIncoming.length - 1];
  if (lastIncomingChunk.length + prev[0].length <= maxPageSize) {
    const mergedFirst = [...lastIncomingChunk, ...prev[0]];
    return [
      ...chunkedIncoming.slice(0, -1),
      mergedFirst,
      ...prev.slice(1),
    ];
  }

  return [...chunkedIncoming, ...prev];
}

export function isStatusInLoadedIndex(incoming: Status, index: LoadedStatusIndex): boolean {
  if (index.statusIds.has(incoming.id)) return true;
  if (!incoming.reblog) return false;
  const targetId = incoming.reblog.id;
  return index.statusIds.has(targetId) || index.reblogTargetIds.has(targetId);
}

export function filterVisibleQueuedStatuses(
  queued: readonly Status[],
  loadedIndex: LoadedStatusIndex,
  opts: Pick<TimelineTransformOptions, 'hideBoosts' | 'hideReplies' | 'onlyMedia'>,
): Status[] {
  return queued.filter(
    (incoming) => matchesTimelineFilters(incoming, opts) && !isStatusInLoadedIndex(incoming, loadedIndex),
  );
}

function maxConsecutiveBoosts(items: Status[]): number {
  let maxRun = 0;
  let cur = 0;
  for (const st of items) {
    if (st.reblog) {
      cur += 1;
      if (cur > maxRun) maxRun = cur;
    } else {
      cur = 0;
    }
  }
  return maxRun;
}

function transformChunk(
  chunk: Status[],
  chunkKeyPrefix: string,
  seenBoostTargetIds: Set<string>,
): TimelineEntry[] {
  const regularPosts: Status[] = [];
  const uniqueBoosts: Status[] = [];
  let rawBoostCount = 0;

  for (const st of chunk) {
    if (st.reblog) {
      rawBoostCount += 1;
      if (!seenBoostTargetIds.has(st.reblog.id)) {
        seenBoostTargetIds.add(st.reblog.id);
        uniqueBoosts.push(st);
      }
    } else {
      regularPosts.push(st);
    }
  }

  const consecutive = maxConsecutiveBoosts(chunk);
  const shouldUseCarousel =
    uniqueBoosts.length >= 2 &&
    (rawBoostCount > chunk.length / 4 || consecutive >= 3);

  if (!shouldUseCarousel) {
    // Emit in original chronological order, skipping duplicate boosts already shown earlier
    const emittedBoosts = new Set(uniqueBoosts.map((b) => b.id));
    const entries: TimelineEntry[] = [];
    for (const st of chunk) {
      if (st.reblog && !emittedBoosts.has(st.id)) continue;
      entries.push({ type: 'status', key: st.id, status: st });
    }
    return entries;
  }

  // Phanpy-style: sort filtered/warned boosts toward the end of the carousel
  const orderedBoosts = [...uniqueBoosts].sort((a, b) => {
    const aWarn = getStatusFilterWarning(a) ? 1 : 0;
    const bWarn = getStatusFilterWarning(b) ? 1 : 0;
    return aWarn - bWarn;
  });

  const carouselEntry: TimelineEntry = {
    type: 'boosts-carousel',
    key: `boosts-${chunkKeyPrefix}-${orderedBoosts[0].id}`,
    items: orderedBoosts,
  };

  const chunkEntries: TimelineEntry[] = regularPosts.map((status) => ({
    type: 'status',
    key: status.id,
    status,
  }));

  if (chunkEntries.length === 0) {
    return [carouselEntry];
  }
  if (rawBoostCount > (chunk.length * 3) / 4) {
    // > 75% boosts: place carousel at the end of the chunk after all original posts
    chunkEntries.push(carouselEntry);
    return chunkEntries;
  }

  // Slot in-between regular posts, always at least 3 posts down (3–5 posts down)
  const desiredIndex = Math.max(3, Math.min(5, Math.floor(chunkEntries.length / 2)));
  const insertAt = Math.min(chunkEntries.length, desiredIndex);
  chunkEntries.splice(insertAt, 0, carouselEntry);
  return chunkEntries;
}

export interface TimelinePageChunk {
  pageIndex: number;
  key: string;
  entries: TimelineEntry[];
  statusIds: Set<string>;
  actualStatusIds: Set<string>;
}

interface CachedPageTransform {
  pageIdx: number;
  hasCarousel: boolean;
  entries: TimelineEntry[];
  statusIds: Set<string>;
  actualStatusIds: Set<string>;
  pageStatusIds: string[];
  blockedStatusIds: Set<string>;
  addedStatusIds: string[];
  pageBoostTargetIds: string[];
  blockedBoostTargetIds: Set<string>;
  addedBoostTargetIds: string[];
}

const pageTransformCache = new WeakMap<Status[], Map<string, CachedPageTransform>>();

function getTimelineOptsKey(opts: TimelineTransformOptions): string {
  return `${opts.groupBoosts ? 1 : 0}${opts.hideBoosts ? 1 : 0}${opts.hideReplies ? 1 : 0}${opts.onlyMedia ? 1 : 0}`;
}

function transformPageWithCache(
  page: Status[],
  pageIdx: number,
  opts: TimelineTransformOptions,
  optsKey: string,
  seenStatusIds: Set<string>,
  seenBoostTargetIds: Set<string>,
): CachedPageTransform {
  let byOpts = pageTransformCache.get(page);
  const cached = byOpts?.get(optsKey);

  if (cached && (!cached.hasCarousel || cached.pageIdx === pageIdx)) {
    let valid = true;
    for (let i = 0; i < cached.pageStatusIds.length; i += 1) {
      const id = cached.pageStatusIds[i];
      if (seenStatusIds.has(id) !== cached.blockedStatusIds.has(id)) {
        valid = false;
        break;
      }
    }
    if (valid && opts.groupBoosts) {
      for (let i = 0; i < cached.pageBoostTargetIds.length; i += 1) {
        const targetId = cached.pageBoostTargetIds[i];
        if (seenBoostTargetIds.has(targetId) !== cached.blockedBoostTargetIds.has(targetId)) {
          valid = false;
          break;
        }
      }
    }
    if (valid) {
      for (let i = 0; i < cached.addedStatusIds.length; i += 1) {
        seenStatusIds.add(cached.addedStatusIds[i]);
      }
      if (opts.groupBoosts) {
        for (let i = 0; i < cached.addedBoostTargetIds.length; i += 1) {
          seenBoostTargetIds.add(cached.addedBoostTargetIds[i]);
        }
      }
      return cached;
    }
  }

  const pageStatusIdSet = new Set<string>();
  const pageStatusIds: string[] = [];
  const blockedStatusIds = new Set<string>();
  const addedStatusIds: string[] = [];
  const filtered: Status[] = [];

  for (const st of page) {
    if (!pageStatusIdSet.has(st.id)) {
      pageStatusIdSet.add(st.id);
      pageStatusIds.push(st.id);
      if (seenStatusIds.has(st.id)) {
        blockedStatusIds.add(st.id);
        continue;
      }
      addedStatusIds.push(st.id);
      seenStatusIds.add(st.id);
      if (matchesTimelineFilters(st, opts)) {
        filtered.push(st);
      }
    }
  }

  const pageBoostTargetIdSet = new Set<string>();
  const pageBoostTargetIds: string[] = [];
  const blockedBoostTargetIds = new Set<string>();
  const addedBoostTargetIds: string[] = [];

  if (opts.groupBoosts) {
    for (const st of filtered) {
      if (st.reblog) {
        const targetId = st.reblog.id;
        if (!pageBoostTargetIdSet.has(targetId)) {
          pageBoostTargetIdSet.add(targetId);
          pageBoostTargetIds.push(targetId);
          if (seenBoostTargetIds.has(targetId)) {
            blockedBoostTargetIds.add(targetId);
          } else {
            addedBoostTargetIds.push(targetId);
          }
        }
      }
    }
  }

  const pageEntries: TimelineEntry[] = [];
  if (filtered.length > 0) {
    if (!opts.groupBoosts) {
      for (const status of filtered) {
        pageEntries.push({ type: 'status', key: status.id, status });
      }
    } else if (filtered.length <= MAX_SINGLE_CHUNK) {
      pageEntries.push(...transformChunk(filtered, `p${pageIdx}`, seenBoostTargetIds));
    } else {
      const subCount = Math.ceil(filtered.length / 25);
      const subSize = Math.ceil(filtered.length / subCount);
      for (let subIdx = 0; subIdx < subCount; subIdx += 1) {
        const sub = filtered.slice(subIdx * subSize, (subIdx + 1) * subSize);
        if (sub.length > 0) {
          pageEntries.push(...transformChunk(sub, `p${pageIdx}-s${subIdx}`, seenBoostTargetIds));
        }
      }
    }
  }

  const statusIds = new Set<string>();
  const actualStatusIds = new Set<string>();
  let hasCarousel = false;
  for (const entry of pageEntries) {
    if (entry.type === 'boosts-carousel') {
      hasCarousel = true;
      for (const item of entry.items) {
        statusIds.add(item.id);
        actualStatusIds.add((item.reblog ?? item).id);
      }
    } else {
      statusIds.add(entry.status.id);
      actualStatusIds.add((entry.status.reblog ?? entry.status).id);
    }
  }

  const result: CachedPageTransform = {
    pageIdx,
    hasCarousel,
    entries: pageEntries,
    statusIds,
    actualStatusIds,
    pageStatusIds,
    blockedStatusIds,
    addedStatusIds,
    pageBoostTargetIds,
    blockedBoostTargetIds,
    addedBoostTargetIds,
  };

  if (!byOpts) {
    byOpts = new Map<string, CachedPageTransform>();
    pageTransformCache.set(page, byOpts);
  }
  byOpts.set(optsKey, result);
  return result;
}

/**
 * Transforms fetched timeline pages into page-scoped chunks with per-page caching
 * so untouched pages keep stable `entries` and `BoostsCarousel` `items` references.
 */
export function buildTimelinePageChunks(
  pages: Status[][],
  opts: TimelineTransformOptions,
): TimelinePageChunk[] {
  const chunks: TimelinePageChunk[] = [];
  const seenStatusIds = new Set<string>();
  const seenBoostTargetIds = new Set<string>();
  const optsKey = getTimelineOptsKey(opts);

  for (let pageIdx = 0; pageIdx < pages.length; pageIdx += 1) {
    const transformed = transformPageWithCache(
      pages[pageIdx],
      pageIdx,
      opts,
      optsKey,
      seenStatusIds,
      seenBoostTargetIds,
    );
    if (transformed.entries.length === 0) continue;
    const lastEntry = transformed.entries[transformed.entries.length - 1];
    chunks.push({
      pageIndex: pageIdx,
      key: `chunk-${lastEntry.key}`,
      entries: transformed.entries,
      statusIds: transformed.statusIds,
      actualStatusIds: transformed.actualStatusIds,
    });
  }

  return chunks;
}

/**
 * Transforms fetched timeline pages independently so appending older pages
 * ("Load older posts") NEVER re-slices earlier pages or pushes an existing
 * Boosts Carousel down below newly loaded older posts.
 *
 * - Each fetched page (up to ~35 items) is processed as one cohesive batch so
 *   a standard 30-post Mastodon page never splits into an awkward 25 + 5 tail.
 * - Pages larger than 35 items (e.g. merged multi-tag Topics fetches) are split
 *   evenly within that page only, keeping prior pages 100% immutable.
 * - Boosts of the same target post are deduplicated across pages so previously
 *   seen boosts aren't repeated as you scroll further down.
 * - Untouched pages reuse cached entries and `BoostsCarousel` item array references.
 */
export function buildTimelineEntriesFromPages(
  pages: Status[][],
  opts: TimelineTransformOptions,
): TimelineEntry[] {
  const chunks = buildTimelinePageChunks(pages, opts);
  const entries: TimelineEntry[] = [];
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.entries.length; i += 1) {
      entries.push(chunk.entries[i]);
    }
  }
  return entries;
}

/**
 * Convenience wrapper for a single flat array of statuses.
 */
export function buildTimelineEntries(
  statuses: Status[],
  opts: TimelineTransformOptions,
): TimelineEntry[] {
  return buildTimelineEntriesFromPages([statuses], opts);
}
