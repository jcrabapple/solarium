import React, { useEffect, useRef, useState } from 'react';
import { Check, Link2, X } from 'lucide-react';
import {
  useAppActions,
  useAppModals,
  useAppSession,
  type GuestInteractionAction,
} from '../state/AppContext';
import { htmlToPlainText, safeExternalUrl } from '../utils/html';
import { formatContentWarning } from '../utils/labels';
import { buildRemoteInteractionUrl } from '../utils/remoteInteraction';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { AccountName } from './RichText';
import '../styles/features/modals.css';

const EMPTY_SERVER_ERROR = 'Enter a Mastodon server domain, e.g. mastodon.social';
const INVALID_REMOTE_ERROR =
  'Enter a valid Fediverse handle (you@mastodon.social) or server domain (mastodon.social).';
const MISSING_POST_URL_ERROR = 'This post does not have a shareable remote URL.';

function getActionHeading(action: GuestInteractionAction, authorName: string | null): string {
  switch (action) {
    case 'reply':
      return authorName ? `Reply to ${authorName}` : 'Reply to this post';
    case 'boost':
      return authorName ? `Boost ${authorName}’s post` : 'Boost this post';
    case 'favourite':
      return authorName ? `Favorite ${authorName}’s post` : 'Favorite this post';
    case 'quote':
      return authorName ? `Quote ${authorName}’s post` : 'Quote this post';
    case 'bookmark':
      return authorName ? `Bookmark ${authorName}’s post` : 'Bookmark this post';
    case 'compose':
    default:
      return 'Create a new post';
  }
}

