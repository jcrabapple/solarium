import React, { useEffect, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';

export type ResilientImageStatus = 'loading' | 'loaded' | 'error';

export interface ResilientImageErrorRenderProps {
  retry: () => void;
  attempt: number;
}

export interface ResilientImageProps {
  src: string;
  alt: string;
  className?: string;
  imgClassName?: string;
  style?: React.CSSProperties;
  imgStyle?: React.CSSProperties;
  width?: number;
  height?: number;
  loading?: 'lazy' | 'eager';
  decoding?: 'async' | 'sync' | 'auto';
  fallbackLabel?: string;
  retryLabel?: string;
  stopRetryPropagation?: boolean;
  onStatusChange?: (status: ResilientImageStatus) => void;
  onLoad?: () => void;
  onError?: () => void;
  renderError?: (helpers: ResilientImageErrorRenderProps) => React.ReactNode;
}

export const ResilientImage: React.FC<ResilientImageProps> = ({
  src,
  alt,
  className,
  imgClassName,
  style,
  imgStyle,
  width,
  height,
  loading = 'lazy',
  decoding = 'async',
  fallbackLabel = 'Image unavailable',
  retryLabel = 'Retry loading image',
  stopRetryPropagation = true,
  onStatusChange,
  onLoad,
  onError,
  renderError,
}) => {
  const [status, setStatus] = useState<ResilientImageStatus>('loading');
  const [attempt, setAttempt] = useState(0);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setStatus('loading');
    setAttempt(0);
  }, [src]);

  useEffect(() => {
    const img = imgRef.current;
    if (status === 'loading' && img && img.complete && img.naturalWidth > 0) {
      setStatus('loaded');
      onLoad?.();
    }
  }, [src, attempt, status, onLoad]);

  useEffect(() => {
    onStatusChange?.(status);
  }, [status, onStatusChange]);

  const handleRetry = () => {
    setStatus('loading');
    setAttempt((prev) => prev + 1);
  };

  if (status === 'error') {
    if (renderError) {
      return <>{renderError({ retry: handleRetry, attempt })}</>;
    }
    return (
      <div
        className={['resilient-img-shell', 'is-error', className].filter(Boolean).join(' ')}
        style={style}
        role="group"
        aria-label={fallbackLabel}
      >
        <div className="resilient-img-fallback">
          <ImageOff size={20} className="resilient-img-fallback-icon" aria-hidden="true" />
          <span className="resilient-img-fallback-text" role="status" aria-live="polite">
            {fallbackLabel}
          </span>
          <button
            type="button"
            className="resilient-img-retry"
            aria-label={retryLabel}
            onClick={(e) => {
              if (stopRetryPropagation) e.stopPropagation();
              handleRetry();
            }}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={['resilient-img-shell', status === 'loaded' ? 'is-loaded' : 'is-loading', className]
        .filter(Boolean)
        .join(' ')}
      style={style}
    >
      {status === 'loading' && (
        <span className="skeleton-block resilient-img-skeleton" aria-hidden="true" />
      )}
      <img
        key={`${src}-${attempt}`}
        ref={imgRef}
        src={src}
        alt={alt}
        width={width}
        height={height}
        loading={loading}
        decoding={decoding}
        className={['resilient-img', status === 'loaded' ? 'is-loaded' : '', imgClassName]
          .filter(Boolean)
          .join(' ')}
        style={imgStyle}
        onLoad={() => {
          setStatus('loaded');
          onLoad?.();
        }}
        onError={() => {
          setStatus('error');
          onError?.();
        }}
      />
    </div>
  );
};
