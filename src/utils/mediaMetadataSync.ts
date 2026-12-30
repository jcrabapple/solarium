import type { MediaAttachment } from '../api/types';
import { isExpiredMediaError, type DraftMediaItem } from './drafts';

export type MediaMetadataSyncTarget = Pick<DraftMediaItem, 'id' | 'description' | 'focus'>;

export interface MediaMetadataPatch {
  description?: string;
  focus?: string;
}

export interface MediaMetadataFailure {
  id: string;
  message: string;
  isExpired: boolean;
  error: unknown;
}

export interface MediaMetadataSyncResult {
  ok: boolean;
  syncedIds: string[];
  skippedIds: string[];
  failures: MediaMetadataFailure[];
  expiredMediaIds: string[];
  retryableFailures: MediaMetadataFailure[];
}

export interface MediaMetadataUpdateClient {
  updateMedia: (
    id: string,
    patch: string | { description?: string; focus?: string },
  ) => Promise<MediaAttachment>;
}

export const EXPIRED_MEDIA_SYNC_NOTICE =
  'One or more previously uploaded media attachments have expired on the server and cannot be published. Remove them or re-upload before publishing.';

export function buildMediaMetadataPatch(item: MediaMetadataSyncTarget): MediaMetadataPatch | null {
  const description = item.description.trim();
  const focus = item.focus ? `${item.focus.x.toFixed(2)},${item.focus.y.toFixed(2)}` : undefined;
  if (!description && !focus) return null;
  return {
    ...(description ? { description } : {}),
    ...(focus ? { focus } : {}),
  };
}

export function getMediaMetadataSignature(item: MediaMetadataSyncTarget): string | null {
  const patch = buildMediaMetadataPatch(item);
  if (!patch) return null;
  return JSON.stringify({
    description: patch.description ?? null,
    focus: patch.focus ?? null,
  });
}

function getFailureMessage(reason: unknown): string {
  if (reason instanceof Error && reason.message.trim()) {
    return reason.message.trim();
  }
  if (typeof reason === 'string' && reason.trim()) {
    return reason.trim();
  }
  return 'Request failed';
}

export async function syncMediaMetadata(
  client: MediaMetadataUpdateClient,
  media: readonly MediaMetadataSyncTarget[],
  syncedSignatures: Map<string, string>,
): Promise<MediaMetadataSyncResult> {
  const pending: Array<{
    item: MediaMetadataSyncTarget;
    patch: MediaMetadataPatch;
    signature: string;
  }> = [];
  const skippedIds: string[] = [];

  for (const item of media) {
    const patch = buildMediaMetadataPatch(item);
    const signature = getMediaMetadataSignature(item);
    if (!patch || !signature) {
      syncedSignatures.delete(item.id);
      continue;
    }
    if (syncedSignatures.get(item.id) === signature) {
      skippedIds.push(item.id);
      continue;
    }
    pending.push({ item, patch, signature });
  }

  if (pending.length === 0) {
    return {
      ok: true,
      syncedIds: [],
      skippedIds,
      failures: [],
      expiredMediaIds: [],
      retryableFailures: [],
    };
  }

  const settled = await Promise.allSettled(
    pending.map(({ item, patch }) => client.updateMedia(item.id, patch)),
  );

  const syncedIds: string[] = [];
  const failures: MediaMetadataFailure[] = [];
  const expiredMediaIds: string[] = [];
  const retryableFailures: MediaMetadataFailure[] = [];

  settled.forEach((result, index) => {
    const { item, signature } = pending[index];
    if (result.status === 'fulfilled') {
      syncedSignatures.set(item.id, signature);
      syncedIds.push(item.id);
      return;
    }
    syncedSignatures.delete(item.id);
    const isExpired = isExpiredMediaError(result.reason);
    const failure: MediaMetadataFailure = {
      id: item.id,
      message: getFailureMessage(result.reason),
      isExpired,
      error: result.reason,
    };
    failures.push(failure);
    if (isExpired) {
      expiredMediaIds.push(item.id);
    } else {
      retryableFailures.push(failure);
    }
  });

  return {
    ok: failures.length === 0,
    syncedIds,
    skippedIds,
    failures,
    expiredMediaIds,
    retryableFailures,
  };
}

export function formatMediaMetadataFailureReason(failures: readonly MediaMetadataFailure[]): string {
  const uniqueMessages: string[] = [];
  for (const failure of failures) {
    if (!uniqueMessages.includes(failure.message)) {
      uniqueMessages.push(failure.message);
    }
  }
  return uniqueMessages.join('; ') || 'Request failed';
}

export function formatMediaMetadataFailureSummary(
  failures: readonly MediaMetadataFailure[],
  mode: 'publish' | 'schedule',
): string {
  const count = failures.length;
  const attachmentLabel = count === 1 ? '1 attachment' : `${count} attachments`;
  const reason = formatMediaMetadataFailureReason(failures);
  const actionLabel = mode === 'schedule' ? 'Scheduling' : 'Publishing';
  return `Could not save alt text or focal point for ${attachmentLabel} (${reason}). ${actionLabel} stopped so your media details aren't lost.`;
}
