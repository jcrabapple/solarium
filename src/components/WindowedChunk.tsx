import React, { useEffect, useRef, useState } from 'react';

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
    const [isInWindow, setIsInWindow] = useState(true);
    const [isManuallyExpanded, setIsManuallyExpanded] = useState(false);
    const [placeholderHeight, setPlaceholderHeight] = useState<number>(
      () => Math.max(1, itemCount) * estimatedItemHeight,
    );

    const isMounted = isInWindow || forceMounted || isManuallyExpanded;

    useEffect(() => {
      const el = containerRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') {
        return;
      }

      return observeElement(el, rootMargin, (intersecting) => {
        if (!intersecting) {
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
        }
        setIsInWindow(intersecting);
      });
    }, [rootMargin, itemCount, estimatedItemHeight]);

    return (
      <div
        ref={containerRef}
        data-windowed-chunk={isMounted ? 'mounted' : 'collapsed'}
        data-chunk-id={chunkId}
        style={isMounted ? undefined : { height: placeholderHeight }}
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
              onClick={() => setIsManuallyExpanded(true)}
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
