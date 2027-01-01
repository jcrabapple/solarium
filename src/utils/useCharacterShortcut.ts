import { useEffect, useRef } from 'react';
import { useAppPrefs } from '../state/AppContext';

export function isEditableShortcutTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    Boolean(el.isContentEditable) ||
    el.getAttribute?.('contenteditable') === 'true'
  );
}

let navigationChordPending = false;
let overlayModalOpen = false;

export function isNavigationChordPending(): boolean {
  return navigationChordPending;
}

export function setNavigationChordPending(pending: boolean): void {
  navigationChordPending = pending;
}

export function setOverlayModalOpen(open: boolean): void {
  overlayModalOpen = open;
}

export function isOverlayModalOpen(): boolean {
  if (overlayModalOpen) return true;
  if (typeof document === 'undefined') return false;
  return Boolean(
    document.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]'),
  );
}

export interface UseCharacterShortcutOptions {
  capture?: boolean;
}

/**
 * Registers a global `window` keydown listener for single-character shortcuts.
 * Automatically respects the user's `enableKeyboardShortcuts` preference and
 * ignores events originating from editable controls, `<select>` elements,
 * IME composition, or key chords with Ctrl/Meta/Alt modifiers.
 */
export function useCharacterShortcut(
  handler: (event: KeyboardEvent) => void,
  enabled = true,
  options?: UseCharacterShortcutOptions,
): void {
  const { prefs } = useAppPrefs();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  const active = prefs.enableKeyboardShortcuts && enabled;
  const capture = Boolean(options?.capture);

  useEffect(() => {
    if (!active) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) {
        return;
      }
      if (isEditableShortcutTarget(event.target)) {
        return;
      }
      handlerRef.current(event);
    };

    window.addEventListener('keydown', onKeyDown, capture);
    return () => window.removeEventListener('keydown', onKeyDown, capture);
  }, [active, capture]);
}
