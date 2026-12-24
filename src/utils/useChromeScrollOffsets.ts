import { useEffect } from 'react';
import type { FontScale, RouteState } from '../state/AppContext';

const MOBILE_BREAKPOINT_QUERY = '(max-width: 820px)';

export interface UseChromeScrollOffsetsOptions {
  active: boolean;
  route: RouteState;
  fontScale: FontScale;
}

function measureVisibleHeight(el: Element | null): number {
  if (!el || typeof window === 'undefined') return 0;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return 0;
  const rect = el.getBoundingClientRect();
  return Number.isFinite(rect.height) && rect.height > 0 ? rect.height : 0;
}

function clearScrollPaddingOverrides(root: HTMLElement): void {
  root.style.removeProperty('--scroll-pad-top');
  root.style.removeProperty('--scroll-pad-bottom');
}

/**
 * Observes sticky/fixed shell chrome (`.mobile-topbar`, active `#main-timeline .center-header`,
 * and `.mobile-nav`) with ResizeObserver and syncs `--scroll-pad-top` / `--scroll-pad-bottom`
 * on `document.documentElement` so keyboard-focused controls stay unobscured (WCAG 2.2 SC 2.4.11 / C43).
 */
export function useChromeScrollOffsets({ active, route, fontScale }: UseChromeScrollOffsetsOptions): void {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const root = document.documentElement;

    if (!active) {
      clearScrollPaddingOverrides(root);
      return;
    }

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const mainTimeline = document.getElementById('main-timeline');
    let observedTopbar: Element | null = null;
    let observedHeader: Element | null = null;
    let observedMobileNav: Element | null = null;

    const updateOffsets = () => {
      const topbarHeight = measureVisibleHeight(observedTopbar);
      const headerHeight = measureVisibleHeight(observedHeader);
      const mobileNavHeight = measureVisibleHeight(observedMobileNav);

      const topChromeHeight = Math.ceil(topbarHeight + headerHeight);
      const bottomChromeHeight = Math.ceil(mobileNavHeight);

      if (topChromeHeight > 0) {
        root.style.setProperty('--scroll-pad-top', `calc(${topChromeHeight}px + var(--scroll-pad-buffer))`);
      } else {
        root.style.removeProperty('--scroll-pad-top');
      }

      if (bottomChromeHeight > 0) {
        root.style.setProperty('--scroll-pad-bottom', `calc(${bottomChromeHeight}px + var(--scroll-pad-buffer))`);
      } else if (topChromeHeight > 0) {
        root.style.setProperty('--scroll-pad-bottom', 'var(--scroll-pad-buffer)');
      } else {
        root.style.removeProperty('--scroll-pad-bottom');
      }
    };

    const resizeObserver = new ResizeObserver(() => {
      updateOffsets();
    });

    const syncObservedElements = () => {
      const nextTopbar = document.querySelector('.mobile-topbar');
      const nextHeader = mainTimeline
        ? mainTimeline.querySelector('.center-header')
        : document.querySelector('#main-timeline .center-header');
      const nextMobileNav = document.querySelector('.mobile-nav');

      let changed = false;

      if (nextTopbar !== observedTopbar) {
        if (observedTopbar) resizeObserver.unobserve(observedTopbar);
        if (nextTopbar) resizeObserver.observe(nextTopbar);
        observedTopbar = nextTopbar;
        changed = true;
      }

      if (nextHeader !== observedHeader) {
        if (observedHeader) resizeObserver.unobserve(observedHeader);
        if (nextHeader) resizeObserver.observe(nextHeader);
        observedHeader = nextHeader;
        changed = true;
      }

      if (nextMobileNav !== observedMobileNav) {
        if (observedMobileNav) resizeObserver.unobserve(observedMobileNav);
        if (nextMobileNav) resizeObserver.observe(nextMobileNav);
        observedMobileNav = nextMobileNav;
        changed = true;
      }

      if (changed) {
        updateOffsets();
      }
    };

    syncObservedElements();
    updateOffsets();

    let mutationObserver: MutationObserver | null = null;
    if (mainTimeline && typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver(() => {
        const currentHeader = mainTimeline.querySelector('.center-header');
        if (currentHeader !== observedHeader) {
          syncObservedElements();
        }
      });
      mutationObserver.observe(mainTimeline, { childList: true, subtree: true });
    }

    const onViewportChange = () => {
      syncObservedElements();
      updateOffsets();
    };

    window.addEventListener('resize', onViewportChange);

    const mediaQuery =
      typeof window.matchMedia === 'function' ? window.matchMedia(MOBILE_BREAKPOINT_QUERY) : null;
    if (mediaQuery) {
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', onViewportChange);
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(onViewportChange);
      }
    }

    return () => {
      resizeObserver.disconnect();
      mutationObserver?.disconnect();
      window.removeEventListener('resize', onViewportChange);
      if (mediaQuery) {
        if (typeof mediaQuery.removeEventListener === 'function') {
          mediaQuery.removeEventListener('change', onViewportChange);
        } else if (typeof mediaQuery.removeListener === 'function') {
          mediaQuery.removeListener(onViewportChange);
        }
      }
      clearScrollPaddingOverrides(root);
    };
  }, [active, route, fontScale]);
}
