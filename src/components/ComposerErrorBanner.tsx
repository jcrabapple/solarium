import React from 'react';
import { AlertTriangle } from 'lucide-react';
import '../styles/features/composer.css';

export interface ComposerErrorBannerProps {
  id?: string;
  message: string;
  onDismiss?: () => void;
  dismissLabel?: string;
  actions?: React.ReactNode;
  tone?: 'error' | 'warning';
  className?: string;
  style?: React.CSSProperties;
}

export const ComposerErrorBanner: React.FC<ComposerErrorBannerProps> = ({
  id,
  message,
  onDismiss,
  dismissLabel = 'Dismiss',
  actions,
  tone = 'error',
  className,
  style,
}) => {
  const classes = [
    'composer-error-banner',
    tone === 'warning' ? 'is-warning' : 'is-error',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div id={id} className={classes} role="alert" style={style}>
      <div className="composer-error-banner-row">
        <div className="composer-error-banner-content">
          <AlertTriangle
            size={16}
            className="composer-error-banner-icon"
            aria-hidden="true"
          />
          <p className="composer-error-banner-message">{message}</p>
        </div>
        {onDismiss && (
          <button
            type="button"
            className="composer-error-banner-dismiss"
            onClick={onDismiss}
          >
            {dismissLabel}
          </button>
        )}
      </div>
      {actions && <div className="composer-error-banner-actions">{actions}</div>}
    </div>
  );
};
