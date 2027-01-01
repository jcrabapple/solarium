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
  Send,
  Smile,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { QuoteApprovalPolicy, Status, Visibility } from '../api/types';
import { VISIBILITY_OPTIONS, getVisibilityOption } from '../constants/visibility';
import { SemanticGroup } from './SemanticGroup';
import { useAppActions, useAppSession } from '../state/AppContext';
import { useDraftAutosave } from '../state/useDraftAutosave';
import {
  insertOrderedBatchMedia,
  useComposerMediaUpload,
} from '../state/useComposerMediaUpload';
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
import { ComposerErrorBanner } from './ComposerErrorBanner';
import { ComposerUploadItemRow } from './ComposerUploadItemRow';
import { FileUploadButton } from './FileUploadButton';
import { FieldError, mergeDescribedBy } from './FormField';
import { MentionTextarea } from './MentionTextarea';
import '../styles/features/composer.css';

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

export const CompactComposer = React.memo(
  forwardRef<CompactComposerHandle, CompactComposerProps>(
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
    const { activeSession, client, capabilities, currentAccount } = useAppSession();
    const { announce } = useAppActions();

    const activeSessionId = activeSession?.id ?? null;
    const isAuthed = Boolean(client?.isAuthenticated && activeSessionId);

    const [visibility, setVisibility] = useState<Visibility>(defaultVisibility);
    const [showCW, setShowCW] = useState<boolean>(Boolean(defaultSpoilerText));
    const [spoilerText, setSpoilerText] = useState<string>(defaultSpoilerText);
    const [media, setMedia] = useState<DraftMediaItem[]>([]);
    const [sending, setSending] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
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
    const errorBannerId = useId();
    const overflowErrorId = useId();
    const mediaCountRef = useRef(0);

    useEffect(() => {
      mediaCountRef.current = media.length;
    }, [media]);

    const prevContextKeyRef = useRef<string>(`${draftId ?? ''}|${defaultVisibility}|${defaultSpoilerText}`);
    const hydratedFromDraftRef = useRef(false);

    const markUserEditedRef = useRef<() => void>(() => {});

    const {
      items: uploadItems,
      hasInFlightUploads: uploading,
      getInFlightCount,
      enqueueFiles,
      retryUpload,
      cancelUpload,
      removeUpload,
      resetAll: resetAllUploads,
    } = useComposerMediaUpload({
      client,
      maxMediaAttachments: capabilities.maxMediaAttachments,
      getCommittedCount: () => mediaCountRef.current,
      onUploaded: (_segmentId, draftItem, slotIndex, slotMap) => {
        mediaCountRef.current += 1;
        markUserEditedRef.current();
        setMedia((prev) => insertOrderedBatchMedia(prev, draftItem, slotIndex, slotMap));
      },
      onUploadError: (item, detail) => {
        announce(`Failed to upload ${item.filename}: ${detail}`);
      },
      onValidationError: (message) => {
        setSubmitError(message);
        announce(message);
      },
    });

    // Sync defaults when switching target status / session
    useEffect(() => {
      const nextKey = `${draftId ?? ''}|${defaultVisibility}|${defaultSpoilerText}`;
      if (prevContextKeyRef.current !== nextKey) {
        prevContextKeyRef.current = nextKey;
        hydratedFromDraftRef.current = false;
        resetAllUploads();
        setSubmitError(null);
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
    }, [draftId, defaultVisibility, defaultSpoilerText, resetAllUploads]);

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
      resetAllUploads();
      setSubmitError(null);
      setVisibility(defaultVisibility);
      setShowCW(Boolean(defaultSpoilerText));
      setSpoilerText(defaultSpoilerText);
      setMedia([]);
      setEmojiOpen(false);
      setMediaSyncFailure(null);
      setExpiredMediaIds(new Set());
      setExpiredMediaNotice(null);
      syncedMediaRef.current.clear();
    }, [defaultVisibility, defaultSpoilerText, resetAllUploads]);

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

    markUserEditedRef.current = markUserEdited;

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
    const isOverLimit = remaining < 0;
    const overBy = isOverLimit ? Math.abs(remaining) : 0;
    const overflowErrorMessage = isOverLimit
      ? `Post exceeds the ${capabilities.maxCharacters}-character limit by ${overBy} ${overBy === 1 ? 'character' : 'characters'}.`
      : null;
    const textareaDescribedBy = mergeDescribedBy(
      submitError ? errorBannerId : null,
      isOverLimit ? overflowErrorId : null,
    );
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

    const handleFilesSelected = (files: File[]) => {
      if (!client?.isAuthenticated || files.length === 0) return;
      enqueueFiles(files, 'compact');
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
      mediaCountRef.current = Math.max(0, mediaCountRef.current - 1);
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
      setSubmitError(null);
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
          setSubmitError(err instanceof Error ? err.message : 'Could not publish post');
        }
      } finally {
        setSending(false);
      }
    };

    const handleSubmit = (e: React.SyntheticEvent<HTMLFormElement>) => {
      e.preventDefault();
      void submitPost();
    };

    const canAttachMore = media.length + getInFlightCount('compact') < capabilities.maxMediaAttachments;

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
          ariaInvalid={Boolean(submitError) || isOverLimit}
          ariaDescribedBy={textareaDescribedBy}
          placeholder={placeholder}
          value={text}
          onChange={handleUserChange}
        />

        <FieldError
          id={overflowErrorId}
          message={overflowErrorMessage}
          className="composer-overflow-error"
        />

        {submitError && (
          <ComposerErrorBanner
            id={errorBannerId}
            message={submitError}
            onDismiss={() => setSubmitError(null)}
            className="is-compact"
          />
        )}

        {(media.length > 0 || uploadItems.length > 0) && (
          <SemanticGroup label="Attached media" className="compact-composer-media-list">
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
            {uploadItems.map((item) => (
              <ComposerUploadItemRow
                key={item.tempId}
                item={item}
                compact
                onCancel={cancelUpload}
                onRetry={retryUpload}
                onRemove={removeUpload}
              />
            ))}
          </SemanticGroup>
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
  ),
);
CompactComposer.displayName = 'CompactComposer';
