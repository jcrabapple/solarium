import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  CalendarClock,
  Crosshair,
  Film,
  Image as ImageIcon,
  Mail,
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
import type { CustomEmoji, MediaAttachment, QuoteApprovalPolicy, Visibility } from '../api/types';
import { useApp } from '../state/AppContext';
import { countMastodonCharacters, formatFullDate, htmlToPlainText } from '../utils/html';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { MentionTextarea } from './MentionTextarea';
import { AccountName } from './RichText';

interface DraftMedia {
  id: string;
  type: MediaAttachment['type'];
  previewUrl: string | null;
  description: string;
  focus: { x: number; y: number } | null;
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
    client,
    capabilities,
    currentAccount,
    serverPreferences,
    customEmojis,
    prefs,
    composer,
    confirmDialog,
    closeComposer,
    setScheduledModalOpen,
    bumpTimeline,
    notifyReplyCreated,
    announce,
    confirm,
  } = useApp();

  const cardRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const altInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const emojiWrapRef = useRef<HTMLDivElement>(null);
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

  const [text, setText] = useState('');
  const [spoilerText, setSpoilerText] = useState('');
  const [showCW, setShowCW] = useState(false);
  const [visibility, setVisibility] = useState<Visibility>(defaultVisibility);
  const [quotePolicy, setQuotePolicy] = useState<QuoteApprovalPolicy>(defaultQuotePolicy);
  const [postLanguage, setPostLanguage] = useState(defaultLanguage);
  const [media, setMedia] = useState<DraftMedia[]>([]);
  const [sensitiveMedia, setSensitiveMedia] = useState(defaultSensitive);
  const [showPoll, setShowPoll] = useState(false);
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [pollExpiresIn, setPollExpiresIn] = useState(86400);
  const [pollMultiple, setPollMultiple] = useState(false);
  const [pollHideTotals, setPollHideTotals] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');
  const [loadingSource, setLoadingSource] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [viewportBox, setViewportBox] = useState<{ top: number; height: number } | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiQuery, setEmojiQuery] = useState('');
  const [altConfirmOpen, setAltConfirmOpen] = useState(false);
  const [activeFocusId, setActiveFocusId] = useState<string | null>(null);
  const [isDragActive, setIsDragActive] = useState(false);
  const draggingFocusRef = useRef(false);
  const dragDepthRef = useRef(0);

  const initialTextRef = useRef('');
  const initialSpoilerRef = useRef('');
  const initialMediaCountRef = useRef(0);

  useDialogFocusTrap(composer.open, cardRef, textareaRef);

  const isEditing = Boolean(composer.editStatus);

  const hasUnsavedDraft = useCallback(() => {
    const textChanged = text.trim() !== initialTextRef.current.trim();
    const spoilerChanged = spoilerText.trim() !== initialSpoilerRef.current.trim();
    const mediaAdded = media.length !== initialMediaCountRef.current;
    const pollFilled = showPoll && pollOptions.some((o) => o.trim().length > 0);
    return textChanged || spoilerChanged || mediaAdded || pollFilled;
  }, [text, spoilerText, media.length, showPoll, pollOptions]);

  const attemptClose = useCallback(async () => {
    if (submitting || confirmDialog) return;
    if (hasUnsavedDraft()) {
      const confirmed = await confirm({
        title: 'Discard unsaved draft?',
        description: 'Your unsaved text, media, or poll changes will be lost.',
        confirmLabel: 'Discard draft',
        cancelLabel: 'Keep editing',
        tone: 'danger',
      });
      if (!confirmed) return;
    }
    closeComposer();
  }, [submitting, confirmDialog, hasUnsavedDraft, confirm, closeComposer]);

  // Handle Escape inside ComposerModal so unsaved draft protection always runs
  useEffect(() => {
    if (!composer.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDialog) return;
        e.preventDefault();
        e.stopPropagation();
        if (emojiOpen) {
          setEmojiOpen(false);
          return;
        }
        void attemptClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [composer.open, confirmDialog, emojiOpen, attemptClose]);

  useEffect(() => {
    if (!emojiOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!emojiWrapRef.current?.contains(e.target as Node)) {
        setEmojiOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.setTimeout(() => emojiSearchRef.current?.focus(), 20);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [emojiOpen]);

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
    if (!composer.open) {
      dragDepthRef.current = 0;
      setIsDragActive(false);
      return;
    }
    let cancelled = false;

    if (composer.editStatus) {
      const target = composer.editStatus;
      const fallbackText = htmlToPlainText(target.content);
      const initMedia: DraftMedia[] = target.media_attachments.map((m) => ({
        id: m.id,
        type: m.type,
        previewUrl: m.preview_url || m.url || null,
        description: m.description ?? '',
        focus: m.meta?.focus ?? null,
      }));
      setText(fallbackText);
      setSpoilerText(target.spoiler_text ?? '');
      setShowCW(Boolean(target.spoiler_text));
      setVisibility(target.visibility);
      setQuotePolicy(currentAccount?.source?.quote_policy ?? 'public');
      setPostLanguage(target.language ?? defaultLanguage);
      setSensitiveMedia(Boolean(target.sensitive));
      setMedia(initMedia);
      setShowPoll(false);
      setPollOptions(['', '']);
      setPollHideTotals(false);
      setScheduleOpen(false);
      setScheduledAt('');
      setEmojiOpen(false);
      setAltConfirmOpen(false);
      setActiveFocusId(null);
      initialTextRef.current = fallbackText;
      initialSpoilerRef.current = target.spoiler_text ?? '';
      initialMediaCountRef.current = initMedia.length;

      if (client) {
        setLoadingSource(true);
        void client
          .getStatusSource(target.id)
          .then((src) => {
            if (cancelled) return;
            setText(src.text);
            setSpoilerText(src.spoiler_text ?? '');
            setShowCW(Boolean(src.spoiler_text));
            initialTextRef.current = src.text;
            initialSpoilerRef.current = src.spoiler_text ?? '';
          })
          .catch(() => {
            // keep HTML-derived plain text fallback
          })
          .finally(() => {
            if (!cancelled) setLoadingSource(false);
          });
      }
    } else {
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
      const startText = composer.initialText ?? mentionPrefix;
      const startSpoiler = composer.initialSpoiler ?? composer.replyTo?.spoiler_text ?? '';
      setText(startText);
      setSpoilerText(startSpoiler);
      setShowCW(Boolean(startSpoiler));
      setVisibility(
        composer.initialVisibility ??
          (composer.directTo ? 'direct' : undefined) ??
          composer.replyTo?.visibility ??
          defaultVisibility,
      );
      setQuotePolicy(composer.initialQuotePolicy ?? defaultQuotePolicy);
      setPostLanguage(defaultLanguage);
      setSensitiveMedia(defaultSensitive);
      setMedia([]);
      setScheduleOpen(false);
      setScheduledAt('');
      if (composer.initialPoll && composer.initialPoll.options.length >= 2) {
        setShowPoll(true);
        setPollOptions(composer.initialPoll.options.slice(0, capabilities.maxPollOptions));
        setPollExpiresIn(composer.initialPoll.expiresIn ?? 86400);
        setPollMultiple(Boolean(composer.initialPoll.multiple));
        setPollHideTotals(false);
      } else {
        setShowPoll(false);
        setPollOptions(['', '']);
        setPollMultiple(false);
        setPollHideTotals(false);
      }
      setEmojiOpen(false);
      setAltConfirmOpen(false);
      setActiveFocusId(null);
      initialTextRef.current = startText;
      initialSpoilerRef.current = startSpoiler;
      initialMediaCountRef.current = 0;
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
    };
  }, [composer, client, currentAccount?.acct, defaultVisibility, defaultQuotePolicy, defaultLanguage, defaultSensitive, capabilities.maxPollOptions]);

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

  const insertEmojiShortcode = (shortcode: string) => {
    const token = `:${shortcode}:`;
    const el = textareaRef.current;
    if (el) {
      const start = el.selectionStart ?? text.length;
      const end = el.selectionEnd ?? text.length;
      const before = text.slice(0, start);
      const after = text.slice(end);
      const padBefore = before.length > 0 && !/\s$/.test(before) ? ' ' : '';
      const padAfter = after.length === 0 || !/^\s/.test(after) ? ' ' : '';
      const nextText = `${before}${padBefore}${token}${padAfter}${after}`;
      const nextCaret = before.length + padBefore.length + token.length + padAfter.length;
      setText(nextText);
      setEmojiOpen(false);
      window.setTimeout(() => {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      }, 0);
    } else {
      setText((prev) => `${prev}${prev && !/\s$/.test(prev) ? ' ' : ''}${token} `);
      setEmojiOpen(false);
    }
  };

  if (!composer.open) return null;

  const usedChars =
    countMastodonCharacters(text, capabilities.charactersReservedPerUrl) +
    (showCW ? Array.from(spoilerText).length : 0);
  const remaining = capabilities.maxCharacters - usedChars;
  const missingAltMedia = media.filter((m) => !m.description.trim());
  const missingAlt = prefs.requireAltReminder && missingAltMedia.length > 0;

  const handleUploadFiles = async (files: FileList | File[] | null) => {
    if (!files || !client) return;
    const fileList = Array.from(files);
    if (fileList.length === 0 || uploading) return;
    const supportedFiles = fileList.filter(isSupportedMediaFile);
    if (supportedFiles.length === 0) {
      announce('Only image, video, and audio files can be attached.');
      return;
    }
    if (showPoll) {
      announce('Remove the poll before attaching media.');
      return;
    }
    const remainingSlots = capabilities.maxMediaAttachments - media.length;
    if (remainingSlots <= 0) {
      announce(`You can attach up to ${capabilities.maxMediaAttachments} media files per post.`);
      return;
    }
    const filesToUpload = supportedFiles.slice(0, remainingSlots);
    setUploading(true);
    try {
      const next: DraftMedia[] = [];
      for (const file of filesToUpload) {
        const uploaded: MediaAttachment = await client.uploadMedia(file);
        next.push({
          id: uploaded.id,
          type: uploaded.type,
          previewUrl: uploaded.preview_url || uploaded.url || null,
          description: uploaded.description ?? '',
          focus: uploaded.meta?.focus ?? null,
        });
      }
      setMedia((prev) => [...prev, ...next]);
      if (supportedFiles.length > remainingSlots) {
        announce(`You can attach up to ${capabilities.maxMediaAttachments} media files per post.`);
      }
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Media upload failed');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const mediaFiles = extractClipboardMediaFiles(e.clipboardData);
    if (mediaFiles.length === 0) return;
    e.preventDefault();
    void handleUploadFiles(mediaFiles);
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
      void handleUploadFiles(droppedFiles);
    }
  };

  const publishNow = async () => {
    if (!client?.isAuthenticated || (!text.trim() && media.length === 0) || remaining < 0) return;
    setSubmitting(true);
    setAltConfirmOpen(false);
    try {
      if (composer.editStatus) {
        await client.editStatus(composer.editStatus.id, {
          status: text.trim(),
          spoiler_text: showCW && spoilerText.trim() ? spoilerText.trim() : '',
          sensitive: showCW && Boolean(spoilerText.trim()),
          media_ids: media.map((m) => m.id),
          media_attributes: media.map((m) => ({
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
        return;
      }

      const mediaToUpdate = media.filter((m) => m.description.trim().length > 0 || m.focus !== null);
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
      const cleanPollOptions = pollOptions.map((o) => o.trim()).filter(Boolean);
      const isSensitive = sensitiveMedia || (showCW && Boolean(spoilerText.trim()));
      const basePayload = {
        status: text.trim(),
        in_reply_to_id: composer.replyTo?.id,
        quoted_status_id: composer.quoteStatus?.id,
        quote_approval_policy:
          visibility === 'private' || visibility === 'direct' ? 'nobody' : quotePolicy,
        spoiler_text: showCW && spoilerText.trim() ? spoilerText.trim() : undefined,
        sensitive: isSensitive,
        visibility,
        language: postLanguage.trim() || undefined,
        media_ids: media.length ? media.map((m) => m.id) : undefined,
        poll:
          showPoll && cleanPollOptions.length >= 2
            ? {
                options: cleanPollOptions,
                expires_in: pollExpiresIn,
                multiple: pollMultiple,
                hide_totals: pollHideTotals || undefined,
              }
            : undefined,
      };

      if (scheduleOpen) {
        const targetTime = new Date(scheduledAt);
        if (!scheduledAt || Number.isNaN(targetTime.getTime()) || targetTime.getTime() < Date.now() + 5 * 60_000) {
          announce('Scheduled time must be at least 5 minutes in the future.');
          setSubmitting(false);
          return;
        }
        const scheduled = await client.scheduleStatus({
          ...basePayload,
          scheduled_at: targetTime.toISOString(),
        });
        closeComposer();
        announce(`Post scheduled for ${formatFullDate(scheduled.scheduled_at)}`);
        return;
      }

      const created = await client.createStatus(basePayload);
      if (composer.replyTo && visibility !== 'direct') {
        notifyReplyCreated(created, composer.replyTo.id);
      } else {
        bumpTimeline();
      }
      closeComposer();
      announce(
        visibility === 'direct'
          ? 'Private message sent'
          : composer.quoteStatus
            ? 'Quote post published'
            : composer.replyTo
              ? 'Reply published'
              : 'Post published',
      );
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not publish post');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client?.isAuthenticated || (!text.trim() && media.length === 0) || remaining < 0) return;
    if (missingAlt && !altConfirmOpen) {
      setAltConfirmOpen(true);
      return;
    }
    await publishNow();
  };

  const updateFocusFromPointer = (mediaId: string, e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nextFocus = pointerToMastodonFocus(e.clientX, e.clientY, rect);
    setMedia((prev) => prev.map((item) => (item.id === mediaId ? { ...item, focus: nextFocus } : item)));
  };

  const backdropStyle: React.CSSProperties | undefined = viewportBox
    ? {
        top: `${viewportBox.top}px`,
        height: `${viewportBox.height}px`,
        bottom: 'auto',
      }
    : undefined;

  return (
    <div
      className="modal-backdrop composer-backdrop"
      style={backdropStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="composer-title"
      onClick={attemptClose}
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
              : composer.directTo
                ? `Private Message to @${composer.directTo.username}`
                : composer.quoteStatus
                  ? 'Quote Post'
                  : composer.replyTo
                    ? `Reply to @${composer.replyTo.account.username}`
                    : 'New Post'}
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {!isEditing && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  closeComposer();
                  setScheduledModalOpen(true);
                }}
              >
                <CalendarClock size={14} aria-hidden="true" />
                Scheduled
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Close composer" onClick={attemptClose}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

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

        {composer.replyTo && (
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
            <strong>
              <AccountName
                name={composer.replyTo.account.display_name || composer.replyTo.account.username}
                emojis={composer.replyTo.account.emojis}
              />:
            </strong>{' '}
            {htmlToPlainText(composer.replyTo.content).slice(0, 180)}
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
          {showCW && (
            <div>
              <label htmlFor="cw-input" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
                Content warning / subject
              </label>
              <input
                id="cw-input"
                type="text"
                className="input"
                placeholder="Write a brief topic or content notice…"
                value={spoilerText}
                onChange={(e) => setSpoilerText(e.target.value)}
              />
            </div>
          )}

          <div>
            <label htmlFor="composer-body" className="sr-only">
              Post text
            </label>
            <MentionTextarea
              inputRef={textareaRef}
              id="composer-body"
              className="textarea"
              style={{ minHeight: 130 }}
              placeholder={
                loadingSource
                  ? 'Loading post text…'
                  : 'What’s on your mind? Type @ to mention… (Ctrl+Enter to post)'
              }
              value={text}
              onChange={setText}
            />
          </div>

          {composer.quoteStatus && (
            <div className="quote-card" style={{ marginTop: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: 'var(--accent-text)', fontWeight: 700, marginBottom: 4 }}>
                <Quote size={13} aria-hidden="true" />
                Quoting @{composer.quoteStatus.account.acct}
              </div>
              <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                {htmlToPlainText(composer.quoteStatus.content).slice(0, 200)}
              </div>
            </div>
          )}

          {media.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {media.map((m, i) => {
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
                    }}
                  >
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                      {m.previewUrl && m.type !== 'audio' ? (
                        <img
                          src={m.previewUrl}
                          alt=""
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
                        aria-label={`Alt description for attachment ${i + 1}`}
                        placeholder="Describe this media for screen readers (ALT text)…"
                        value={m.description}
                        onChange={(e) => {
                          setAltConfirmOpen(false);
                          setMedia((prev) =>
                            prev.map((item) => (item.id === m.id ? { ...item, description: e.target.value } : item)),
                          );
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
                          aria-label={`Set focal point for attachment ${i + 1}`}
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
                          setMedia((prev) => prev.filter((item) => item.id !== m.id));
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
                              setMedia((prev) =>
                                prev.map((item) => (item.id === m.id ? { ...item, focus: null } : item)),
                              )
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
                            updateFocusFromPointer(m.id, e);
                          }}
                          onPointerMove={(e) => {
                            if (!draggingFocusRef.current) return;
                            updateFocusFromPointer(m.id, e);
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
                        {missingAltMedia.length === 1
                          ? '1 attachment is missing ALT text'
                          : `${missingAltMedia.length} attachments are missing ALT text`}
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
                        const firstMissing = missingAltMedia[0];
                        if (firstMissing) altInputRefs.current.get(firstMissing.id)?.focus();
                      }}
                    >
                      Add ALT text
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={submitting}
                      onClick={() => void publishNow()}
                    >
                      Publish anyway
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {showPoll && !isEditing && (
            <div className="poll-card" style={{ marginTop: 0 }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Poll options</div>
              {pollOptions.map((opt, idx) => (
                <input
                  key={idx}
                  type="text"
                  className="input"
                  placeholder={`Option ${idx + 1}`}
                  value={opt}
                  onChange={(e) =>
                    setPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                  }
                />
              ))}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {pollOptions.length < capabilities.maxPollOptions && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                  >
                    + Add option
                  </button>
                )}
                <select
                  className="select"
                  style={{ width: 'auto' }}
                  aria-label="Poll duration"
                  value={pollExpiresIn}
                  onChange={(e) => setPollExpiresIn(Number(e.target.value))}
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
                    checked={pollMultiple}
                    onChange={(e) => setPollMultiple(e.target.checked)}
                  />
                  Multiple choice
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem' }}>
                  <input
                    type="checkbox"
                    checked={pollHideTotals}
                    onChange={(e) => setPollHideTotals(e.target.checked)}
                  />
                  Hide totals until ended
                </label>
              </div>
            </div>
          )}

          {scheduleOpen && !isEditing && (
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
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*,audio/*"
              multiple
              hidden
              onChange={(e) => void handleUploadFiles(e.target.files)}
            />
            <button
              type="button"
              className="btn btn-sm"
              disabled={uploading || showPoll || media.length >= capabilities.maxMediaAttachments}
              onClick={() => fileInputRef.current?.click()}
            >
              <ImageIcon size={14} aria-hidden="true" />
              {uploading ? 'Uploading…' : 'Media'}
            </button>
            {!isEditing && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={media.length > 0}
                aria-pressed={showPoll}
                onClick={() => setShowPoll((v) => !v)}
              >
                <BarChart2 size={14} aria-hidden="true" />
                Poll
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={showCW}
              onClick={() => setShowCW((v) => !v)}
            >
              CW
            </button>
            {!isEditing && (
              <button
                type="button"
                className="btn btn-sm"
                aria-pressed={scheduleOpen}
                onClick={() => setScheduleOpen((v) => !v)}
                title="Schedule post for later"
              >
                <CalendarClock size={14} aria-hidden="true" />
                Schedule
              </button>
            )}

            <div className="emoji-picker-wrap" ref={emojiWrapRef}>
              <button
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
                <div className="emoji-picker-popover" role="dialog" aria-label="Custom emoji picker">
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
                        {customEmojis.length === 0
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
              <span
                style={{
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                  color: remaining < 0 ? 'var(--danger-color)' : remaining < 50 ? 'var(--fav-color)' : 'var(--text-muted)',
                }}
              >
                {remaining}
              </span>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting || loadingSource || remaining < 0 || (!text.trim() && media.length === 0)}
              >
                {isEditing ? (
                  <Save size={15} aria-hidden="true" />
                ) : scheduleOpen ? (
                  <CalendarClock size={15} aria-hidden="true" />
                ) : (
                  <Send size={15} aria-hidden="true" />
                )}
                {submitting
                  ? isEditing
                    ? 'Saving…'
                    : scheduleOpen
                      ? 'Scheduling…'
                      : 'Publishing…'
                  : isEditing
                    ? 'Save Edit'
                    : scheduleOpen
                      ? 'Schedule'
                      : 'Publish'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
