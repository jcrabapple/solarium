import { useEffect, useRef } from 'react';

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export function isElementInert(element: HTMLElement | null): boolean {
  let node: HTMLElement | null = element;
  while (node) {
    if (Boolean((node as HTMLElement & { inert?: boolean }).inert) || node.hasAttribute('inert')) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

function isElementVisibleForFocus(el: HTMLElement, container: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || (el as HTMLButtonElement).disabled === true) {
    return false;
  }
  if (el.getAttribute('aria-hidden') === 'true') {
    return false;
  }

  const elStyle = window.getComputedStyle(el);
  if (
    elStyle.display === 'none' ||
    elStyle.visibility === 'hidden' ||
    elStyle.visibility === 'collapse'
  ) {
    return false;
  }
  const explicitlyVisible = el.style.visibility === 'visible';

  let node: HTMLElement | null = el;
  let insideContainer = true;
  while (node) {
    if (Boolean((node as HTMLElement & { inert?: boolean }).inert) || node.hasAttribute('inert')) {
      return false;
    }
    if (node.hasAttribute('hidden')) {
      return false;
    }
    if (insideContainer && node !== container && node.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    if (node !== el) {
      const style = window.getComputedStyle(node);
      if (style.display === 'none') {
        return false;
      }
      if (
        !explicitlyVisible &&
        (style.visibility === 'hidden' || style.visibility === 'collapse')
      ) {
        return false;
      }
    }
    if (node === container) {
      insideContainer = false;
    }
    node = node.parentElement;
  }

  return true;
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => isElementVisibleForFocus(el, container),
  );

  // In real browsers (and tests that mock layout boxes), filter out elements with empty client rects.
  // In non-layout test environments like jsdom, all elements return empty rects so we rely on computed styles.
  const hasLayoutMetrics =
    container.getClientRects().length > 0 ||
    candidates.some((el) => el.getClientRects().length > 0);

  if (!hasLayoutMetrics) {
    return candidates;
  }

  return candidates.filter((el) => el.getClientRects().length > 0);
}

export interface UseDialogFocusTrapOptions {
  returnFocusTo?: React.RefObject<HTMLElement | null>;
}

interface ActiveTrapEntry {
  containerRef: React.RefObject<HTMLElement | null>;
  previousFocus: HTMLElement | null;
  rootTrigger: HTMLElement | null;
}

const activeTrapStack: ActiveTrapEntry[] = [];
let pendingChainedRootTrigger: HTMLElement | null = null;

/**
 * Captures the currently focused page trigger right before a background container
 * becomes `inert` (which blurs `document.activeElement` in real browsers while a
 * `React.lazy` modal chunk is still loading).
 */
export function capturePendingDialogTrigger(el: Element | null): void {
  if (activeTrapStack.length > 0) return;
  if (el instanceof HTMLElement && isValidPageTrigger(el)) {
    pendingChainedRootTrigger = el;
  }
}

function isValidPageTrigger(el: HTMLElement | null): el is HTMLElement {
  return Boolean(
    el &&
      el.isConnected &&
      el !== document.body &&
      el !== document.documentElement &&
      !isElementInert(el),
  );
}

function resolveRestoreTarget(
  candidates: Array<HTMLElement | null | undefined>,
): HTMLElement | null {
  for (const candidate of candidates) {
    if (
      candidate &&
      candidate.isConnected &&
      candidate !== document.body &&
      candidate !== document.documentElement &&
      typeof candidate.focus === 'function'
    ) {
      return candidate;
    }
  }
  return null;
}

/**
 * Traps Tab/Shift+Tab focus inside an active modal dialog or drawer,
 * moves focus inside on open, and restores focus to the trigger element on close.
 * Supports nested/stacked dialogs and chained modal transitions by tracking
 * a shared focus-return stack and inheriting the root connected trigger.
 */
export function useDialogFocusTrap(
  active: boolean,
  containerRef: React.RefObject<HTMLElement | null>,
  initialFocusRef?: React.RefObject<HTMLElement | null>,
  options?: UseDialogFocusTrapOptions,
) {
  const returnFocusTo = options?.returnFocusTo;
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!active) return;

    const activeEl = document.activeElement as HTMLElement | null;
    const topEntry = activeTrapStack[activeTrapStack.length - 1];
    const isFromActiveTrap = Boolean(
      topEntry &&
        activeEl &&
        topEntry.containerRef.current &&
        topEntry.containerRef.current.contains(activeEl),
    );

    let previousFocus: HTMLElement | null = null;
    let rootTrigger: HTMLElement | null = null;

    if (isFromActiveTrap && topEntry) {
      // Stacked modal (e.g. ConfirmDialog over DraftsModal): return to the triggering control
      // inside the underlying modal while inheriting the chain's root page trigger.
      previousFocus = activeEl;
      rootTrigger = topEntry.rootTrigger;
    } else if (isValidPageTrigger(activeEl)) {
      previousFocus = activeEl;
      rootTrigger = activeEl;
      pendingChainedRootTrigger = null;
    } else if (pendingChainedRootTrigger) {
      // Chained modal opened while previous modal was unmounting or background stayed inert.
      previousFocus = pendingChainedRootTrigger;
      rootTrigger = pendingChainedRootTrigger;
      pendingChainedRootTrigger = null;
    } else if (topEntry) {
      previousFocus = activeEl;
      rootTrigger = topEntry.rootTrigger;
    } else {
      previousFocus = activeEl;
      rootTrigger = activeEl;
    }

    const entry: ActiveTrapEntry = {
      containerRef,
      previousFocus,
      rootTrigger,
    };

    activeTrapStack.push(entry);
    previousFocusRef.current = previousFocus;

    const focusTimer = window.setTimeout(() => {
      const container = containerRef.current;
      if (!container) return;
      const currentActive = document.activeElement;
      if (currentActive && currentActive !== container && container.contains(currentActive)) {
        return;
      }
      if (
        initialFocusRef?.current &&
        initialFocusRef.current.isConnected &&
        isElementVisibleForFocus(initialFocusRef.current, container)
      ) {
        initialFocusRef.current.focus();
        return;
      }
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    }, 20);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      if (activeTrapStack[activeTrapStack.length - 1] !== entry) return;
      const container = containerRef.current;
      if (!container) return;
      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const current = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!current || current === first || !container.contains(current)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!current || current === last || !container.contains(current)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);

    return () => {
      const idx = activeTrapStack.lastIndexOf(entry);
      const wasTopmost = idx === activeTrapStack.length - 1;
      if (idx !== -1) activeTrapStack.splice(idx, 1);
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown, true);

      // If another dialog is still stacked above this one, do not steal focus from it.
      if (!wasTopmost && activeTrapStack.length > 0) {
        return;
      }

      if (activeTrapStack.length > 0) {
        // Closing a stacked modal (e.g. ConfirmDialog) over an underlying modal:
        // restore focus to the triggering control in the underlying modal without clearing its root trigger.
        const stackedTarget = resolveRestoreTarget([
          entry.previousFocus,
          activeTrapStack[activeTrapStack.length - 1]?.containerRef.current,
        ]);
        if (stackedTarget && !isElementInert(stackedTarget)) {
          stackedTarget.focus();
        }
        return;
      }

      // Closing the last active trap (or transitioning to a chained modal).
      const mainTimeline = document.getElementById('main-timeline');
      const target = resolveRestoreTarget([
        entry.previousFocus,
        entry.rootTrigger,
        returnFocusTo?.current,
        mainTimeline,
      ]);

      const chainCandidate =
        (entry.rootTrigger && entry.rootTrigger.isConnected ? entry.rootTrigger : null) ??
        (target && target !== mainTimeline ? target : null);

      if (target && isElementInert(target)) {
        // Background is still inert because another modal/drawer is opening in this commit
        // (or suspended via React.lazy). Preserve the root trigger for the incoming trap.
        if (chainCandidate) {
          pendingChainedRootTrigger = chainCandidate;
        }
        return;
      }

      if (chainCandidate) {
        pendingChainedRootTrigger = chainCandidate;
        queueMicrotask(() => {
          if (pendingChainedRootTrigger === chainCandidate && activeTrapStack.length === 0) {
            pendingChainedRootTrigger = null;
          }
        });
      }

      if (target) {
        target.focus();
      }
    };
  }, [active, containerRef, initialFocusRef, returnFocusTo]);
}
