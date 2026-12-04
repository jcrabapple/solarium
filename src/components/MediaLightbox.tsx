import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useApp } from '../state/AppContext';

export const MediaLightbox: React.FC = () => {
  const { lightbox, closeLightbox } = useApp();
  const [idx, setIdx] = useState(0);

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

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Media viewer"
      onClick={closeLightbox}
    >
      <div
        style={{
          maxWidth: '92vw',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ color: '#fff', fontSize: '0.86rem', fontWeight: 600 }}>
            {idx + 1} / {lightbox.media.length}
          </span>
          <button type="button" className="btn btn-icon" aria-label="Close media viewer" onClick={closeLightbox}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 12 }}>
          {lightbox.media.length > 1 && (
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Previous image"
              onClick={() => setIdx((i) => (i - 1 + lightbox.media.length) % lightbox.media.length)}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
          )}
          <img
            src={item.url}
            alt={item.description || 'Expanded media'}
            style={{ maxWidth: '80vw', maxHeight: '72vh', borderRadius: 12, objectFit: 'contain' }}
          />
          {lightbox.media.length > 1 && (
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Next image"
              onClick={() => setIdx((i) => (i + 1) % lightbox.media.length)}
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
