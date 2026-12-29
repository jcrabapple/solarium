import React, { useEffect } from 'react';
import { AlertCircle, AlertTriangle, RotateCcw, X } from 'lucide-react';

export type ErrorBoundaryVariant = 'root' | 'panel' | 'modal';

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  variant?: ErrorBoundaryVariant;
  resetKeys?: ReadonlyArray<unknown>;
  onReset?: () => void;
  onReturnHome?: () => void;
  onClose?: () => void;
  title?: string;
  description?: string;
  containerAs?: 'section' | 'aside' | 'div';
  containerClassName?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  retryCount: number;
}

function areResetKeysEqual(
  prev?: ReadonlyArray<unknown>,
  next?: ReadonlyArray<unknown>,
): boolean {
  if (prev === next) return true;
  if (!prev || !next) return false;
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    if (!Object.is(prev[i], next[i])) return false;
  }
  return true;
}

function getBaseUrl(): string {
  const base = import.meta.env?.BASE_URL;
  return typeof base === 'string' && base.trim() ? base : '/';
}

const ModalErrorFallback: React.FC<{
  title: string;
  description: string;
  onRetry: () => void;
  onClose?: () => void;
}> = ({ title, description, onRetry, onClose }) => {
  useEffect(() => {
    if (!onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-error-boundary-title"
      onClick={onClose}
    >
      <div
        className="modal-card error-boundary-card error-boundary-modal-card"
        role="alert"
        onClick={(e) => e.stopPropagation()}
      >
        {onClose && (
          <button
            type="button"
            className="btn btn-ghost btn-icon error-boundary-close"
            aria-label="Close dialog"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        )}
        <div className="error-boundary-badge">
          <AlertCircle size={20} aria-hidden="true" />
        </div>
        <h2 id="modal-error-boundary-title" className="error-boundary-title">
          {title}
        </h2>
        <p className="error-boundary-description">{description}</p>
        <div className="error-boundary-actions">
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            <RotateCcw size={15} aria-hidden="true" />
            Try again
          </button>
          {onClose && (
            <button type="button" className="btn" onClick={onClose}>
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '', retryCount: 0 };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    // Keep error visible in dev tools without crashing the browser tab
    console.error('[Solarium ErrorBoundary]', error);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && !areResetKeysEqual(prevProps.resetKeys, this.props.resetKeys)) {
      this.setState((prev) => ({
        hasError: false,
        message: '',
        retryCount: prev.retryCount + 1,
      }));
    }
  }

  private handleReset = () => {
    this.props.onReset?.();
    this.setState((prev) => ({
      hasError: false,
      message: '',
      retryCount: prev.retryCount + 1,
    }));
  };

  private handleReturnHome = () => {
    if (this.props.onReturnHome) {
      this.setState((prev) => ({
        hasError: false,
        message: '',
        retryCount: prev.retryCount + 1,
      }));
      this.props.onReturnHome();
      return;
    }
    window.location.assign(getBaseUrl());
  };

  private handleCloseModal = () => {
    this.setState((prev) => ({
      hasError: false,
      message: '',
      retryCount: prev.retryCount + 1,
    }));
    this.props.onClose?.();
  };

  render() {
    if (!this.state.hasError) {
      return (
        <React.Fragment key={this.state.retryCount}>
          {this.props.children}
        </React.Fragment>
      );
    }

    const variant = this.props.variant ?? 'root';

    if (variant === 'modal') {
      return (
        <ModalErrorFallback
          title={this.props.title ?? 'This dialog could not load'}
          description={
            this.props.description ??
            'Something went wrong while opening this dialog. Your drafts and other views are unaffected.'
          }
          onRetry={this.handleReset}
          onClose={this.props.onClose ? this.handleCloseModal : undefined}
        />
      );
    }

    if (variant === 'panel') {
      const Container = this.props.containerAs ?? 'section';
      const containerClass = [
        'error-boundary-panel',
        this.props.containerClassName,
      ]
        .filter(Boolean)
        .join(' ');

      return (
        <Container className={containerClass} role="alert">
          <div className="error-boundary-card">
            <div className="error-boundary-badge">
              <AlertCircle size={20} aria-hidden="true" />
            </div>
            <h2 className="error-boundary-title">
              {this.props.title ?? 'This view could not load'}
            </h2>
            <p className="error-boundary-description">
              {this.props.description ??
                'Something went wrong while loading this section. Your drafts and other views are unaffected.'}
            </p>
            <div className="error-boundary-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={this.handleReset}
              >
                <RotateCcw size={15} aria-hidden="true" />
                Try again
              </button>
              {this.props.onReturnHome && (
                <button
                  type="button"
                  className="btn"
                  onClick={this.handleReturnHome}
                >
                  Return to Home
                </button>
              )}
            </div>
          </div>
        </Container>
      );
    }

    return (
      <main className="auth-page" role="alert">
        <div className="modal-card error-boundary-card" style={{ maxWidth: 480 }}>
          <div className="error-boundary-badge">
            <AlertTriangle size={24} aria-hidden="true" />
          </div>
          <h1 className="error-boundary-title error-boundary-title-root">
            {this.props.title ?? 'Something went wrong'}
          </h1>
          <p className="error-boundary-description">
            {this.props.description ?? this.state.message}
          </p>
          <div className="error-boundary-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={this.handleReset}
            >
              <RotateCcw size={15} aria-hidden="true" />
              Try again
            </button>
            <button
              type="button"
              className="btn"
              onClick={this.handleReturnHome}
            >
              Return Home
            </button>
          </div>
        </div>
      </main>
    );
  }
}
