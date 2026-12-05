import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  Film,
  Image as ImageIcon,
  Mail,
  Quote,
  Save,
  Send,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { MediaAttachment, QuoteApprovalPolicy, Visibility } from '../api/types';
import { useApp } from '../state/AppContext';
import { countMastodonCharacters, htmlToPlainText } from '../utils/html';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { MentionTextarea } from './MentionTextarea';
import { AccountName } from './RichText';

interface DraftMedia {
  id: string;
  type: MediaAttachment['type'];
  previewUrl: string | null;
  description: string;
}

export const ComposerModal: React.FC = () => {
  const {
    client,
    capabilities,
    currentAccount,
    prefs,
    composer,
    closeComposer,
    bumpTimeline,
    announce,
  } = useApp();

  const cardRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [text, setText] = useState('');
  const [spoilerText, setSpoilerText] = useState('');
  const [showCW, setShowCW] = useState(false);
  const [visibility, setVisibility] = useState<Visibility>(currentAccount?.source?.privacy ?? 'public');
  const [quotePolicy, setQuotePolicy] = useState<QuoteApprovalPolicy>(
    currentAccount?.source?.quote_policy ?? 'public',
  );
  const [media, setMedia] = useState<DraftMedia[]>([]);
  const [showPoll, setShowPoll] = useState(false);
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [pollExpiresIn, setPollExpiresIn] = useState(86400);
  const [pollMultiple, setPollMultiple] = useState(false);
  const [loadingSource, setLoadingSource] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [viewportBox, setViewportBox] = useState<{ top: number; height: number } | null>(null);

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

  const attemptClose = useCallback(() => {
    if (submitting) return;
    if (hasUnsavedDraft()) {
      if (!window.confirm('Discard your unsaved draft?')) return;
    }
    closeComposer();
  }, [submitting, hasUnsavedDraft, closeComposer]);

  // Handle Escape inside ComposerModal so unsaved draft protection always runs
  useEffect(() => {
    if (!composer.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        attemptClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [composer.open, attemptClose]);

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
    if (!composer.open) return;
    let cancelled = false;

    if (composer.editStatus) {
      const target = composer.editStatus;
      const fallbackText = htmlToPlainText(target.content);
      const initMedia: DraftMedia[] = target.media_attachments.map((m) => ({
        id: m.id,
        type: m.type,
        previewUrl: m.preview_url || m.url || null,
        description: m.description ?? '',
      }));
      setText(fallbackText);
      setSpoilerText(target.spoiler_text ?? '');
      setShowCW(Boolean(target.spoiler_text));
      setVisibility(target.visibility);
      setQuotePolicy(currentAccount?.source?.quote_policy ?? 'public');
      setMedia(initMedia);
      setShowPoll(false);
      setPollOptions(['', '']);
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
      const startSpoiler = composer.replyTo?.spoiler_text ?? '';
      setText(startText);
      setSpoilerText(startSpoiler);
      setShowCW(Boolean(startSpoiler));
      setVisibility(
        composer.initialVisibility ??
          (composer.directTo ? 'direct' : undefined) ??
          composer.replyTo?.visibility ??
          currentAccount?.source?.privacy ??
          'public',
      );
      setQuotePolicy(currentAccount?.source?.quote_policy ?? 'public');
      setMedia([]);
      setShowPoll(false);
      setPollOptions(['', '']);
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
  }, [composer, client, currentAccount?.acct, currentAccount?.source?.privacy, currentAccount?.source?.quote_policy]);

  if (!composer.open) return null;

  const usedChars =
    countMastodonCharacters(text, capabilities.charactersReservedPerUrl) +
    (showCW ? Array.from(spoilerText).length : 0);
  const remaining = capabilities.maxCharacters - usedChars;
  const missingAlt = prefs.requireAltReminder && media.some((m) => !m.description.trim());

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || !client) return;
    setUploading(true);
    try {
      const next: DraftMedia[] = [];
      for (const file of Array.from(files).slice(0, capabilities.maxMediaAttachments - media.length)) {
        const uploaded: MediaAttachment = await client.uploadMedia(file);
        next.push({
          id: uploaded.id,
          type: uploaded.type,
          previewUrl: uploaded.preview_url || uploaded.url || null,
          description: uploaded.description ?? '',
        });
      }
      setMedia((prev) => [...prev, ...next]);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Media upload failed');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client?.isAuthenticated || (!text.trim() && media.length === 0) || remaining < 0) return;
    setSubmitting(true);
    try {
      if (composer.editStatus) {
        await client.editStatus(composer.editStatus.id, {
          status: text.trim(),
          spoiler_text: showCW && spoilerText.trim() ? spoilerText.trim() : '',
          sensitive: showCW && Boolean(spoilerText.trim()),
          media_ids: media.map((m) => m.id),
          media_attributes: media.map((m) => ({ id: m.id, description: m.description.trim() })),
          quote_approval_policy:
            visibility === 'private' || visibility === 'direct' ? 'nobody' : quotePolicy,
        });
        bumpTimeline();
        closeComposer();
        announce('Post updated');
        return;
      }

      const mediaWithAlt = media.filter((m) => m.description.trim().length > 0);
      if (mediaWithAlt.length > 0) {
        await Promise.all(
          mediaWithAlt.map((m) => client.updateMedia(m.id, m.description.trim()).catch(() => null)),
        );
      }
      const cleanPollOptions = pollOptions.map((o) => o.trim()).filter(Boolean);
      await client.createStatus({
        status: text.trim(),
        in_reply_to_id: composer.replyTo?.id,
        quoted_status_id: composer.quoteStatus?.id,
        quote_approval_policy:
          visibility === 'private' || visibility === 'direct' ? 'nobody' : quotePolicy,
        spoiler_text: showCW && spoilerText.trim() ? spoilerText.trim() : undefined,
        sensitive: showCW && Boolean(spoilerText.trim()),
        visibility,
        media_ids: media.length ? media.map((m) => m.id) : undefined,
        poll:
          showPoll && cleanPollOptions.length >= 2
            ? { options: cleanPollOptions, expires_in: pollExpiresIn, multiple: pollMultiple }
            : undefined,
      });
      bumpTimeline();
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
        className="modal-card composer-card"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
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
          <button type="button" className="btn btn-ghost btn-icon" aria-label="Close composer" onClick={attemptClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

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
              {media.map((m, i) => (
                <div
                  key={m.id}
                  style={{
                    display: 'flex',
                    gap: 10,
                    alignItems: 'center',
                    padding: 8,
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  {m.previewUrl && m.type !== 'audio' ? (
                    <img src={m.previewUrl} alt="" style={{ width: 58, height: 58, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />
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
                    type="text"
                    className="input"
                    aria-label={`Alt description for attachment ${i + 1}`}
                    placeholder="Describe this media for screen readers (ALT text)…"
                    value={m.description}
                    onChange={(e) =>
                      setMedia((prev) =>
                        prev.map((item) => (item.id === m.id ? { ...item, description: e.target.value } : item)),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label="Remove attachment"
                    onClick={() => setMedia((prev) => prev.filter((item) => item.id !== m.id))}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
              ))}
              {missingAlt && (
                <div style={{ fontSize: '0.8rem', color: 'var(--fav-color)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <AlertTriangle size={14} aria-hidden="true" />
                  Accessibility tip: adding ALT text helps visually impaired readers enjoy your media.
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
                {pollOptions.length < 4 && (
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
                  <option value={3600}>1 hour</option>
                  <option value={21600}>6 hours</option>
                  <option value={86400}>1 day</option>
                  <option value={259200}>3 days</option>
                  <option value={604800}>7 days</option>
                </select>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem' }}>
                  <input
                    type="checkbox"
                    checked={pollMultiple}
                    onChange={(e) => setPollMultiple(e.target.checked)}
                  />
                  Multiple choice
                </label>
              </div>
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
                {isEditing ? <Save size={15} aria-hidden="true" /> : <Send size={15} aria-hidden="true" />}
                {submitting ? (isEditing ? 'Saving…' : 'Publishing…') : isEditing ? 'Save Edit' : 'Publish'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
