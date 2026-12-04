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

/**
 * Transforms raw Mastodon statuses into calm timeline entries:
 * - Drops server-hidden filtered posts
 * - Applies local timeline view filters
 * - Groups runs of 2+ consecutive boosts into a Phanpy-inspired Boosts Carousel
 */
export function buildTimelineEntries(
  statuses: Status[],
  opts: TimelineTransformOptions,
): TimelineEntry[] {
  const filtered = statuses.filter((st) => {
    if (isStatusHiddenByFilter(st)) return false;
    const actual = st.reblog ?? st;
    if (opts.hideBoosts && st.reblog) return false;
    if (opts.hideReplies && actual.in_reply_to_id) return false;
    if (opts.onlyMedia && actual.media_attachments.length === 0) return false;
    return true;
  });

  if (!opts.groupBoosts) {
    return filtered.map((status) => ({
      type: 'status',
      key: status.id,
      status,
    }));
  }

  const entries: TimelineEntry[] = [];
  let boostBuffer: Status[] = [];

  const flushBoosts = () => {
    if (boostBuffer.length === 0) return;
    if (boostBuffer.length === 1) {
      entries.push({ type: 'status', key: boostBuffer[0].id, status: boostBuffer[0] });
    } else {
      entries.push({
        type: 'boosts-carousel',
        key: `boosts-${boostBuffer[0].id}-${boostBuffer.length}`,
        items: [...boostBuffer],
      });
    }
    boostBuffer = [];
  };

  for (const st of filtered) {
    if (st.reblog) {
      boostBuffer.push(st);
    } else {
      flushBoosts();
      entries.push({ type: 'status', key: st.id, status: st });
    }
  }
  flushBoosts();

  return entries;
}
