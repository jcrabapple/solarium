import React, { useRef } from 'react';
import { X } from 'lucide-react';
import { useAppActions, useAppCore, useAppOverlays } from '../state/AppContext';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';

const SHORTCUTS: Array<{ key: string; desc: string }> = [
  { key: 'j / k', desc: 'Move focus down / up through timeline posts' },
  { key: 'Enter / o', desc: 'Open focused post thread in the right-rail inspector' },
  { key: 'n', desc: 'Open new post composer' },
  { key: '/', desc: 'Jump to instant search in the right rail' },
  { key: 'r', desc: 'Reply to the focused post' },
  { key: 'b', desc: 'Boost / unboost the focused post' },
  { key: 'f', desc: 'Favourite / unfavourite the focused post' },
  { key: 'q', desc: 'Quote the focused post (Mastodon 4.5+/5.0)' },
  { key: 'Esc', desc: 'Close modal, lightbox, or right-rail inspector' },
  { key: '?', desc: 'Toggle this keyboard shortcuts sheet' },
];

export const ShortcutsModal: React.FC = () => {
  const { prefs } = useAppCore();
  const { setShortcutsOpen, updatePrefs } = useAppActions();
  const { shortcutsOpen } = useAppOverlays();
  const cardRef = useRef<HTMLDivElement>(null);

  useDialogFocusTrap(shortcutsOpen, cardRef);

  if (!shortcutsOpen) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-title"
      onClick={() => setShortcutsOpen(false)}
    >
      <div
        ref={cardRef}
        className="modal-card"
        style={{ maxWidth: 480 }}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <h2 id="shortcuts-title" style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.3rem' }}>
            Keyboard Shortcuts
          </h2>
          <button type="button" className="btn btn-ghost btn-icon" aria-label="Close shortcuts" onClick={() => setShortcutsOpen(false)}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div
          className="toggle-row"
          style={{
            marginBottom: 12,
            paddingBottom: 10,
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <label htmlFor="shortcuts-modal-enable">Enable single-character keyboard shortcuts</label>
          <button
            id="shortcuts-modal-enable"
            type="button"
            role="switch"
            aria-checked={prefs.enableKeyboardShortcuts}
            className="switch-btn"
            onClick={() => updatePrefs({ enableKeyboardShortcuts: !prefs.enableKeyboardShortcuts })}
          />
        </div>
        {!prefs.enableKeyboardShortcuts && (
          <div
            role="status"
            style={{
              marginBottom: 12,
              padding: '9px 12px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-surface-elevated)',
              border: '1px solid var(--border-subtle)',
              fontSize: '0.82rem',
              color: 'var(--text-secondary)',
              lineHeight: 1.45,
            }}
          >
            Single-character shortcuts are currently disabled. Escape and Enter remain active.
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {SHORTCUTS.map((s) => (
            <div key={s.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: '0.88rem' }}>
              <span style={{ color: 'var(--text-secondary)' }}>{s.desc}</span>
              <kbd className="kbd">{s.key}</kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
