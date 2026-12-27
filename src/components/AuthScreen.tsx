import React, { useRef, useState } from 'react';
import { ExternalLink, Globe, LogIn, Sparkles, Sun, UserPlus, X } from 'lucide-react';
import { useAppActions, useAppCore } from '../state/AppContext';
import { GITHUB_REPO_URL } from '../utils/buildInfo';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';

const SUGGESTED_SERVERS = ['mastodon.social', 'hachyderm.io', 'fosstodon.org', 'infosec.exchange'];

interface AuthScreenProps {
  isModal?: boolean;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ isModal = false }) => {
  const { authError } = useAppCore();
  const { startDemoSession, startPublicSession, startOAuthFlow, setAuthModalOpen, clearAuthError } =
    useAppActions();

  const [server, setServer] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useDialogFocusTrap(isModal, modalRef);

  const errorMessage = localError || authError;

  const runAction = async (kind: 'oauth' | 'create' | 'public' | 'demo') => {
    clearAuthError();
    setLocalError(null);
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
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
        <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.45rem' }}>Connect a Server</h2>
        {isModal && (
          <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={() => setAuthModalOpen(false)}>
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>

      <button
        type="button"
        className="compose-cta"
        style={{ marginTop: 0, marginBottom: 18 }}
        disabled={Boolean(busy)}
        onClick={() => void runAction('demo')}
      >
        <Sparkles size={18} aria-hidden="true" />
        <span>{busy === 'demo' ? 'Launching…' : 'Launch Interactive Mastodon 5.0 Demo'}</span>
      </button>

      <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', textAlign: 'center', marginBottom: 16 }}>
        — or connect to any real Mastodon instance —
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runAction('oauth');
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        <div>
          <label htmlFor="server-input" style={{ display: 'block', fontSize: '0.84rem', fontWeight: 600, marginBottom: 5 }}>
            Mastodon server domain
          </label>
          <input
            id="server-input"
            type="text"
            className="input"
            placeholder="e.g. mastodon.social"
            value={server}
            onChange={(e) => setServer(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {SUGGESTED_SERVERS.map((host) => (
            <button
              key={host}
              type="button"
              className="btn btn-sm"
              style={{ fontSize: '0.76rem' }}
              onClick={() => setServer(host)}
            >
              {host}
            </button>
          ))}
        </div>

        {errorMessage && (
          <div className="state-banner" style={{ margin: 0 }} role="alert">
            <span>{errorMessage}</span>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 4 }}>
          <button type="submit" className="btn btn-primary" disabled={Boolean(busy)}>
            <LogIn size={15} aria-hidden="true" />
            {busy === 'oauth' ? 'Redirecting…' : 'Sign in'}
          </button>
          <button
            type="button"
            className="btn"
            disabled={Boolean(busy)}
            title="Create a new account on this server"
            onClick={() => void runAction('create')}
          >
            <UserPlus size={15} aria-hidden="true" />
            Create Account
          </button>
        </div>

        <button
          type="button"
          className="btn btn-ghost"
          disabled={Boolean(busy)}
          onClick={() => void runAction('public')}
        >
          <Globe size={15} aria-hidden="true" />
          {busy === 'public' ? 'Connecting…' : 'Browse public timeline without signing in'}
        </button>
      </form>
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
        <section className="auth-hero" aria-label="About Solarium">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="brand-sun" style={{ width: 38, height: 38, borderRadius: 11 }} aria-hidden="true">
              <Sun size={22} />
            </span>
            <span style={{ fontFamily: 'var(--font-display)', fontSize: '1.6rem', fontWeight: 700 }}>Solarium</span>
            <span className="version-pill">Mastodon Web Client</span>
          </div>

          <h1>A calm, sunlit room for the Fediverse.</h1>
          <p style={{ color: 'var(--text-secondary)', margin: 0, fontSize: '0.98rem' }}>
            Inspired by{' '}
            <a href="https://github.com/elk-zone/elk" target="_blank" rel="noopener noreferrer">
              Elk
            </a>{' '}
            and{' '}
            <a href="https://github.com/cheeaun/phanpy" target="_blank" rel="noopener noreferrer">
              Phanpy
            </a>
            : a focused single-column timeline flanked by intelligent left and right rails — so your threads,
            profiles, boosts carousel, and controls work in harmony without losing your place.
          </p>

          <div className="feature-pills">
            <div className="feature-pill">
              <strong>Single-Column + Smart Rails</strong>
              <div style={{ color: 'var(--text-muted)', marginTop: 3 }}>
                Timeline lens on the left; live thread &amp; profile inspector on the right.
              </div>
            </div>
            <div className="feature-pill">
              <strong>Modern Mastodon Features</strong>
              <div style={{ color: 'var(--text-muted)', marginTop: 3 }}>
                Quote posts, curated collections, grouped notifications, and streamlined sign-up.
              </div>
            </div>
            <div className="feature-pill">
              <strong>Phanpy-Style Boosts Carousel</strong>
              <div style={{ color: 'var(--text-muted)', marginTop: 3 }}>
                Groups consecutive boosts into a scannable strip so original posts shine.
              </div>
            </div>
            <div className="feature-pill">
              <strong>WCAG 2.2 AA/AAA Accessible</strong>
              <div style={{ color: 'var(--text-muted)', marginTop: 3 }}>
                Full keyboard nav, High-Contrast theme, ALT readers &amp; reduced motion.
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
