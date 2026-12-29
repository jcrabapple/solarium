import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, ImageOff, Loader2, RotateCcw, X } from 'lucide-react';
import { useAppActions, useAppOverlays } from '../state/AppContext';
import { safeExternalUrl } from '../utils/html';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';

type LightboxLoadStatus = 'loading' | 'loaded' | 'error';

export const MediaLightbox: React.FC = () => {
  const { lightbox } = useAppOverlays();
  const { closeLightbox } = useAppActions();
  const [idx, setIdx] = useState(0);
  const [loadStatus, setLoadStatus] = useState<LightboxLoadStatus>('loading');
  const [attempt, setAttempt] = useState(0);
  const [previewFailed, setPreviewFailed] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const fullImgRef = useRef<HTMLImageElement>(null);
  const touchStartXRef = useRef<number | null>(null);

  useDialogFocusTrap(Boolean(lightbox), shellRef);

  useEffect(() => {
    if (lightbox) setIdx(lightbox.index);
  }, [lightbox]);

  const item = lightbox?.media[idx] ?? null;

  useEffect(() => {
    if (!lightbox || !item) return;
    setLoadStatus('loading');
    setAttempt(0);
    setPreviewFailed(false);
  }, [lightbox, idx, item?.id, item?.url]);

  useEffect(() => {
    const img = fullImgRef.current;
    if (loadStatus === 'loading' && img && img.complete && img.naturalWidth > 0) {
      setLoadStatus('loaded');
    }
  }, [item?.url, attempt, loadStatus]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        setIdx((i) => (i + 1) % lightbox.media.length);
      } else if (e.key === 'ArrowLeft') {
        setIdx((i) => (i - 1 + lightbox.media.length) % lightbox.media.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox]);

  if (!lightbox || !item) return null;

  const goPrev = () => setIdx((i) => (i - 1 + lightbox.media.length) % lightbox.media.length);
  const goNext = () => setIdx((i) => (i + 1) % lightbox.media.length);
  const handleRetry = () => {
    setLoadStatus('loading');
    setAttempt((prev) => prev + 1);
  };
  const safeOriginalUrl = safeExternalUrl(item.remote_url || item.url);
  const showPreviewPlaceholder = Boolean(item.preview_url) && !previewFailed && loadStatus === 'loading';

  return (
    <div
      className="modal-backdrop lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Media viewer"
      onClick={closeLightbox}
    >
      <div
        ref={shellRef}
        className="lightbox-shell"
        tabIndex={-1}
        onTouchStart={(e) => {
          touchStartXRef.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartXRef.current === null || lightbox.media.length <= 1) return;
          const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
          const delta = endX - touchStartXRef.current;
          touchStartXRef.current = null;
          if (Math.abs(delta) > 45) {
            if (delta < 0) goNext();
            else goPrev();
          }
        }}
      >
        <div className="lightbox-topbar" onClick={(e) => e.stopPropagation()}>
          <span className="lightbox-counter">
            {idx + 1} / {lightbox.media.length}
          </span>
          <button
            type="button"
            className="btn btn-icon lightbox-ctrl-btn lightbox-close-btn"
            aria-label="Close media viewer"
            onClick={closeLightbox}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="lightbox-stage">
          {lightbox.media.length > 1 && (
            <button
              type="button"
              className="btn btn-icon lightbox-ctrl-btn lightbox-nav-prev"
              aria-label="Previous image"
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
          )}
          <div className="lightbox-media-frame">
            {loadStatus === 'error' ? (
              <div
                className="lightbox-error-panel"
                role="alert"
                onClick={(e) => e.stopPropagation()}
              >
                <ImageOff size={28} className="lightbox-error-icon" aria-hidden="true" />
                <div className="lightbox-error-title">Image unavailable</div>
                <p className="lightbox-error-desc">
                  The full-resolution image could not be loaded.
                </p>
                <div className="lightbox-error-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    aria-label="Retry loading full image"
                    onClick={handleRetry}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    Retry
                  </button>
                  {safeOriginalUrl && (
                    <a
                      href={safeOriginalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-sm"
                    >
                      <ExternalLink size={14} aria-hidden="true" />
                      Open original
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <>
                {showPreviewPlaceholder && item.preview_url && (
                  <img
                    src={item.preview_url}
                    alt=""
                    aria-hidden="true"
                    className="lightbox-img lightbox-preview-img"
                    onClick={(e) => e.stopPropagation()}
                    onError={() => setPreviewFailed(true)}
                  />
                )}
                <img
                  key={`${item.id}-${item.url}-${attempt}`}
                  ref={fullImgRef}
                  src={item.url}
                  alt={item.description || 'Expanded media'}
                  className={`lightbox-img lightbox-full-img${loadStatus === 'loaded' ? ' is-loaded' : ' is-loading'}`}
                  onClick={(e) => e.stopPropagation()}
                  onLoad={() => setLoadStatus('loaded')}
                  onError={() => setLoadStatus('error')}
                />
                {loadStatus === 'loading' && (
                  <div
                    className="lightbox-loading-pill"
                    role="status"
                    aria-live="polite"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Loader2 size={14} className="lightbox-loading-spinner" aria-hidden="true" />
                    <span>Loading image…</span>
                  </div>
                )}
              </>
            )}
          </div>
          {lightbox.media.length > 1 && (
            <button
              type="button"
              className="btn btn-icon lightbox-ctrl-btn lightbox-nav-next"
              aria-label="Next image"
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          )}
        </div>

        {item.description && (
          <div className="lightbox-alt" onClick={(e) => e.stopPropagation()}>
            <strong>ALT:</strong> {item.description}
          </div>
        )}
      </div>
    </div>
  );
};
