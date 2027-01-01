import React from 'react';
import { useAppActions, useAppModals, useAppPrefs } from '../state/AppContext';
import { ModalShell } from './ModalShell';
import '../styles/features/modals.css';

interface ShortcutItem {
  keys: string[];
  desc: string;
}

const NAVIGATION_CHORD_SHORTCUTS: ShortcutItem[] = [
  { keys: ['g', 'h'], desc: 'Go to Home' },
  { keys: ['g', 'n'], desc: 'Go to Notifications' },
  { keys: ['g', 'e'], desc: 'Go to Explore' },
  { keys: ['g', 'p'], desc: 'Go to Profile' },
  { keys: ['g', 'b'], desc: 'Go to Bookmarks' },
  { keys: ['g', 'f'], desc: 'Go to Favorites' },
  { keys: ['g', 'l'], desc: 'Go to Local Timeline' },
];

const GLOBAL_SHORTCUTS: ShortcutItem[] = [
  { keys: ['n'], desc: 'Open new post composer' },
  { keys: ['/'], desc: 'Jump to instant search' },
  { keys: ['Esc'], desc: 'Close modal or inspector' },
  { keys: ['?'], desc: 'Toggle shortcuts sheet' },
];

const POST_ACTION_SHORTCUTS: ShortcutItem[] = [
  { keys: ['j / k'], desc: 'Move focus down / up' },
  { keys: ['Enter / o'], desc: 'Open focused post thread' },
  { keys: ['r'], desc: 'Reply to focused post' },
  { keys: ['b'], desc: 'Boost / unboost post' },
  { keys: ['f'], desc: 'Favorite / unfavorite post' },
  { keys: ['d / l'], desc: 'Bookmark / unbookmark post' },
  { keys: ['x'], desc: 'Toggle content warning or media' },
  { keys: ['q'], desc: 'Quote the focused post' },
];

const ShortcutSection: React.FC<{
  id: string;
  title: string;
  items: ShortcutItem[];
}> = ({ id, title, items }) => (
  <section className="shortcuts-section" aria-labelledby={id}>
    <h3 id={id} className="shortcuts-section-heading">
      {title}
    </h3>
    <ul className="shortcuts-list">
      {items.map((item) => (
        <li key={item.keys.join(' ')} className="shortcuts-row">
          <span className="shortcuts-row-desc">{item.desc}</span>
          <span className="shortcuts-chord">
            {item.keys.map((keyLabel, idx) => (
              <kbd key={`${item.keys.join('-')}-${idx}`} className="kbd">
                {keyLabel}
              </kbd>
            ))}
          </span>
        </li>
      ))}
    </ul>
  </section>
);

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
      cardStyle={{ maxWidth: 740 }}
    >
      <div
        className="toggle-row"
        style={{
          paddingBottom: 14,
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
      <div className="shortcuts-columns">
        <div className="shortcuts-column">
          <ShortcutSection
            id="shortcuts-heading-navigation"
            title="Navigation Chords"
            items={NAVIGATION_CHORD_SHORTCUTS}
          />
          <ShortcutSection
            id="shortcuts-heading-global"
            title="Global"
            items={GLOBAL_SHORTCUTS}
          />
        </div>
        <div className="shortcuts-column">
          <ShortcutSection
            id="shortcuts-heading-post-actions"
            title="Post Actions"
            items={POST_ACTION_SHORTCUTS}
          />
        </div>
      </div>
    </ModalShell>
  );
};
