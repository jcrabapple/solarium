import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  CalendarClock,
  Crosshair,
  EyeOff,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mail,
  Plus,
  Quote,
  RotateCcw,
  Save,
  Search,
  Send,
  Smile,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { CustomEmoji, MediaAttachment, QuoteApprovalPolicy, Status, Visibility } from '../api/types';
import { isAbortError } from '../api/client';
import { useApp } from '../state/AppContext';
import {
  createComposerDraftId,
  deleteDraft,
  isDraftMediaPotentiallyExpired,
  isExpiredMediaError,
  saveDraft,
  toDraftDirectMeta,
  toDraftTargetMeta,
  type DraftDirectMeta,
  type DraftMediaItem,
  type DraftRecord,
  type DraftTargetMeta,
  type DraftThreadItem,
} from '../utils/drafts';
import { countMastodonCharacters, formatFullDate, htmlToPlainText } from '../utils/html';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { usePopoverDialog } from '../utils/usePopoverDialog';
import { MentionTextarea } from './MentionTextarea';
import { AccountName } from './RichText';

type DraftMedia = DraftMediaItem;

interface PendingMediaUpload {
  tempId: string;
  segmentId: string;
  file: File;
  filename: string;
  status: 'queued' | 'uploading';
  slotIndex: number;
}

export const MEDIA_UPLOAD_CONCURRENCY = 4;

function insertOrderedBatchMedia(
  prev: DraftMedia[],
  item: DraftMedia,
  slotIndex: number,
  batchSlotByMediaId: Map<string, number>,
): DraftMedia[] {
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

export const MAX_THREAD_SEGMENTS = 25;

interface ThreadSegment {
  id: string;
  text: string;
  spoilerText: string;
  showCW: boolean;
  media: DraftMedia[];
  sensitiveMedia: boolean;
  showPoll: boolean;
  pollOptions: string[];
  pollExpiresIn: number;
  pollMultiple: boolean;
  pollHideTotals: boolean;
}

let segmentIdCounter = 0;
function nextSegmentId(): string {
  segmentIdCounter += 1;
  return `seg-${segmentIdCounter}`;
}

function createEmptySegment(overrides: Partial<ThreadSegment> = {}): ThreadSegment {
  return {
    id: nextSegmentId(),
    text: '',
    spoilerText: '',
    showCW: false,
    media: [],
    sensitiveMedia: false,
    showPoll: false,
    pollOptions: ['', ''],
    pollExpiresIn: 86400,
    pollMultiple: false,
    pollHideTotals: false,
    ...overrides,
  };
}

function cloneDraftMedia(items: DraftMedia[]): DraftMedia[] {
  return items.map((m) => ({
    id: m.id,
    type: m.type,
    previewUrl: m.previewUrl,
    description: m.description,
    focus: m.focus ? { ...m.focus } : null,
    uploadedAt: m.uploadedAt,
  }));
}

function segmentToDraftThreadItem(seg: ThreadSegment): DraftThreadItem {
  return {
    text: seg.text,
    spoilerText: seg.spoilerText,
    showCW: seg.showCW,
    sensitiveMedia: seg.sensitiveMedia,
    media: cloneDraftMedia(seg.media),
    poll: seg.showPoll
      ? {
          options: [...seg.pollOptions],
          expiresIn: seg.pollExpiresIn,
          multiple: seg.pollMultiple,
          hideTotals: seg.pollHideTotals,
        }
      : null,
  };
}

function draftThreadItemToSegment(item: DraftThreadItem, maxPollOptions: number): ThreadSegment {
  const hasPoll = Boolean(item.poll && item.poll.options.length >= 2);
  return createEmptySegment({
    text: item.text,
    spoilerText: item.spoilerText,
    showCW: item.showCW || Boolean(item.spoilerText),
    sensitiveMedia: item.sensitiveMedia,
    media: cloneDraftMedia(item.media),
    showPoll: hasPoll,
    pollOptions: hasPoll ? item.poll!.options.slice(0, maxPollOptions) : ['', ''],
    pollExpiresIn: hasPoll ? (item.poll!.expiresIn ?? 86400) : 86400,
    pollMultiple: hasPoll ? Boolean(item.poll!.multiple) : false,
    pollHideTotals: hasPoll ? Boolean(item.poll!.hideTotals) : false,
  });
}

function extractDirectMentionPrefix(text: string, fallback: string): string {
  const seen = new Set<string>();
  const handles: string[] = [];
  const regex = /(?:^|[\s([{"'])(@[a-zA-Z0-9_.-]+(?:@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const handle = match[1];
    const lower = handle.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      handles.push(handle);
    }
  }
  if (handles.length > 0) return `${handles.join(' ')} `;
  return fallback;
}

function serializeSegmentsForDirtyCheck(segments: ThreadSegment[]): string {
  return JSON.stringify(
    segments.map((seg) => ({
      text: seg.text.trim(),
      spoilerText: seg.spoilerText.trim(),
      mediaIds: seg.media.map((m) => m.id),
      sensitiveMedia: seg.sensitiveMedia,
      pollFilled: seg.showPoll && seg.pollOptions.some((o) => o.trim().length > 0),
    })),
  );
}

export function pointerToMastodonFocus(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  const relX = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  const relY = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
  const x = Math.round((relX * 2 - 1) * 100) / 100;
  const y = Math.round((1 - relY * 2) * 100) / 100;
  return { x, y };
}

function focusToCssPercent(focus: { x: number; y: number } | null): { left: number; top: number } {
  if (!focus) return { left: 50, top: 50 };
  return {
    left: Math.round(((focus.x + 1) / 2) * 100),
    top: Math.round(((1 - focus.y) / 2) * 100),
  };
}

function isSupportedMediaFile(file: File): boolean {
  const type = file.type.toLowerCase();
  return type.startsWith('image/') || type.startsWith('video/') || type.startsWith('audio/');
}

function extractClipboardMediaFiles(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return [];
  const mediaFiles: File[] = [];
  if (clipboardData.items && clipboardData.items.length > 0) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind !== 'file') continue;
      const file = item.getAsFile();
      if (file && isSupportedMediaFile(file)) {
        mediaFiles.push(file);
      }
    }
  }
  if (mediaFiles.length === 0 && clipboardData.files && clipboardData.files.length > 0) {
    for (const file of Array.from(clipboardData.files)) {
      if (isSupportedMediaFile(file)) {
        mediaFiles.push(file);
      }
    }
  }
  return mediaFiles;
}

function hasDraggedFiles(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer?.types) return false;
  return Array.from(dataTransfer.types).includes('Files');
}

