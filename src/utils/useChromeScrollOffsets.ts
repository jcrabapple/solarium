import { useEffect, useRef } from 'react';
import type { FontScale, RouteState } from '../state/AppContext';

const MOBILE_BREAKPOINT_QUERY = '(max-width: 820px)';

export interface UseChromeScrollOffsetsOptions {
  active: boolean;
  route: RouteState;
  fontScale: FontScale;
}

interface ChromeScrollOffsetsController {
  onRouteOrFontScaleChange: () => void;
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

function getDirectViewContainers(mainTimeline: Element | null): Element[] {
  if (!mainTimeline) return [];
  const containers: Element[] = [];
  for (const child of Array.from(mainTimeline.children)) {
    if (child.classList.contains('mobile-topbar') || child.classList.contains('center-header')) {
      continue;
    }
    containers.push(child);
  }
  return containers;
}

function findCenterHeader(mainTimeline: Element | null): Element | null {
  return mainTimeline?.querySelector('.center-header') ?? null;
}

/**
 * Observes sticky/fixed shell chrome (`.mobile-topbar`, active `#main-timeline .center-header`,
 * and `.mobile-nav`) with ResizeObserver and syncs `--scroll-pad-top` / `--scroll-pad-bottom`
 * on `document.documentElement` so keyboard-focused controls stay unobscured (WCAG 2.2 SC 2.4.11 / C43).
 */
export function useChromeScrollOffsets({ active, route, fontScale }: UseChromeScrollOffsetsOptions): void {
  const controllerRef = useRef<ChromeScrollOffsetsController | null>(null);
  const latestRouteRef = useRef(route);
  const latestFontScaleRef = useRef(fontScale);
  const prevRouteRef = useRef(route);
  const prevFontScaleRef = useRef(fontScale);

  latestRouteRef.current = route;
  latestFontScaleRef.current = fontScale;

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

    prevRouteRef.current = latestRouteRef.current;
    prevFontScaleRef.current = latestFontScaleRef.current;

    let mainTimeline = document.getElementById('main-timeline');
    let observedTopbar: Element | null = null;
    let observedHeader: Element | null = null;
    let observedMobileNav: Element | null = null;
    let observedMainTimeline: Element | null = null;
    let observedHeaderParent: Element | null = null;
    const observedContainers = new Set<Element>();

    let lastScrollPadTop: string | null = root.style.getPropertyValue('--scroll-pad-top') || null;
    let lastScrollPadBottom: string | null = root.style.getPropertyValue('--scroll-pad-bottom') || null;

    let rafId: number | null = null;
    let pendingSync = false;

    const applyRootProperty = (
      prop: '--scroll-pad-top' | '--scroll-pad-bottom',
      nextValue: string | null,
      prevValue: string | null,
    ): string | null => {
      if (nextValue === prevValue) {
        return prevValue;
      }
      if (nextValue !== null) {
        root.style.setProperty(prop, nextValue);
      } else {
        root.style.removeProperty(prop);
      }
      return nextValue;
    };

    const updateOffsets = () => {
      const topbarHeight = measureVisibleHeight(observedTopbar);
      const headerHeight = measureVisibleHeight(observedHeader);
      const mobileNavHeight = measureVisibleHeight(observedMobileNav);

      const topChromeHeight = Math.ceil(topbarHeight + headerHeight);
      const bottomChromeHeight = Math.ceil(mobileNavHeight);

      const nextTop =
        topChromeHeight > 0 ? `calc(${topChromeHeight}px + var(--scroll-pad-buffer))` : null;
      const nextBottom =
        bottomChromeHeight > 0
          ? `calc(${bottomChromeHeight}px + var(--scroll-pad-buffer))`
          : topChromeHeight > 0
            ? 'var(--scroll-pad-buffer)'
            : null;

      lastScrollPadTop = applyRootProperty('--scroll-pad-top', nextTop, lastScrollPadTop);
      lastScrollPadBottom = applyRootProperty('--scroll-pad-bottom', nextBottom, lastScrollPadBottom);
    };

    const cancelScheduledUpdate = () => {
      if (rafId !== null) {
        if (typeof window.cancelAnimationFrame === 'function') {
          window.cancelAnimationFrame(rafId);
        } else {
          window.clearTimeout(rafId);
        }
        rafId = null;
      }
      pendingSync = false;
    };

    let mutationObserver: MutationObserver | null = null;

    const syncMutationTargets = (targetMainTimeline: Element | null) => {
      if (!mutationObserver) return;
      if (!targetMainTimeline) {
        if (
          observedMainTimeline !== null ||
          observedHeaderParent !== null ||
          observedContainers.size > 0
        ) {
          mutationObserver.disconnect();
          observedMainTimeline = null;
          observedHeaderParent = null;
          observedContainers.clear();
        }
        return;
      }

      const nextContainers = getDirectViewContainers(targetMainTimeline);
      const nextHeaderParent = findCenterHeader(targetMainTimeline)?.parentElement ?? null;
      const targetsChanged =
        targetMainTimeline !== observedMainTimeline ||
        nextHeaderParent !== observedHeaderParent ||
        nextContainers.length !== observedContainers.size ||
        nextContainers.some((container) => !observedContainers.has(container));

      if (!targetsChanged) return;

      mutationObserver.disconnect();
      observedContainers.clear();
      observedMainTimeline = targetMainTimeline;
      observedHeaderParent = nextHeaderParent;
      mutationObserver.observe(targetMainTimeline, { childList: true });
      for (const container of nextContainers) {
        mutationObserver.observe(container, { childList: true });
        observedContainers.add(container);
      }
      if (nextHeaderParent) {
        mutationObserver.observe(nextHeaderParent, { childList: true });
      }
    };

    const resizeObserver = new ResizeObserver(() => {
      scheduleUpdate(false);
    });

    const syncObservedElements = () => {
      const currentMainTimeline = mainTimeline?.isConnected
        ? mainTimeline
        : document.getElementById('main-timeline');
      mainTimeline = currentMainTimeline;

      syncMutationTargets(currentMainTimeline);

      const nextTopbar = document.querySelector('.mobile-topbar');
      const nextHeader = findCenterHeader(currentMainTimeline);
      const nextMobileNav = document.querySelector('.mobile-nav');

      if (nextTopbar !== observedTopbar) {
        if (observedTopbar) resizeObserver.unobserve(observedTopbar);
        if (nextTopbar) resizeObserver.observe(nextTopbar);
        observedTopbar = nextTopbar;
      }

      if (nextHeader !== observedHeader) {
        if (observedHeader) resizeObserver.unobserve(observedHeader);
        if (nextHeader) resizeObserver.observe(nextHeader);
        observedHeader = nextHeader;
      }

      if (nextMobileNav !== observedMobileNav) {
        if (observedMobileNav) resizeObserver.unobserve(observedMobileNav);
        if (nextMobileNav) resizeObserver.observe(nextMobileNav);
        observedMobileNav = nextMobileNav;
      }
    };

    const flushScheduledUpdate = () => {
      rafId = null;
      const shouldSync = pendingSync;
      pendingSync = false;
      if (shouldSync) {
        syncObservedElements();
      }
      updateOffsets();
    };

    const scheduleUpdate = (needsSync = false) => {
      if (needsSync) {
        pendingSync = true;
      }
      if (rafId !== null) return;
      if (typeof window.requestAnimationFrame === 'function') {
        rafId = window.requestAnimationFrame(flushScheduledUpdate);
      } else {
        rafId = window.setTimeout(flushScheduledUpdate, 0);
      }
    };

    if (typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver(() => {
        const currentMainTimeline = mainTimeline?.isConnected
          ? mainTimeline
          : document.getElementById('main-timeline');
        mainTimeline = currentMainTimeline;
        syncMutationTargets(currentMainTimeline);

        const currentHeader = findCenterHeader(currentMainTimeline);
        if (currentHeader !== observedHeader) {
          syncObservedElements();
          scheduleUpdate(false);
        }
      });
    }

    syncObservedElements();
    updateOffsets();

    const onViewportChange = () => {
      scheduleUpdate(true);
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

    controllerRef.current = {
      onRouteOrFontScaleChange: () => {
        syncObservedElements();
        scheduleUpdate(false);
      },
    };

    return () => {
      controllerRef.current = null;
      cancelScheduledUpdate();
      resizeObserver.disconnect();
      mutationObserver?.disconnect();
      observedMainTimeline = null;
      observedHeaderParent = null;
      observedContainers.clear();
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
  }, [active]);

  useEffect(() => {
    if (prevRouteRef.current === route && prevFontScaleRef.current === fontScale) {
      return;
    }
    prevRouteRef.current = route;
    prevFontScaleRef.current = fontScale;
    controllerRef.current?.onRouteOrFontScaleChange();
  }, [route, fontScale]);
}
