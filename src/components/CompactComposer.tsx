import React, {
  Suspense,
  forwardRef,
  lazy,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Film,
  Image as ImageIcon,
  Loader2,
  Send,
  Smile,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { MediaAttachment, QuoteApprovalPolicy, Status, Visibility } from '../api/types';
import { VISIBILITY_OPTIONS, getVisibilityOption } from '../constants/visibility';
import { useAppActions, useAppCore } from '../state/AppContext';
import { useDraftAutosave } from '../state/useDraftAutosave';
import {
  isExpiredMediaError,
  toDraftTargetMeta,
  type DraftMediaItem,
  type DraftRecord,
  type DraftSurface,
} from '../utils/drafts';
import { countMastodonCharacters } from '../utils/html';
import {
  EXPIRED_MEDIA_SYNC_NOTICE,
  formatMediaMetadataFailureReason,
  formatMediaMetadataFailureSummary,
  syncMediaMetadata,
} from '../utils/mediaMetadataSync';
import { FileUploadButton } from './FileUploadButton';
import { MentionTextarea } from './MentionTextarea';

const QuickEmojiPickerPopover = lazy(() =>
  import('./QuickEmojiPickerPopover').then((m) => ({ default: m.QuickEmojiPickerPopover })),
);

export interface CompactComposerTransferPayload {
  text: string;
  spoilerText: string;
  showCW: boolean;
  visibility: Visibility;
  media: DraftMediaItem[];
  hasContent: boolean;
  draftId: string | null;
}

export interface CompactComposerHandle {
  focusTextarea: (opts?: { preventScroll?: boolean; moveCaretToEnd?: boolean }) => void;
  setTextProgrammatically: React.Dispatch<React.SetStateAction<string>>;
  flushDraft: () => Promise<void>;
  getTransferPayload: () => CompactComposerTransferPayload;
  getTextareaElement: () => HTMLTextAreaElement | null;
}

export interface CompactComposerProps {
  inputId: string;
  ariaLabel: string;
  placeholder: string;
  submitLabel: string;
  submittingLabel: string;
  surface: Exclude<DraftSurface, 'composer'>;
  draftId: string | null;
  origin: string;
  defaultVisibility: Visibility;
  defaultSpoilerText?: string;
  replyTo?: Status | null;
  minHeight?: number;
  clearTextOnContextChange?: boolean;
  compactVisibilityIcon?: boolean;
  shouldHydrate?: (draft: DraftRecord, currentText: string) => boolean;
  isTextMeaningful?: (text: string) => boolean;
  onHydrate?: (draft: DraftRecord) => void;
  onExternalSave?: (draft: DraftRecord) => void;
  onExternalReset?: () => void;
  onTextareaFocus?: (e: React.FocusEvent<HTMLFormElement>, currentText: string) => void;
  onPublished?: (created: Status) => void;
}

export const CompactComposer = forwardRef<CompactComposerHandle, CompactComposerProps>(
  function CompactComposer(
    {
      inputId,
      ariaLabel,
      placeholder,
      submitLabel,
      submittingLabel,
      surface,
      draftId,
      origin,
      defaultVisibility,
      defaultSpoilerText = '',
      replyTo = null,
      minHeight = 76,
      clearTextOnContextChange = false,
      compactVisibilityIcon = true,
      shouldHydrate,
      isTextMeaningful,
      onHydrate,
      onExternalSave,
      onExternalReset,
      onTextareaFocus,
      onPublished,
    },
    ref,
  ) {
    const { activeSession, client, capabilities, currentAccount } = useAppCore();
    const { announce } = useAppActions();

    const activeSessionId = activeSession?.id ?? null;
    const isAuthed = Boolean(client?.isAuthenticated && activeSessionId);

    const [visibility, setVisibility] = useState<Visibility>(defaultVisibility);
    const [showCW, setShowCW] = useState<boolean>(Boolean(defaultSpoilerText));
    const [spoilerText, setSpoilerText] = useState<string>(defaultSpoilerText);
    const [media, setMedia] = useState<DraftMediaItem[]>([]);
    const [uploadingCount, setUploadingCount] = useState(0);
    const [sending, setSending] = useState(false);
    const [emojiOpen, setEmojiOpen] = useState(false);
    const [mediaSyncFailure, setMediaSyncFailure] = useState<{
      failedMediaIds: string[];
      count: number;
      reason: string;
    } | null>(null);
    const [expiredMediaIds, setExpiredMediaIds] = useState<Set<string>>(new Set());
    const [expiredMediaNotice, setExpiredMediaNotice] = useState<string | null>(null);

    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const cwInputRef = useRef<HTMLInputElement>(null);
    const emojiWrapRef = useRef<HTMLDivElement>(null);
    const emojiTriggerRef = useRef<HTMLButtonElement>(null);
    const emojiPopoverId = useId();
    const syncedMediaRef = useRef<Map<string, string>>(new Map());

    const prevContextKeyRef = useRef<string>(`${draftId ?? ''}|${defaultVisibility}|${defaultSpoilerText}`);
    const hydratedFromDraftRef = useRef(false);

    // Sync defaults when switching target status / session
    useEffect(() => {
      const nextKey = `${draftId ?? ''}|${defaultVisibility}|${defaultSpoilerText}`;
      if (prevContextKeyRef.current !== nextKey) {
        prevContextKeyRef.current = nextKey;
        hydratedFromDraftRef.current = false;
        setVisibility(defaultVisibility);
        setShowCW(Boolean(defaultSpoilerText));
        setSpoilerText(defaultSpoilerText);
        setMedia([]);
        setEmojiOpen(false);
        setMediaSyncFailure(null);
        setExpiredMediaIds(new Set());
        setExpiredMediaNotice(null);
        syncedMediaRef.current.clear();
      }
    }, [draftId, defaultVisibility, defaultSpoilerText]);

    const applyDraftExtras = useCallback(
      (draft: DraftRecord) => {
        hydratedFromDraftRef.current = true;
        setVisibility(draft.visibility ?? defaultVisibility);
        setShowCW(Boolean(draft.showCW || draft.spoilerText));
        setSpoilerText(draft.spoilerText ?? '');
        setMedia(
          Array.isArray(draft.media)
            ? draft.media.map((m) => ({
                ...m,
                focus: m.focus ? { ...m.focus } : null,
              }))
            : [],
        );
      },
      [defaultVisibility],
    );

    const resetExtrasToDefaults = useCallback(() => {
      hydratedFromDraftRef.current = false;
      setVisibility(defaultVisibility);
      setShowCW(Boolean(defaultSpoilerText));
      setSpoilerText(defaultSpoilerText);
      setMedia([]);
      setEmojiOpen(false);
      setMediaSyncFailure(null);
      setExpiredMediaIds(new Set());
      setExpiredMediaNotice(null);
      syncedMediaRef.current.clear();
    }, [defaultVisibility, defaultSpoilerText]);

    const hasNonTextContent = Boolean(
      media.length > 0 || (showCW && spoilerText.trim().length > 0),
    );

    const effectiveQuotePolicy: QuoteApprovalPolicy =
      visibility === 'private' || visibility === 'direct'
        ? 'nobody'
        : (currentAccount?.source?.quote_policy ?? 'public');

    const {
      text,
      handleUserChange,
      setTextProgrammatically,
      markUserEdited,
      clearDraft,
      flushDraft,
    } = useDraftAutosave({
      enabled: isAuthed && Boolean(draftId),
      sessionId: activeSessionId,
      draftId,
      origin,
      clearTextOnContextChange,
      shouldHydrate: (draft, currentText) => {
        const draftHasExtras =
          (Array.isArray(draft.media) && draft.media.length > 0) ||
          Boolean(draft.spoilerText?.trim());
        if (shouldHydrate) {
          return shouldHydrate(draft, currentText) || (draftHasExtras && !currentText.trim());
        }
        return Boolean(draft.text) || draftHasExtras;
      },
      isMeaningful: (value) => {
        if (hasNonTextContent) return true;
        return isTextMeaningful ? isTextMeaningful(value) : value.trim().length > 0;
      },
      buildDraft: ({ text: draftText, sessionId, draftId: activeId, createdAt, updatedAt }) => ({
        id: activeId,
        sessionId,
        surface,
        text: draftText,
        spoilerText: showCW ? spoilerText : '',
        showCW,
        visibility,
        quotePolicy: effectiveQuotePolicy,
        language: currentAccount?.source?.language ?? '',
        sensitiveMedia: Boolean(showCW && spoilerText.trim()),
        media: media.map((m) => ({ ...m, focus: m.focus ? { ...m.focus } : null })),
        poll: null,
        scheduleOpen: false,
        scheduledAt: '',
        replyTo: replyTo ? toDraftTargetMeta(replyTo) : null,
        quoteStatus: null,
        directTo: null,
        createdAt,
        updatedAt,
      }),
      saveDeps: [
        surface,
        visibility,
        effectiveQuotePolicy,
        showCW,
        spoilerText,
        media,
        replyTo,
        currentAccount?.source?.language,
      ],
      onHydrate: (draft) => {
        applyDraftExtras(draft);
        onHydrate?.(draft);
      },
      onExternalSave: (draft) => {
        applyDraftExtras(draft);
        onExternalSave?.(draft);
      },
      onExternalReset: () => {
        resetExtrasToDefaults();
        onExternalReset?.();
      },
    });

    const isContentMeaningful = useCallback(() => {
      if (hasNonTextContent) return true;
      return isTextMeaningful ? isTextMeaningful(text) : text.trim().length > 0;
    }, [hasNonTextContent, isTextMeaningful, text]);

    useImperativeHandle(
      ref,
      () => ({
        focusTextarea: (opts) => {
          const el = textareaRef.current;
          if (!el) return;
          el.focus({ preventScroll: opts?.preventScroll });
          if (opts?.moveCaretToEnd) {
            el.setSelectionRange(el.value.length, el.value.length);
          }
        },
        setTextProgrammatically,
        flushDraft,
        getTransferPayload: () => ({
          text,
          spoilerText: showCW ? spoilerText : '',
          showCW,
          visibility,
          media: media.map((m) => ({ ...m, focus: m.focus ? { ...m.focus } : null })),
          hasContent: isContentMeaningful(),
          draftId,
        }),
        getTextareaElement: () => textareaRef.current,
      }),
      [
        setTextProgrammatically,
        flushDraft,
        text,
        showCW,
        spoilerText,
        visibility,
        media,
        isContentMeaningful,
        draftId,
      ],
    );

    const usedChars =
      countMastodonCharacters(text, capabilities.charactersReservedPerUrl) +
      (showCW ? Array.from(spoilerText).length : 0);
    const remaining = capabilities.maxCharacters - usedChars;
    const uploading = uploadingCount > 0;
    const canSubmit =
      Boolean(client?.isAuthenticated) &&
      (text.trim().length > 0 || media.length > 0) &&
      remaining >= 0 &&
      !sending &&
      !uploading;

    const handleToggleCW = () => {
      markUserEdited();
      setShowCW((prev) => {
        const next = !prev;
        if (next) {
          window.setTimeout(() => cwInputRef.current?.focus(), 0);
        }
        return next;
      });
    };

    const handleSpoilerChange = (value: string) => {
      markUserEdited();
      setSpoilerText(value);
    };

    const handleVisibilityChange = (nextVis: Visibility) => {
      markUserEdited();
      setVisibility(nextVis);
    };

    const handleFilesSelected = async (files: File[]) => {
      if (!client?.isAuthenticated || files.length === 0) return;
      const maxAllowed = capabilities.maxMediaAttachments;
      const availableSlots = Math.max(0, maxAllowed - media.length - uploadingCount);
      if (availableSlots <= 0) {
        announce(`Up to ${maxAllowed} media attachments allowed`);
        return;
      }
      const batch = files.slice(0, availableSlots);
      if (files.length > batch.length) {
        announce(`Only uploading the first ${batch.length} of ${files.length} files (limit ${maxAllowed})`);
      }

      setUploadingCount((c) => c + batch.length);
      try {
        const results = await Promise.allSettled(
          batch.map((file) => client.uploadMedia(file)),
        );
        const uploadedItems: DraftMediaItem[] = [];
        let firstError: string | null = null;
        for (const res of results) {
          if (res.status === 'fulfilled') {
            const att: MediaAttachment = res.value;
            uploadedItems.push({
              id: att.id,
              type: att.type,
              previewUrl: att.preview_url || att.url || null,
              description: att.description ?? '',
              focus: att.meta?.focus ?? null,
              uploadedAt: Date.now(),
            });
          } else if (!firstError) {
            firstError = res.reason instanceof Error ? res.reason.message : 'Media upload failed';
          }
        }
        if (uploadedItems.length > 0) {
          markUserEdited();
          setMedia((prev) => [...prev, ...uploadedItems]);
        }
        if (firstError) {
          announce(firstError);
        }
      } finally {
        setUploadingCount((c) => Math.max(0, c - batch.length));
      }
    };

    const handleRemoveMedia = (id: string) => {
      markUserEdited();
      syncedMediaRef.current.delete(id);
      setMediaSyncFailure((prev) => (prev && prev.failedMediaIds.includes(id) ? null : prev));
      setExpiredMediaIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        if (next.size === 0) setExpiredMediaNotice(null);
        return next;
      });
      setMedia((prev) => prev.filter((m) => m.id !== id));
      void client?.deleteMedia(id).catch(() => {});
    };

    const handleAltChange = (id: string, description: string) => {
      markUserEdited();
      setMediaSyncFailure((prev) => (prev && prev.failedMediaIds.includes(id) ? null : prev));
      setMedia((prev) => prev.map((m) => (m.id === id ? { ...m, description } : m)));
    };

    const insertEmoji = (token: string, isCustom: boolean) => {
      const el = textareaRef.current;
      if (el) {
        const start = el.selectionStart ?? text.length;
        const end = el.selectionEnd ?? text.length;
        const before = text.slice(0, start);
        const after = text.slice(end);
        const padBefore = isCustom && before.length > 0 && !/\s$/.test(before) ? ' ' : '';
        const padAfter = isCustom && (after.length === 0 || !/^\s/.test(after)) ? ' ' : '';
        const nextText = `${before}${padBefore}${token}${padAfter}${after}`;
        const nextCaret = before.length + padBefore.length + token.length + padAfter.length;
        handleUserChange(nextText);
        setEmojiOpen(false);
        window.setTimeout(() => {
          el.focus();
          el.setSelectionRange(nextCaret, nextCaret);
        }, 0);
      } else {
        const padBefore = isCustom && text.length > 0 && !/\s$/.test(text) ? ' ' : '';
        handleUserChange(`${text}${padBefore}${token}${isCustom ? ' ' : ''}`);
        setEmojiOpen(false);
      }
    };

    const submitPost = async (options?: { skipMediaMetadataSync?: boolean }) => {
      if (!client?.isAuthenticated || !canSubmit) return;
      setSending(true);
      setMediaSyncFailure(null);
      try {
        if (!options?.skipMediaMetadataSync) {
          const syncResult = await syncMediaMetadata(client, media, syncedMediaRef.current);
          if (syncResult.expiredMediaIds.length > 0) {
            setExpiredMediaIds((prev) => {
              const next = new Set(prev);
              for (const id of syncResult.expiredMediaIds) next.add(id);
              return next;
            });
            setExpiredMediaNotice(EXPIRED_MEDIA_SYNC_NOTICE);
            announce(EXPIRED_MEDIA_SYNC_NOTICE);
            return;
          }
          if (syncResult.retryableFailures.length > 0) {
            const reason = formatMediaMetadataFailureReason(syncResult.retryableFailures);
            const summary = formatMediaMetadataFailureSummary(syncResult.retryableFailures, 'publish');
            setMediaSyncFailure({
              failedMediaIds: syncResult.retryableFailures.map((f) => f.id),
              count: syncResult.retryableFailures.length,
              reason,
            });
            announce(summary);
            return;
          }
        }

        const cleanSpoiler = showCW && spoilerText.trim() ? spoilerText.trim() : undefined;
        const created = await client.createStatus({
          status: text.trim(),
          in_reply_to_id: replyTo?.id,
          visibility,
          quote_approval_policy: effectiveQuotePolicy,
          spoiler_text: cleanSpoiler,
          sensitive: Boolean(cleanSpoiler),
          media_ids: media.length > 0 ? media.map((m) => m.id) : undefined,
        });

        await clearDraft();
        resetExtrasToDefaults();
        onPublished?.(created);
      } catch (err) {
        if (media.length > 0 && isExpiredMediaError(err)) {
          setExpiredMediaIds(new Set(media.map((m) => m.id)));
          setExpiredMediaNotice(EXPIRED_MEDIA_SYNC_NOTICE);
          announce(EXPIRED_MEDIA_SYNC_NOTICE);
        } else {
          announce(err instanceof Error ? err.message : 'Could not publish post');
        }
      } finally {
        setSending(false);
      }
    };

    const handleSubmit = (e: React.SyntheticEvent<HTMLFormElement>) => {
      e.preventDefault();
      void submitPost();
    };

    const canAttachMore = media.length + uploadingCount < capabilities.maxMediaAttachments;

    return (
      <form
        className="compact-composer"
        onSubmit={handleSubmit}
        onFocus={(e) => onTextareaFocus?.(e, text)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            void submitPost();
          }
        }}
      >
        {showCW && (
          <div className="compact-composer-cw-row">
            <span className="compact-composer-cw-prefix" aria-hidden="true">
              CW:
            </span>
            <input
              ref={cwInputRef}
              type="text"
              className="compact-composer-cw-input"
              aria-label="Content warning"
              placeholder="Write a content warning or subject…"
              value={spoilerText}
              onChange={(e) => handleSpoilerChange(e.target.value)}
            />
          </div>
        )}

        <label htmlFor={inputId} className="sr-only">
          {ariaLabel}
        </label>
        <MentionTextarea
          id={inputId}
          inputRef={textareaRef}
          className="textarea"
          style={{ minHeight }}
          placeholder={placeholder}
          value={text}
          onChange={handleUserChange}
        />

        {(media.length > 0 || uploading) && (
          <div className="compact-composer-media-list" aria-label="Attached media">
            {media.map((m, idx) => (
              <div key={m.id} className="compact-composer-media-item">
                {m.previewUrl && m.type !== 'audio' ? (
                  <img
                    src={m.previewUrl}
                    alt=""
                    className="compact-composer-media-thumb"
                  />
                ) : (
                  <div className="compact-composer-media-thumb is-placeholder" aria-hidden="true">
                    {m.type === 'audio' ? <Volume2 size={16} /> : <Film size={16} />}
                  </div>
                )}
                <input
                  type="text"
                  className="input compact-composer-media-alt"
                  aria-label={`Alt description for attachment ${idx + 1}`}
                  placeholder="Add alt text…"
                  value={m.description}
                  onChange={(e) => handleAltChange(m.id, e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-icon compact-composer-media-remove"
                  aria-label={`Remove attachment ${idx + 1}`}
                  title="Remove attachment"
                  onClick={() => handleRemoveMedia(m.id)}
                >
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              </div>
            ))}
            {uploading && (
              <div className="compact-composer-media-uploading" role="status">
                <Loader2 size={14} className="spin-icon" aria-hidden="true" />
                <span>
                  Uploading {uploadingCount} {uploadingCount === 1 ? 'file' : 'files'}…
                </span>
              </div>
            )}
          </div>
        )}

        {expiredMediaNotice && (
          <div className="alt-gate-banner compact-composer-alert" role="alert">
            <div className="compact-composer-alert-body">
              <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
              <div style={{ flex: 1 }}>{expiredMediaNotice}</div>
            </div>
            {expiredMediaIds.size > 0 && (
              <div className="compact-composer-alert-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={sending || uploading}
                  onClick={() => {
                    for (const id of expiredMediaIds) {
                      syncedMediaRef.current.delete(id);
                    }
                    markUserEdited();
                    setMedia((prev) => prev.filter((item) => !expiredMediaIds.has(item.id)));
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

        {mediaSyncFailure && (
          <div className="alt-gate-banner compact-composer-alert" role="alert">
            <div className="compact-composer-alert-body">
              <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, marginBottom: 2 }}>
                  {mediaSyncFailure.count === 1
                    ? 'Could not save alt text for 1 attachment'
                    : `Could not save alt text for ${mediaSyncFailure.count} attachments`}
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  Publishing stopped ({mediaSyncFailure.reason}).
                </div>
              </div>
            </div>
            <div className="compact-composer-alert-actions">
              <button
                type="button"
                className="btn btn-sm"
                disabled={sending || uploading}
                onClick={() => void submitPost()}
              >
                Retry
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={sending || uploading}
                onClick={() => void submitPost({ skipMediaMetadataSync: true })}
              >
                Publish without alt text
              </button>
            </div>
          </div>
        )}

        <div className="compact-composer-toolbar">
          <div className="compact-composer-controls">
            <FileUploadButton
              accept="image/*,video/*,audio/*"
              multiple
              disabled={!canAttachMore || sending}
              ariaLabel="Attach media"
              title={
                canAttachMore
                  ? 'Attach media'
                  : `Maximum ${capabilities.maxMediaAttachments} attachments reached`
              }
              className="btn btn-ghost btn-icon compact-composer-icon-btn"
              onFilesSelected={(files) => void handleFilesSelected(files)}
            >
              <ImageIcon size={15} aria-hidden="true" />
            </FileUploadButton>

            <button
              type="button"
              className={`btn btn-ghost compact-composer-cw-btn ${showCW ? 'is-active' : ''}`}
              aria-pressed={showCW}
              aria-label="Toggle content warning"
              title="Toggle content warning"
              onClick={handleToggleCW}
            >
              CW
            </button>

            <div className="emoji-picker-wrap" ref={emojiWrapRef}>
              <button
                ref={emojiTriggerRef}
                type="button"
                className="btn btn-ghost btn-icon quick-emoji-btn compact-composer-icon-btn"
                aria-haspopup="dialog"
                aria-expanded={emojiOpen}
                aria-controls={emojiOpen ? emojiPopoverId : undefined}
                aria-label="Insert emoji"
                title="Insert emoji (or type :shortcode:)"
                onClick={() => setEmojiOpen((v) => !v)}
              >
                <Smile size={15} aria-hidden="true" />
              </button>
              {emojiOpen && (
                <Suspense fallback={null}>
                  <QuickEmojiPickerPopover
                    id={emojiPopoverId}
                    wrapperRef={emojiWrapRef}
                    triggerRef={emojiTriggerRef}
                    onSelect={insertEmoji}
                    onClose={() => setEmojiOpen(false)}
                  />
                </Suspense>
              )}
            </div>

            <div className="compact-composer-visibility-wrap">
              {compactVisibilityIcon && (() => {
                const VisIcon = getVisibilityOption(visibility).icon;
                return (
                  <span className="compact-composer-visibility-icon" aria-hidden="true">
                    <VisIcon size={13} aria-hidden="true" />
                  </span>
                );
              })()}
              <select
                className="compact-composer-visibility-select"
                aria-label="Post visibility"
                title="Post visibility"
                value={visibility}
                onChange={(e) => handleVisibilityChange(e.target.value as Visibility)}
              >
                {VISIBILITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={11} className="compact-composer-visibility-chevron" aria-hidden="true" />
            </div>
          </div>

          <div className="compact-composer-actions">
            <span
              className="compact-composer-counter"
              style={{
                color:
                  remaining < 0
                    ? 'var(--danger-color)'
                    : remaining < 40
                      ? 'var(--fav-color)'
                      : 'var(--text-muted)',
              }}
            >
              {remaining} left
            </span>
            <button type="submit" className="btn btn-primary btn-sm" disabled={!canSubmit}>
              <Send size={13} aria-hidden="true" />
              {sending ? submittingLabel : submitLabel}
            </button>
          </div>
        </div>
      </form>
    );
  },
);
