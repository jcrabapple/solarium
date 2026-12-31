import { useCallback, useEffect, useRef, useState } from 'react';
import { isAbortError, type IMastodonClient } from '../api/client';
import type { MediaAttachment } from '../api/types';
import type { DraftMediaItem } from '../utils/drafts';

export const MEDIA_UPLOAD_CONCURRENCY = 4;

export type UploadItemStatus = 'queued' | 'uploading' | 'failed';

export interface ComposerUploadItem {
  tempId: string;
  segmentId: string;
  file: File;
  filename: string;
  status: UploadItemStatus;
  slotIndex: number;
  error: string | null;
  previewUrl: string | null;
}

export function isSupportedMediaFile(file: File): boolean {
  const type = file.type.toLowerCase();
  return type.startsWith('image/') || type.startsWith('video/') || type.startsWith('audio/');
}

export function insertOrderedBatchMedia(
  prev: DraftMediaItem[],
  item: DraftMediaItem,
  slotIndex: number,
  batchSlotByMediaId: Map<string, number>,
): DraftMediaItem[] {
  if (prev.some((existing) => existing.id === item.id)) {
    return prev;
  }
  const insertAt = prev.findIndex((existing) => {
    const existingSlot = batchSlotByMediaId.get(existing.id);
    return existingSlot !== undefined && existingSlot > slotIndex;
  });
  if (insertAt === -1) {
    return [...prev, item];
  }
  return [...prev.slice(0, insertAt), item, ...prev.slice(insertAt)];
}

function createLocalPreviewUrl(file: File): string | null {
  if (!file.type.toLowerCase().startsWith('image/')) return null;
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  try {
    return URL.createObjectURL(file);
  } catch {
    return null;
  }
}

function revokeLocalPreviewUrl(url: string | null | undefined): void {
  if (!url) return;
  if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // Ignore revocation errors in restricted environments
  }
}

export interface UseComposerMediaUploadOptions {
  client: IMastodonClient | null;
  maxMediaAttachments: number;
  getCommittedCount: (segmentId: string) => number;
  onUploaded: (
    segmentId: string,
    media: DraftMediaItem,
    slotIndex: number,
    slotMap: Map<string, number>,
  ) => void;
  onUploadError?: (item: ComposerUploadItem, detail: string) => void;
  onValidationError?: (message: string) => void;
}

export interface UseComposerMediaUploadResult {
  items: ComposerUploadItem[];
  hasInFlightUploads: boolean;
  getInFlightCount: (segmentId?: string) => number;
  enqueueFiles: (files: FileList | File[] | null, segmentId: string) => void;
  retryUpload: (tempId: string) => void;
  cancelUpload: (tempId: string) => void;
  removeUpload: (tempId: string) => void;
  clearSegment: (segmentId: string) => void;
  resetAll: () => void;
}

