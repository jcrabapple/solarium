import React from 'react';
import { useAppActions, useAppModals, useAppPrefs } from '../state/AppContext';
import { ModalShell } from './ModalShell';
import '../styles/features/modals.css';

const SHORTCUTS: Array<{ key: string; desc: string }> = [
  { key: 'j / k', desc: 'Move focus down / up through timeline posts' },
  { key: 'Enter / o', desc: 'Open focused post thread in the right-rail inspector' },
  { key: 'n', desc: 'Open new post composer' },
  { key: '/', desc: 'Jump to instant search in the right rail' },
  { key: 'r', desc: 'Reply to the focused post' },
  { key: 'b', desc: 'Boost / unboost the focused post' },
  { key: 'f', desc: 'Favorite / unfavorite the focused post' },
  { key: 'q', desc: 'Quote the focused post' },
  { key: 'Esc', desc: 'Close modal, lightbox, or right-rail inspector' },
  { key: '?', desc: 'Toggle this keyboard shortcuts sheet' },
];

export const ShortcutsModal: React.FC = () => {
  const { prefs } = useAppPrefs();
  const { setShortcutsOpen, updatePrefs } = useAppActions();
  const { shortcutsOpen } = useAppModals();

  if (!shortcutsOpen) return null;

  return (
    <ModalShell
      onClose={() => setShortcutsOpen(false)}
      titleId="shortcuts-title"
      title="Keyboard Shortcuts"
      closeLabel="Close shortcuts"
      cardStyle={{ maxWidth: 480 }}
    >
      <div
        className="toggle-row"
        style={{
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
    </ModalShell>
  );
};
