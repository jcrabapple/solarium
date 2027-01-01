import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MediaAttachment } from '../api/types';
import { App } from '../App';
import { AppProvider, useAppActions } from '../state/AppContext';
import { MediaGrid } from '../components/MediaGrid';
import { MediaLightbox } from '../components/MediaLightbox';

const LightboxHarness: React.FC<{ media: MediaAttachment[]; initialIndex?: number }> = ({
  media,
  initialIndex = 0,
}) => {
  const { openLightbox } = useAppActions();
  return (
    <>
      <button type="button" onClick={() => openLightbox(media, initialIndex)}>
        Open viewer
      </button>
      <MediaLightbox />
    </>
  );
};

describe('MediaLightbox zoom, pan, original link, and multimedia playback', () => {
  const twoImages: MediaAttachment[] = [
    {
      id: 'img-1',
      type: 'image',
      url: 'https://cdn.example.invalid/ridge-1.jpg',
      preview_url: 'https://cdn.example.invalid/ridge-1-small.jpg',
      description: 'Morning light across the ridge',
    },
    {
      id: 'img-2',
      type: 'image',
      url: 'https://cdn.example.invalid/ridge-2.jpg',
      preview_url: 'https://cdn.example.invalid/ridge-2-small.jpg',
      description: 'Still water and slate hills',
    },
  ];

  it('supports zoom buttons, keyboard shortcuts (+, =, -, 0), wheel zoom, and double-click toggle', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LightboxHarness media={twoImages} />
      </AppProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Open viewer' }));
    const img = screen.getByAltText('Morning light across the ridge') as HTMLImageElement;
    fireEvent.load(img);

    const zoomOutBtn = screen.getByRole('button', { name: 'Zoom out' });
    const resetBtn = screen.getByRole('button', { name: 'Reset zoom' });
    const zoomInBtn = screen.getByRole('button', { name: 'Zoom in' });

    expect(resetBtn).toHaveTextContent('100%');
    expect(zoomOutBtn).toBeDisabled();
    expect(resetBtn).toBeDisabled();
    expect(img.style.transform).toBe('translate3d(0px, 0px, 0) scale(1)');

    // Click Zoom in -> 150%
    await user.click(zoomInBtn);
    expect(resetBtn).toHaveTextContent('150%');
    expect(zoomOutBtn).not.toBeDisabled();
    expect(resetBtn).not.toBeDisabled();
    expect(img.style.transform).toBe('translate3d(0px, 0px, 0) scale(1.5)');

    // Keyboard '+' -> 200%, '=' -> 250%, '-' -> 200%, '0' -> 100%
    fireEvent.keyDown(window, { key: '+' });
    expect(resetBtn).toHaveTextContent('200%');
    fireEvent.keyDown(window, { key: '=' });
    expect(resetBtn).toHaveTextContent('250%');
    fireEvent.keyDown(window, { key: '-' });
    expect(resetBtn).toHaveTextContent('200%');
    fireEvent.keyDown(window, { key: '0' });
    expect(resetBtn).toHaveTextContent('100%');

    // Clamp at max 400%
    for (let i = 0; i < 8; i++) {
      await user.click(zoomInBtn);
    }
    expect(resetBtn).toHaveTextContent('400%');
    expect(zoomInBtn).toBeDisabled();

    // Reset button restores 100%
    await user.click(resetBtn);
    expect(resetBtn).toHaveTextContent('100%');

    // Wheel up zooms in, wheel down zooms out
    const frame = img.closest('.lightbox-media-frame')!;
    fireEvent.wheel(frame, { deltaY: -120 });
    expect(resetBtn).toHaveTextContent('150%');
    fireEvent.wheel(frame, { deltaY: 120 });
    expect(resetBtn).toHaveTextContent('100%');

    // Double-click toggles between 100% and 200%
    fireEvent.doubleClick(img);
    expect(resetBtn).toHaveTextContent('200%');
    fireEvent.doubleClick(img);
    expect(resetBtn).toHaveTextContent('100%');
  });

  it('pans zoomed images via pointer drag, disables swipe while zoomed, and resets zoom & pan on slide change', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LightboxHarness media={twoImages} />
      </AppProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Open viewer' }));
    const img = screen.getByAltText('Morning light across the ridge') as HTMLImageElement;
    fireEvent.load(img);

    // Zoom to 200%
    fireEvent.doubleClick(img);
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toHaveTextContent('200%');

    // Pointer drag pan (jsdom's Event lacks clientX on pointer events, so use MouseEvent with pointerId)
    const dispatchPointer = (
      target: Element,
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      coords: { clientX: number; clientY: number },
    ) => {
      const evt = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: coords.clientX,
        clientY: coords.clientY,
      });
      Object.defineProperty(evt, 'pointerId', { value: 1 });
      fireEvent(target, evt);
    };

    dispatchPointer(img, 'pointerdown', { clientX: 100, clientY: 100 });
    dispatchPointer(img, 'pointermove', { clientX: 145, clientY: 130 });
    dispatchPointer(img, 'pointerup', { clientX: 145, clientY: 130 });
    fireEvent.click(img);
    expect(img.style.transform).toBe('translate3d(45px, 30px, 0) scale(2)');

    // Touch swipe should NOT advance slide while zoomed
    const shell = img.closest('.lightbox-shell')!;
    fireEvent.touchStart(shell, { touches: [{ clientX: 250 }] });
    fireEvent.touchEnd(shell, { changedTouches: [{ clientX: 100 }] });
    expect(screen.getByText('1 / 2')).toBeInTheDocument();

    // Navigate via Next media -> resets zoom and pan
    await user.click(screen.getByRole('button', { name: 'Next media' }));
    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toHaveTextContent('100%');
    const secondImg = screen.getByAltText('Still water and slate hills') as HTMLImageElement;
    expect(secondImg.style.transform).toBe('translate3d(0px, 0px, 0) scale(1)');

    // At 100%, touch swipe works
    fireEvent.touchStart(shell, { touches: [{ clientX: 100 }] });
    fireEvent.touchEnd(shell, { changedTouches: [{ clientX: 220 }] });
    await waitFor(() => {
      expect(screen.getByText('1 / 2')).toBeInTheDocument();
    });

    // Panning again and then clicking the dark backdrop still closes the viewer
    fireEvent.doubleClick(screen.getByAltText('Morning light across the ridge'));
    const zoomedImg = screen.getByAltText('Morning light across the ridge') as HTMLImageElement;
    dispatchPointer(zoomedImg, 'pointerdown', { clientX: 100, clientY: 100 });
    dispatchPointer(zoomedImg, 'pointermove', { clientX: 130, clientY: 120 });
    dispatchPointer(zoomedImg, 'pointerup', { clientX: 130, clientY: 120 });
    fireEvent.click(zoomedImg);

    // A delayed click without a fresh pointerdown is still suppressed (no timer expiry).
    await new Promise((resolve) => setTimeout(resolve, 10));
    const backdrop = screen.getByRole('dialog', { name: 'Media viewer' });
    fireEvent.click(backdrop);
    expect(screen.getByRole('dialog', { name: 'Media viewer' })).toBeInTheDocument();

    // A subsequent real pointerdown+click on the backdrop closes the viewer.
    await user.click(backdrop);
    expect(screen.queryByRole('dialog', { name: 'Media viewer' })).toBeNull();
  });

  it('validates Open original link with safeExternalUrl and omits unsafe schemes', async () => {
    const user = userEvent.setup();
    const media: MediaAttachment[] = [
      {
        id: 'safe-1',
        type: 'image',
        url: 'https://cdn.example.invalid/safe.jpg',
        preview_url: null,
        description: 'Safe image',
      },
      {
        id: 'unsafe-1',
        type: 'image',
        url: 'javascript:alert(1)',
        preview_url: null,
        description: 'Unsafe image',
      },
    ];

    render(
      <AppProvider>
        <LightboxHarness media={media} />
      </AppProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Open viewer' }));
    const link = screen.getByRole('link', { name: 'Open original' });
    expect(link).toHaveAttribute('href', 'https://cdn.example.invalid/safe.jpg');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');

    await user.click(screen.getByRole('button', { name: 'Next media' }));
    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeInTheDocument();
    });
    expect(screen.queryByRole('link', { name: 'Open original' })).toBeNull();
  });

  it('renders video, gifv, and audio attachments natively and hides image zoom controls', async () => {
    const user = userEvent.setup();
    const mixedMedia: MediaAttachment[] = [
      {
        id: 'vid-1',
        type: 'video',
        url: 'https://cdn.example.invalid/clip.mp4',
        preview_url: 'https://cdn.example.invalid/clip-poster.jpg',
        description: 'Ocean waves clip',
      },
      {
        id: 'gifv-1',
        type: 'gifv',
        url: 'https://cdn.example.invalid/loop.mp4',
        preview_url: 'https://cdn.example.invalid/loop-poster.jpg',
        description: 'Looping rain',
      },
      {
        id: 'aud-1',
        type: 'audio',
        url: 'https://cdn.example.invalid/field-recording.mp3',
        preview_url: null,
        description: 'Dawn chorus',
      },
    ];

    const { container } = render(
      <AppProvider>
        <LightboxHarness media={mixedMedia} />
      </AppProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Open viewer' }));

    // Video attachment
    const videoEl = container.querySelector('video.lightbox-video') as HTMLVideoElement;
    expect(videoEl).not.toBeNull();
    expect(videoEl).toHaveAttribute('src', 'https://cdn.example.invalid/clip.mp4');
    expect(videoEl).toHaveAttribute('poster', 'https://cdn.example.invalid/clip-poster.jpg');
    expect(videoEl.controls).toBe(true);
    expect(videoEl.loop).toBe(false);
    expect(videoEl.muted).toBe(false);
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zoom out' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reset zoom' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Open original' })).toHaveAttribute(
      'href',
      'https://cdn.example.invalid/clip.mp4',
    );

    // GIFV attachment
    await user.click(screen.getByRole('button', { name: 'Next media' }));
    await waitFor(() => {
      expect(screen.getByText('2 / 3')).toBeInTheDocument();
    });
    const gifvEl = container.querySelector('video.lightbox-video') as HTMLVideoElement;
    expect(gifvEl).not.toBeNull();
    expect(gifvEl).toHaveAttribute('src', 'https://cdn.example.invalid/loop.mp4');
    expect(gifvEl.controls).toBe(true);
    expect(gifvEl.loop).toBe(true);
    expect(gifvEl.muted).toBe(true);
    expect(gifvEl.autoplay).toBe(true);
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();

    // Audio attachment fallback
    await user.click(screen.getByRole('button', { name: 'Next media' }));
    await waitFor(() => {
      expect(screen.getByText('3 / 3')).toBeInTheDocument();
    });
    const audioEl = container.querySelector('audio.lightbox-audio') as HTMLAudioElement;
    expect(audioEl).not.toBeNull();
    expect(audioEl).toHaveAttribute('src', 'https://cdn.example.invalid/field-recording.mp3');
    expect(audioEl.controls).toBe(true);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
  });

  it('does not advance slides on Arrow keys targeting native video/audio controls, and shows fallback panels on playback errors', async () => {
    const user = userEvent.setup();
    const mixedMedia: MediaAttachment[] = [
      {
        id: 'vid-err-1',
        type: 'video',
        url: 'https://cdn.example.invalid/missing-clip.mp4',
        preview_url: null,
        description: 'Missing clip',
      },
      {
        id: 'aud-err-2',
        type: 'audio',
        url: 'https://cdn.example.invalid/missing-audio.mp3',
        preview_url: null,
        description: 'Missing audio',
      },
      {
        id: 'img-3',
        type: 'image',
        url: 'https://cdn.example.invalid/final.jpg',
        preview_url: null,
        description: 'Final image',
      },
    ];

    const { container } = render(
      <AppProvider>
        <LightboxHarness media={mixedMedia} />
      </AppProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Open viewer' }));
    expect(screen.getByText('1 / 3')).toBeInTheDocument();

    const videoEl = container.querySelector('video.lightbox-video') as HTMLVideoElement;
    expect(videoEl).not.toBeNull();

    // Arrow keys originating inside native media controls must not slide/navigate.
    fireEvent.keyDown(videoEl, { key: 'ArrowRight' });
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    fireEvent.keyDown(videoEl, { key: 'ArrowLeft' });
    expect(screen.getByText('1 / 3')).toBeInTheDocument();

    // Video error shows fallback with Open original and Retry.
    fireEvent.error(videoEl);
    expect(screen.getByRole('alert')).toHaveTextContent('Video unavailable');
    const videoOriginal = screen.getByRole('link', { name: /Open original/i });
    expect(videoOriginal).toHaveAttribute('href', 'https://cdn.example.invalid/missing-clip.mp4');
    expect(videoOriginal).toHaveAttribute('target', '_blank');

    // Retry restores the video element.
    await user.click(screen.getByRole('button', { name: 'Retry loading video' }));
    expect(container.querySelector('video.lightbox-video')).not.toBeNull();

    // Next -> audio; Arrow keys inside audio do not change slide.
    await user.click(screen.getByRole('button', { name: 'Next media' }));
    await waitFor(() => {
      expect(screen.getByText('2 / 3')).toBeInTheDocument();
    });
    const audioEl = container.querySelector('audio.lightbox-audio') as HTMLAudioElement;
    expect(audioEl).not.toBeNull();
    fireEvent.keyDown(audioEl, { key: 'ArrowLeft' });
    expect(screen.getByText('2 / 3')).toBeInTheDocument();

    fireEvent.error(audioEl);
    expect(screen.getByRole('alert')).toHaveTextContent('Audio unavailable');
    const audioOriginal = screen.getByRole('link', { name: /Open original/i });
    expect(audioOriginal).toHaveAttribute('href', 'https://cdn.example.invalid/missing-audio.mp3');

    // Window-level ArrowRight still advances to the next slide.
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => {
      expect(screen.getByText('3 / 3')).toBeInTheDocument();
    });
    expect(screen.getByAltText('Final image')).toBeInTheDocument();
  });

  it('adds an expand button on video and gifv tiles in MediaGrid that opens MediaLightbox without bubbling', async () => {
    const user = userEvent.setup();
    const onParentClick = vi.fn();
    const attachments: MediaAttachment[] = [
      {
        id: 'tile-vid',
        type: 'video',
        url: 'https://cdn.example.invalid/demo.mp4',
        preview_url: 'https://cdn.example.invalid/demo-poster.jpg',
        description: 'Demo mountain video',
      },
      {
        id: 'tile-gifv',
        type: 'gifv',
        url: 'https://cdn.example.invalid/demo-loop.mp4',
        preview_url: null,
        description: 'Demo rain loop',
      },
    ];

    const { container } = render(
      <AppProvider>
        <div onClick={onParentClick}>
          <MediaGrid attachments={attachments} />
        </div>
        <MediaLightbox />
      </AppProvider>,
    );

    const expandVideoBtn = screen.getByRole('button', {
      name: /Expand video 1: Demo mountain video/i,
    });
    const expandGifBtn = screen.getByRole('button', {
      name: /Expand GIF 2: Demo rain loop/i,
    });
    expect(expandVideoBtn).toBeInTheDocument();
    expect(expandGifBtn).toBeInTheDocument();

    // ALT badge remains present
    expect(
      screen.getByRole('button', { name: /ALT description for attachment 1/i }),
    ).toBeInTheDocument();

    // Clicking expand opens lightbox on item 2 and stops propagation
    await user.click(expandGifBtn);
    expect(onParentClick).not.toHaveBeenCalled();

    const dialog = screen.getByRole('dialog', { name: 'Media viewer' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    const videoInLightbox = container.querySelector('video.lightbox-video') as HTMLVideoElement;
    expect(videoInLightbox).toHaveAttribute('src', 'https://cdn.example.invalid/demo-loop.mp4');
  });

  it('suppresses visual .toast while MediaLightbox is open while keeping the sr-only live region active', async () => {
    localStorage.clear();
    sessionStorage.clear();
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));

    // Demo mode triggers a decorative visual toast and populates the single polite live region
    let initialToast: Element | null = null;
    await waitFor(() => {
      initialToast = document.querySelector('.toast');
      expect(initialToast).not.toBeNull();
    });
    expect(initialToast).toHaveAttribute('aria-hidden', 'true');
    expect(initialToast).not.toHaveAttribute('role');
    const toastText = initialToast!.textContent ?? '';
    expect(toastText).toContain('Launched interactive Mastodon 5.0 demo workspace');

    const getFeedbackLiveRegion = () =>
      Array.from(document.querySelectorAll('.sr-only[role="status"][aria-live="polite"][aria-atomic="true"]')).find(
        (el) => el.textContent === toastText,
      ) ?? null;

    await waitFor(() => {
      expect(getFeedbackLiveRegion()).not.toBeNull();
    });

    // Open a media image in the lightbox while the toast is still active
    const mediaBtns = await screen.findAllByRole('button', { name: /Open image 1:/i });
    await user.click(mediaBtns[0]);

    const lightboxDialog = await screen.findByRole('dialog', { name: 'Media viewer' });
    expect(lightboxDialog).toBeInTheDocument();
    expect(lightboxDialog.querySelector('.lightbox-alt')).not.toBeNull();

    // Visual .toast is suppressed while the lightbox is open, but sr-only live region remains intact
    expect(document.querySelector('.toast')).toBeNull();
    expect(getFeedbackLiveRegion()).not.toBeNull();

    // Closing the lightbox restores the visual toast if still active
    await user.click(screen.getByRole('button', { name: /Close media viewer/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Media viewer' })).not.toBeInTheDocument();
    });
  });

  it('layers lightbox-backdrop above .toast and below confirm-dialog-backdrop and styles .toast as a compact rounded banner', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/app.css'), 'utf8');

    const toastRule = css.match(/\/\* Toast \*\/\s*\.toast\s*\{([^}]+)\}/);
    const lightboxRule = css.match(/\.modal-backdrop\.lightbox-backdrop\s*\{([^}]+)\}/);
    const confirmRule = css.match(/\.modal-backdrop\.confirm-dialog-backdrop\s*\{([^}]+)\}/);
    const mobileBlock = css.match(/@media\s*\(max-width:\s*820px\)\s*\{[\s\S]*?\.toast\s*\{([^}]+)\}/);

    expect(toastRule).not.toBeNull();
    expect(lightboxRule).not.toBeNull();
    expect(confirmRule).not.toBeNull();
    expect(mobileBlock).not.toBeNull();

    const toastZ = Number(toastRule![1].match(/z-index:\s*(\d+)/)?.[1]);
    const lightboxZ = Number(lightboxRule![1].match(/z-index:\s*(\d+)/)?.[1]);
    const confirmZ = Number(confirmRule![1].match(/z-index:\s*(\d+)/)?.[1]);

    expect(lightboxZ).toBeGreaterThan(toastZ);
    expect(confirmZ).toBe(300);
    expect(confirmZ).toBeGreaterThan(lightboxZ);

    // Desktop toast uses compact --radius-md and explicit max-width (no pill distortion)
    expect(toastRule![1]).toContain('border-radius: var(--radius-md)');
    expect(toastRule![1]).not.toContain('--radius-pill');
    expect(toastRule![1]).toMatch(/max-width:/);

    // Mobile toast uses compact --radius-sm, explicit max-width, and safe-area-inset-bottom clearance
    expect(mobileBlock![1]).toContain('border-radius: var(--radius-sm)');
    expect(mobileBlock![1]).toMatch(/max-width:/);
    expect(mobileBlock![1]).toContain('safe-area-inset-bottom');
  });

  it('coalesces pointermove panning via requestAnimationFrame with zero per-move renders and commits pan on pointerup', async () => {
    const user = userEvent.setup();
    const onRender = vi.fn();
    let nextRafId = 1;
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      rafCallbacks.delete(id);
    });

    const dispatchPointer = (
      target: Element,
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      coords: { clientX: number; clientY: number },
    ) => {
      const evt = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: coords.clientX,
        clientY: coords.clientY,
      });
      Object.defineProperty(evt, 'pointerId', { value: 1 });
      fireEvent(target, evt);
    };

    try {
      render(
        <AppProvider>
          <React.Profiler id="media-lightbox-pan" onRender={onRender}>
            <LightboxHarness media={twoImages} />
          </React.Profiler>
        </AppProvider>,
      );

      await user.click(screen.getByRole('button', { name: 'Open viewer' }));
      const img = screen.getByAltText('Morning light across the ridge') as HTMLImageElement;
      fireEvent.load(img);
      fireEvent.doubleClick(img);
      expect(screen.getByRole('button', { name: 'Reset zoom' })).toHaveTextContent('200%');

      onRender.mockClear();

      // Start drag -> 1 render for isPanning=true
      dispatchPointer(img, 'pointerdown', { clientX: 100, clientY: 100 });
      expect(onRender).toHaveBeenCalledTimes(1);

      onRender.mockClear();
      rafSpy.mockClear();

      // 20-event pointermove burst -> 0 React renders, single coalesced rAF scheduled
      for (let i = 1; i <= 20; i++) {
        dispatchPointer(img, 'pointermove', { clientX: 100 + i * 5, clientY: 100 + i * 3 });
      }
      expect(onRender).toHaveBeenCalledTimes(0);
      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(rafCallbacks.size).toBe(1);

      // Flush the rAF -> DOM transform updates directly with 0 React renders
      const [[rafId, cb]] = Array.from(rafCallbacks.entries());
      rafCallbacks.delete(rafId);
      cb(16);
      expect(img.style.transform).toBe('translate3d(100px, 60px, 0) scale(2)');
      expect(onRender).toHaveBeenCalledTimes(0);

      // Queue another move and release before rAF fires -> cancels pending rAF, commits pan once
      dispatchPointer(img, 'pointermove', { clientX: 215, clientY: 175 });
      expect(rafCallbacks.size).toBe(1);
      const pendingId = Array.from(rafCallbacks.keys())[0];

      dispatchPointer(img, 'pointerup', { clientX: 215, clientY: 175 });
      expect(cancelRafSpy).toHaveBeenCalledWith(pendingId);
      expect(rafCallbacks.size).toBe(0);
      expect(img.style.transform).toBe('translate3d(115px, 75px, 0) scale(2)');
      expect(onRender).toHaveBeenCalledTimes(1);
    } finally {
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });

  it('accumulates small trackpad wheel deltas, keeps discrete ticks immediate, and avoids renders at MIN_ZOOM', async () => {
    const user = userEvent.setup();
    const onRender = vi.fn();

    render(
      <AppProvider>
        <React.Profiler id="media-lightbox-wheel" onRender={onRender}>
          <LightboxHarness media={twoImages} />
        </React.Profiler>
      </AppProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Open viewer' }));
    const img = screen.getByAltText('Morning light across the ridge') as HTMLImageElement;
    fireEvent.load(img);
    const frame = img.closest('.lightbox-media-frame')!;
    const resetBtn = screen.getByRole('button', { name: 'Reset zoom' });

    onRender.mockClear();

    // Wheeling down at 100% (both small burst and discrete ticks) triggers 0 extra renders
    for (let i = 0; i < 20; i++) {
      fireEvent.wheel(frame, { deltaY: 10 });
    }
    fireEvent.wheel(frame, { deltaY: 120 });
    expect(resetBtn).toHaveTextContent('100%');
    expect(onRender).toHaveBeenCalledTimes(0);

    // 7 small ticks (-70px total < 80px threshold) do not step zoom or render
    for (let i = 0; i < 7; i++) {
      fireEvent.wheel(frame, { deltaY: -10 });
    }
    expect(resetBtn).toHaveTextContent('100%');
    expect(onRender).toHaveBeenCalledTimes(0);

    // 8th small tick reaches -80px -> steps once to 150%
    fireEvent.wheel(frame, { deltaY: -10 });
    expect(resetBtn).toHaveTextContent('150%');
    expect(onRender).toHaveBeenCalledTimes(1);

    // Remaining 12 ticks of a 20-tick small-delta burst -> 1 more step to 200% (total 2 renders vs 6+ before)
    for (let i = 0; i < 12; i++) {
      fireEvent.wheel(frame, { deltaY: -10 });
    }
    expect(resetBtn).toHaveTextContent('200%');
    expect(onRender).toHaveBeenCalledTimes(2);

    // Reversing scroll direction resets accumulated negative delta (-40px) before accumulating positive delta
    for (let i = 0; i < 7; i++) {
      fireEvent.wheel(frame, { deltaY: 10 });
    }
    expect(resetBtn).toHaveTextContent('200%');
    fireEvent.wheel(frame, { deltaY: 10 });
    expect(resetBtn).toHaveTextContent('150%');

    // Discrete mouse wheel ticks (-120 / 120) still step immediately
    fireEvent.wheel(frame, { deltaY: -120 });
    expect(resetBtn).toHaveTextContent('200%');
    fireEvent.wheel(frame, { deltaY: 120 });
    expect(resetBtn).toHaveTextContent('150%');
    fireEvent.wheel(frame, { deltaY: 120 });
    expect(resetBtn).toHaveTextContent('100%');
  });

  it('cancels pending pan animation frames when switching slides or closing the lightbox mid-drag', async () => {
    const user = userEvent.setup();
    let nextRafId = 1;
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      rafCallbacks.delete(id);
    });

    const dispatchPointer = (
      target: Element,
      type: 'pointerdown' | 'pointermove',
      coords: { clientX: number; clientY: number },
    ) => {
      const evt = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: coords.clientX,
        clientY: coords.clientY,
      });
      Object.defineProperty(evt, 'pointerId', { value: 1 });
      fireEvent(target, evt);
    };

    try {
      render(
        <AppProvider>
          <LightboxHarness media={twoImages} />
        </AppProvider>,
      );

      await user.click(screen.getByRole('button', { name: 'Open viewer' }));
      const firstImg = screen.getByAltText('Morning light across the ridge') as HTMLImageElement;
      fireEvent.load(firstImg);
      fireEvent.doubleClick(firstImg);

      // Start drag and schedule pending rAF, then switch slides mid-drag
      dispatchPointer(firstImg, 'pointerdown', { clientX: 100, clientY: 100 });
      dispatchPointer(firstImg, 'pointermove', { clientX: 160, clientY: 140 });
      expect(rafCallbacks.size).toBe(1);
      const slideRafId = Array.from(rafCallbacks.keys())[0];

      await user.click(screen.getByRole('button', { name: 'Next media' }));
      await waitFor(() => {
        expect(screen.getByText('2 / 2')).toBeInTheDocument();
      });

      expect(cancelRafSpy).toHaveBeenCalledWith(slideRafId);
      expect(rafCallbacks.size).toBe(0);
      const secondImg = screen.getByAltText('Still water and slate hills') as HTMLImageElement;
      expect(secondImg.style.transform).toBe('translate3d(0px, 0px, 0) scale(1)');

      // Zoom second image, start drag with pending rAF, then close lightbox mid-drag
      fireEvent.load(secondImg);
      fireEvent.doubleClick(secondImg);
      dispatchPointer(secondImg, 'pointerdown', { clientX: 100, clientY: 100 });
      dispatchPointer(secondImg, 'pointermove', { clientX: 150, clientY: 130 });
      expect(rafCallbacks.size).toBe(1);
      const closeRafId = Array.from(rafCallbacks.keys())[0];

      await user.click(screen.getByRole('button', { name: 'Close media viewer' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Media viewer' })).toBeNull();
      });
      expect(cancelRafSpy).toHaveBeenCalledWith(closeRafId);
      expect(rafCallbacks.size).toBe(0);
    } finally {
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });

  it('renders single-pointer pan buttons only when zoomed, pans without closing backdrop, and restores focus on unzoom', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LightboxHarness media={twoImages} />
      </AppProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Open viewer' }));
    const img = screen.getByAltText('Morning light across the ridge') as HTMLImageElement;
    fireEvent.load(img);

    // Pan controls hidden at 100% zoom
    expect(screen.queryByRole('group', { name: 'Pan zoomed image' })).toBeNull();

    // Zoom to 150% -> pan controls appear
    const zoomInBtn = screen.getByRole('button', { name: 'Zoom in' });
    await user.click(zoomInBtn);
    const panGroup = screen.getByRole('group', { name: 'Pan zoomed image' });
    expect(panGroup).toBeInTheDocument();

    const panUp = screen.getByRole('button', { name: 'Pan up' });
    const panDown = screen.getByRole('button', { name: 'Pan down' });
    const panLeft = screen.getByRole('button', { name: 'Pan left' });
    const panRight = screen.getByRole('button', { name: 'Pan right' });

    // Clicking each pan button updates transform by PAN_STEP (60px) and keeps dialog open
    await user.click(panRight);
    expect(img.style.transform).toBe('translate3d(-60px, 0px, 0) scale(1.5)');
    await user.click(panDown);
    expect(img.style.transform).toBe('translate3d(-60px, -60px, 0) scale(1.5)');
    await user.click(panLeft);
    expect(img.style.transform).toBe('translate3d(0px, -60px, 0) scale(1.5)');
    await user.click(panUp);
    expect(img.style.transform).toBe('translate3d(0px, 0px, 0) scale(1.5)');
    expect(screen.getByRole('dialog', { name: 'Media viewer' })).toBeInTheDocument();

    // Clicking the group container itself also stops propagation and keeps dialog open
    await user.click(panGroup);
    expect(screen.getByRole('dialog', { name: 'Media viewer' })).toBeInTheDocument();

    // Focus on a pan button when resetting zoom to 100% moves focus to Zoom in
    panRight.focus();
    expect(document.activeElement).toBe(panRight);
    fireEvent.keyDown(window, { key: '0' });
    expect(screen.queryByRole('group', { name: 'Pan zoomed image' })).toBeNull();
    expect(document.activeElement).toBe(zoomInBtn);
  });

  it('pans zoomed images with arrow keys, keeps slide navigation at 100%, and announces zoom transitions', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LightboxHarness media={twoImages} />
      </AppProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Open viewer' }));
    const img = screen.getByAltText('Morning light across the ridge') as HTMLImageElement;
    fireEvent.load(img);

    const dialog = screen.getByRole('dialog', { name: 'Media viewer' });
    const liveRegion = dialog.querySelector('.sr-only[role="status"][aria-live="polite"][aria-atomic="true"]');
    expect(liveRegion).not.toBeNull();
    expect(liveRegion).toHaveTextContent('');

    // At 100% zoom, ArrowRight switches slides
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeInTheDocument();
    });
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    await waitFor(() => {
      expect(screen.getByText('1 / 2')).toBeInTheDocument();
    });

    const firstImg = screen.getByAltText('Morning light across the ridge') as HTMLImageElement;
    fireEvent.load(firstImg);

    // Zoom to 200% -> announces pan instructions in polite live region
    fireEvent.doubleClick(firstImg);
    expect(liveRegion!.textContent).toMatch(/Zoomed to 200%/i);
    expect(liveRegion!.textContent).toMatch(/arrow keys/i);

    // Arrow keys pan while zoomed and do NOT switch slides
    const rightEvt = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    fireEvent(window, rightEvt);
    expect(rightEvt.defaultPrevented).toBe(true);
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    expect(firstImg.style.transform).toBe('translate3d(-60px, 0px, 0) scale(2)');

    const downEvt = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    fireEvent(window, downEvt);
    expect(downEvt.defaultPrevented).toBe(true);
    expect(firstImg.style.transform).toBe('translate3d(-60px, -60px, 0) scale(2)');

    const leftEvt = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true });
    fireEvent(window, leftEvt);
    expect(leftEvt.defaultPrevented).toBe(true);
    expect(firstImg.style.transform).toBe('translate3d(0px, -60px, 0) scale(2)');

    const upEvt = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
    fireEvent(window, upEvt);
    expect(upEvt.defaultPrevented).toBe(true);
    expect(firstImg.style.transform).toBe('translate3d(0px, 0px, 0) scale(2)');

    // Resetting zoom announces 100% and restores ArrowRight slide navigation
    fireEvent.keyDown(window, { key: '0' });
    expect(liveRegion).toHaveTextContent('Zoom reset to 100%.');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeInTheDocument();
    });
  });

  it('clamps pan offsets to rendered image bounds during discrete pan, pointer drag, and zoom out', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <LightboxHarness media={twoImages} />
      </AppProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Open viewer' }));
    const img = screen.getByAltText('Morning light across the ridge') as HTMLImageElement;
    fireEvent.load(img);

    // Mock unscaled rendered dimensions (200x100)
    Object.defineProperty(img, 'offsetWidth', { configurable: true, value: 200 });
    Object.defineProperty(img, 'offsetHeight', { configurable: true, value: 100 });

    // Zoom to 200%: maxX = (200 * (2 - 1)) / 2 = 100, maxY = (100 * (2 - 1)) / 2 = 50
    fireEvent.doubleClick(img);
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toHaveTextContent('200%');

    // Pan right twice (-60, -120 -> clamped to -100)
    const panRight = screen.getByRole('button', { name: 'Pan right' });
    await user.click(panRight);
    expect(img.style.transform).toBe('translate3d(-60px, 0px, 0) scale(2)');
    await user.click(panRight);
    expect(img.style.transform).toBe('translate3d(-100px, 0px, 0) scale(2)');

    // Pan down once (-60 -> clamped to -50)
    await user.click(screen.getByRole('button', { name: 'Pan down' }));
    expect(img.style.transform).toBe('translate3d(-100px, -50px, 0) scale(2)');

    // Zoom out to 150%: maxX = (200 * 0.5) / 2 = 50, maxY = (100 * 0.5) / 2 = 25 -> re-clamped
    await user.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toHaveTextContent('150%');
    expect(img.style.transform).toBe('translate3d(-50px, -25px, 0) scale(1.5)');

    // Pointer drag beyond bounds is also clamped to [-50, 50] x [-25, 25]
    const dispatchPointer = (
      target: Element,
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      coords: { clientX: number; clientY: number },
    ) => {
      const evt = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: coords.clientX,
        clientY: coords.clientY,
      });
      Object.defineProperty(evt, 'pointerId', { value: 1 });
      fireEvent(target, evt);
    };

    dispatchPointer(img, 'pointerdown', { clientX: 0, clientY: 0 });
    dispatchPointer(img, 'pointermove', { clientX: 400, clientY: 400 });
    dispatchPointer(img, 'pointerup', { clientX: 400, clientY: 400 });
    expect(img.style.transform).toBe('translate3d(50px, 25px, 0) scale(1.5)');
  });
});
