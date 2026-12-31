import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getFocusableElements } from '../utils/useDialogFocusTrap';

type IntersectionCallback = (isIntersecting: boolean) => void;

interface SharedObserverEntry {
  observer: IntersectionObserver;
  callbacks: Map<Element, IntersectionCallback>;
}

const observerRegistry = new WeakMap<
  typeof IntersectionObserver,
  Map<string, SharedObserverEntry>
>();

function observeElement(
  el: Element,
  rootMargin: string,
  callback: IntersectionCallback,
): () => void {
  const IO = typeof IntersectionObserver !== 'undefined' ? IntersectionObserver : null;
  if (!IO) {
    return () => {};
  }

  let byMargin = observerRegistry.get(IO);
  if (!byMargin) {
    byMargin = new Map<string, SharedObserverEntry>();
    observerRegistry.set(IO, byMargin);
  }

  let shared = byMargin.get(rootMargin);
  if (!shared) {
    const callbacks = new Map<Element, IntersectionCallback>();
    const observer = new IO(
      (entries) => {
        for (const entry of entries) {
          const cb = callbacks.get(entry.target);
          if (cb) {
            cb(entry.isIntersecting);
          }
        }
      },
      { rootMargin },
    );
    shared = { observer, callbacks };
    byMargin.set(rootMargin, shared);
  }

  shared.callbacks.set(el, callback);
  shared.observer.observe(el);

  return () => {
    shared!.callbacks.delete(el);
    shared!.observer.unobserve(el);
    if (shared!.callbacks.size === 0) {
      shared!.observer.disconnect();
      byMargin!.delete(rootMargin);
    }
  };
}

export interface WindowedChunkProps {
  /** Number of logical items in this chunk, used to estimate placeholder height before measurement. */
  itemCount: number;
  /** Estimated height per item in pixels when collapsing before layout measurement. */
  estimatedItemHeight?: number;
  /** Keep this chunk mounted even while off-screen (e.g. active keyboard selection or inspected post). */
  forceMounted?: boolean;
  /** Generous viewport margin for IntersectionObserver pre-mounting. */
  rootMargin?: string;
  /** Optional accessible/debug identifier for the chunk. */
  chunkId?: string;
  children: React.ReactNode;
}

/**
 * Renders a page-sized chunk of feed items while within a generous viewport margin,
 * and replaces far off-screen chunks with a height-matched placeholder element so
 * live DOM size stays bounded during long scrolling sessions.
 */
export const WindowedChunk: React.FC<WindowedChunkProps> = React.memo(
  ({
    itemCount,
    estimatedItemHeight = 200,
    forceMounted = false,
    rootMargin = '1200px 0px',
    chunkId,
    children,
  }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const measuredHeightRef = useRef<number | null>(null);
    const pendingFocusTransferRef = useRef(false);
    const [isInWindow, setIsInWindow] = useState(true);
    const [isManuallyExpanded, setIsManuallyExpanded] = useState(false);
    const [hasFocusWithin, setHasFocusWithin] = useState(false);
    const [placeholderHeight, setPlaceholderHeight] = useState<number>(
      () => Math.max(1, itemCount) * estimatedItemHeight,
    );

    const isMounted = isInWindow || forceMounted || isManuallyExpanded || hasFocusWithin;
    const isMountedRef = useRef(isMounted);
    isMountedRef.current = isMounted;

    const measurePlaceholderHeight = useCallback(
      (el: HTMLDivElement) => {
        const rectHeight = el.getBoundingClientRect?.().height ?? 0;
        const height = rectHeight > 0 ? Math.round(rectHeight) : el.offsetHeight;
        if (height > 0) {
          measuredHeightRef.current = height;
          setPlaceholderHeight(height);
        } else if (measuredHeightRef.current !== null) {
          setPlaceholderHeight(measuredHeightRef.current);
        } else {
          setPlaceholderHeight(Math.max(1, itemCount) * estimatedItemHeight);
        }
      },
      [itemCount, estimatedItemHeight],
    );

    useEffect(() => {
      const el = containerRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') {
        return;
      }

      return observeElement(el, rootMargin, (intersecting) => {
        if (!intersecting) {
          measurePlaceholderHeight(el);
          if (
            isMountedRef.current &&
            document.activeElement &&
            el.contains(document.activeElement)
          ) {
            setHasFocusWithin(true);
          }
        }
        setIsInWindow(intersecting);
      });
    }, [rootMargin, measurePlaceholderHeight]);

    useLayoutEffect(() => {
      if (!isMounted || !pendingFocusTransferRef.current) {
        return;
      }
      pendingFocusTransferRef.current = false;
      const container = containerRef.current;
      if (!container) {
        return;
      }
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    }, [isMounted]);

    const handleFocusCapture = () => {
      if (isMounted) {
        setHasFocusWithin(true);
      }
    };

    const handleBlurCapture = (event: React.FocusEvent<HTMLDivElement>) => {
      const container = containerRef.current;
      const nextFocused = event.relatedTarget as Node | null;
      if (nextFocused && container?.contains(nextFocused)) {
        return;
      }
      if (
        !nextFocused &&
        document.activeElement &&
        document.activeElement !== event.target &&
        container?.contains(document.activeElement)
      ) {
        return;
      }
      if (hasFocusWithin) {
        if (!isInWindow && container) {
          measurePlaceholderHeight(container);
        }
        setHasFocusWithin(false);
      }
    };

    return (
      <div
        ref={containerRef}
        tabIndex={-1}
        data-windowed-chunk={isMounted ? 'mounted' : 'collapsed'}
        data-chunk-id={chunkId}
        style={isMounted ? undefined : { height: placeholderHeight }}
        onFocusCapture={handleFocusCapture}
        onBlurCapture={handleBlurCapture}
      >
        {isMounted ? (
          children
        ) : (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              padding: 12,
            }}
          >
            <button
              type="button"
              className="btn btn-sm"
              aria-label={`Show ${Math.max(1, itemCount)} collapsed ${
                itemCount === 1 ? 'post' : 'posts'
              } in this section`}
              onClick={() => {
                pendingFocusTransferRef.current = true;
                setIsManuallyExpanded(true);
              }}
            >
              Show {Math.max(1, itemCount)} collapsed {itemCount === 1 ? 'post' : 'posts'}
            </button>
          </div>
        )}
      </div>
    );
  },
);
WindowedChunk.displayName = 'WindowedChunk';
