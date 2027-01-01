import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import '../styles/features/notifications-profile.css';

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
const DEFAULT_SCROLL_PADDING_INLINE = 44;

type PendingScrollButtonFocus = 'left' | 'right' | 'active-tab' | null;

function parseScrollPadding(value: string | undefined): number {
  if (!value) return DEFAULT_SCROLL_PADDING_INLINE;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_SCROLL_PADDING_INLINE;
}

function getInlineScrollPadding(scroller: HTMLElement): { start: number; end: number } {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return { start: DEFAULT_SCROLL_PADDING_INLINE, end: DEFAULT_SCROLL_PADDING_INLINE };
  }
  const style = window.getComputedStyle(scroller);
  const start = parseScrollPadding(style.scrollPaddingLeft || style.scrollPaddingInlineStart);
  const end = parseScrollPadding(style.scrollPaddingRight || style.scrollPaddingInlineEnd);
  return { start, end };
}

function prefersReducedMotion(): boolean {
  if (typeof document !== 'undefined' && document.documentElement.dataset.reduceMotion === 'true') {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  return false;
}

function extractLabelSignature(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') {
    return '';
  }
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'bigint') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractLabelSignature).join('\u001d');
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractLabelSignature(node.props.children);
  }
  if (typeof node === 'object' && Symbol.iterator in node) {
    return Array.from(node as Iterable<React.ReactNode>, extractLabelSignature).join('\u001d');
  }
  return '';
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
  const scrollRafRef = useRef<number | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const itemsSignature = items
    .map((item) => `${item.id}\u001f${extractLabelSignature(item.label)}`)
    .join('\u001e');

  const updateOverflow = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const scrollLeft = el.scrollLeft;
    const nextLeft = scrollLeft > EDGE_EPSILON;
    const nextRight = maxScroll - scrollLeft > EDGE_EPSILON;

    const activeElement = typeof document !== 'undefined' ? document.activeElement : null;
    if (activeElement && activeElement === rightBtnRef.current && !nextRight) {
      pendingFocusRef.current = nextLeft ? 'left' : 'active-tab';
    } else if (activeElement && activeElement === leftBtnRef.current && !nextLeft) {
      pendingFocusRef.current = nextRight ? 'right' : 'active-tab';
    }

    setCanScrollLeft((prev) => (prev === nextLeft ? prev : nextLeft));
    setCanScrollRight((prev) => (prev === nextRight ? prev : nextRight));
  }, []);

  const scrollTabIntoView = useCallback(
    (id: T, instant = false) => {
      const scroller = scrollerRef.current;
      const tab = tabRefs.current[id];
      if (!scroller || !tab) return;

      const scrollerRect = scroller.getBoundingClientRect();
      const tabRect = tab.getBoundingClientRect();
      const scrollerWidth = scrollerRect.width || scrollerRect.right - scrollerRect.left;
      const tabWidth = tabRect.width || tabRect.right - tabRect.left;
      if (scrollerWidth <= 0 || tabWidth <= 0) return;

      const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
      if (maxScroll <= 0) return;

      const currentScrollLeft = scroller.scrollLeft;
      const tabLeft = tabRect.left - scrollerRect.left + currentScrollLeft;
      const tabRight = tabRect.right - scrollerRect.left + currentScrollLeft;

      const { start: padStart, end: padEnd } = getInlineScrollPadding(scroller);
      const visibleStart = currentScrollLeft + (currentScrollLeft > EDGE_EPSILON ? padStart : 0);
      const visibleEnd =
        currentScrollLeft +
        scroller.clientWidth -
        (maxScroll - currentScrollLeft > EDGE_EPSILON ? padEnd : 0);

      if (tabLeft >= visibleStart && tabRight <= visibleEnd) {
        return;
      }

      let targetScrollLeft = currentScrollLeft;
      if (tabLeft < visibleStart) {
        targetScrollLeft = tabLeft - padStart;
      } else if (tabRight > visibleEnd) {
        targetScrollLeft = Math.min(tabRight - scroller.clientWidth + padEnd, tabLeft - padStart);
      }

      const clampedTarget = Math.max(0, Math.min(maxScroll, Math.round(targetScrollLeft)));
      if (clampedTarget === Math.round(currentScrollLeft)) {
        return;
      }

      const behavior: ScrollBehavior = instant || prefersReducedMotion() ? 'auto' : 'smooth';
      if (typeof scroller.scrollTo === 'function') {
        scroller.scrollTo({
          left: clampedTarget,
          behavior,
        });
      } else {
        scroller.scrollLeft = clampedTarget;
        updateOverflow();
      }
    },
    [updateOverflow],
  );

  useLayoutEffect(() => {
    updateOverflow();
  }, [updateOverflow, itemsSignature, activeId]);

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

    const handleScroll = () => {
      if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        updateOverflow();
        return;
      }
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        updateOverflow();
      });
    };
    el.addEventListener('scroll', handleScroll, { passive: true });

    let observer: ResizeObserver | null = null;
    let handleWindowResize: (() => void) | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        updateOverflow();
      });
      observer.observe(el);
    } else {
      handleWindowResize = () => updateOverflow();
      window.addEventListener('resize', handleWindowResize, { passive: true });
    }

    return () => {
      el.removeEventListener('scroll', handleScroll);
      if (scrollRafRef.current !== null) {
        if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
          window.cancelAnimationFrame(scrollRafRef.current);
        }
        scrollRafRef.current = null;
      }
      if (handleWindowResize) {
        window.removeEventListener('resize', handleWindowResize);
      }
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
