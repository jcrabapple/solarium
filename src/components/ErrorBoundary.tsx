import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    // Keep error visible in dev tools without crashing the browser tab
    console.error('[Solarium ErrorBoundary]', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main className="auth-page" role="alert">
        <div className="modal-card" style={{ maxWidth: 480, textAlign: 'center' }}>
          <div style={{ display: 'inline-flex', padding: 12, borderRadius: 999, background: 'var(--warn-bg)', color: 'var(--fav-color)', marginBottom: 12 }}>
            <AlertTriangle size={24} aria-hidden="true" />
          </div>
          <h1 style={{ margin: '0 0 8px', fontFamily: 'var(--font-display)', fontSize: '1.5rem' }}>
            Something went wrong
          </h1>
          <p style={{ margin: '0 0 18px', color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
            {this.state.message}
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => this.setState({ hasError: false, message: '' })}
            >
              <RotateCcw size={15} aria-hidden="true" />
              Try again
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => window.location.assign('/')}
            >
              Return Home
            </button>
          </div>
        </div>
      </main>
    );
  }
}
