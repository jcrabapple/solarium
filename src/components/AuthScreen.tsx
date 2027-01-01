import React, { useRef, useState } from 'react';
import { AlertTriangle, ExternalLink, Globe, LogIn, Sun, UserPlus, X } from 'lucide-react';
import { useAppActions, useAppSession } from '../state/AppContext';
import { GITHUB_REPO_URL } from '../utils/buildInfo';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { OfflineBanner } from './OfflineBanner';
import '../styles/features/auth.css';

const SUGGESTED_SERVERS = ['mastodon.social', 'hachyderm.io', 'fosstodon.org', 'infosec.exchange'];
const EMPTY_SERVER_ERROR = 'Enter a Mastodon server domain, e.g. mastodon.social';

interface AuthScreenProps {
  isModal?: boolean;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ isModal = false }) => {
  const { authError } = useAppSession();
  const { startDemoSession, startPublicSession, startOAuthFlow, setAuthModalOpen, clearAuthError } =
    useAppActions();

  const [server, setServer] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const serverInputRef = useRef<HTMLInputElement>(null);

  useDialogFocusTrap(isModal, modalRef);

  const errorMessage = localError || authError;
  const normalizedServer = server.trim().toLowerCase();

  const handleDismissError = () => {
    setLocalError(null);
    clearAuthError();
    serverInputRef.current?.focus();
  };

  const handleServerChange = (nextValue: string) => {
    setServer(nextValue);
    if (localError) setLocalError(null);
    if (authError) clearAuthError();
  };

  const runAction = async (kind: 'oauth' | 'create' | 'public' | 'demo') => {
    clearAuthError();
    setLocalError(null);

    if (kind !== 'demo' && !server.trim()) {
      setLocalError(EMPTY_SERVER_ERROR);
      serverInputRef.current?.focus();
      return;
    }

    setBusy(kind);
    try {
      if (kind === 'demo') {
        await startDemoSession();
      } else if (kind === 'public') {
        await startPublicSession(server);
      } else if (kind === 'create') {
        await startOAuthFlow(server, 'create');
      } else {
        await startOAuthFlow(server);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to connect to server.');
    } finally {
      setBusy(null);
    }
  };

  const authPanel = (
    <section className="auth-panel" aria-label="Connect to Mastodon">
      <div className="auth-panel-header">
        <h2 className="auth-panel-title">Connect a Server</h2>
        {isModal && (
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close"
            onClick={() => setAuthModalOpen(false)}
          >
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>

      <form
        className="auth-server-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void runAction('oauth');
        }}
      >
        <div>
          <label htmlFor="server-input" className="auth-field-label">
            Mastodon server domain
          </label>
          <input
            ref={serverInputRef}
            id="server-input"
            type="text"
            className="input"
            placeholder="e.g. mastodon.social"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={Boolean(errorMessage)}
            aria-describedby={errorMessage ? 'server-input-error' : undefined}
            value={server}
            onChange={(e) => handleServerChange(e.target.value)}
          />
        </div>

        <div className="auth-server-chips" role="group" aria-label="Popular Mastodon servers">
          {SUGGESTED_SERVERS.map((host) => {
            const isSelected = normalizedServer === host;
            return (
              <button
                key={host}
                type="button"
                className={`auth-server-chip${isSelected ? ' is-selected' : ''}`}
                aria-pressed={isSelected}
                onClick={() => handleServerChange(host)}
              >
                {host}
              </button>
            );
          })}
        </div>

        {errorMessage && (
          <div
            id="server-input-error"
            className="state-banner auth-error-banner"
            style={{ margin: 0 }}
            role="alert"
          >
            <AlertTriangle size={16} className="auth-error-icon" aria-hidden="true" />
            <span className="auth-error-message">{errorMessage}</span>
            <button
              type="button"
              className="btn btn-ghost btn-icon auth-error-dismiss"
              aria-label="Dismiss alert"
              onClick={handleDismissError}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="auth-actions">
          <button type="submit" className="btn btn-primary auth-primary-cta" disabled={Boolean(busy)}>
            <LogIn size={16} aria-hidden="true" />
            <span>{busy === 'oauth' ? 'Redirecting…' : 'Sign in'}</span>
          </button>

          <button
            type="button"
            className="btn auth-secondary-cta"
            disabled={Boolean(busy)}
            title="Create a new account on this server"
            onClick={() => void runAction('create')}
          >
            <UserPlus size={15} aria-hidden="true" />
            <span>Create Account</span>
          </button>

          <button
            type="button"
            className="btn btn-ghost auth-ghost-cta"
            disabled={Boolean(busy)}
            onClick={() => void runAction('public')}
          >
            <Globe size={15} aria-hidden="true" />
            <span>{busy === 'public' ? 'Connecting…' : 'Browse public timeline without signing in'}</span>
          </button>
        </div>
      </form>

      {!isModal && (
        <div className="auth-demo-footer">
          <span>Want to look around first? </span>
          <button
            type="button"
            className="auth-demo-link"
            disabled={Boolean(busy)}
            onClick={() => void runAction('demo')}
          >
            {busy === 'demo' ? 'Launching…' : 'Try interactive demo'}
          </button>
        </div>
      )}
    </section>
  );

  if (isModal) {
    return (
      <div
        className="modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label="Connect another server"
        onClick={() => setAuthModalOpen(false)}
      >
        <div
          ref={modalRef}
          className="auth-modal-wrap"
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
        >
          {authPanel}
        </div>
      </div>
    );
  }

  return (
    <main className="auth-page">
      <div className="auth-shell">
        <OfflineBanner variant="auth" />

        <header className="auth-mobile-header">
          <span className="brand-sun auth-mobile-sun" aria-hidden="true">
            <Sun size={22} />
          </span>
          <div className="auth-mobile-brand-copy">
            <span className="auth-mobile-wordmark">Solarium</span>
            <p className="auth-mobile-subtitle">A calm, sunlit room for Mastodon.</p>
          </div>
        </header>

        <section className="auth-hero" aria-label="About Solarium">
          <div className="auth-hero-desktop-brand">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="brand-sun" style={{ width: 38, height: 38, borderRadius: 11 }} aria-hidden="true">
                <Sun size={22} />
              </span>
              <span style={{ fontFamily: 'var(--font-display)', fontSize: '1.6rem', fontWeight: 700 }}>Solarium</span>
              <span className="version-pill">Mastodon Web Client</span>
            </div>

            <h1>A calm, sunlit room for the Fediverse.</h1>
            <p className="auth-hero-intro">
              A focused timeline with live thread and profile panels beside it — so you can read conversations,
              follow replies, and explore communities without losing your place.
            </p>
          </div>

          <h2 className="auth-hero-mobile-title">Why Solarium</h2>

          <div className="feature-pills">
            <div className="feature-pill">
              <strong>Focused Timeline &amp; Live Threads</strong>
              <div className="feature-pill-desc">
                Read your feed in the center while threads and profiles open beside it.
              </div>
            </div>
            <div className="feature-pill">
              <strong>Modern Mastodon Features</strong>
              <div className="feature-pill-desc">
                Quote posts, curated lists, grouped notifications, and multi-account switching.
              </div>
            </div>
            <div className="feature-pill">
              <strong>Calm Boosts Strip</strong>
              <div className="feature-pill-desc">
                Groups consecutive boosts into a scannable strip so original posts shine.
              </div>
            </div>
            <div className="feature-pill">
              <strong>Comfortable &amp; Keyboard-Ready</strong>
              <div className="feature-pill-desc">
                Full keyboard navigation, high-contrast themes, alt-text readers, and reduced motion.
              </div>
            </div>
          </div>

          <div className="auth-hero-footer">
            <span>Open source (MIT)</span>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="auth-repo-link"
            >
              <span>GitHub repository</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          </div>
        </section>

        {authPanel}
      </div>
    </main>
  );
};
