import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface TabBarItem<T extends string = string> {
  id: T;
  label: React.ReactNode;
  tabId?: string;
  panelId?: string;
}

export interface TabBarProps<T extends string = string> {
  items: ReadonlyArray<TabBarItem<T>>;
  activeId: T;
  onSelect: (id: T) => void;
  ariaLabel: string;
  idPrefix?: string;
  className?: string;
}

const EDGE_EPSILON = 2;

type PendingScrollButtonFocus = 'left' | 'right' | 'active-tab' | null;

function prefersReducedMotion(): boolean {
  if (typeof document !== 'undefined' && document.documentElement.dataset.reduceMotion === 'true') {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  return false;
}

export function TabBar<T extends string>({
  items,
  activeId,
  onSelect,
  ariaLabel,
  idPrefix,
  className,
}: TabBarProps<T>) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});
  const leftBtnRef = useRef<HTMLButtonElement | null>(null);
  const rightBtnRef = useRef<HTMLButtonElement | null>(null);
  const pendingFocusRef = useRef<PendingScrollButtonFocus>(null);
  const hasMountedRef = useRef(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateOverflow = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const nextLeft = el.scrollLeft > EDGE_EPSILON;
    const nextRight = maxScroll - el.scrollLeft > EDGE_EPSILON;

    const activeElement = typeof document !== 'undefined' ? document.activeElement : null;
    if (activeElement && activeElement === rightBtnRef.current && !nextRight) {
      pendingFocusRef.current = nextLeft ? 'left' : 'active-tab';
    } else if (activeElement && activeElement === leftBtnRef.current && !nextLeft) {
      pendingFocusRef.current = nextRight ? 'right' : 'active-tab';
    }

    setCanScrollLeft((prev) => (prev === nextLeft ? prev : nextLeft));
    setCanScrollRight((prev) => (prev === nextRight ? prev : nextRight));
  }, []);

  const scrollTabIntoView = useCallback((id: T, instant = false) => {
    const el = tabRefs.current[id];
    if (!el || typeof el.scrollIntoView !== 'function') return;
    const behavior: ScrollBehavior = instant || prefersReducedMotion() ? 'auto' : 'smooth';
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior });
  }, []);

  useLayoutEffect(() => {
    updateOverflow();
  }, [updateOverflow, items, activeId]);

  useLayoutEffect(() => {
    const pendingFocus = pendingFocusRef.current;
    if (!pendingFocus) return;

    if (pendingFocus === 'left') {
      if (!canScrollLeft) return;
      pendingFocusRef.current = null;
      if (leftBtnRef.current) {
        leftBtnRef.current.focus();
        return;
      }
    } else if (pendingFocus === 'right') {
      if (!canScrollRight) return;
      pendingFocusRef.current = null;
      if (rightBtnRef.current) {
        rightBtnRef.current.focus();
        return;
      }
    } else {
      pendingFocusRef.current = null;
    }

    const fallbackTab =
      tabRefs.current[activeId] ?? (items.length > 0 ? tabRefs.current[items[0].id] : null);
    fallbackTab?.focus();
  }, [canScrollLeft, canScrollRight, activeId, items]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    updateOverflow();

    const handleScroll = () => updateOverflow();
    el.addEventListener('scroll', handleScroll, { passive: true });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        updateOverflow();
      });
      observer.observe(el);
    }

    const handleWindowResize = () => updateOverflow();
    window.addEventListener('resize', handleWindowResize, { passive: true });

    return () => {
      el.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleWindowResize);
      observer?.disconnect();
    };
  }, [updateOverflow]);

  useEffect(() => {
    const isInitialMount = !hasMountedRef.current;
    hasMountedRef.current = true;
    scrollTabIntoView(activeId, isInitialMount);
  }, [activeId, scrollTabIntoView]);

  const scrollByStep = useCallback(
    (direction: -1 | 1) => {
      const el = scrollerRef.current;
      if (!el) return;
      const step = Math.max(120, Math.round(el.clientWidth * 0.75));
      const delta = direction * step;
      if (typeof el.scrollBy === 'function') {
        el.scrollBy({
          left: delta,
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        });
      } else {
        el.scrollLeft += delta;
        updateOverflow();
      }
    },
    [updateOverflow],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (items.length === 0) return;
    const activeIndex = items.findIndex((item) => item.id === activeId);
    const currentIndex = activeIndex === -1 ? 0 : activeIndex;
    let nextIndex: number | null = null;

    if (e.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % items.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + items.length) % items.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = items.length - 1;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      const nextId = items[nextIndex].id;
      onSelect(nextId);
      tabRefs.current[nextId]?.focus();
      scrollTabIntoView(nextId);
    }
  };

  const wrapClassName = [
    'tabs-bar-wrap',
    canScrollLeft ? 'has-overflow-left' : '',
    canScrollRight ? 'has-overflow-right' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={wrapClassName}>
      {canScrollLeft && (
        <>
          <div className="tabs-bar-fade tabs-bar-fade-left" aria-hidden="true" />
          <button
            ref={leftBtnRef}
            type="button"
            className="tabs-bar-scroll-btn tabs-bar-scroll-btn-left"
            aria-label="Scroll tabs left"
            onClick={() => scrollByStep(-1)}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
        </>
      )}

      <div
        ref={scrollerRef}
        className={className ? `tabs-bar ${className}` : 'tabs-bar'}
        role="tablist"
        aria-label={ariaLabel}
        onKeyDown={handleKeyDown}
      >
        {items.map((item) => {
          const isSelected = activeId === item.id;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[item.id] = el;
              }}
              id={item.tabId ?? (idPrefix ? `${idPrefix}-tab-${item.id}` : undefined)}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={item.panelId ?? (idPrefix ? `${idPrefix}-panel-${item.id}` : undefined)}
              tabIndex={isSelected ? 0 : -1}
              className="tab-btn"
              onClick={() => onSelect(item.id)}
              onFocus={() => scrollTabIntoView(item.id)}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {canScrollRight && (
        <>
          <div className="tabs-bar-fade tabs-bar-fade-right" aria-hidden="true" />
          <button
            ref={rightBtnRef}
            type="button"
            className="tabs-bar-scroll-btn tabs-bar-scroll-btn-right"
            aria-label="Scroll tabs right"
            onClick={() => scrollByStep(1)}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
