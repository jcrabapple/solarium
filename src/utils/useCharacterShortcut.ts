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

/**
 * Registers a global `window` keydown listener for single-character shortcuts.
 * Automatically respects the user's `enableKeyboardShortcuts` preference and
 * ignores events originating from editable controls, `<select>` elements,
 * IME composition, or key chords with Ctrl/Meta/Alt modifiers.
 */
export function useCharacterShortcut(
  handler: (event: KeyboardEvent) => void,
  enabled = true,
): void {
  const { prefs } = useAppPrefs();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  const active = prefs.enableKeyboardShortcuts && enabled;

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

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active]);
}