export const ComposerModal: React.FC = () => {
  const {
    activeSession,
    client,
    capabilities,
    currentAccount,
    serverPreferences,
    customEmojis,
    ensureCustomEmojis,
    prefs,
    composer,
    draftCount,
    confirmDialog,
    closeComposer,
    setScheduledModalOpen,
    setDraftsModalOpen,
    bumpTimeline,
    notifyReplyCreated,
    announce,
    confirm,
  } = useApp();

  const cardRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const segmentTextareaRefs = useRef<Map<string, React.RefObject<HTMLTextAreaElement | null>>>(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);

  const getSegmentTextareaRef = useCallback(
    (segmentId: string, isFirst: boolean): React.RefObject<HTMLTextAreaElement | null> => {
      if (isFirst) return textareaRef;
      let refObj = segmentTextareaRefs.current.get(segmentId);
      if (!refObj) {
        refObj = { current: null };
        segmentTextareaRefs.current.set(segmentId, refObj);
      }
      return refObj;
    },
    [],
  );
  const uploadTargetSegmentIdRef = useRef<string | null>(null);
  const altInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const emojiWrapRef = useRef<HTMLDivElement>(null);
  const emojiTriggerRef = useRef<HTMLButtonElement>(null);
  const emojiPopoverRef = useRef<HTMLDivElement>(null);
  const emojiSearchRef = useRef<HTMLInputElement>(null);

  const defaultVisibility: Visibility =
    (serverPreferences?.['posting:default:visibility'] as Visibility | undefined) ??
    currentAccount?.source?.privacy ??
    'public';
  const defaultQuotePolicy: QuoteApprovalPolicy =
    (serverPreferences?.['posting:default:quote_policy'] as QuoteApprovalPolicy | undefined) ??
    currentAccount?.source?.quote_policy ??
    'public';
  const defaultLanguage = String(
    serverPreferences?.['posting:default:language'] ?? currentAccount?.source?.language ?? '',
  );
  const defaultSensitive = Boolean(
    serverPreferences?.['posting:default:sensitive'] ?? currentAccount?.source?.sensitive,
  );

  const [segments, setSegments] = useState<ThreadSegment[]>(() => [
    createEmptySegment({ sensitiveMedia: defaultSensitive }),
  ]);
  const getSegmentTextareaEl = useCallback(
    (segmentId: string): HTMLTextAreaElement | null => {
      if (segments[0]?.id === segmentId) return textareaRef.current;
      return segmentTextareaRefs.current.get(segmentId)?.current ?? textareaRef.current;
    },
    [segments],
  );
  const [focusedSegmentId, setFocusedSegmentId] = useState<string>('');
  const [visibility, setVisibility] = useState<Visibility>(defaultVisibility);
  const [quotePolicy, setQuotePolicy] = useState<QuoteApprovalPolicy>(defaultQuotePolicy);
  const [postLanguage, setPostLanguage] = useState(defaultLanguage);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');
  const [loadingSource, setLoadingSource] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [publishProgress, setPublishProgress] = useState<{ current: number; total: number } | null>(null);
  const [pendingUploads, setPendingUploads] = useState<PendingMediaUpload[]>([]);
  const uploading = pendingUploads.length > 0;
  const [viewportBox, setViewportBox] = useState<{ top: number; height: number } | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiQuery, setEmojiQuery] = useState('');
  const [loadingEmojis, setLoadingEmojis] = useState(false);
  const [altConfirmOpen, setAltConfirmOpen] = useState(false);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [expiredMediaIds, setExpiredMediaIds] = useState<Set<string>>(new Set());
  const [expiredMediaNotice, setExpiredMediaNotice] = useState<string | null>(null);
  const [threadFailureNotice, setThreadFailureNotice] = useState<string | null>(null);
  const [restoredReplyTo, setRestoredReplyTo] = useState<DraftTargetMeta | null>(null);
  const [restoredQuoteStatus, setRestoredQuoteStatus] = useState<DraftTargetMeta | null>(null);
  const [restoredDirectTo, setRestoredDirectTo] = useState<DraftDirectMeta | null>(null);
  const [quoteConsumed, setQuoteConsumed] = useState(false);
  const [activeFocusId, setActiveFocusId] = useState<string | null>(null);
  const [isDragActive, setIsDragActive] = useState(false);
  const draggingFocusRef = useRef(false);
  const dragDepthRef = useRef(0);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const uploadSessionIdRef = useRef(0);
  const uploadSeqRef = useRef(0);
  const uploadQueueRef = useRef<PendingMediaUpload[]>([]);
  const activeUploadsRef = useRef<Set<PendingMediaUpload>>(new Set());
  const uploadSlotByMediaIdRef = useRef<Map<string, number>>(new Map());
  const segmentsMediaCountRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const next = new Map<string, number>();
    for (const seg of segments) {
      next.set(seg.id, seg.media.length);
    }
    segmentsMediaCountRef.current = next;
  }, [segments]);

  useEffect(() => {
    return () => {
      uploadSessionIdRef.current += 1;
      uploadQueueRef.current = [];
      activeUploadsRef.current.clear();
      uploadSlotByMediaIdRef.current.clear();
      if (uploadAbortRef.current) {
        uploadAbortRef.current.abort();
        uploadAbortRef.current = null;
      }
    };
  }, []);

  const initialSegmentsSnapshotRef = useRef('');
  const initialScheduleOpenRef = useRef(false);
  const initialScheduledAtRef = useRef('');
  const mentionPrefixRef = useRef('');
  const activeDraftIdRef = useRef<string | null>(null);
  const draftCreatedAtRef = useRef<number | null>(null);
  const draftDebounceRef = useRef<number | null>(null);
  const composerReadyRef = useRef(false);
  const hasSavedDraftRef = useRef(false);

  useDialogFocusTrap(composer.open, cardRef, textareaRef);

  const isEditing = Boolean(composer.editStatus);
  const isThread = !isEditing && segments.length > 1;
  const activeSessionId = activeSession?.id ?? null;

  const effectiveReplyMeta: DraftTargetMeta | null = useMemo(() => {
    if (restoredReplyTo) return restoredReplyTo;
    if (composer.replyTo) return toDraftTargetMeta(composer.replyTo);
    return null;
  }, [composer.replyTo, restoredReplyTo]);

  const effectiveQuoteMeta: DraftTargetMeta | null = useMemo(() => {
    if (quoteConsumed) return null;
    if (composer.quoteStatus) return toDraftTargetMeta(composer.quoteStatus);
    return restoredQuoteStatus;
  }, [composer.quoteStatus, restoredQuoteStatus, quoteConsumed]);

  const effectiveDirectMeta: DraftDirectMeta | null = useMemo(() => {
    if (composer.directTo) return toDraftDirectMeta(composer.directTo);
    return restoredDirectTo;
  }, [composer.directTo, restoredDirectTo]);

  const updateSegment = useCallback(
    (segmentId: string, updater: (seg: ThreadSegment) => ThreadSegment) => {
      setSegments((prev) => prev.map((seg) => (seg.id === segmentId ? updater(seg) : seg)));
    },
    [],
  );

  const getSegmentRemaining = useCallback(
    (seg: ThreadSegment): number => {
      const used =
        countMastodonCharacters(seg.text, capabilities.charactersReservedPerUrl) +
        (seg.showCW ? Array.from(seg.spoilerText).length : 0);
      return capabilities.maxCharacters - used;
    },
    [capabilities.charactersReservedPerUrl, capabilities.maxCharacters],
  );

  const hasDraftContent = useCallback(() => {
    const prefixTrim = mentionPrefixRef.current.trim();
    const anySegmentHasContent = segments.some((seg, idx) => {
      const trimmedText = seg.text.trim();
      const hasMeaningfulText =
        trimmedText.length > 0 && (idx > 0 ? trimmedText !== prefixTrim : trimmedText !== prefixTrim);
      const hasSpoiler = seg.spoilerText.trim().length > 0;
      const hasMedia = seg.media.length > 0;
      const hasPoll = seg.showPoll && seg.pollOptions.some((o) => o.trim().length > 0);
      return hasMeaningfulText || hasSpoiler || hasMedia || hasPoll;
    });
    const hasSchedule = scheduleOpen && scheduledAt.trim().length > 0;
    return anySegmentHasContent || hasSchedule;
  }, [segments, scheduleOpen, scheduledAt]);

  const buildDraftPayloadFromState = useCallback(
    (
      targetSegments: ThreadSegment[],
      replyOverride?: DraftTargetMeta | null,
      quoteOverride?: DraftTargetMeta | null,
    ): Omit<DraftRecord, 'storageKey'> | null => {
      if (isEditing || !activeSessionId || !activeDraftIdRef.current || targetSegments.length === 0) return null;
      const now = Date.now();
      if (!draftCreatedAtRef.current) draftCreatedAtRef.current = now;
      const first = segmentToDraftThreadItem(targetSegments[0]);
      const threadItems =
        targetSegments.length > 1 ? targetSegments.map(segmentToDraftThreadItem) : undefined;
      return {
        id: activeDraftIdRef.current,
        sessionId: activeSessionId,
        surface: 'composer',
        text: first.text,
        spoilerText: first.spoilerText,
        showCW: first.showCW,
        visibility,
        quotePolicy,
        language: postLanguage,
        sensitiveMedia: first.sensitiveMedia,
        media: first.media,
        poll: first.poll,
        ...(threadItems ? { threadItems } : {}),
        scheduleOpen: targetSegments.length > 1 ? false : scheduleOpen,
        scheduledAt: targetSegments.length > 1 ? '' : scheduledAt,
        replyTo: replyOverride !== undefined ? replyOverride : effectiveReplyMeta,
        quoteStatus: quoteOverride !== undefined ? quoteOverride : effectiveQuoteMeta,
        directTo: effectiveDirectMeta,
        createdAt: draftCreatedAtRef.current,
        updatedAt: now,
      };
    },
    [
      isEditing,
      activeSessionId,
      visibility,
      quotePolicy,
      postLanguage,
      scheduleOpen,
      scheduledAt,
      effectiveReplyMeta,
      effectiveQuoteMeta,
      effectiveDirectMeta,
    ],
  );

  const buildDraftPayload = useCallback(
    () => buildDraftPayloadFromState(segments),
    [buildDraftPayloadFromState, segments],
  );

  const flushDraftNow = useCallback(async (): Promise<boolean> => {
    if (draftDebounceRef.current) {
      window.clearTimeout(draftDebounceRef.current);
      draftDebounceRef.current = null;
    }
    if (isEditing || !activeSessionId || !activeDraftIdRef.current) return false;
    if (hasDraftContent()) {
      const payload = buildDraftPayload();
      if (payload) {
        await saveDraft(payload);
        hasSavedDraftRef.current = true;
        return true;
      }
    } else if (hasSavedDraftRef.current) {
      await deleteDraft(activeSessionId, activeDraftIdRef.current);
      hasSavedDraftRef.current = false;
    }
    return false;
  }, [isEditing, activeSessionId, hasDraftContent, buildDraftPayload]);

  const hasUnsavedDraft = useCallback(() => {
    const segmentsChanged = serializeSegmentsForDirtyCheck(segments) !== initialSegmentsSnapshotRef.current;
    const currentScheduled = scheduleOpen ? scheduledAt.trim() : '';
    const initialScheduled = initialScheduleOpenRef.current ? initialScheduledAtRef.current.trim() : '';
    const scheduleChanged = currentScheduled !== initialScheduled;
    return segmentsChanged || scheduleChanged;
  }, [segments, scheduleOpen, scheduledAt]);

  const handleSaveAndClose = useCallback(async () => {
    if (submitting) return;
    await flushDraftNow();
    setCloseConfirmOpen(false);
    closeComposer();
    announce('Draft saved');
  }, [submitting, flushDraftNow, closeComposer, announce]);

  const handleDiscardAndClose = useCallback(async () => {
    if (submitting) return;
    if (draftDebounceRef.current) {
      window.clearTimeout(draftDebounceRef.current);
      draftDebounceRef.current = null;
    }
    if (!isEditing && activeSessionId && activeDraftIdRef.current) {
      await deleteDraft(activeSessionId, activeDraftIdRef.current);
      hasSavedDraftRef.current = false;
    }
    setCloseConfirmOpen(false);
    closeComposer();
  }, [submitting, isEditing, activeSessionId, closeComposer]);

  const attemptClose = useCallback(async () => {
    if (submitting || confirmDialog) return;
    if (hasUnsavedDraft()) {
      if (isEditing) {
        const confirmed = await confirm({
          title: 'Discard unsaved edits?',
          description: 'Your edits to this published post will not be saved.',
          confirmLabel: 'Discard edits',
          cancelLabel: 'Keep editing',
          tone: 'danger',
        });
        if (!confirmed) return;
        closeComposer();
        return;
      }
      setCloseConfirmOpen(true);
      return;
    }
    if (draftDebounceRef.current) {
      window.clearTimeout(draftDebounceRef.current);
      draftDebounceRef.current = null;
    }
    closeComposer();
  }, [submitting, confirmDialog, hasUnsavedDraft, isEditing, confirm, closeComposer]);

  // Handle Escape inside ComposerModal so unsaved draft protection always runs
  useEffect(() => {
    if (!composer.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDialog) return;
        e.preventDefault();
        e.stopPropagation();
        if (closeConfirmOpen) {
          setCloseConfirmOpen(false);
          return;
        }
        void attemptClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [composer.open, confirmDialog, closeConfirmOpen, attemptClose]);

  usePopoverDialog({
    open: emojiOpen,
    onClose: () => setEmojiOpen(false),
    wrapperRef: emojiWrapRef,
    popoverRef: emojiPopoverRef,
    triggerRef: emojiTriggerRef,
    initialFocusRef: emojiSearchRef,
  });

  // Track mobile visualViewport so composer stays cleanly above the on-screen keyboard (mobile widths only)
  useEffect(() => {
    if (!composer.open) {
      setViewportBox(null);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;

    const sync = () => {
      if (window.innerWidth <= 820) {
        setViewportBox({ top: vv.offsetTop, height: vv.height });
      } else {
        setViewportBox(null);
      }
    };
    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
    };
  }, [composer.open]);

  useEffect(() => {
    const abortActiveUploads = () => {
      uploadSessionIdRef.current += 1;
      uploadQueueRef.current = [];
      activeUploadsRef.current.clear();
      uploadSlotByMediaIdRef.current.clear();
      if (uploadAbortRef.current) {
        uploadAbortRef.current.abort();
        uploadAbortRef.current = null;
      }
    };

    if (!composer.open) {
      abortActiveUploads();
      setPendingUploads([]);
      uploadTargetSegmentIdRef.current = null;
      dragDepthRef.current = 0;
      setIsDragActive(false);
      composerReadyRef.current = false;
      if (draftDebounceRef.current) {
        window.clearTimeout(draftDebounceRef.current);
        draftDebounceRef.current = null;
      }
      return;
    }
    let cancelled = false;
    abortActiveUploads();
    setPendingUploads([]);
    segmentsMediaCountRef.current.clear();
    uploadTargetSegmentIdRef.current = null;
    composerReadyRef.current = false;
    if (draftDebounceRef.current) {
      window.clearTimeout(draftDebounceRef.current);
      draftDebounceRef.current = null;
    }
    setCloseConfirmOpen(false);
    setExpiredMediaIds(new Set());
    setExpiredMediaNotice(null);
    setThreadFailureNotice(null);
    setPublishProgress(null);
    setQuoteConsumed(false);

    if (composer.editStatus) {
      // Exclude post editing from standalone draft creation
      activeDraftIdRef.current = null;
      draftCreatedAtRef.current = null;
      hasSavedDraftRef.current = false;
      mentionPrefixRef.current = '';
      setRestoredReplyTo(null);
      setRestoredQuoteStatus(null);
      setRestoredDirectTo(null);

      const target = composer.editStatus;
      const fallbackText = htmlToPlainText(target.content);
      const initMedia: DraftMedia[] = target.media_attachments.map((m) => ({
        id: m.id,
        type: m.type,
        previewUrl: m.preview_url || m.url || null,
        description: m.description ?? '',
        focus: m.meta?.focus ?? null,
      }));
      const editSeg = createEmptySegment({
        text: fallbackText,
        spoilerText: target.spoiler_text ?? '',
        showCW: Boolean(target.spoiler_text),
        sensitiveMedia: Boolean(target.sensitive),
        media: initMedia,
      });
      setSegments([editSeg]);
      setFocusedSegmentId(editSeg.id);
      setVisibility(target.visibility);
      setQuotePolicy(currentAccount?.source?.quote_policy ?? 'public');
      setPostLanguage(target.language ?? defaultLanguage);
      setScheduleOpen(false);
      setScheduledAt('');
      setEmojiOpen(false);
      setAltConfirmOpen(false);
      setActiveFocusId(null);
      initialSegmentsSnapshotRef.current = serializeSegmentsForDirtyCheck([editSeg]);
      initialScheduleOpenRef.current = false;
      initialScheduledAtRef.current = '';

      if (client) {
        setLoadingSource(true);
        void client
          .getStatusSource(target.id)
          .then((src) => {
            if (cancelled) return;
            const loadedSeg: ThreadSegment = {
              ...editSeg,
              text: src.text,
              spoilerText: src.spoiler_text ?? '',
              showCW: Boolean(src.spoiler_text),
            };
            setSegments([loadedSeg]);
            initialSegmentsSnapshotRef.current = serializeSegmentsForDirtyCheck([loadedSeg]);
          })
          .catch(() => {
            // keep HTML-derived plain text fallback
          })
          .finally(() => {
            if (!cancelled) setLoadingSource(false);
          });
      }
    } else if (composer.draft) {
      const restored = composer.draft;
      activeDraftIdRef.current = restored.id;
      draftCreatedAtRef.current = restored.createdAt;
      hasSavedDraftRef.current = true;
      mentionPrefixRef.current = '';
      setRestoredReplyTo(restored.replyTo);
      setRestoredQuoteStatus(restored.quoteStatus);
      setRestoredDirectTo(restored.directTo);

      const restoredSegments: ThreadSegment[] =
        Array.isArray(restored.threadItems) && restored.threadItems.length > 0
          ? restored.threadItems
              .slice(0, MAX_THREAD_SEGMENTS)
              .map((item) => draftThreadItemToSegment(item, capabilities.maxPollOptions))
          : [
              draftThreadItemToSegment(
                {
                  text: restored.text,
                  spoilerText: restored.spoilerText,
                  showCW: restored.showCW,
                  sensitiveMedia: restored.sensitiveMedia,
                  media: restored.media,
                  poll: restored.poll,
                },
                capabilities.maxPollOptions,
              ),
            ];

      setSegments(restoredSegments);
      setFocusedSegmentId(restoredSegments[0].id);
      setVisibility(restored.visibility);
      setQuotePolicy(restored.quotePolicy);
      setPostLanguage(restored.language);
      const canSchedule = restoredSegments.length === 1;
      setScheduleOpen(canSchedule && Boolean(restored.scheduleOpen));
      setScheduledAt(canSchedule ? restored.scheduledAt : '');
      setEmojiOpen(false);
      setAltConfirmOpen(false);
      setActiveFocusId(null);

      const potentiallyExpired = restoredSegments
        .flatMap((seg) => seg.media)
        .filter((m) => isDraftMediaPotentiallyExpired(m))
        .map((m) => m.id);
      if (potentiallyExpired.length > 0) {
        setExpiredMediaIds(new Set(potentiallyExpired));
        setExpiredMediaNotice(
          'One or more media attachments from this older draft may have expired on the server and may need to be re-uploaded before publishing.',
        );
      }

      initialSegmentsSnapshotRef.current = serializeSegmentsForDirtyCheck(restoredSegments);
      initialScheduleOpenRef.current = canSchedule && Boolean(restored.scheduleOpen);
      initialScheduledAtRef.current = canSchedule ? restored.scheduledAt : '';
      composerReadyRef.current = true;
    } else {
      const newDraftId = createComposerDraftId();
      const now = Date.now();
      activeDraftIdRef.current = newDraftId;
      draftCreatedAtRef.current = now;
      hasSavedDraftRef.current = false;
      setRestoredReplyTo(null);
      setRestoredQuoteStatus(null);
      setRestoredDirectTo(null);

      let mentionPrefix = '';
      if (composer.replyTo) {
        const seen = new Set<string>();
        const handles: string[] = [];
        const myAcct = currentAccount?.acct.toLowerCase();
        const addHandle = (acct: string) => {
          const lower = acct.toLowerCase();
          if (seen.has(lower)) return;
          seen.add(lower);
          handles.push(`@${acct}`);
        };
        addHandle(composer.replyTo.account.acct);
        for (const m of composer.replyTo.mentions) {
          if (m.acct.toLowerCase() !== myAcct) addHandle(m.acct);
        }
        mentionPrefix = `${handles.join(' ')} `;
      } else if (composer.directTo) {
        mentionPrefix = `@${composer.directTo.acct} `;
      }
      mentionPrefixRef.current = mentionPrefix;

      const startText = composer.initialText ?? mentionPrefix;
      const startSpoiler = composer.initialSpoiler ?? composer.replyTo?.spoiler_text ?? '';
      const startVisibility: Visibility =
        composer.initialVisibility ??
        (composer.directTo ? 'direct' : undefined) ??
        composer.replyTo?.visibility ??
        defaultVisibility;
      const startQuotePolicy: QuoteApprovalPolicy =
        composer.initialQuotePolicy ?? defaultQuotePolicy;
      const hasInitPoll = Boolean(composer.initialPoll && composer.initialPoll.options.length >= 2);

      const firstSeg = createEmptySegment({
        text: startText,
        spoilerText: startSpoiler,
        showCW: Boolean(startSpoiler),
        sensitiveMedia: defaultSensitive,
        showPoll: hasInitPoll,
        pollOptions: hasInitPoll
          ? composer.initialPoll!.options.slice(0, capabilities.maxPollOptions)
          : ['', ''],
        pollExpiresIn: hasInitPoll ? (composer.initialPoll!.expiresIn ?? 86400) : 86400,
        pollMultiple: hasInitPoll ? Boolean(composer.initialPoll!.multiple) : false,
        pollHideTotals: false,
      });

      setSegments([firstSeg]);
      setFocusedSegmentId(firstSeg.id);
      setVisibility(startVisibility);
      setQuotePolicy(startQuotePolicy);
      setPostLanguage(defaultLanguage);
      setScheduleOpen(false);
      setScheduledAt('');
      setEmojiOpen(false);
      setAltConfirmOpen(false);
      setActiveFocusId(null);

      const baselineSeg = composer.fromTransfer ? { ...firstSeg, text: mentionPrefix } : firstSeg;
      initialSegmentsSnapshotRef.current = serializeSegmentsForDirtyCheck([baselineSeg]);
      initialScheduleOpenRef.current = false;
      initialScheduledAtRef.current = '';
      composerReadyRef.current = true;

      if (composer.fromTransfer && startText.trim() && activeSessionId) {
        hasSavedDraftRef.current = true;
        void saveDraft({
          id: newDraftId,
          sessionId: activeSessionId,
          surface: 'composer',
          text: startText,
          spoilerText: startSpoiler,
          showCW: Boolean(startSpoiler),
          visibility: startVisibility,
          quotePolicy: startQuotePolicy,
          language: defaultLanguage,
          sensitiveMedia: defaultSensitive,
          media: [],
          poll: null,
          scheduleOpen: false,
          scheduledAt: '',
          replyTo: composer.replyTo ? toDraftTargetMeta(composer.replyTo) : null,
          quoteStatus: composer.quoteStatus ? toDraftTargetMeta(composer.quoteStatus) : null,
          directTo: composer.directTo ? toDraftDirectMeta(composer.directTo) : null,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    const focusTimer = window.setTimeout(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }, 30);

    return () => {
      cancelled = true;
      window.clearTimeout(focusTimer);
      abortActiveUploads();
    };
  }, [
    composer,
    client,
    activeSessionId,
    currentAccount?.acct,
    defaultVisibility,
    defaultQuotePolicy,
    defaultLanguage,
    defaultSensitive,
    capabilities.maxPollOptions,
  ]);

  // Debounced auto-save for ComposerModal drafts (excluded when editing published posts)
  useEffect(() => {
    if (!composer.open || isEditing || !composerReadyRef.current || !activeSessionId || !activeDraftIdRef.current) {
      return;
    }
    if (draftDebounceRef.current) {
      window.clearTimeout(draftDebounceRef.current);
    }
    const draftId = activeDraftIdRef.current;
    const shouldSave = hasDraftContent();
    const payload = shouldSave ? buildDraftPayload() : null;

    draftDebounceRef.current = window.setTimeout(() => {
      draftDebounceRef.current = null;
      if (payload) {
        hasSavedDraftRef.current = true;
        void saveDraft(payload);
      } else if (hasSavedDraftRef.current) {
        hasSavedDraftRef.current = false;
        void deleteDraft(activeSessionId, draftId);
      }
    }, 300);

    return () => {
      if (draftDebounceRef.current) {
        window.clearTimeout(draftDebounceRef.current);
        draftDebounceRef.current = null;
      }
    };
  }, [composer.open, isEditing, activeSessionId, hasDraftContent, buildDraftPayload]);

  useEffect(() => {
    if (!composer.open || !emojiOpen) return;
    let cancelled = false;
    setLoadingEmojis(true);
    void ensureCustomEmojis?.().finally(() => {
      if (!cancelled) setLoadingEmojis(false);
    });
    return () => {
      cancelled = true;
    };
  }, [composer.open, emojiOpen, ensureCustomEmojis]);

  const visibleEmojis = useMemo(() => {
    const pickerList = customEmojis.filter((e) => e.visible_in_picker !== false);
    const q = emojiQuery.trim().toLowerCase();
    const filtered = q
      ? pickerList.filter(
          (e) =>
            e.shortcode.toLowerCase().includes(q) ||
            (e.category ?? '').toLowerCase().includes(q),
        )
      : pickerList;
    const grouped = new Map<string, CustomEmoji[]>();
    for (const em of filtered) {
      const cat = em.category?.trim() || 'Server Emojis';
      const arr = grouped.get(cat) ?? [];
      arr.push(em);
      grouped.set(cat, arr);
    }
    return Array.from(grouped.entries());
  }, [customEmojis, emojiQuery]);

  const resolveActiveSegmentId = useCallback((): string => {
    if (focusedSegmentId && segments.some((s) => s.id === focusedSegmentId)) {
      return focusedSegmentId;
    }
    return segments[0]?.id ?? '';
  }, [focusedSegmentId, segments]);

  const insertEmojiShortcode = (shortcode: string) => {
    const targetId = resolveActiveSegmentId();
    const targetSeg = segments.find((s) => s.id === targetId) ?? segments[0];
    if (!targetSeg) return;
    const token = `:${shortcode}:`;
    const el = getSegmentTextareaEl(targetSeg.id);
    if (el) {
      const start = el.selectionStart ?? targetSeg.text.length;
      const end = el.selectionEnd ?? targetSeg.text.length;
      const before = targetSeg.text.slice(0, start);
      const after = targetSeg.text.slice(end);
      const padBefore = before.length > 0 && !/\s$/.test(before) ? ' ' : '';
      const padAfter = after.length === 0 || !/^\s/.test(after) ? ' ' : '';
      const nextText = `${before}${padBefore}${token}${padAfter}${after}`;
      const nextCaret = before.length + padBefore.length + token.length + padAfter.length;
      updateSegment(targetSeg.id, (seg) => ({ ...seg, text: nextText }));
      setEmojiOpen(false);
      window.setTimeout(() => {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      }, 0);
    } else {
      updateSegment(targetSeg.id, (seg) => ({
        ...seg,
        text: `${seg.text}${seg.text && !/\s$/.test(seg.text) ? ' ' : ''}${token} `,
      }));
      setEmojiOpen(false);
    }
  };

  if (!composer.open) return null;

  const firstSegment = segments[0];
  const segmentRemainings = segments.map(getSegmentRemaining);
  const allMissingAltMedia = segments.flatMap((seg) => seg.media.filter((m) => !m.description.trim()));
  const missingAlt = prefs.requireAltReminder && allMissingAltMedia.length > 0;
  const anySegmentInvalid = segments.some((seg, idx) => {
    const rem = segmentRemainings[idx];
    return rem < 0 || (!seg.text.trim() && seg.media.length === 0);
  });

  const addThreadSegment = () => {
    if (isEditing || segments.length >= MAX_THREAD_SEGMENTS) return;
    const prev = segments[segments.length - 1];
    const inheritedText =
      visibility === 'direct'
        ? extractDirectMentionPrefix(prev?.text ?? '', mentionPrefixRef.current)
        : '';
    const nextSeg = createEmptySegment({
      text: inheritedText,
      showCW: prev?.showCW ?? false,
      spoilerText: prev?.showCW ? (prev.spoilerText ?? '') : '',
      sensitiveMedia: prev?.sensitiveMedia ?? defaultSensitive,
    });
    if (scheduleOpen) {
      setScheduleOpen(false);
      setScheduledAt('');
    }
    setSegments((list) => [...list, nextSeg]);
    setFocusedSegmentId(nextSeg.id);
    window.setTimeout(() => {
      const el = segmentTextareaRefs.current.get(nextSeg.id)?.current ?? textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }, 20);
  };

  const removeThreadSegment = (segmentId: string) => {
    if (isEditing || segments.length <= 1) return;
    const idx = segments.findIndex((s) => s.id === segmentId);
    if (idx === -1) return;
    const removed = segments[idx];
    const remainingList = segments.filter((s) => s.id !== segmentId);
    setSegments(remainingList);
    setAltConfirmOpen(false);

    if (removed.media.length > 0) {
      const removedMediaIds = new Set(removed.media.map((m) => m.id));
      if (activeFocusId && removedMediaIds.has(activeFocusId)) {
        setActiveFocusId(null);
      }
      setExpiredMediaIds((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const id of removedMediaIds) {
          if (next.delete(id)) changed = true;
        }
        if (changed && next.size === 0) setExpiredMediaNotice(null);
        return changed ? next : prev;
      });
      for (const m of removed.media) {
        void client?.deleteMedia(m.id).catch(() => {});
      }
    }

    const nextFocusIdx = Math.max(0, Math.min(idx, remainingList.length - 1));
    const nextFocusId = remainingList[nextFocusIdx]?.id ?? '';
    setFocusedSegmentId(nextFocusId);
    window.setTimeout(() => {
      const el =
        nextFocusIdx === 0
          ? textareaRef.current
          : segmentTextareaRefs.current.get(nextFocusId)?.current ?? textareaRef.current;
      el?.focus();
    }, 10);
  };

  const runUploadItem = async (
    sessionId: number,
    controller: AbortController,
    item: PendingMediaUpload,
  ) => {
    if (!client) return;
    const isStale = () => controller.signal.aborted || uploadSessionIdRef.current !== sessionId;
    try {
      const uploaded: MediaAttachment = await client.uploadMedia(item.file, undefined, {
        signal: controller.signal,
      });
      if (isStale()) return;
      const draftItem: DraftMedia = {
        id: uploaded.id,
        type: uploaded.type,
        previewUrl: uploaded.preview_url || uploaded.url || null,
        description: uploaded.description ?? '',
        focus: uploaded.meta?.focus ?? null,
        uploadedAt: Date.now(),
      };
      uploadSlotByMediaIdRef.current.set(draftItem.id, item.slotIndex);
      activeUploadsRef.current.delete(item);
      segmentsMediaCountRef.current.set(
        item.segmentId,
        (segmentsMediaCountRef.current.get(item.segmentId) ?? 0) + 1,
      );
      setPendingUploads((prev) => prev.filter((entry) => entry.tempId !== item.tempId));
      setSegments((prev) => {
        const hasTarget = prev.some((seg) => seg.id === item.segmentId);
        const resolvedId = hasTarget ? item.segmentId : prev[0]?.id;
        return prev.map((seg) =>
          seg.id === resolvedId
            ? {
                ...seg,
                media: insertOrderedBatchMedia(
                  seg.media,
                  draftItem,
                  item.slotIndex,
                  uploadSlotByMediaIdRef.current,
                ),
              }
            : seg,
        );
      });
    } catch (err) {
      if (isStale() || isAbortError(err)) return;
      activeUploadsRef.current.delete(item);
      setPendingUploads((prev) => prev.filter((entry) => entry.tempId !== item.tempId));
      const detail = err instanceof Error && err.message ? err.message : 'Media upload failed';
      announce(`Failed to upload ${item.filename}: ${detail}`);
    } finally {
      activeUploadsRef.current.delete(item);
      if (uploadSessionIdRef.current === sessionId && !controller.signal.aborted) {
        if (uploadQueueRef.current.length > 0) {
          pumpUploadQueue(sessionId);
        } else if (activeUploadsRef.current.size === 0) {
          if (uploadAbortRef.current === controller) {
            uploadAbortRef.current = null;
          }
          uploadTargetSegmentIdRef.current = null;
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      }
    }
  };

  const pumpUploadQueue = (sessionId: number) => {
    if (!client) return;
    while (
      activeUploadsRef.current.size < MEDIA_UPLOAD_CONCURRENCY &&
      uploadQueueRef.current.length > 0
    ) {
      if (uploadSessionIdRef.current !== sessionId) return;
      const item = uploadQueueRef.current.shift()!;
      if (!uploadAbortRef.current || uploadAbortRef.current.signal.aborted) {
        uploadAbortRef.current = new AbortController();
      }
      const controller = uploadAbortRef.current;
      item.status = 'uploading';
      activeUploadsRef.current.add(item);
      setPendingUploads((prev) =>
        prev.map((entry) =>
          entry.tempId === item.tempId ? { ...entry, status: 'uploading' } : entry,
        ),
      );
      void runUploadItem(sessionId, controller, item);
    }
  };

  const handleUploadFiles = (files: FileList | File[] | null, explicitSegmentId?: string) => {
    if (!files || !client) return;
    const fileList = Array.from(files);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (fileList.length === 0) return;
    const supportedFiles = fileList.filter(isSupportedMediaFile);
    if (supportedFiles.length === 0) {
      announce('Only image, video, and audio files can be attached.');
      return;
    }
    const targetId = explicitSegmentId ?? uploadTargetSegmentIdRef.current ?? resolveActiveSegmentId();
    const targetSeg = segments.find((s) => s.id === targetId) ?? segments[0];
    if (!targetSeg) return;

    if (targetSeg.showPoll) {
      announce('Remove the poll before attaching media.');
      return;
    }
    const committedCount = segmentsMediaCountRef.current.get(targetSeg.id) ?? targetSeg.media.length;
    const activeForSeg = Array.from(activeUploadsRef.current).filter(
      (entry) => entry.segmentId === targetSeg.id,
    ).length;
    const queuedForSeg = uploadQueueRef.current.filter(
      (entry) => entry.segmentId === targetSeg.id,
    ).length;
    const occupiedSlots = committedCount + activeForSeg + queuedForSeg;
    const remainingSlots = capabilities.maxMediaAttachments - occupiedSlots;
    if (remainingSlots <= 0) {
      announce(`You can attach up to ${capabilities.maxMediaAttachments} media files per post.`);
      return;
    }
    const filesToUpload = supportedFiles.slice(0, remainingSlots);
    if (supportedFiles.length > remainingSlots) {
      announce(`You can attach up to ${capabilities.maxMediaAttachments} media files per post.`);
    }
    const sessionId = uploadSessionIdRef.current;
    const newItems: PendingMediaUpload[] = filesToUpload.map((file) => {
      uploadSeqRef.current += 1;
      const slotIndex = uploadSeqRef.current;
      return {
        tempId: `pending-${sessionId}-${slotIndex}`,
        segmentId: targetSeg.id,
        file,
        filename: file.name.trim() || 'media file',
        status: 'queued',
        slotIndex,
      };
    });
    uploadQueueRef.current.push(...newItems);
    setPendingUploads((prev) => [...prev, ...newItems]);
    pumpUploadQueue(sessionId);
  };

  const getSegmentIdFromEventTarget = (target: EventTarget | null): string | undefined => {
    if (!(target instanceof HTMLElement)) return undefined;
    const segEl = target.closest('[data-segment-id]') as HTMLElement | null;
    return segEl?.getAttribute('data-segment-id') ?? undefined;
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const mediaFiles = extractClipboardMediaFiles(e.clipboardData);
    if (mediaFiles.length === 0) return;
    e.preventDefault();
    const targetSegId = getSegmentIdFromEventTarget(e.target) ?? resolveActiveSegmentId();
    void handleUploadFiles(mediaFiles, targetSegId);
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragActive(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    if (!isDragActive) setIsDragActive(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e.dataTransfer) && dragDepthRef.current === 0) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const droppedFiles = e.dataTransfer?.files;
    const isFileDrop = hasDraggedFiles(e.dataTransfer) || Boolean(droppedFiles && droppedFiles.length > 0);
    dragDepthRef.current = 0;
    setIsDragActive(false);
    if (!isFileDrop) return;
    e.preventDefault();
    if (droppedFiles && droppedFiles.length > 0) {
      const targetSegId = getSegmentIdFromEventTarget(e.target) ?? resolveActiveSegmentId();
      void handleUploadFiles(droppedFiles, targetSegId);
    }
  };

  const publishNow = async () => {
    if (!client?.isAuthenticated || uploading || anySegmentInvalid) return;
    setSubmitting(true);
    setAltConfirmOpen(false);
    setThreadFailureNotice(null);

    const clearActiveDraft = async () => {
      if (draftDebounceRef.current) {
        window.clearTimeout(draftDebounceRef.current);
        draftDebounceRef.current = null;
      }
      if (activeSessionId && activeDraftIdRef.current) {
        await deleteDraft(activeSessionId, activeDraftIdRef.current);
        hasSavedDraftRef.current = false;
      }
    };

    if (composer.editStatus) {
      const seg = segments[0];
      try {
        await client.editStatus(composer.editStatus.id, {
          status: seg.text.trim(),
          spoiler_text: seg.showCW && seg.spoilerText.trim() ? seg.spoilerText.trim() : '',
          sensitive: seg.sensitiveMedia || (seg.showCW && Boolean(seg.spoilerText.trim())),
          media_ids: seg.media.map((m) => m.id),
          media_attributes: seg.media.map((m) => ({
            id: m.id,
            description: m.description.trim(),
            ...(m.focus ? { focus: `${m.focus.x.toFixed(2)},${m.focus.y.toFixed(2)}` } : {}),
          })),
          quote_approval_policy:
            visibility === 'private' || visibility === 'direct' ? 'nobody' : quotePolicy,
        });
        bumpTimeline();
        closeComposer();
        announce('Post updated');
      } catch (err) {
        if (seg.media.length > 0 && isExpiredMediaError(err)) {
          setExpiredMediaIds(new Set(seg.media.map((m) => m.id)));
          const notice =
            'One or more previously uploaded media attachments have expired on the server and cannot be published. Remove them or re-upload before publishing.';
          setExpiredMediaNotice(notice);
          announce(notice);
        } else {
          announce(err instanceof Error ? err.message : 'Could not update post');
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const effectiveReplyToId = effectiveReplyMeta?.id;
    const effectiveQuoteStatusId = effectiveQuoteMeta?.id;

    if (scheduleOpen) {
      if (segments.length > 1) {
        announce('Scheduling is unavailable for multi-post threads.');
        setSubmitting(false);
        return;
      }
      const seg = segments[0];
      try {
        const targetTime = new Date(scheduledAt);
        if (!scheduledAt || Number.isNaN(targetTime.getTime()) || targetTime.getTime() < Date.now() + 5 * 60_000) {
          announce('Scheduled time must be at least 5 minutes in the future.');
          setSubmitting(false);
          return;
        }
        const mediaToUpdate = seg.media.filter((m) => m.description.trim().length > 0 || m.focus !== null);
        if (mediaToUpdate.length > 0) {
          await Promise.all(
            mediaToUpdate.map((m) =>
              client
                .updateMedia(m.id, {
                  ...(m.description.trim() ? { description: m.description.trim() } : {}),
                  ...(m.focus ? { focus: `${m.focus.x.toFixed(2)},${m.focus.y.toFixed(2)}` } : {}),
                })
                .catch(() => null),
            ),
          );
        }
        const cleanPollOptions = seg.pollOptions.map((o) => o.trim()).filter(Boolean);
        const isSensitive = seg.sensitiveMedia || (seg.showCW && Boolean(seg.spoilerText.trim()));
        const scheduled = await client.scheduleStatus({
          status: seg.text.trim(),
          in_reply_to_id: effectiveReplyToId,
          quoted_status_id: effectiveQuoteStatusId,
          quote_approval_policy:
            visibility === 'private' || visibility === 'direct' ? 'nobody' : quotePolicy,
          spoiler_text: seg.showCW && seg.spoilerText.trim() ? seg.spoilerText.trim() : undefined,
          sensitive: isSensitive,
          visibility,
          language: postLanguage.trim() || undefined,
          media_ids: seg.media.length ? seg.media.map((m) => m.id) : undefined,
          poll:
            seg.showPoll && cleanPollOptions.length >= 2
              ? {
                  options: cleanPollOptions,
                  expires_in: seg.pollExpiresIn,
                  multiple: seg.pollMultiple,
                  hide_totals: seg.pollHideTotals || undefined,
                }
              : undefined,
          scheduled_at: targetTime.toISOString(),
        });
        await clearActiveDraft();
        closeComposer();
        announce(`Post scheduled for ${formatFullDate(scheduled.scheduled_at)}`);
      } catch (err) {
        if (seg.media.length > 0 && isExpiredMediaError(err)) {
          setExpiredMediaIds(new Set(seg.media.map((m) => m.id)));
          const notice =
            'One or more previously uploaded media attachments have expired on the server and cannot be published. Remove them or re-upload before publishing.';
          setExpiredMediaNotice(notice);
          announce(notice);
        } else {
          announce(err instanceof Error ? err.message : 'Could not schedule post');
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Sequential publishing for 1 or N thread segments
    const snapshot = segments;
    const total = snapshot.length;
    let publishedCount = 0;
    let firstPublished: Status | null = null;
    let lastPublished: Status | null = null;
    let nextInReplyToId: string | undefined = effectiveReplyToId;

    try {
      for (let i = 0; i < total; i += 1) {
        const seg = snapshot[i];
        if (total > 1) {
          setPublishProgress({ current: i + 1, total });
        }

        const mediaToUpdate = seg.media.filter((m) => m.description.trim().length > 0 || m.focus !== null);
        if (mediaToUpdate.length > 0) {
          await Promise.all(
            mediaToUpdate.map((m) =>
              client
                .updateMedia(m.id, {
                  ...(m.description.trim() ? { description: m.description.trim() } : {}),
                  ...(m.focus ? { focus: `${m.focus.x.toFixed(2)},${m.focus.y.toFixed(2)}` } : {}),
                })
                .catch(() => null),
            ),
          );
        }

        const cleanPollOptions = seg.pollOptions.map((o) => o.trim()).filter(Boolean);
        const isSensitive = seg.sensitiveMedia || (seg.showCW && Boolean(seg.spoilerText.trim()));
        const payload = {
          status: seg.text.trim(),
          in_reply_to_id: nextInReplyToId,
          quoted_status_id: i === 0 ? effectiveQuoteStatusId : undefined,
          quote_approval_policy:
            visibility === 'private' || visibility === 'direct' ? 'nobody' : quotePolicy,
          spoiler_text: seg.showCW && seg.spoilerText.trim() ? seg.spoilerText.trim() : undefined,
          sensitive: isSensitive,
          visibility,
          language: postLanguage.trim() || undefined,
          media_ids: seg.media.length ? seg.media.map((m) => m.id) : undefined,
          poll:
            seg.showPoll && cleanPollOptions.length >= 2
              ? {
                  options: cleanPollOptions,
                  expires_in: seg.pollExpiresIn,
                  multiple: seg.pollMultiple,
                  hide_totals: seg.pollHideTotals || undefined,
                }
              : undefined,
        };

        const created = await client.createStatus(payload);
        if (i === 0) firstPublished = created;
        lastPublished = created;
        nextInReplyToId = created.id;
        publishedCount = i + 1;
      }

      await clearActiveDraft();
      if (effectiveReplyToId && firstPublished && visibility !== 'direct') {
        notifyReplyCreated(firstPublished, effectiveReplyToId);
        if (total > 1) bumpTimeline();
      } else {
        bumpTimeline();
      }
      closeComposer();
      announce(
        total > 1
          ? `Thread published (${total} posts)`
          : visibility === 'direct'
            ? 'Private message sent'
            : effectiveQuoteStatusId
              ? 'Quote post published'
              : effectiveReplyToId
                ? 'Reply published'
                : 'Post published',
      );
    } catch (err) {
      const failedSegment = snapshot[publishedCount];
      const errMessage = err instanceof Error ? err.message : 'Could not publish post';

      if (failedSegment && failedSegment.media.length > 0 && isExpiredMediaError(err)) {
        setExpiredMediaIds((prev) => {
          const next = new Set(prev);
          for (const m of failedSegment.media) next.add(m.id);
          return next;
        });
        const notice =
          'One or more previously uploaded media attachments have expired on the server and cannot be published. Remove them or re-upload before publishing.';
        setExpiredMediaNotice(notice);
        if (publishedCount === 0) {
          announce(notice);
        }
      }

      if (publishedCount > 0 && lastPublished) {
        const remainingSegments = snapshot.slice(publishedCount);
        const nextReplyMeta = toDraftTargetMeta(lastPublished);
        setSegments(remainingSegments);
        setFocusedSegmentId(remainingSegments[0]?.id ?? '');
        setRestoredReplyTo(nextReplyMeta);
        setRestoredQuoteStatus(null);
        setQuoteConsumed(true);
        initialSegmentsSnapshotRef.current = '';

        const updatedDraft = buildDraftPayloadFromState(remainingSegments, nextReplyMeta, null);
        if (updatedDraft) {
          if (draftDebounceRef.current) {
            window.clearTimeout(draftDebounceRef.current);
            draftDebounceRef.current = null;
          }
          await saveDraft(updatedDraft);
          hasSavedDraftRef.current = true;
        }

        if (effectiveReplyToId && firstPublished && visibility !== 'direct') {
          notifyReplyCreated(firstPublished, effectiveReplyToId);
        }
        bumpTimeline();

        const remainingCount = remainingSegments.length;
        const failureMsg = `Published ${publishedCount} of ${total} posts, then failed on post ${publishedCount + 1}: ${errMessage}. The remaining ${remainingCount} ${remainingCount === 1 ? 'post has' : 'posts have'} been saved as a draft replying to your last published post. Retry publishing when ready.`;
        setThreadFailureNotice(failureMsg);
        announce(failureMsg);
      } else if (!(failedSegment && failedSegment.media.length > 0 && isExpiredMediaError(err))) {
        announce(errMessage);
      }
    } finally {
      setSubmitting(false);
      setPublishProgress(null);
    }
  };

  const handleSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!client?.isAuthenticated || uploading || anySegmentInvalid) return;
    if (missingAlt && !altConfirmOpen) {
      setAltConfirmOpen(true);
      return;
    }
    await publishNow();
  };

  const updateFocusFromPointer = (
    segmentId: string,
    mediaId: string,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nextFocus = pointerToMastodonFocus(e.clientX, e.clientY, rect);
    updateSegment(segmentId, (seg) => ({
      ...seg,
      media: seg.media.map((item) => (item.id === mediaId ? { ...item, focus: nextFocus } : item)),
    }));
  };

  const backdropStyle: React.CSSProperties | undefined = viewportBox
    ? {
        top: `${viewportBox.top}px`,
        height: `${viewportBox.height}px`,
        bottom: 'auto',
      }
    : undefined;

  const renderSegmentMedia = (seg: ThreadSegment, segIndex: number) => {
    const segPending = pendingUploads.filter((item) => item.segmentId === seg.id);
    if (seg.media.length === 0 && segPending.length === 0) return null;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {seg.media.map((m, i) => {
          const pos = focusToCssPercent(m.focus);
          const focusOpen = activeFocusId === m.id;
          return (
            <div
              key={m.id}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: 8,
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface)',
              }}
            >
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                {m.previewUrl && m.type !== 'audio' ? (
                  <img
                    src={m.previewUrl}
                    alt=""
                    onError={() => {
                      if (composer.draft) {
                        setExpiredMediaIds((prev) => new Set(prev).add(m.id));
                        setExpiredMediaNotice(
                          'One or more media previews from this draft could not be loaded and may have expired on the server.',
                        );
                      }
                    }}
                    style={{
                      width: 58,
                      height: 58,
                      objectFit: 'cover',
                      objectPosition: `${pos.left}% ${pos.top}%`,
                      borderRadius: 6,
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    style={{
                      width: 58,
                      height: 58,
                      borderRadius: 6,
                      background: 'var(--bg-surface-elevated)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--text-muted)',
                      flexShrink: 0,
                    }}
                  >
                    {m.type === 'audio' ? <Volume2 size={22} /> : <Film size={22} />}
                  </div>
                )}
                <input
                  ref={(el) => {
                    if (el) altInputRefs.current.set(m.id, el);
                    else altInputRefs.current.delete(m.id);
                  }}
                  type="text"
                  className="input"
                  aria-label={
                    isThread
                      ? `Alt description for post ${segIndex + 1} attachment ${i + 1}`
                      : `Alt description for attachment ${i + 1}`
                  }
                  placeholder="Describe this media for screen readers (ALT text)…"
                  value={m.description}
                  onFocus={() => setFocusedSegmentId(seg.id)}
                  onChange={(e) => {
                    setAltConfirmOpen(false);
                    updateSegment(seg.id, (current) => ({
                      ...current,
                      media: current.media.map((item) =>
                        item.id === m.id ? { ...item, description: e.target.value } : item,
                      ),
                    }));
                  }}
                />
                {m.type === 'image' && m.previewUrl && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-pressed={focusOpen}
                    style={
                      focusOpen || m.focus
                        ? { color: 'var(--accent-text)', borderColor: 'var(--accent)' }
                        : undefined
                    }
                    title="Set image focal point"
                    aria-label={
                      isThread
                        ? `Set focal point for post ${segIndex + 1} attachment ${i + 1}`
                        : `Set focal point for attachment ${i + 1}`
                    }
                    onClick={() => setActiveFocusId((prev) => (prev === m.id ? null : m.id))}
                  >
                    <Crosshair size={15} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Remove attachment"
                  onClick={() => {
                    setAltConfirmOpen(false);
                    if (activeFocusId === m.id) setActiveFocusId(null);
                    segmentsMediaCountRef.current.set(
                      seg.id,
                      Math.max(0, (segmentsMediaCountRef.current.get(seg.id) ?? seg.media.length) - 1),
                    );
                    updateSegment(seg.id, (current) => ({
                      ...current,
                      media: current.media.filter((item) => item.id !== m.id),
                    }));
                    setExpiredMediaIds((prev) => {
                      if (!prev.has(m.id)) return prev;
                      const next = new Set(prev);
                      next.delete(m.id);
                      if (next.size === 0) setExpiredMediaNotice(null);
                      return next;
                    });
                    if (!isEditing) {
                      void client?.deleteMedia(m.id).catch(() => {});
                    }
                  }}
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </div>

              {focusOpen && m.previewUrl && (
                <div className="focal-picker-panel">
                  <div className="focal-picker-header">
                    <span>
                      Click or drag to set focal point{' '}
                      <span style={{ color: 'var(--text-muted)' }}>
                        ({(m.focus?.x ?? 0).toFixed(2)}, {(m.focus?.y ?? 0).toFixed(2)})
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '2px 7px', fontSize: '0.75rem' }}
                      onClick={() =>
                        updateSegment(seg.id, (current) => ({
                          ...current,
                          media: current.media.map((item) =>
                            item.id === m.id ? { ...item, focus: null } : item,
                          ),
                        }))
                      }
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      Reset center
                    </button>
                  </div>
                  <div
                    className="focal-picker-stage"
                    role="application"
                    aria-label={`Focal point picker for attachment ${i + 1}`}
                    onPointerDown={(e) => {
                      draggingFocusRef.current = true;
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                      updateFocusFromPointer(seg.id, m.id, e);
                    }}
                    onPointerMove={(e) => {
                      if (!draggingFocusRef.current) return;
                      updateFocusFromPointer(seg.id, m.id, e);
                    }}
                    onPointerUp={() => {
                      draggingFocusRef.current = false;
                    }}
                    onPointerCancel={() => {
                      draggingFocusRef.current = false;
                    }}
                  >
                    <img src={m.previewUrl} alt="" draggable={false} />
                    <span
                      className="focal-picker-dot"
                      style={{ left: `${pos.left}%`, top: `${pos.top}%` }}
                      aria-hidden="true"
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {segPending.map((item) => (
          <div
            key={item.tempId}
            role="status"
            aria-label={`${item.status === 'uploading' ? 'Uploading' : 'Queued'} ${item.filename}`}
            data-upload-status={item.status}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: 8,
              borderRadius: 'var(--radius-sm)',
              border: '1px dashed var(--border-subtle)',
              background: 'var(--bg-surface-elevated)',
            }}
          >
            <div
              aria-hidden="true"
              style={{
                width: 58,
                height: 58,
                borderRadius: 6,
                background: 'var(--bg-surface)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--accent-text)',
                flexShrink: 0,
              }}
            >
              <Loader2
                size={20}
                className={item.status === 'uploading' ? 'spin-icon' : undefined}
                style={item.status === 'queued' ? { opacity: 0.55 } : undefined}
              />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontSize: '0.86rem',
                  fontWeight: 600,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {item.filename}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {item.status === 'uploading' ? 'Uploading…' : 'Queued for upload…'}
              </div>
            </div>
          </div>
        ))}

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm"
            aria-pressed={seg.sensitiveMedia}
            style={
              seg.sensitiveMedia
                ? {
                    color: 'var(--accent-text)',
                    borderColor: 'var(--accent)',
                    background: 'var(--accent-soft)',
                  }
                : undefined
            }
            onClick={() =>
              updateSegment(seg.id, (current) => ({
                ...current,
                sensitiveMedia: !current.sensitiveMedia,
              }))
            }
          >
            <EyeOff size={14} aria-hidden="true" />
            Mark media sensitive
          </button>
          {seg.sensitiveMedia && (
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Media will be hidden behind a warning
            </span>
          )}
        </div>
      </div>
    );
  };

  const renderSegmentPoll = (seg: ThreadSegment) => {
    if (!seg.showPoll || isEditing) return null;
    return (
      <div className="poll-card" style={{ marginTop: 0 }}>
        <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Poll options</div>
        {seg.pollOptions.map((opt, idx) => (
          <input
            key={idx}
            type="text"
            className="input"
            placeholder={`Option ${idx + 1}`}
            value={opt}
            onFocus={() => setFocusedSegmentId(seg.id)}
            onChange={(e) =>
              updateSegment(seg.id, (current) => ({
                ...current,
                pollOptions: current.pollOptions.map((v, i) => (i === idx ? e.target.value : v)),
              }))
            }
          />
        ))}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {seg.pollOptions.length < capabilities.maxPollOptions && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                updateSegment(seg.id, (current) => ({
                  ...current,
                  pollOptions: [...current.pollOptions, ''],
                }))
              }
            >
              + Add option
            </button>
          )}
          <select
            className="select"
            style={{ width: 'auto' }}
            aria-label="Poll duration"
            value={seg.pollExpiresIn}
            onChange={(e) =>
              updateSegment(seg.id, (current) => ({
                ...current,
                pollExpiresIn: Number(e.target.value),
              }))
            }
          >
            {[
              [300, '5 minutes'],
              [1800, '30 minutes'],
              [3600, '1 hour'],
              [21600, '6 hours'],
              [86400, '1 day'],
              [259200, '3 days'],
              [604800, '7 days'],
              [2419200, '28 days'],
            ]
              .filter(
                ([sec]) =>
                  Number(sec) >= capabilities.minPollExpiration &&
                  Number(sec) <= capabilities.maxPollExpiration,
              )
              .map(([sec, label]) => (
                <option key={sec} value={sec}>
                  {label}
                </option>
              ))}
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem' }}>
            <input
              type="checkbox"
              checked={seg.pollMultiple}
              onChange={(e) =>
                updateSegment(seg.id, (current) => ({
                  ...current,
                  pollMultiple: e.target.checked,
                }))
              }
            />
            Multiple choice
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem' }}>
            <input
              type="checkbox"
              checked={seg.pollHideTotals}
              onChange={(e) =>
                updateSegment(seg.id, (current) => ({
                  ...current,
                  pollHideTotals: e.target.checked,
                }))
              }
            />
            Hide totals until ended
          </label>
        </div>
      </div>
    );
  };

  const singleRemaining = segmentRemainings[0] ?? capabilities.maxCharacters;

  return (
    <div
      className="modal-backdrop composer-backdrop"
      style={backdropStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="composer-title"
      onClick={() => void attemptClose()}
    >
      <div
        ref={cardRef}
        className={`modal-card composer-card${isDragActive ? ' is-drag-active' : ''}`}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onPaste={handlePaste}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDragActive && (
          <div className="composer-drop-overlay" aria-hidden="true">
            <div className="composer-drop-banner">
              <ImageIcon size={22} aria-hidden="true" />
              <span>Drop media files to attach</span>
            </div>
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 8 }}>
          <h2 id="composer-title" style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.3rem' }}>
            {isEditing
              ? 'Edit Post'
              : effectiveDirectMeta
                ? `Private Message to @${effectiveDirectMeta.username}`
                : effectiveQuoteMeta
                  ? 'Quote Post'
                  : effectiveReplyMeta
                    ? `Reply to @${effectiveReplyMeta.username}`
                    : isThread
                      ? 'New Thread'
                      : 'New Post'}
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {!isEditing && (
              <>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={draftCount > 0 ? `Drafts (${draftCount})` : 'Drafts'}
                  onClick={() => {
                    void (async () => {
                      await flushDraftNow();
                      closeComposer();
                      setDraftsModalOpen(true);
                    })();
                  }}
                >
                  <FileText size={14} aria-hidden="true" />
                  <span>Drafts</span>
                  {draftCount > 0 && (
                    <span className="rail-count-pill is-on" aria-hidden="true">
                      {draftCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    void (async () => {
                      await flushDraftNow();
                      closeComposer();
                      setScheduledModalOpen(true);
                    })();
                  }}
                >
                  <CalendarClock size={14} aria-hidden="true" />
                  Scheduled
                </button>
              </>
            )}
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Close composer" onClick={() => void attemptClose()}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {closeConfirmOpen && (
          <div className="alt-gate-banner" role="alert" style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, marginBottom: 2 }}>
                  {isEditing ? 'Discard unsaved edits?' : 'Save this draft before closing?'}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {isEditing
                    ? 'Your edits to this published post will not be saved.'
                    : isThread
                      ? `You can save all ${segments.length} posts in this thread to Drafts, discard them, or keep editing.`
                      : 'You can save your unfinished post to Drafts, discard it, or keep editing.'}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setCloseConfirmOpen(false);
                  const el = getSegmentTextareaEl(resolveActiveSegmentId());
                  el?.focus();
                }}
              >
                Keep editing
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ color: 'var(--danger-color)' }}
                onClick={() => void handleDiscardAndClose()}
              >
                Discard
              </button>
              {!isEditing && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleSaveAndClose()}
                >
                  <Save size={13} aria-hidden="true" />
                  Save draft
                </button>
              )}
            </div>
          </div>
        )}

        {threadFailureNotice && (
          <div className="alt-gate-banner" role="alert" style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
              <div style={{ flex: 1, fontSize: '0.82rem' }}>{threadFailureNotice}</div>
            </div>
          </div>
        )}

        {expiredMediaNotice && (
          <div className="alt-gate-banner" role="alert" style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
              <div style={{ flex: 1, fontSize: '0.82rem' }}>{expiredMediaNotice}</div>
            </div>
            {expiredMediaIds.size > 0 && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setSegments((prev) =>
                      prev.map((seg) => ({
                        ...seg,
                        media: seg.media.filter((item) => !expiredMediaIds.has(item.id)),
                      })),
                    );
                    setExpiredMediaIds(new Set());
                    setExpiredMediaNotice(null);
                  }}
                >
                  Remove expired attachments
                </button>
              </div>
            )}
          </div>
        )}

        {composer.redraftNotice && (
          <div className="alt-gate-banner" style={{ marginBottom: 12 }}>
            <AlertTriangle size={15} style={{ flexShrink: 0 }} aria-hidden="true" />
            <span>{composer.redraftNotice}</span>
          </div>
        )}

        {visibility === 'direct' && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 11px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--accent-soft)',
              color: 'var(--accent-text)',
              fontSize: '0.8rem',
              fontWeight: 600,
              marginBottom: 12,
            }}
          >
            <Mail size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
            <span>Private message — visible only to the @accounts mentioned in this post.</span>
          </div>
        )}

        {effectiveReplyMeta && (
          <div
            style={{
              padding: 10,
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-surface-elevated)',
              marginBottom: 12,
              fontSize: '0.84rem',
              color: 'var(--text-secondary)',
            }}
          >
            {!restoredReplyTo && composer.replyTo ? (
              <>
                <strong>
                  <AccountName
                    name={composer.replyTo.account.display_name || composer.replyTo.account.username}
                    emojis={composer.replyTo.account.emojis}
                  />:
                </strong>{' '}
                {htmlToPlainText(composer.replyTo.content).slice(0, 180)}
              </>
            ) : (
              <>
                <strong>{effectiveReplyMeta.displayName || `@${effectiveReplyMeta.username}`}:</strong>{' '}
                {effectiveReplyMeta.snippet}
              </>
            )}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              void handleSubmit(e);
            }
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*,audio/*"
            multiple
            hidden
            onChange={(e) => void handleUploadFiles(e.target.files)}
          />

          {!isThread && firstSegment ? (
            <>
              <div
                data-segment-id={firstSegment.id}
                data-segment-index={0}
                style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
                onClick={() => setFocusedSegmentId(firstSegment.id)}
                onFocusCapture={() => setFocusedSegmentId(firstSegment.id)}
              >
                {firstSegment.showCW && (
                  <div>
                    <label htmlFor="cw-input" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
                      Content warning / subject
                    </label>
                    <input
                      id="cw-input"
                      type="text"
                      className="input"
                      placeholder="Write a brief topic or content notice…"
                      value={firstSegment.spoilerText}
                      onFocus={() => setFocusedSegmentId(firstSegment.id)}
                      onChange={(e) =>
                        updateSegment(firstSegment.id, (seg) => ({ ...seg, spoilerText: e.target.value }))
                      }
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="composer-body" className="sr-only">
                    Post text
                  </label>
                  <MentionTextarea
                    inputRef={getSegmentTextareaRef(firstSegment.id, true)}
                    id="composer-body"
                    className="textarea"
                    style={{ minHeight: 130 }}
                    placeholder={
                      loadingSource
                        ? 'Loading post text…'
                        : 'What’s on your mind? Type @ to mention… (Ctrl+Enter to post)'
                    }
                    value={firstSegment.text}
                    onChange={(val) => updateSegment(firstSegment.id, (seg) => ({ ...seg, text: val }))}
                  />
                </div>

                {effectiveQuoteMeta && (
                  <div className="quote-card" style={{ marginTop: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: 'var(--accent-text)', fontWeight: 700, marginBottom: 4 }}>
                      <Quote size={13} aria-hidden="true" />
                      Quoting @{effectiveQuoteMeta.acct}
                    </div>
                    <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                      {effectiveQuoteMeta.snippet}
                    </div>
                  </div>
                )}

                {renderSegmentMedia(firstSegment, 0)}
                {renderSegmentPoll(firstSegment)}
              </div>
            </>
          ) : (
            <div className="composer-thread-stack" role="list" aria-label="Thread posts">
              {segments.map((seg, segIndex) => {
                const segRemaining = segmentRemainings[segIndex];
                const isFocused = resolveActiveSegmentId() === seg.id;
                const segPendingCount = pendingUploads.filter((item) => item.segmentId === seg.id).length;
                const isSegUploading = segPendingCount > 0;
                const bodyId = segIndex === 0 ? 'composer-body' : `composer-body-${segIndex + 1}`;
                const cwId = segIndex === 0 ? 'cw-input' : `cw-input-${segIndex + 1}`;

                return (
                  <div
                    key={seg.id}
                    role="listitem"
                    data-segment-id={seg.id}
                    data-segment-index={segIndex}
                    className={`composer-thread-segment${isFocused ? ' is-focused' : ''}`}
                    onClick={() => setFocusedSegmentId(seg.id)}
                    onFocusCapture={() => setFocusedSegmentId(seg.id)}
                  >
                    <div className="composer-thread-rail">
                      <span
                        className="composer-thread-badge"
                        aria-label={`Post ${segIndex + 1} of ${segments.length}`}
                      >
                        {segIndex + 1}/{segments.length}
                      </span>
                      {segIndex < segments.length - 1 && (
                        <span className="composer-thread-connector" aria-hidden="true" />
                      )}
                    </div>

                    <div className="composer-thread-body">
                      <div className="composer-thread-header">
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                          Post {segIndex + 1} of {segments.length}
                        </span>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <span
                            aria-label={`Remaining characters for post ${segIndex + 1}`}
                            style={{
                              fontSize: '0.8rem',
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                              color:
                                segRemaining < 0
                                  ? 'var(--danger-color)'
                                  : segRemaining < 50
                                    ? 'var(--fav-color)'
                                    : 'var(--text-muted)',
                            }}
                          >
                            {segRemaining}
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            style={{ width: 28, height: 28 }}
                            aria-label={`Remove post ${segIndex + 1} of ${segments.length}`}
                            title="Remove post from thread"
                            disabled={submitting}
                            onClick={(e) => {
                              e.stopPropagation();
                              removeThreadSegment(seg.id);
                            }}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {seg.showCW && (
                        <div>
                          <label htmlFor={cwId} style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4 }}>
                            Content warning / subject (post {segIndex + 1})
                          </label>
                          <input
                            id={cwId}
                            type="text"
                            className="input"
                            placeholder="Write a brief topic or content notice…"
                            value={seg.spoilerText}
                            onChange={(e) =>
                              updateSegment(seg.id, (current) => ({ ...current, spoilerText: e.target.value }))
                            }
                          />
                        </div>
                      )}

                      <div>
                        <label htmlFor={bodyId} className="sr-only">
                          Post {segIndex + 1} of {segments.length} text
                        </label>
                        <MentionTextarea
                          inputRef={getSegmentTextareaRef(seg.id, segIndex === 0)}
                          id={bodyId}
                          className="textarea"
                          style={{ minHeight: 88 }}
                          placeholder={
                            segIndex === 0
                              ? 'What’s on your mind? Type @ to mention… (Ctrl+Enter to post)'
                              : 'Add another post to your thread…'
                          }
                          value={seg.text}
                          onChange={(val) =>
                            updateSegment(seg.id, (current) => ({ ...current, text: val }))
                          }
                        />
                      </div>

                      {segIndex === 0 && effectiveQuoteMeta && (
                        <div className="quote-card" style={{ marginTop: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: 'var(--accent-text)', fontWeight: 700, marginBottom: 4 }}>
                            <Quote size={13} aria-hidden="true" />
                            Quoting @{effectiveQuoteMeta.acct}
                          </div>
                          <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                            {effectiveQuoteMeta.snippet}
                          </div>
                        </div>
                      )}

                      {renderSegmentMedia(seg, segIndex)}
                      {renderSegmentPoll(seg)}

                      <div className="composer-thread-tools">
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={seg.showPoll || seg.media.length + segPendingCount >= capabilities.maxMediaAttachments}
                          onClick={() => {
                            setFocusedSegmentId(seg.id);
                            uploadTargetSegmentIdRef.current = seg.id;
                            fileInputRef.current?.click();
                          }}
                        >
                          <ImageIcon size={13} aria-hidden="true" />
                          {isSegUploading ? 'Uploading…' : 'Media'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={uploading || seg.media.length > 0}
                          aria-pressed={seg.showPoll}
                          onClick={() => {
                            setFocusedSegmentId(seg.id);
                            updateSegment(seg.id, (current) => ({ ...current, showPoll: !current.showPoll }));
                          }}
                        >
                          <BarChart2 size={13} aria-hidden="true" />
                          Poll
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-pressed={seg.showCW}
                          onClick={() => {
                            setFocusedSegmentId(seg.id);
                            updateSegment(seg.id, (current) => ({ ...current, showCW: !current.showCW }));
                          }}
                        >
                          CW
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              <div className="composer-thread-add-row">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={submitting || segments.length >= MAX_THREAD_SEGMENTS}
                  onClick={addThreadSegment}
                >
                  <Plus size={14} aria-hidden="true" />
                  Add post to thread
                </button>
                <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                  {segments.length} / {MAX_THREAD_SEGMENTS} posts
                </span>
              </div>
            </div>
          )}

          {missingAlt && !altConfirmOpen && (
            <div style={{ fontSize: '0.8rem', color: 'var(--fav-color)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} aria-hidden="true" />
              Accessibility tip: adding ALT text helps visually impaired readers enjoy your media.
            </div>
          )}

          {altConfirmOpen && missingAlt && (
            <div className="alt-gate-banner" role="alert">
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, marginBottom: 2 }}>
                    {allMissingAltMedia.length === 1
                      ? '1 attachment is missing ALT text'
                      : `${allMissingAltMedia.length} attachments are missing ALT text`}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    Describing images makes your post accessible to screen-reader users.
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setAltConfirmOpen(false);
                    const firstMissing = allMissingAltMedia[0];
                    if (firstMissing) altInputRefs.current.get(firstMissing.id)?.focus();
                  }}
                >
                  Add ALT text
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={submitting || uploading}
                  onClick={() => void publishNow()}
                >
                  Publish anyway
                </button>
              </div>
            </div>
          )}

          {isThread && (
            <div id="composer-thread-schedule-note" className="composer-thread-note" role="note">
              <CalendarClock size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>
                Scheduling is disabled for multi-post threads because Mastodon scheduled posts cannot be chained into replies.
              </span>
            </div>
          )}

          {scheduleOpen && !isEditing && !isThread && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
                padding: '8px 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface-elevated)',
              }}
            >
              <CalendarClock size={15} color="var(--accent-text)" aria-hidden="true" />
              <label htmlFor="composer-schedule-at" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Publish at:
              </label>
              <input
                id="composer-schedule-at"
                type="datetime-local"
                className="input"
                style={{ width: 'auto', flex: 1 }}
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
              />
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Must be &ge; 5 min ahead
              </span>
            </div>
          )}

          {/* Toolbar */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
            {!isThread && firstSegment && (
              <>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={
                    firstSegment.showPoll ||
                    firstSegment.media.length +
                      pendingUploads.filter((item) => item.segmentId === firstSegment.id).length >=
                      capabilities.maxMediaAttachments
                  }
                  onClick={() => {
                    uploadTargetSegmentIdRef.current = firstSegment.id;
                    fileInputRef.current?.click();
                  }}
                >
                  <ImageIcon size={14} aria-hidden="true" />
                  {uploading ? 'Uploading…' : 'Media'}
                </button>
                {!isEditing && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={uploading || firstSegment.media.length > 0}
                    aria-pressed={firstSegment.showPoll}
                    onClick={() =>
                      updateSegment(firstSegment.id, (seg) => ({ ...seg, showPoll: !seg.showPoll }))
                    }
                  >
                    <BarChart2 size={14} aria-hidden="true" />
                    Poll
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-pressed={firstSegment.showCW}
                  onClick={() =>
                    updateSegment(firstSegment.id, (seg) => ({ ...seg, showCW: !seg.showCW }))
                  }
                >
                  CW
                </button>
                {!isEditing && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label="Add post to thread"
                    title="Add another post to start a thread"
                    disabled={submitting}
                    onClick={addThreadSegment}
                  >
                    <Layers size={14} aria-hidden="true" />
                    Add to thread
                  </button>
                )}
              </>
            )}

            {!isEditing && (
              <button
                type="button"
                className="btn btn-sm"
                aria-pressed={scheduleOpen}
                aria-describedby={isThread ? 'composer-thread-schedule-note' : undefined}
                disabled={isThread}
                onClick={() => setScheduleOpen((v) => !v)}
                title={
                  isThread
                    ? 'Scheduling is unavailable for multi-post threads'
                    : 'Schedule post for later'
                }
              >
                <CalendarClock size={14} aria-hidden="true" />
                Schedule
              </button>
            )}

            <div className="emoji-picker-wrap" ref={emojiWrapRef}>
              <button
                ref={emojiTriggerRef}
                type="button"
                className="btn btn-sm"
                aria-haspopup="dialog"
                aria-expanded={emojiOpen}
                aria-label="Insert custom emoji"
                title="Insert server custom emoji"
                onClick={() => {
                  setEmojiQuery('');
                  setEmojiOpen((v) => !v);
                }}
              >
                <Smile size={14} aria-hidden="true" />
                Emoji
              </button>

              {emojiOpen && (
                <div
                  ref={emojiPopoverRef}
                  tabIndex={-1}
                  className="emoji-picker-popover"
                  role="dialog"
                  aria-label="Custom emoji picker"
                >
                  <div className="search-box" style={{ marginBottom: 8 }}>
                    <Search size={13} aria-hidden="true" />
                    <input
                      ref={emojiSearchRef}
                      type="search"
                      className="input"
                      style={{ padding: '5px 8px 5px 28px', fontSize: '0.82rem' }}
                      placeholder="Search server emojis…"
                      aria-label="Search custom emojis"
                      value={emojiQuery}
                      onChange={(e) => setEmojiQuery(e.target.value)}
                    />
                  </div>
                  <div className="emoji-picker-scroll">
                    {visibleEmojis.length === 0 ? (
                      <div style={{ padding: 12, textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        {loadingEmojis && customEmojis.length === 0
                          ? 'Loading server emojis…'
                          : customEmojis.length === 0
                            ? 'This server has no custom emojis in its picker.'
                            : 'No matching custom emojis.'}
                      </div>
                    ) : (
                      visibleEmojis.map(([category, items]) => (
                        <div key={category} className="emoji-picker-group">
                          <div className="emoji-picker-cat">{category}</div>
                          <div className="emoji-picker-grid">
                            {items.map((em) => (
                              <button
                                key={em.shortcode}
                                type="button"
                                className="emoji-picker-btn"
                                title={`:${em.shortcode}:`}
                                aria-label={`Insert :${em.shortcode}:`}
                                onClick={() => insertEmojiShortcode(em.shortcode)}
                              >
                                <img
                                  src={em.static_url || em.url}
                                  alt={`:${em.shortcode}:`}
                                  loading="lazy"
                                />
                              </button>
                            ))}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <select
              className="select"
              style={{ width: 'auto', padding: '5px 8px', fontSize: '0.82rem' }}
              aria-label="Post visibility"
              disabled={isEditing}
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as Visibility)}
            >
              <option value="public">Public</option>
              <option value="unlisted">Quiet public (Unlisted)</option>
              <option value="private">Followers only</option>
              <option value="direct">Mentioned people only</option>
            </select>

            {capabilities.quoteAuthoring && visibility !== 'private' && visibility !== 'direct' && (
              <select
                className="select"
                style={{ width: 'auto', padding: '5px 8px', fontSize: '0.82rem' }}
                aria-label="Who can quote this post"
                value={quotePolicy}
                onChange={(e) => setQuotePolicy(e.target.value as QuoteApprovalPolicy)}
              >
                <option value="public">Anyone can quote</option>
                <option value="followers">Followers can quote</option>
                <option value="nobody">No one can quote</option>
              </select>
            )}

            <input
              type="text"
              className="input"
              style={{ width: 54, padding: '5px 8px', fontSize: '0.82rem', textAlign: 'center' }}
              aria-label="Post language code"
              title="Post language (ISO 639-1, e.g. en, es, fr)"
              placeholder="en"
              maxLength={8}
              value={postLanguage}
              onChange={(e) => setPostLanguage(e.target.value)}
            />

            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
              {!isThread && (
                <span
                  style={{
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    fontVariantNumeric: 'tabular-nums',
                    color:
                      singleRemaining < 0
                        ? 'var(--danger-color)'
                        : singleRemaining < 50
                          ? 'var(--fav-color)'
                          : 'var(--text-muted)',
                  }}
                >
                  {singleRemaining}
                </span>
              )}
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting || uploading || loadingSource || anySegmentInvalid}
              >
                {isEditing ? (
                  <Save size={15} aria-hidden="true" />
                ) : scheduleOpen && !isThread ? (
                  <CalendarClock size={15} aria-hidden="true" />
                ) : (
                  <Send size={15} aria-hidden="true" />
                )}
                {submitting
                  ? isEditing
                    ? 'Saving…'
                    : scheduleOpen && !isThread
                      ? 'Scheduling…'
                      : publishProgress
                        ? `Publishing ${publishProgress.current}/${publishProgress.total}…`
                        : 'Publishing…'
                  : isEditing
                    ? 'Save Edit'
                    : scheduleOpen && !isThread
                      ? 'Schedule'
                      : isThread
                        ? `Publish thread (${segments.length})`
                        : 'Publish'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
