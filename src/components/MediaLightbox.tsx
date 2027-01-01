import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ImageOff,
  Loader2,
  RotateCcw,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAppActions, useAppModals, useAppPrefs } from '../state/AppContext';
import { safeExternalUrl } from '../utils/html';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { LiveStatus } from './LiveStatus';
import '../styles/features/lightbox.css';

type LightboxLoadStatus = 'loading' | 'loaded' | 'error';
type PanOffset = { readonly x: number; readonly y: number };

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.5;
const PAN_STEP = 60;
const ZERO_PAN: PanOffset = { x: 0, y: 0 };
const WHEEL_ZOOM_THRESHOLD = 80;
const WHEEL_LINE_PX = 40;
const WHEEL_PAGE_PX = 400;
const SLIDE_ANNOUNCE_DEBOUNCE_MS = 150;

function clampZoom(value: number): number {
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  return Math.round(clamped * 10) / 10;
}

function normalizeWheelDeltaY(e: React.WheelEvent<HTMLDivElement>): number {
  if (e.deltaMode === 1) return e.deltaY * WHEEL_LINE_PX;
  if (e.deltaMode === 2) return e.deltaY * WHEEL_PAGE_PX;
  return e.deltaY;
}

export const MediaLightbox: React.FC = () => {
  const { prefs } = useAppPrefs();
  const { lightbox } = useAppModals();
  const { closeLightbox } = useAppActions();
  const [idx, setIdx] = useState(0);
  const [loadStatus, setLoadStatus] = useState<LightboxLoadStatus>('loading');
  const [playbackError, setPlaybackError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [pan, setPan] = useState<PanOffset>(ZERO_PAN);
  const [isPanning, setIsPanning] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const shellRef = useRef<HTMLDivElement>(null);
  const fullImgRef = useRef<HTMLImageElement>(null);
  const panControlsRef = useRef<HTMLDivElement>(null);
  const zoomInBtnRef = useRef<HTMLButtonElement>(null);
  const touchStartXRef = useRef<number | null>(null);
  const panRef = useRef<PanOffset>(ZERO_PAN);
  const zoomRef = useRef(MIN_ZOOM);
  const panRafRef = useRef<number | null>(null);
  const slideAnnounceTimerRef = useRef<number | null>(null);
  const prevSlideSessionRef = useRef<{ lightbox: typeof lightbox; idx: number }>({
    lightbox: null,
    idx: 0,
  });
  const wheelDeltaRef = useRef(0);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const suppressBackdropClickRef = useRef(false);

  useDialogFocusTrap(Boolean(lightbox), shellRef);

  useEffect(() => {
    if (lightbox) setIdx(lightbox.index);
  }, [lightbox]);

  const item = lightbox?.media[idx] ?? null;
  const isVideo = item?.type === 'video' || item?.type === 'gifv';
  const isAudio = item?.type === 'audio';
  const isImage = Boolean(item) && !isVideo && !isAudio;

  const cancelPendingPanFrame = useCallback(() => {
    if (panRafRef.current !== null) {
      cancelAnimationFrame(panRafRef.current);
      panRafRef.current = null;
    }
  }, []);

  const applyImageTransform = useCallback((nextPan: PanOffset, nextZoom: number) => {
    if (fullImgRef.current) {
      fullImgRef.current.style.transform = `translate3d(${nextPan.x}px, ${nextPan.y}px, 0) scale(${nextZoom})`;
    }
  }, []);

  const clampPan = useCallback((nextPan: PanOffset, nextZoom: number): PanOffset => {
    if (nextZoom <= MIN_ZOOM) return ZERO_PAN;
    const img = fullImgRef.current;
    if (!img) return nextPan;
    const currentZoom = Math.max(zoomRef.current, MIN_ZOOM);
    const width = img.offsetWidth || img.getBoundingClientRect().width / currentZoom;
    const height = img.offsetHeight || img.getBoundingClientRect().height / currentZoom;
    if (width <= 0 || height <= 0) return nextPan;
    const maxX = Math.max(0, (width * (nextZoom - MIN_ZOOM)) / 2);
    const maxY = Math.max(0, (height * (nextZoom - MIN_ZOOM)) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, nextPan.x)),
      y: Math.min(maxY, Math.max(-maxY, nextPan.y)),
    };
  }, []);

  const resetPanIfNeeded = useCallback(() => {
    const hadPan = panRef.current.x !== 0 || panRef.current.y !== 0;
    const wasDragging = dragRef.current !== null;
    panRef.current = ZERO_PAN;
    if (hadPan || wasDragging) {
      setPan((prev) => (prev.x === 0 && prev.y === 0 ? prev : ZERO_PAN));
    }
  }, []);

  const panBy = useCallback(
    (dx: number, dy: number) => {
      const currentZoom = zoomRef.current;
      if (currentZoom <= MIN_ZOOM) return;
      cancelPendingPanFrame();
      const nextPan = clampPan(
        { x: panRef.current.x + dx, y: panRef.current.y + dy },
        currentZoom,
      );
      if (nextPan.x === panRef.current.x && nextPan.y === panRef.current.y) return;
      panRef.current = nextPan;
      applyImageTransform(nextPan, currentZoom);
      setPan((prev) => (prev.x === nextPan.x && prev.y === nextPan.y ? prev : nextPan));
    },
    [applyImageTransform, cancelPendingPanFrame, clampPan],
  );

  const cancelPendingSlideAnnouncement = useCallback(() => {
    if (slideAnnounceTimerRef.current !== null) {
      window.clearTimeout(slideAnnounceTimerRef.current);
      slideAnnounceTimerRef.current = null;
    }
  }, []);

  const applyZoom = useCallback(
    (nextZoom: number) => {
      cancelPendingPanFrame();
      wheelDeltaRef.current = 0;
      const clamped = clampZoom(nextZoom);
      const wasZoomed = zoomRef.current > MIN_ZOOM;
      const isNowZoomed = clamped > MIN_ZOOM;
      if (clamped !== zoomRef.current) {
        zoomRef.current = clamped;
        setZoom(clamped);
        if (!wasZoomed && isNowZoomed) {
          cancelPendingSlideAnnouncement();
          setLiveAnnouncement(
            `Zoomed to ${Math.round(clamped * 100)}%. Use arrow keys or pan buttons to pan, or press 0 to reset zoom.`,
          );
        } else if (wasZoomed && !isNowZoomed) {
          cancelPendingSlideAnnouncement();
          setLiveAnnouncement('Zoom reset to 100%.');
        }
      }
      if (!isNowZoomed) {
        if (
          wasZoomed &&
          panControlsRef.current &&
          document.activeElement instanceof Node &&
          panControlsRef.current.contains(document.activeElement)
        ) {
          const fallbackTarget =
            zoomInBtnRef.current && !zoomInBtnRef.current.disabled
              ? zoomInBtnRef.current
              : shellRef.current;
          fallbackTarget?.focus();
        }
        const wasDragging = dragRef.current !== null;
        resetPanIfNeeded();
        dragRef.current = null;
        if (wasDragging) {
          setIsPanning(false);
        }
      } else {
        const clampedPan = clampPan(panRef.current, clamped);
        const panChanged = clampedPan.x !== panRef.current.x || clampedPan.y !== panRef.current.y;
        if (panChanged) {
          panRef.current = clampedPan;
          applyImageTransform(clampedPan, clamped);
          setPan((prev) => (prev.x === clampedPan.x && prev.y === clampedPan.y ? prev : clampedPan));
        } else if (dragRef.current !== null) {
          const livePan = panRef.current;
          setPan((prev) => (prev.x === livePan.x && prev.y === livePan.y ? prev : livePan));
        }
      }
    },
    [applyImageTransform, cancelPendingPanFrame, cancelPendingSlideAnnouncement, clampPan, resetPanIfNeeded],
  );

  const zoomIn = useCallback(() => {
    applyZoom(zoomRef.current + ZOOM_STEP);
  }, [applyZoom]);

  const zoomOut = useCallback(() => {
    applyZoom(zoomRef.current - ZOOM_STEP);
  }, [applyZoom]);

  const resetZoom = useCallback(() => {
    applyZoom(MIN_ZOOM);
  }, [applyZoom]);

  useEffect(() => {
    cancelPendingPanFrame();
    cancelPendingSlideAnnouncement();
    wheelDeltaRef.current = 0;
    dragRef.current = null;
    touchStartXRef.current = null;
    suppressBackdropClickRef.current = false;
    zoomRef.current = MIN_ZOOM;
    panRef.current = ZERO_PAN;

    if (!lightbox || !item) {
      prevSlideSessionRef.current = { lightbox: null, idx: 0 };
      setLiveAnnouncement((prev) => (prev ? '' : prev));
      return;
    }

    const prevSession = prevSlideSessionRef.current;
    const isSlideChange = prevSession.lightbox === lightbox && prevSession.idx !== idx;
    prevSlideSessionRef.current = {
      lightbox,
      idx: prevSession.lightbox === lightbox ? idx : lightbox.index,
    };

    setLoadStatus(isImage ? 'loading' : 'loaded');
    setPlaybackError(false);
    setAttempt(0);
    setPreviewFailed(false);
    setZoom((prev) => (prev === MIN_ZOOM ? prev : MIN_ZOOM));
    setPan((prev) => (prev.x === 0 && prev.y === 0 ? prev : ZERO_PAN));
    setIsPanning((prev) => (prev ? false : prev));
    setLiveAnnouncement((prev) => (prev ? '' : prev));

    if (isSlideChange) {
      const position = `Item ${idx + 1} of ${lightbox.media.length}`;
      const description = item.description?.trim();
      const message = description ? `${position}. ${description}` : position;
      slideAnnounceTimerRef.current = window.setTimeout(() => {
        slideAnnounceTimerRef.current = null;
        setLiveAnnouncement(message);
      }, SLIDE_ANNOUNCE_DEBOUNCE_MS);
    }

    return () => {
      cancelPendingPanFrame();
      cancelPendingSlideAnnouncement();
    };
  }, [
    lightbox,
    idx,
    item?.id,
    item?.url,
    item?.description,
    isImage,
    cancelPendingPanFrame,
    cancelPendingSlideAnnouncement,
  ]);

  useEffect(() => {
    if (!isImage) return;
    const img = fullImgRef.current;
    if (loadStatus === 'loading' && img && img.complete && img.naturalWidth > 0) {
      setLoadStatus('loaded');
    }
  }, [item?.url, attempt, loadStatus, isImage]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        e.target instanceof Element &&
        e.target.closest('video, audio, input, textarea, select, [contenteditable="true"]')
      ) {
        return;
      }
      if (isImage && loadStatus !== 'error' && zoomRef.current > MIN_ZOOM) {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          panBy(0, PAN_STEP);
          return;
        }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          panBy(0, -PAN_STEP);
          return;
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          panBy(PAN_STEP, 0);
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          panBy(-PAN_STEP, 0);
          return;
        }
      }
      if (e.key === 'ArrowRight') {
        setIdx((i) => (i + 1) % lightbox.media.length);
      } else if (e.key === 'ArrowLeft') {
        setIdx((i) => (i - 1 + lightbox.media.length) % lightbox.media.length);
      } else if (isImage && loadStatus !== 'error') {
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          zoomIn();
        } else if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          zoomOut();
        } else if (e.key === '0') {
          e.preventDefault();
          resetZoom();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox, isImage, loadStatus, panBy, zoomIn, zoomOut, resetZoom]);

  if (!lightbox || !item) return null;

  const goPrev = () => setIdx((i) => (i - 1 + lightbox.media.length) % lightbox.media.length);
  const goNext = () => setIdx((i) => (i + 1) % lightbox.media.length);
  const handleRetry = () => {
    setPlaybackError(false);
    setLoadStatus('loading');
    setAttempt((prev) => prev + 1);
  };
  const safeOriginalUrl = safeExternalUrl(item.url) ?? safeExternalUrl(item.remote_url);
  const showPreviewPlaceholder =
    isImage && Boolean(item.preview_url) && !previewFailed && loadStatus === 'loading';
  const showZoomControls = isImage && loadStatus !== 'error';
  const zoomPercent = Math.round(zoom * 100);
  const isZoomed = zoom > MIN_ZOOM;

  const renderUnavailablePanel = (title: string, description: string, retryLabel: string) => (
    <div
      className="lightbox-error-panel"
      role="alert"
      onClick={(e) => e.stopPropagation()}
    >
      <ImageOff size={28} className="lightbox-error-icon" aria-hidden="true" />
      <div className="lightbox-error-title">{title}</div>
      <p className="lightbox-error-desc">{description}</p>
      <div className="lightbox-error-actions">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          aria-label={retryLabel}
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
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLImageElement>) => {
    if (!isImage || !isZoomed) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    cancelPendingPanFrame();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: panRef.current.x,
      originY: panRef.current.y,
      moved: false,
    };
    setIsPanning(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLImageElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
      drag.moved = true;
    }
    panRef.current = clampPan(
      { x: drag.originX + dx, y: drag.originY + dy },
      zoomRef.current,
    );
    if (panRafRef.current === null) {
      panRafRef.current = requestAnimationFrame(() => {
        panRafRef.current = null;
        applyImageTransform(panRef.current, zoomRef.current);
      });
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLImageElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (drag.moved) {
      // Kept set until the next pointerdown so a delayed touch click after a pan
      // cannot fall through and close the lightbox.
      suppressBackdropClickRef.current = true;
    }
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    cancelPendingPanFrame();
    const finalPan = panRef.current;
    applyImageTransform(finalPan, zoomRef.current);
    dragRef.current = null;
    setIsPanning(false);
    setPan((prev) => (prev.x === finalPan.x && prev.y === finalPan.y ? prev : finalPan));
  };

  return (
    <div
      className="modal-backdrop lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Media viewer"
      onPointerDown={() => {
        suppressBackdropClickRef.current = false;
      }}
      onClick={() => {
        if (suppressBackdropClickRef.current) {
          suppressBackdropClickRef.current = false;
          return;
        }
        closeLightbox();
      }}
    >
      <div
        ref={shellRef}
        className="lightbox-shell"
        tabIndex={-1}
        onTouchStart={(e) => {
          if (isZoomed) {
            touchStartXRef.current = null;
            return;
          }
          touchStartXRef.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (isZoomed || touchStartXRef.current === null || lightbox.media.length <= 1) {
            touchStartXRef.current = null;
            return;
          }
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
          <div className="lightbox-actions">
            {showZoomControls && (
              <>
                <button
                  type="button"
                  className="btn btn-icon lightbox-ctrl-btn"
                  aria-label="Zoom out"
                  title="Zoom out (-)"
                  disabled={zoom <= MIN_ZOOM}
                  onClick={zoomOut}
                >
                  <ZoomOut size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn lightbox-ctrl-btn lightbox-zoom-reset"
                  aria-label="Reset zoom"
                  title="Reset zoom (0)"
                  disabled={!isZoomed && pan.x === 0 && pan.y === 0}
                  onClick={resetZoom}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  <span>{zoomPercent}%</span>
                </button>
                <button
                  ref={zoomInBtnRef}
                  type="button"
                  className="btn btn-icon lightbox-ctrl-btn"
                  aria-label="Zoom in"
                  title="Zoom in (+)"
                  disabled={zoom >= MAX_ZOOM}
                  onClick={zoomIn}
                >
                  <ZoomIn size={16} aria-hidden="true" />
                </button>
              </>
            )}
            {safeOriginalUrl && !((isImage && loadStatus === 'error') || playbackError) && (
              <a
                href={safeOriginalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-icon lightbox-ctrl-btn"
                aria-label="Open original"
                title="Open original"
              >
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            )}
            <button
              type="button"
              className="btn btn-icon lightbox-ctrl-btn lightbox-close-btn"
              aria-label="Close media viewer"
              title="Close media viewer"
              onClick={closeLightbox}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="lightbox-stage">
          {lightbox.media.length > 1 && (
            <button
              type="button"
              className="btn btn-icon lightbox-ctrl-btn lightbox-nav-prev"
              aria-label="Previous media"
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
          )}
          <div
            className="lightbox-media-frame"
            onWheel={(e) => {
              if (!showZoomControls) return;
              const deltaY = normalizeWheelDeltaY(e);
              if (deltaY === 0) return;
              if (
                wheelDeltaRef.current !== 0 &&
                Math.sign(wheelDeltaRef.current) !== Math.sign(deltaY)
              ) {
                wheelDeltaRef.current = 0;
              }
              wheelDeltaRef.current += deltaY;
              if (Math.abs(wheelDeltaRef.current) < WHEEL_ZOOM_THRESHOLD) return;
              const direction = Math.sign(wheelDeltaRef.current);
              wheelDeltaRef.current = 0;
              if (direction < 0) zoomIn();
              else zoomOut();
            }}
          >
            {isVideo ? (
              playbackError ? (
                renderUnavailablePanel(
                  'Video unavailable',
                  'The video attachment could not be loaded.',
                  'Retry loading video',
                )
              ) : (
                <video
                  key={`${item.id}-${item.url}-${attempt}`}
                  src={item.url}
                  poster={item.preview_url ?? undefined}
                  controls
                  playsInline
                  autoPlay={item.type === 'gifv' && prefs.autoplayGifs}
                  loop={item.type === 'gifv'}
                  muted={item.type === 'gifv'}
                  className="lightbox-video"
                  aria-label={
                    item.description || (item.type === 'gifv' ? 'Animated GIF attachment' : 'Video attachment')
                  }
                  onClick={(e) => e.stopPropagation()}
                  onError={() => setPlaybackError(true)}
                />
              )
            ) : isAudio ? (
              playbackError ? (
                renderUnavailablePanel(
                  'Audio unavailable',
                  'The audio attachment could not be loaded.',
                  'Retry loading audio',
                )
              ) : (
                <div className="lightbox-audio-panel" onClick={(e) => e.stopPropagation()}>
                  <Volume2 size={32} className="lightbox-audio-icon" aria-hidden="true" />
                  <audio
                    key={`${item.id}-${item.url}-${attempt}`}
                    src={item.url}
                    controls
                    className="lightbox-audio"
                    aria-label={item.description || 'Audio attachment'}
                    onError={() => setPlaybackError(true)}
                  />
                </div>
              )
            ) : loadStatus === 'error' ? (
              renderUnavailablePanel(
                'Image unavailable',
                'The full-resolution image could not be loaded.',
                'Retry loading full image',
              )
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
                  draggable={false}
                  style={{
                    transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                  }}
                  className={`lightbox-img lightbox-full-img${loadStatus === 'loaded' ? ' is-loaded' : ' is-loading'}${isZoomed ? ' is-zoomed' : ' is-zoomable'}${isPanning ? ' is-panning' : ''}`}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (isZoomed) resetZoom();
                    else applyZoom(2);
                  }}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUpOrCancel}
                  onPointerCancel={handlePointerUpOrCancel}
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
              aria-label="Next media"
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          )}
          {showZoomControls && isZoomed && (
            <div
              ref={panControlsRef}
              className="lightbox-pan-controls"
              role="group"
              aria-label="Pan zoomed image"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="btn btn-icon lightbox-ctrl-btn"
                aria-label="Pan left"
                title="Pan left (ArrowLeft)"
                onClick={(e) => {
                  e.stopPropagation();
                  panBy(PAN_STEP, 0);
                }}
              >
                <ArrowLeft size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-icon lightbox-ctrl-btn"
                aria-label="Pan up"
                title="Pan up (ArrowUp)"
                onClick={(e) => {
                  e.stopPropagation();
                  panBy(0, PAN_STEP);
                }}
              >
                <ArrowUp size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-icon lightbox-ctrl-btn"
                aria-label="Pan down"
                title="Pan down (ArrowDown)"
                onClick={(e) => {
                  e.stopPropagation();
                  panBy(0, -PAN_STEP);
                }}
              >
                <ArrowDown size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-icon lightbox-ctrl-btn"
                aria-label="Pan right"
                title="Pan right (ArrowRight)"
                onClick={(e) => {
                  e.stopPropagation();
                  panBy(-PAN_STEP, 0);
                }}
              >
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <LiveStatus srOnly>{liveAnnouncement}</LiveStatus>

        {item.description && (
          <div className="lightbox-alt" onClick={(e) => e.stopPropagation()}>
            <strong>ALT:</strong> {item.description}
          </div>
        )}
      </div>
    </div>
  );
};
