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

export interface LoadedStatusIndex {
  statusIds: Set<string>;
  reblogTargetIds: Set<string>;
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
 */
export function buildTimelineEntriesFromPages(
  pages: Status[][],
  opts: TimelineTransformOptions,
): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  const seenStatusIds = new Set<string>();
  const seenBoostTargetIds = new Set<string>();
  const MAX_SINGLE_CHUNK = 35;

  for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
    const filtered = pages[pageIdx].filter((st) => {
      if (seenStatusIds.has(st.id)) return false;
      seenStatusIds.add(st.id);
      return matchesTimelineFilters(st, opts);
    });

    if (filtered.length === 0) continue;

    if (!opts.groupBoosts) {
      for (const status of filtered) {
        entries.push({ type: 'status', key: status.id, status });
      }
      continue;
    }

    if (filtered.length <= MAX_SINGLE_CHUNK) {
      entries.push(...transformChunk(filtered, `p${pageIdx}`, seenBoostTargetIds));
    } else {
      const subCount = Math.ceil(filtered.length / 25);
      const subSize = Math.ceil(filtered.length / subCount);
      for (let subIdx = 0; subIdx < subCount; subIdx++) {
        const sub = filtered.slice(subIdx * subSize, (subIdx + 1) * subSize);
        if (sub.length > 0) {
          entries.push(...transformChunk(sub, `p${pageIdx}-s${subIdx}`, seenBoostTargetIds));
        }
      }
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