export const GuestInteractionModal: React.FC = () => {
  const { activeSession, authError } = useAppSession();
  const { closeGuestInteraction, startOAuthFlow, announce, clearAuthError } = useAppActions();
  const { guestInteraction, confirmDialog } = useAppModals();

  const cardRef = useRef<HTMLDivElement>(null);
  const serverInputRef = useRef<HTMLInputElement>(null);
  const remoteInputRef = useRef<HTMLInputElement>(null);
  const copiedTimerRef = useRef<number | null>(null);

  const [server, setServer] = useState(activeSession?.instance ?? '');
  const [busy, setBusy] = useState<'login' | 'create' | null>(null);
  const [authLocalError, setAuthLocalError] = useState<string | null>(null);
  const [remoteHandle, setRemoteHandle] = useState('');
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const open = Boolean(guestInteraction);
  useDialogFocusTrap(open, cardRef);

  useEffect(() => {
    if (!guestInteraction) return;
    setServer(activeSession?.instance ?? '');
    setBusy(null);
    setAuthLocalError(null);
    setRemoteHandle('');
    setRemoteError(null);
    setCopied(false);
    clearAuthError();
  }, [guestInteraction, activeSession?.instance, clearAuthError]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDialog) return;
        e.preventDefault();
        e.stopPropagation();
        closeGuestInteraction();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, confirmDialog, closeGuestInteraction]);

  if (!guestInteraction) return null;

  const { action, status } = guestInteraction;
  const isComposeMode = action === 'compose' || !status;
  const authorName = status ? status.account.display_name || status.account.username : null;
  const headingText = getActionHeading(action, authorName);
  const subtitleText = isComposeMode
    ? 'Sign in or create an account on Solarium to publish a new post.'
    : 'Choose how you want to interact with this post.';

  const postUrl = status ? status.url || status.uri : '';
  const canonicalPostUrl = safeExternalUrl(postUrl);
  const hasCanonicalPostUrl = Boolean(canonicalPostUrl);
  const previewText = status
    ? status.spoiler_text.trim()
      ? formatContentWarning(status.spoiler_text)
      : htmlToPlainText(status.content) ||
        (status.media_attachments.length > 0 ? '[Media attachment]' : '')
    : '';

  const signInError = authLocalError || authError;

  const handleServerChange = (value: string) => {
    setServer(value);
    if (authLocalError) setAuthLocalError(null);
    if (authError) clearAuthError();
  };

  const handleOAuth = async (prompt?: 'login' | 'create') => {
    clearAuthError();
    setAuthLocalError(null);
    if (!server.trim()) {
      setAuthLocalError(EMPTY_SERVER_ERROR);
      serverInputRef.current?.focus();
      return;
    }

    setBusy(prompt === 'create' ? 'create' : 'login');
    try {
      await startOAuthFlow(server, prompt);
    } catch (err) {
      setAuthLocalError(err instanceof Error ? err.message : 'Unable to connect to server.');
    } finally {
      setBusy(null);
    }
  };

  const handleRemoteSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setRemoteError(null);

    if (!hasCanonicalPostUrl) {
      setRemoteError(MISSING_POST_URL_ERROR);
      return;
    }

    const target = buildRemoteInteractionUrl(remoteHandle, postUrl);
    if (!target) {
      setRemoteError(INVALID_REMOTE_ERROR);
      remoteInputRef.current?.focus();
      return;
    }

    window.open(target.url, '_blank', 'noopener,noreferrer');
    announce(`Opening remote interaction on ${target.host}`);
  };

  const handleCopyLink = async () => {
    if (!canonicalPostUrl) {
      announce('Could not copy link');
      return;
    }
    try {
      await navigator.clipboard.writeText(canonicalPostUrl);
      setCopied(true);
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => setCopied(false), 2400);
      announce('Copied post link');
    } catch {
      announce('Could not copy link');
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-interaction-title"
      aria-describedby="guest-interaction-subtitle"
      onClick={closeGuestInteraction}
    >
      <div
        ref={cardRef}
        className="modal-card guest-interaction-card"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="btn btn-ghost btn-icon guest-interaction-close"
          aria-label="Close modal"
          onClick={closeGuestInteraction}
        >
          <X size={18} aria-hidden="true" />
        </button>

        <header className="guest-interaction-header">
          <h2 id="guest-interaction-title" className="guest-interaction-title">
            {headingText}
          </h2>
          <p id="guest-interaction-subtitle" className="guest-interaction-subtitle">
            {subtitleText}
          </p>
        </header>

        {!isComposeMode && status && (
          <div className="guest-interaction-preview" aria-label="Post preview">
            <div className="guest-interaction-preview-author">
              <img
                src={status.account.avatar_static || status.account.avatar}
                alt=""
                className="avatar avatar-sm guest-interaction-preview-avatar"
              />
              <div className="guest-interaction-preview-meta">
                <span className="guest-interaction-preview-name">
                  <AccountName
                    name={status.account.display_name || status.account.username}
                    emojis={status.account.emojis}
                  />
                </span>
                <span className="guest-interaction-preview-acct">@{status.account.acct}</span>
              </div>
            </div>
            {previewText && <p className="guest-interaction-preview-body">{previewText}</p>}
          </div>
        )}

        <section className="guest-interaction-section" aria-labelledby="guest-solarium-auth-heading">
          <h3 id="guest-solarium-auth-heading" className="guest-interaction-section-title">
            Sign in with Solarium
          </h3>

          <form
            className="guest-interaction-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void handleOAuth();
            }}
          >
            <div className="guest-interaction-field">
              <label htmlFor="guest-solarium-server-input" className="guest-interaction-label">
                Server
              </label>
              <input
                ref={serverInputRef}
                id="guest-solarium-server-input"
                type="text"
                className="input"
                placeholder="e.g. mastodon.social"
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={Boolean(signInError)}
                aria-describedby={signInError ? 'guest-solarium-server-error' : undefined}
                value={server}
                onChange={(e) => handleServerChange(e.target.value)}
              />
            </div>

            {signInError && (
              <div
                id="guest-solarium-server-error"
                className="state-banner guest-interaction-error"
                role="alert"
              >
                <span>{signInError}</span>
              </div>
            )}

            <div className="guest-interaction-auth-actions">
              <button type="submit" className="btn btn-primary" disabled={Boolean(busy)}>
                {busy === 'login' ? 'Redirecting…' : 'Sign in'}
              </button>
              <button
                type="button"
                className="btn"
                disabled={Boolean(busy)}
                onClick={() => void handleOAuth('create')}
              >
                {busy === 'create' ? 'Redirecting…' : 'Create Account'}
              </button>
            </div>
          </form>
        </section>

        {!isComposeMode && status && (
          <>
            <div className="guest-interaction-divider" role="separator">
              <span>or interact from another Fediverse server</span>
            </div>

            <section
              className="guest-interaction-section"
              aria-label="Interact from another Fediverse server"
            >
              <form className="guest-interaction-form" noValidate onSubmit={handleRemoteSubmit}>
                <div className="guest-interaction-field">
                  <label htmlFor="guest-remote-handle-input" className="guest-interaction-label">
                    Your Fediverse handle or server
                  </label>
                  <div className="guest-interaction-remote-row">
                    <input
                      ref={remoteInputRef}
                      id="guest-remote-handle-input"
                      type="text"
                      className="input"
                      placeholder="you@mastodon.social"
                      autoCapitalize="none"
                      autoComplete="off"
                      spellCheck={false}
                      aria-invalid={Boolean(remoteError)}
                      aria-describedby={remoteError ? 'guest-remote-handle-error' : undefined}
                      value={remoteHandle}
                      onChange={(e) => {
                        setRemoteHandle(e.target.value);
                        if (remoteError) setRemoteError(null);
                      }}
                    />
                    <button type="submit" className="btn guest-interaction-continue-btn">
                      Continue
                    </button>
                  </div>
                </div>

                {remoteError && (
                  <div
                    id="guest-remote-handle-error"
                    className="state-banner guest-interaction-error"
                    role="alert"
                  >
                    <span>{remoteError}</span>
                  </div>
                )}
              </form>

              <div className="guest-interaction-copy-row">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm guest-interaction-copy-btn"
                  disabled={!hasCanonicalPostUrl}
                  onClick={() => void handleCopyLink()}
                >
                  {copied ? (
                    <Check size={14} aria-hidden="true" />
                  ) : (
                    <Link2 size={14} aria-hidden="true" />
                  )}
                  <span>{copied ? 'Post link copied' : 'Copy post link'}</span>
                </button>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
};
