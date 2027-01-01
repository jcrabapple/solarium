import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Maximize2, Volume2 } from 'lucide-react';
import type { MediaAttachment } from '../api/types';
import { useAppActions, useAppPrefs } from '../state/AppContext';
import { observeElement } from '../utils/intersectionObserver';
import { ResilientImage } from './ResilientImage';

const GIFV_VIEWPORT_MARGIN = '100px 0px';

function safePlay(video: HTMLVideoElement): void {
  try {
    const result = video.play();
    if (result && typeof result.catch === 'function') {
      result.catch(() => {});
    }
  } catch {
    // Ignore environments where HTMLMediaElement.play is blocked or unimplemented
  }
}

function safePause(video: HTMLVideoElement): void {
  try {
    video.pause();
  } catch {
    // Ignore environments where HTMLMediaElement.pause is unimplemented
  }
}

interface GifvVideoProps {
  attachment: MediaAttachment;
  autoplayGifs: boolean;
}

const GifvVideo: React.FC<GifvVideoProps> = ({ attachment, autoplayGifs }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const wasAutoplayEnabledRef = useRef(false);
  const hasIO = typeof IntersectionObserver !== 'undefined';

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !hasIO) {
      return;
    }

    if (!autoplayGifs) {
      if (wasAutoplayEnabledRef.current) {
        safePause(video);
        wasAutoplayEnabledRef.current = false;
      }
      return;
    }

    wasAutoplayEnabledRef.current = true;
    return observeElement(video, GIFV_VIEWPORT_MARGIN, (isIntersecting) => {
      if (isIntersecting) {
        safePlay(video);
      } else {
        safePause(video);
      }
    });
  }, [autoplayGifs, hasIO]);

  return (
    <video
      ref={videoRef}
      src={attachment.url}
      poster={attachment.preview_url ?? undefined}
      preload="none"
      controls
      autoPlay={!hasIO && autoplayGifs}
      loop
      muted
      aria-label={attachment.description || 'Video attachment'}
    />
  );
};

interface MediaGridProps {
  attachments: MediaAttachment[];
  sensitive?: boolean;
  toggleRevealSeq?: number;
}

function focalPosition(att: MediaAttachment): string | undefined {
  const focus = att.meta?.focus;
  if (!focus) return undefined;
  const x = Math.round(((focus.x + 1) / 2) * 100);
  const y = Math.round(((1 - focus.y) / 2) * 100);
  return `${x}% ${y}%`;
}

