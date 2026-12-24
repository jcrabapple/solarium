import { useCallback, useEffect, useRef } from 'react';
import { getFocusableElements } from './useDialogFocusTrap';

export interface UsePopoverDialogOptions {
  open: boolean;
  onClose: () => void;
  wrapperRef: React.RefObject<HTMLElement | null>;
  popoverRef: React.RefObject<HTMLElement | null>;
  triggerRef: React.RefObject<HTMLElement | null>;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
}

export interface UsePopoverDialogResult {
  /**
   * Close the popover and restore focus to the trigger element if it is still connected.
   * Use for explicit close buttons or Escape-equivalent dismissal actions.
   */
  closeAndRestoreFocus: () => void;
}

/**
 * Manages focus entry, Escape dismissal, outside-pointer/focusout dismissal,
 * and intent-aware trigger focus restoration for non-modal popover dialogs (`role="dialog"`).
 *
 * Unlike `useDialogFocusTrap`, this hook intentionally does not trap `Tab` or `Shift+Tab`,
 * allowing sequential keyboard navigation to flow naturally through the popover and beyond.
 */
export function usePopoverDialog({
  open,
  onClose,
  wrapperRef,
  popoverRef,
  triggerRef,
  initialFocusRef,
}: UsePopoverDialogOptions): UsePopoverDialogResult {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const closeAndRestoreFocus = useCallback(() => {
    onCloseRef.current();
    const trigger = triggerRef.current;
    if (trigger && trigger.isConnected && typeof trigger.focus === 'function') {
      trigger.focus();
    }
  }, [triggerRef]);

  useEffect(() => {
    if (!open) return;

    const focusTimer = window.setTimeout(() => {
      const popover = popoverRef.current;
      if (!popover) return;
      if (initialFocusRef?.current && initialFocusRef.current.isConnected) {
        initialFocusRef.current.focus();
        return;
      }
      if (popover.contains(document.activeElement)) return;
      const focusables = getFocusableElements(popover);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        if (!popover.hasAttribute('tabindex')) {
          popover.tabIndex = -1;
        }
        popover.focus();
      }
    }, 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      closeAndRestoreFocus();
    };

    const onPointerDown = (e: MouseEvent) => {
      const wrapper = wrapperRef.current;
      if (!wrapper || !wrapper.contains(e.target as Node)) {
        onCloseRef.current();
      }
    };

    const wrapper = wrapperRef.current;
    const onFocusOut = (e: FocusEvent) => {
      const nextTarget = e.relatedTarget;
      if (nextTarget instanceof Node && wrapper && !wrapper.contains(nextTarget)) {
        onCloseRef.current();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mousedown', onPointerDown);
    wrapper?.addEventListener('focusout', onFocusOut);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('mousedown', onPointerDown);
      wrapper?.removeEventListener('focusout', onFocusOut);
    };
  }, [open, wrapperRef, popoverRef, triggerRef, initialFocusRef, closeAndRestoreFocus]);

  return { closeAndRestoreFocus };
}
