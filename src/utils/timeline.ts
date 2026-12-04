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

/**
 * Transforms raw Mastodon statuses into calm timeline entries:
 * - Drops server-hidden filtered posts
 * - Applies local timeline view filters
 * - Batches boosts across a window of original posts into rich Phanpy-inspired
 *   Boosts Carousels anchored at the chronological position of the first boost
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

  const MAX_BOOSTS_PER_CAROUSEL = 10;
  const MIN_POSTS_BETWEEN_CAROUSELS = 5;
  const MIN_BOOSTS_FOR_WINDOW_FLUSH = 3;

  const entries: TimelineEntry[] = [];
  let boostBucket: Status[] = [];
  const seenBoostedTargetIds = new Set<string>();
  let firstBoostInsertIndex: number | null = null;
  let postsSinceFirstBoost = 0;

  const flushBoosts = () => {
    if (boostBucket.length === 0) return;
    const entry: TimelineEntry =
      boostBucket.length === 1
        ? { type: 'status', key: boostBucket[0].id, status: boostBucket[0] }
        : {
            type: 'boosts-carousel',
            key: `boosts-${boostBucket[0].id}-${boostBucket.length}`,
            items: [...boostBucket],
          };
    const insertAt = firstBoostInsertIndex ?? entries.length;
    entries.splice(insertAt, 0, entry);
    boostBucket = [];
    seenBoostedTargetIds.clear();
    firstBoostInsertIndex = null;
    postsSinceFirstBoost = 0;
  };

  for (const st of filtered) {
    if (st.reblog) {
      const targetId = st.reblog.id;
      if (firstBoostInsertIndex === null) {
        firstBoostInsertIndex = entries.length;
      }
      if (!seenBoostedTargetIds.has(targetId)) {
        seenBoostedTargetIds.add(targetId);
        boostBucket.push(st);
      }
      if (boostBucket.length >= MAX_BOOSTS_PER_CAROUSEL) {
        flushBoosts();
      }
    } else {
      entries.push({ type: 'status', key: st.id, status: st });
      if (boostBucket.length > 0) {
        postsSinceFirstBoost += 1;
        if (
          postsSinceFirstBoost >= MIN_POSTS_BETWEEN_CAROUSELS &&
          boostBucket.length >= MIN_BOOSTS_FOR_WINDOW_FLUSH
        ) {
          flushBoosts();
        }
      }
    }
  }
  flushBoosts();

  return entries;
}