export const MediaGrid: React.FC<MediaGridProps> = ({
  attachments,
  sensitive = false,
  toggleRevealSeq = 0,
}) => {
  const { prefs } = useAppPrefs();
  const { openLightbox } = useAppActions();
  const [revealed, setRevealed] = useState(!sensitive);
  const lastToggleSeqRef = useRef(toggleRevealSeq);
  const [activeAltId, setActiveAltId] = useState<string | null>(null);
  const [failedTiles, setFailedTiles] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (toggleRevealSeq === lastToggleSeqRef.current) return;
    lastToggleSeqRef.current = toggleRevealSeq;
    if (toggleRevealSeq <= 0) return;
    if (sensitive) {
      setRevealed((prev) => !prev);
    }
  }, [toggleRevealSeq, sensitive]);

  if (!attachments.length) return null;

  const gridClass = `media-grid media-grid-${Math.min(attachments.length, 4)}`;
  const activeAltItem = attachments.find((a) => a.id === activeAltId);

  if (!revealed) {
    return (
      <div className="cw-banner" style={{ marginTop: 12 }}>
        <span className="cw-label">
          <EyeOff size={16} aria-hidden="true" />
          Sensitive media ({attachments.length} {attachments.length === 1 ? 'item' : 'items'})
        </span>
        <button
          type="button"
          className="btn btn-sm"
          onClick={(e) => {
            e.stopPropagation();
            setRevealed(true);
          }}
        >
          <Eye size={14} aria-hidden="true" />
          Show media
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className={gridClass} role="group" aria-label={`Media attachments (${attachments.length})`}>
        {attachments.map((att, idx) => {
          const isFailed = Boolean(failedTiles[att.id]);
          const hasAlt = Boolean(att.description);
          return (
            <div
              key={att.id}
              className={`media-tile${hasAlt ? ' has-alt' : ''}${isFailed ? ' is-error' : ''}`}
            >
              {att.type === 'video' || att.type === 'gifv' ? (
                <>
                  {att.type === 'gifv' ? (
                    <GifvVideo attachment={att} autoplayGifs={prefs.autoplayGifs} />
                  ) : (
                    <video
                      src={att.url}
                      poster={att.preview_url ?? undefined}
                      preload="none"
                      controls
                      aria-label={att.description || 'Video attachment'}
                    />
                  )}
                  <button
                    type="button"
                    className="media-expand-btn"
                    aria-label={
                      att.description
                        ? `Expand ${att.type === 'gifv' ? 'GIF' : 'video'} ${idx + 1}: ${att.description}`
                        : `Expand ${att.type === 'gifv' ? 'GIF' : 'video'} ${idx + 1}`
                    }
                    title="Open in media viewer"
                    onClick={(e) => {
                      e.stopPropagation();
                      openLightbox(attachments, idx);
                    }}
                  >
                    <Maximize2 size={14} aria-hidden="true" />
                  </button>
                </>
              ) : att.type === 'audio' ? (
                <div
                  style={{
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 16,
                    gap: 10,
                  }}
                >
                  <Volume2 size={28} aria-hidden="true" />
                  <audio
                    src={att.url}
                    preload="none"
                    controls
                    aria-label={att.description || 'Audio attachment'}
                    style={{ width: '100%' }}
                  />
                </div>
              ) : (
                <>
                  <ResilientImage
                    src={att.preview_url || att.url}
                    alt={att.description || 'Image without alt description'}
                    loading="lazy"
                    className="media-tile-img-shell"
                    imgStyle={{ objectPosition: focalPosition(att) }}
                    fallbackLabel="Image unavailable"
                    retryLabel={`Retry loading image ${idx + 1}`}
                    onStatusChange={(status) => {
                      const nextError = status === 'error';
                      setFailedTiles((prev) =>
                        prev[att.id] === nextError ? prev : { ...prev, [att.id]: nextError },
                      );
                    }}
                  />
                  {!isFailed && (
                    <button
                      type="button"
                      className="media-open-btn"
                      aria-label={
                        att.description
                          ? `Open image ${idx + 1}: ${att.description}`
                          : `Open image ${idx + 1} (no alt text provided)`
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        openLightbox(attachments, idx);
                      }}
                    />
                  )}
                </>
              )}

              {hasAlt && (
                <button
                  type="button"
                  className="alt-badge-btn"
                  aria-expanded={activeAltId === att.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveAltId((prev) => (prev === att.id ? null : att.id));
                  }}
                >
                  ALT<span className="sr-only"> description for attachment {idx + 1}</span>
                </button>
              )}
            </div>
          );
        })}
      </div>

      {prefs.alwaysShowAltText
        ? attachments
            .filter((a) => Boolean(a.description))
            .map((a, idx) => (
              <div key={`alt-${a.id}`} className="alt-popover" role="region" aria-label="Image description">
                <strong style={{ color: 'var(--text-primary)', marginRight: 6 }}>
                  {attachments.length > 1 ? `ALT ${idx + 1}:` : 'ALT:'}
                </strong>
                {a.description}
              </div>
            ))
        : activeAltItem?.description && (
            <div className="alt-popover" role="region" aria-label="Image description">
              <strong style={{ color: 'var(--text-primary)', marginRight: 6 }}>ALT:</strong>
              {activeAltItem.description}
            </div>
          )}
    </div>
  );
};