export function useComposerMediaUpload({
  client,
  maxMediaAttachments,
  getCommittedCount,
  onUploaded,
  onUploadError,
  onValidationError,
}: UseComposerMediaUploadOptions): UseComposerMediaUploadResult {
  const [items, setItems] = useState<ComposerUploadItem[]>([]);

  const clientRef = useRef(client);
  clientRef.current = client;
  const maxMediaRef = useRef(maxMediaAttachments);
  maxMediaRef.current = maxMediaAttachments;
  const getCommittedCountRef = useRef(getCommittedCount);
  getCommittedCountRef.current = getCommittedCount;
  const onUploadedRef = useRef(onUploaded);
  onUploadedRef.current = onUploaded;
  const onUploadErrorRef = useRef(onUploadError);
  onUploadErrorRef.current = onUploadError;
  const onValidationErrorRef = useRef(onValidationError);
  onValidationErrorRef.current = onValidationError;

  const sessionIdRef = useRef(0);
  const seqRef = useRef(0);
  const queueRef = useRef<ComposerUploadItem[]>([]);
  const activeRef = useRef<Map<string, ComposerUploadItem>>(new Map());
  const failedRef = useRef<Map<string, ComposerUploadItem>>(new Map());
  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const previewUrlsRef = useRef<Map<string, string>>(new Map());
  const slotByMediaIdRef = useRef<Map<string, number>>(new Map());

  const revokeItemPreview = useCallback((tempId: string) => {
    const url = previewUrlsRef.current.get(tempId);
    if (url) {
      previewUrlsRef.current.delete(tempId);
      revokeLocalPreviewUrl(url);
    }
  }, []);

  const revokeAllPreviews = useCallback(() => {
    for (const url of previewUrlsRef.current.values()) {
      revokeLocalPreviewUrl(url);
    }
    previewUrlsRef.current.clear();
  }, []);

  const pumpQueueRef = useRef<(sessionId: number) => void>(() => {});

  const runUploadItem = useCallback(
    async (sessionId: number, controller: AbortController, item: ComposerUploadItem) => {
      const activeClient = clientRef.current;
      if (!activeClient) return;
      const isStale = () => controller.signal.aborted || sessionIdRef.current !== sessionId;
      try {
        const uploaded: MediaAttachment = await activeClient.uploadMedia(item.file, undefined, {
          signal: controller.signal,
        });
        if (isStale()) return;

        const draftItem: DraftMediaItem = {
          id: uploaded.id,
          type: uploaded.type,
          previewUrl: uploaded.preview_url || uploaded.url || null,
          description: uploaded.description ?? '',
          focus: uploaded.meta?.focus ?? null,
          uploadedAt: Date.now(),
        };
        slotByMediaIdRef.current.set(draftItem.id, item.slotIndex);
        activeRef.current.delete(item.tempId);
        controllersRef.current.delete(item.tempId);
        revokeItemPreview(item.tempId);
        setItems((prev) => prev.filter((entry) => entry.tempId !== item.tempId));
        onUploadedRef.current(item.segmentId, draftItem, item.slotIndex, slotByMediaIdRef.current);
      } catch (err) {
        if (isStale() || isAbortError(err)) return;

        activeRef.current.delete(item.tempId);
        controllersRef.current.delete(item.tempId);
        const detail = err instanceof Error && err.message ? err.message : 'Media upload failed';
        const failedItem: ComposerUploadItem = {
          ...item,
          status: 'failed',
          error: detail,
        };
        failedRef.current.set(item.tempId, failedItem);
        setItems((prev) =>
          prev.map((entry) => (entry.tempId === item.tempId ? failedItem : entry)),
        );
        onUploadErrorRef.current?.(failedItem, detail);
      } finally {
        if (controllersRef.current.get(item.tempId) === controller) {
          controllersRef.current.delete(item.tempId);
        }
        if (activeRef.current.get(item.tempId) === item) {
          activeRef.current.delete(item.tempId);
        }
        if (sessionIdRef.current === sessionId && queueRef.current.length > 0) {
          pumpQueueRef.current(sessionId);
        }
      }
    },
    [revokeItemPreview],
  );

  const pumpQueue = useCallback(
    (sessionId: number) => {
      if (!clientRef.current) return;
      while (activeRef.current.size < MEDIA_UPLOAD_CONCURRENCY && queueRef.current.length > 0) {
        if (sessionIdRef.current !== sessionId) return;
        const nextItem = queueRef.current.shift()!;
        const controller = new AbortController();
        const uploadingItem: ComposerUploadItem = {
          ...nextItem,
          status: 'uploading',
          error: null,
        };
        controllersRef.current.set(uploadingItem.tempId, controller);
        activeRef.current.set(uploadingItem.tempId, uploadingItem);
        setItems((prev) =>
          prev.map((entry) => (entry.tempId === uploadingItem.tempId ? uploadingItem : entry)),
        );
        void runUploadItem(sessionId, controller, uploadingItem);
      }
    },
    [runUploadItem],
  );

  pumpQueueRef.current = pumpQueue;

  const getOccupiedSlotsForSegment = useCallback((segmentId: string): number => {
    const committed = getCommittedCountRef.current(segmentId);
    let activeForSeg = 0;
    for (const entry of activeRef.current.values()) {
      if (entry.segmentId === segmentId) activeForSeg += 1;
    }
    let queuedForSeg = 0;
    for (const entry of queueRef.current) {
      if (entry.segmentId === segmentId) queuedForSeg += 1;
    }
    return committed + activeForSeg + queuedForSeg;
  }, []);

  const enqueueFiles = useCallback(
    (files: FileList | File[] | null, segmentId: string) => {
      if (!files || !clientRef.current) return;
      const fileList = Array.from(files);
      if (fileList.length === 0) return;

      const supportedFiles = fileList.filter(isSupportedMediaFile);
      if (supportedFiles.length === 0) {
        onValidationErrorRef.current?.('Only image, video, and audio files can be attached.');
        return;
      }

      const maxAllowed = maxMediaRef.current;
      const occupied = getOccupiedSlotsForSegment(segmentId);
      const remainingSlots = maxAllowed - occupied;
      if (remainingSlots <= 0) {
        onValidationErrorRef.current?.(
          `You can attach up to ${maxAllowed} media files per post.`,
        );
        return;
      }

      const filesToUpload = supportedFiles.slice(0, remainingSlots);
      if (supportedFiles.length > remainingSlots) {
        onValidationErrorRef.current?.(
          `You can attach up to ${maxAllowed} media files per post.`,
        );
      }

      const sessionId = sessionIdRef.current;
      const newItems: ComposerUploadItem[] = filesToUpload.map((file) => {
        seqRef.current += 1;
        const slotIndex = seqRef.current;
        const tempId = `pending-${sessionId}-${slotIndex}`;
        const previewUrl = createLocalPreviewUrl(file);
        if (previewUrl) {
          previewUrlsRef.current.set(tempId, previewUrl);
        }
        return {
          tempId,
          segmentId,
          file,
          filename: file.name.trim() || 'media file',
          status: 'queued',
          slotIndex,
          error: null,
          previewUrl,
        };
      });

      queueRef.current.push(...newItems);
      setItems((prev) => [...prev, ...newItems]);
      pumpQueue(sessionId);
    },
    [getOccupiedSlotsForSegment, pumpQueue],
  );

  const retryUpload = useCallback(
    (tempId: string) => {
      if (!clientRef.current) return;
      const failedItem = failedRef.current.get(tempId);
      if (!failedItem) return;

      const maxAllowed = maxMediaRef.current;
      const occupied = getOccupiedSlotsForSegment(failedItem.segmentId);
      if (occupied >= maxAllowed) {
        const limitMsg = `You can attach up to ${maxAllowed} media files per post.`;
        const updatedFailed: ComposerUploadItem = {
          ...failedItem,
          error: limitMsg,
        };
        failedRef.current.set(tempId, updatedFailed);
        setItems((prev) =>
          prev.map((entry) => (entry.tempId === tempId ? updatedFailed : entry)),
        );
        onValidationErrorRef.current?.(limitMsg);
        return;
      }

      failedRef.current.delete(tempId);
      const queuedItem: ComposerUploadItem = {
        ...failedItem,
        status: 'queued',
        error: null,
      };
      queueRef.current.push(queuedItem);
      setItems((prev) =>
        prev.map((entry) => (entry.tempId === tempId ? queuedItem : entry)),
      );
      pumpQueue(sessionIdRef.current);
    },
    [getOccupiedSlotsForSegment, pumpQueue],
  );

  const cancelUpload = useCallback(
    (tempId: string) => {
      // Remove from queued items if present
      const queueIdx = queueRef.current.findIndex((entry) => entry.tempId === tempId);
      if (queueIdx !== -1) {
        queueRef.current.splice(queueIdx, 1);
      }

      // Abort per-item controller if uploading
      const controller = controllersRef.current.get(tempId);
      if (controller) {
        controllersRef.current.delete(tempId);
        activeRef.current.delete(tempId);
        controller.abort();
      } else {
        activeRef.current.delete(tempId);
      }

      failedRef.current.delete(tempId);
      revokeItemPreview(tempId);
      setItems((prev) => prev.filter((entry) => entry.tempId !== tempId));

      if (queueRef.current.length > 0) {
        pumpQueue(sessionIdRef.current);
      }
    },
    [pumpQueue, revokeItemPreview],
  );

  const removeUpload = useCallback(
    (tempId: string) => {
      cancelUpload(tempId);
    },
    [cancelUpload],
  );

  const clearSegment = useCallback(
    (segmentId: string) => {
      queueRef.current = queueRef.current.filter((entry) => {
        if (entry.segmentId === segmentId) {
          revokeItemPreview(entry.tempId);
          return false;
        }
        return true;
      });

      for (const [tempId, entry] of Array.from(activeRef.current.entries())) {
        if (entry.segmentId === segmentId) {
          activeRef.current.delete(tempId);
          const controller = controllersRef.current.get(tempId);
          if (controller) {
            controllersRef.current.delete(tempId);
            controller.abort();
          }
          revokeItemPreview(tempId);
        }
      }

      for (const [tempId, entry] of Array.from(failedRef.current.entries())) {
        if (entry.segmentId === segmentId) {
          failedRef.current.delete(tempId);
          revokeItemPreview(tempId);
        }
      }

      setItems((prev) => prev.filter((entry) => entry.segmentId !== segmentId));

      if (queueRef.current.length > 0) {
        pumpQueue(sessionIdRef.current);
      }
    },
    [pumpQueue, revokeItemPreview],
  );

  const resetAll = useCallback(() => {
    sessionIdRef.current += 1;
    queueRef.current = [];
    activeRef.current.clear();
    failedRef.current.clear();
    slotByMediaIdRef.current.clear();
    for (const controller of controllersRef.current.values()) {
      controller.abort();
    }
    controllersRef.current.clear();
    revokeAllPreviews();
    setItems([]);
  }, [revokeAllPreviews]);

  // Cleanup all in-flight uploads and local preview object URLs on unmount
  useEffect(() => {
    return () => {
      sessionIdRef.current += 1;
      queueRef.current = [];
      activeRef.current.clear();
      failedRef.current.clear();
      slotByMediaIdRef.current.clear();
      for (const controller of controllersRef.current.values()) {
        controller.abort();
      }
      controllersRef.current.clear();
      revokeAllPreviews();
    };
  }, [revokeAllPreviews]);

  const hasInFlightUploads = items.some(
    (item) => item.status === 'queued' || item.status === 'uploading',
  );

  const getInFlightCount = useCallback(
    (segmentId?: string) =>
      items.filter(
        (item) =>
          (item.status === 'queued' || item.status === 'uploading') &&
          (segmentId === undefined || item.segmentId === segmentId),
      ).length,
    [items],
  );

  return {
    items,
    hasInFlightUploads,
    getInFlightCount,
    enqueueFiles,
    retryUpload,
    cancelUpload,
    removeUpload,
    clearSegment,
    resetAll,
  };
}
