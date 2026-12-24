import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

export interface ViewErrorStateProps {
  message: string;
  title?: string;
  onRetry?: () => void;
  retryLabel?: string;
  variant?: 'panel' | 'banner';
  compact?: boolean;
}

export const ViewErrorState: React.FC<ViewErrorStateProps> = ({
  message,
  title,
  onRetry,
  retryLabel = 'Retry',
  variant = 'panel',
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
