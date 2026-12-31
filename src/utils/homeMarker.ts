import type { Status } from '../api/types';

export function homeReadStorageKey(sessionKey: string): string {
  return `solarium:home-read:${sessionKey}`;
}

export function isNumericStatusId(id: string | null | undefined): id is string {
  return typeof id === 'string' && /^\d+$/.test(id);
}

/**
 * Merge a server-provided marker ID with a locally persisted marker ID,
 * preferring the higher ID via BigInt comparison when both are numeric.
 */
export function mergeHomeMarkerIds(
  serverMarker: string | null,
  localMarker: string | null,
): string | null {
  if (serverMarker && localMarker) {
    if (isNumericStatusId(serverMarker) && isNumericStatusId(localMarker)) {
      return BigInt(localMarker) > BigInt(serverMarker) ? localMarker : serverMarker;
    }
    return localMarker;
  }
  return serverMarker || localMarker || null;
}

/**
 * Monotonic comparison: returns true only when candidateId is strictly newer
 * than baselineId. Uses BigInt for numeric Mastodon snowflake IDs and
 * reverse-chronological feed order index for non-numeric IDs (e.g. demo mode).
 */
export function isNewerStatusId(
  candidateId: string,
  baselineId: string | null,
  orderedIds?: readonly string[],
): boolean {
  if (!candidateId) return false;
  if (!baselineId) return true;
  if (candidateId === baselineId) return false;
  if (isNumericStatusId(candidateId) && isNumericStatusId(baselineId)) {
    return BigInt(candidateId) > BigInt(baselineId);
  }
  if (orderedIds && orderedIds.length > 0) {
    const candIdx = orderedIds.indexOf(candidateId);
    const baseIdx = orderedIds.indexOf(baselineId);
    if (candIdx !== -1 && baseIdx !== -1) {
      return candIdx < baseIdx;
    }
    if (candIdx !== -1 && baseIdx === -1) {
      return true;
    }
  }
  return false;
}

export interface HomeResumeTarget {
  /** Number of loaded statuses strictly newer than the saved marker. */
  unreadCount: number;
  /**
   * Status ID directly below the inline unread divider ("New posts above · Last read").
   * Null when unreadCount === 0 or when all loaded statuses are newer than the marker.
   */
  dividerAnchorId: string | null;
  /** True when the saved marker itself exists in the loaded statuses. */
  exactMatch: boolean;
  /** True when all loaded statuses are newer than the saved marker (marker is older than loaded pages). */
  isMarkerOlderThanLoaded: boolean;
  /** Oldest loaded status ID that is strictly newer than the marker (fallback scroll target). */
  oldestUnreadId: string | null;
}

/**
 * Given reverse-chronological Home statuses (newest first) and a saved last_read_id,
 * determines how many loaded posts are unread and where to place the unread divider.
 */
export function resolveHomeResumeTarget(
  statuses: readonly Status[],
  markerId: string | null,
): HomeResumeTarget {
  if (!markerId || statuses.length === 0) {
    return {
      unreadCount: 0,
      dividerAnchorId: null,
      exactMatch: false,
      isMarkerOlderThanLoaded: false,
      oldestUnreadId: null,
    };
  }

  const exactIdx = statuses.findIndex((s) => s.id === markerId);
  if (exactIdx !== -1) {
    return {
      unreadCount: exactIdx,
      dividerAnchorId: exactIdx > 0 ? statuses[exactIdx].id : null,
      exactMatch: true,
      isMarkerOlderThanLoaded: false,
      oldestUnreadId: exactIdx > 0 ? statuses[exactIdx - 1].id : null,
    };
  }

  if (isNumericStatusId(markerId)) {
    const markerBig = BigInt(markerId);
    let unreadCount = 0;
    for (let i = 0; i < statuses.length; i += 1) {
      const id = statuses[i].id;
      if (isNumericStatusId(id)) {
        if (BigInt(id) > markerBig) {
          unreadCount += 1;
        } else {
          // Saved status was deleted; statuses[i] is the first already-read post below it
          return {
            unreadCount,
            dividerAnchorId: unreadCount > 0 ? statuses[i].id : null,
            exactMatch: false,
            isMarkerOlderThanLoaded: false,
            oldestUnreadId: unreadCount > 0 ? statuses[i - 1].id : null,
          };
        }
      } else {
        unreadCount += 1;
      }
    }
    // Every loaded status is newer than markerId
    return {
      unreadCount,
      dividerAnchorId: null,
      exactMatch: false,
      isMarkerOlderThanLoaded: unreadCount > 0,
      oldestUnreadId: unreadCount > 0 ? statuses[statuses.length - 1].id : null,
    };
  }

  // Non-numeric marker not found in loaded statuses: treat loaded statuses as unread
  return {
    unreadCount: statuses.length,
    dividerAnchorId: null,
    exactMatch: false,
    isMarkerOlderThanLoaded: true,
    oldestUnreadId: statuses[statuses.length - 1].id,
  };
}
