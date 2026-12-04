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

/**
 * Transforms raw Mastodon statuses into calm timeline entries using Phanpy's
 * Boosts Carousel algorithm:
 * - Processes posts in page-sized chunks (~25 statuses) so boosts from a chunk
 *   consolidate into ONE rich carousel rather than fragmented 2-boost carousels.
 * - Triggers a carousel when boosts exceed 25% of the chunk OR >= 3 boosts are
 *   consecutive (minimum 2 unique boosts).
 * - Never places a carousel at the very top when original posts exist:
 *   - If boosts > 75% of the chunk, places the carousel at the end of the chunk
 *     after all original posts.
 *   - Otherwise slots it 3–5 original posts down between regular posts.
 * - Deduplicates repeated boosts of the same post and sorts filtered/warned
 *   boosts toward the end of the carousel.
 */
export function buildTimelineEntries(
  statuses: Status[],
  opts: TimelineTransformOptions,
): TimelineEntry[] {
  const filtered = statuses.filter((st) => matchesTimelineFilters(st, opts));

  if (!opts.groupBoosts) {
    return filtered.map((status) => ({
      type: 'status',
      key: status.id,
      status,
    }));
  }

  const CHUNK_SIZE = 25;
  const entries: TimelineEntry[] = [];

  for (let offset = 0; offset < filtered.length; offset += CHUNK_SIZE) {
    const chunk = filtered.slice(offset, offset + CHUNK_SIZE);

    const regularPosts: Status[] = [];
    const uniqueBoosts: Status[] = [];
    const seenBoostTargetIds = new Set<string>();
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
      for (const st of chunk) {
        entries.push({ type: 'status', key: st.id, status: st });
      }
      continue;
    }

    // Phanpy-style: sort filtered/warned boosts toward the end of the carousel
    const orderedBoosts = [...uniqueBoosts].sort((a, b) => {
      const aWarn = getStatusFilterWarning(a) ? 1 : 0;
      const bWarn = getStatusFilterWarning(b) ? 1 : 0;
      return aWarn - bWarn;
    });

    const carouselEntry: TimelineEntry = {
      type: 'boosts-carousel',
      key: `boosts-${orderedBoosts[0].id}-${orderedBoosts.length}-${offset}`,
      items: orderedBoosts,
    };

    const chunkEntries: TimelineEntry[] = regularPosts.map((status) => ({
      type: 'status',
      key: status.id,
      status,
    }));

    if (chunkEntries.length === 0) {
      entries.push(carouselEntry);
    } else if (rawBoostCount > (chunk.length * 3) / 4) {
      // > 75% boosts: place carousel at the end of the chunk after all original posts
      chunkEntries.push(carouselEntry);
      entries.push(...chunkEntries);
    } else {
      // Slot in-between regular posts, always at least 3 posts down (3–5 posts down)
      const desiredIndex = Math.max(3, Math.min(5, Math.floor(chunkEntries.length / 2)));
      const insertAt = Math.min(chunkEntries.length, desiredIndex);
      chunkEntries.splice(insertAt, 0, carouselEntry);
      entries.push(...chunkEntries);
    }
  }

  return entries;
}
