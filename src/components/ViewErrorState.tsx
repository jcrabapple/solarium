import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

export interface ViewErrorStateProps {
  message: string;
  title?: string;
  onRetry?: () => void;
  retryLabel?: string;
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  variant?: 'panel' | 'banner';
  layout?: 'default' | 'centered';
  compact?: boolean;
}

export const ViewErrorState: React.FC<ViewErrorStateProps> = ({
  message,
  title,
  onRetry,
  retryLabel = 'Retry',
  secondaryAction,
  variant = 'panel',
  layout = 'default',
  compact = false,
}) => {
  if (variant === 'banner') {
    return (
      <div
        className={`state-banner view-error-banner ${compact ? 'is-compact' : ''}`}
        role="alert"
      >
        <AlertCircle size={compact ? 15 : 18} aria-hidden="true" className="view-error-icon" />
        <div className="view-error-copy">
          {title && <strong className="view-error-title">{title}</strong>}
          <span>{message}</span>
        </div>
        {onRetry && (
          <button
            type="button"
            className="btn btn-sm view-error-retry"
            onClick={onRetry}
          >
            <RefreshCw size={13} aria-hidden="true" />
            {retryLabel}
          </button>
        )}
      </div>
    );
  }

  if (layout === 'centered') {
    return (
      <section className="error-boundary-panel" role="alert">
        <div className="error-boundary-card">
          <div className="error-boundary-badge">
            <AlertCircle size={20} aria-hidden="true" />
          </div>
          {title && <h2 className="error-boundary-title">{title}</h2>}
          <p className="error-boundary-description">{message}</p>
          {(onRetry || secondaryAction) && (
            <div className="error-boundary-actions">
              {onRetry && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onRetry}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  {retryLabel}
                </button>
              )}
              {secondaryAction && (
                <button
                  type="button"
                  className="btn"
                  onClick={secondaryAction.onClick}
                >
                  {secondaryAction.label}
                </button>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <div className="empty-state view-error-panel" role="alert">
      <div className="state-banner view-error-card">
        <AlertCircle size={18} aria-hidden="true" className="view-error-icon" />
        <div className="view-error-copy">
          {title && <strong className="view-error-title">{title}</strong>}
          <span>{message}</span>
        </div>
        {onRetry && (
          <button
            type="button"
            className="btn btn-sm view-error-retry"
            onClick={onRetry}
          >
            <RefreshCw size={13} aria-hidden="true" />
            {retryLabel}
          </button>
        )}
      </div>
    </div>
  );
};
