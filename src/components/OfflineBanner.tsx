import React from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { useAppActions, useAppSession } from '../state/AppContext';

export interface OfflineBannerProps {
  variant?: 'center' | 'auth';
}

/**
 * Non-dismissible offline status banner rendered directly below the sticky header
 * across all workspace views and on the sign-in screen.
 */
export const OfflineBanner: React.FC<OfflineBannerProps> = ({ variant = 'center' }) => {
  const { isOnline } = useAppSession();
  const { checkConnectivity } = useAppActions();

  if (isOnline !== false) return null;

  return (
    <div className={variant === 'auth' ? 'offline-banner-wrap is-auth' : 'offline-banner-wrap'}>
      <div className="offline-banner" role="status" data-testid="offline-banner">
        <div className="offline-banner-main">
          <WifiOff size={16} className="offline-banner-icon" aria-hidden="true" />
          <p className="offline-banner-copy">
            <strong className="offline-banner-title">You are offline</strong>{' '}
            <span className="offline-banner-detail">
              Check your network connection. Post actions are paused.
            </span>
          </p>
        </div>

        <button
          type="button"
          className="offline-banner-retry"
          onClick={() => {
            checkConnectivity?.();
          }}
        >
          <RefreshCw size={13} className="offline-banner-retry-icon" aria-hidden="true" />
          <span>Retry</span>
        </button>
      </div>
    </div>
  );
};
