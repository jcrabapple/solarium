import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';

export const MediaLightbox: React.FC = () => {
  const { lightbox, closeLightbox } = useApp();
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
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Media viewer"
      onClick={closeLightbox}
    >
      <div
        ref={shellRef}
        className="lightbox-shell"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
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
        <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ color: '#fff', fontSize: '0.86rem', fontWeight: 600 }}>
            {idx + 1} / {lightbox.media.length}
          </span>
          <button type="button" className="btn btn-icon lightbox-nav-btn" aria-label="Close media viewer" onClick={closeLightbox}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="lightbox-stage">
          {lightbox.media.length > 1 && (
            <button
              type="button"
              className="btn btn-icon lightbox-nav-btn lightbox-nav-prev"
              aria-label="Previous image"
              onClick={goPrev}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
          )}
          <img
            src={item.url}
            alt={item.description || 'Expanded media'}
            className="lightbox-img"
          />
          {lightbox.media.length > 1 && (
            <button
              type="button"
              className="btn btn-icon lightbox-nav-btn lightbox-nav-next"
              aria-label="Next image"
              onClick={goNext}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          )}
        </div>

        {item.description && (
          <div
            style={{
              maxWidth: 680,
              padding: '10px 14px',
              borderRadius: 10,
              background: 'rgba(15, 17, 22, 0.92)',
              color: '#f3f1ec',
              fontSize: '0.88rem',
              border: '1px solid rgba(255,255,255,0.2)',
            }}
          >
            <strong>ALT:</strong> {item.description}
          </div>
        )}
      </div>
    </div>
  );
};
