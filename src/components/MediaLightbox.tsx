import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useAppActions, useAppOverlays } from '../state/AppContext';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';

export const MediaLightbox: React.FC = () => {
  const { lightbox } = useAppOverlays();
  const { closeLightbox } = useAppActions();
  const [idx, setIdx] = useState(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const touchStartXRef = useRef<number | null>(null);

  useDialogFocusTrap(Boolean(lightbox), shellRef);

  useEffect(() => {
    if (lightbox) setIdx(lightbox.index);
  }, [lightbox]);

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

  if (!lightbox) return null;
  const item = lightbox.media[idx];
  if (!item) return null;

  const goPrev = () => setIdx((i) => (i - 1 + lightbox.media.length) % lightbox.media.length);
  const goNext = () => setIdx((i) => (i + 1) % lightbox.media.length);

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
          <img
            src={item.url}
            alt={item.description || 'Expanded media'}
            className="lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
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
