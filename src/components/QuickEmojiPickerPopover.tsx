import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import type { CustomEmoji } from '../api/types';
import { useAppActions, useAppCore } from '../state/AppContext';
import { STANDARD_EMOJIS, STANDARD_EMOJI_CATEGORIES, type StandardEmoji } from '../utils/standardEmojis';
import { usePopoverDialog } from '../utils/usePopoverDialog';

interface QuickEmojiPickerPopoverProps {
  wrapperRef: React.RefObject<HTMLElement | null>;
  triggerRef: React.RefObject<HTMLElement | null>;
  onSelect: (token: string, isCustom: boolean) => void;
  onClose: () => void;
}

export const QuickEmojiPickerPopover: React.FC<QuickEmojiPickerPopoverProps> = ({
  wrapperRef,
  triggerRef,
  onSelect,
  onClose,
}) => {
  const { customEmojis = [] } = useAppCore();
  const actions = useAppActions();
  const ensureCustomEmojis = actions?.ensureCustomEmojis;

  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [loadingCustom, setLoadingCustom] = useState(false);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties | undefined>(undefined);

  usePopoverDialog({
    open: true,
    onClose,
    wrapperRef,
    popoverRef,
    triggerRef,
    initialFocusRef: searchRef,
  });

  useEffect(() => {
    if (!ensureCustomEmojis) return;
    let cancelled = false;
    setLoadingCustom(true);
    void ensureCustomEmojis().finally(() => {
      if (!cancelled) setLoadingCustom(false);
    });
    return () => {
      cancelled = true;
    };
  }, [ensureCustomEmojis]);

  // Viewport-aware fixed positioning so the right rail never clips the popover
  useLayoutEffect(() => {
    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const vv = window.visualViewport;
      const vpWidth = vv ? vv.width : window.innerWidth;
      const vpHeight = vv ? vv.height : window.innerHeight;
      const vpTop = vv ? vv.offsetTop : 0;
      const width = Math.min(304, vpWidth - 16);
      const preferredLeft = Math.min(Math.max(8, rect.left), Math.max(8, vpWidth - width - 8));
      const spaceBelow = vpTop + vpHeight - rect.bottom - 10;
      const spaceAbove = rect.top - vpTop - 10;
      const openAbove = spaceBelow < 260 && spaceAbove > spaceBelow;

      setPopoverStyle({
        position: 'fixed',
        left: `${preferredLeft}px`,
        width: `${width}px`,
        ...(openAbove
          ? { bottom: `${Math.max(8, window.innerHeight - rect.top + 6)}px`, top: 'auto' }
          : { top: `${rect.bottom + 6}px`, bottom: 'auto' }),
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    window.visualViewport?.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.visualViewport?.removeEventListener('resize', updatePosition);
    };
  }, [triggerRef]);

  const normalizedQuery = query.trim().toLowerCase();

  const customGroups = useMemo(() => {
    const pickerList = customEmojis.filter((e) => e.visible_in_picker !== false);
    const filtered = normalizedQuery
      ? pickerList.filter(
          (e) =>
            e.shortcode.toLowerCase().includes(normalizedQuery) ||
            (e.category ?? '').toLowerCase().includes(normalizedQuery),
        )
      : pickerList;
    const grouped = new Map<string, CustomEmoji[]>();
    for (const em of filtered) {
      const cat = em.category?.trim() || 'Server Emojis';
      const arr = grouped.get(cat) ?? [];
      arr.push(em);
      grouped.set(cat, arr);
    }
    return Array.from(grouped.entries());
  }, [customEmojis, normalizedQuery]);

  const standardGroups = useMemo(() => {
    const filtered = normalizedQuery
      ? STANDARD_EMOJIS.filter(
          (e) =>
            e.shortcode.toLowerCase().includes(normalizedQuery) ||
            e.category.toLowerCase().includes(normalizedQuery) ||
            (e.keywords ?? []).some((kw) => kw.toLowerCase().includes(normalizedQuery)),
        )
      : STANDARD_EMOJIS;
    const grouped = new Map<string, StandardEmoji[]>();
    for (const cat of STANDARD_EMOJI_CATEGORIES) {
      grouped.set(cat, []);
    }
    for (const em of filtered) {
      const arr = grouped.get(em.category) ?? [];
      arr.push(em);
      grouped.set(em.category, arr);
    }
    return Array.from(grouped.entries()).filter(([, items]) => items.length > 0);
  }, [normalizedQuery]);

  const hasResults = customGroups.length > 0 || standardGroups.length > 0;

  return (
    <div
      ref={popoverRef}
      tabIndex={-1}
      className="emoji-picker-popover quick-emoji-popover"
      style={popoverStyle}
      role="dialog"
      aria-label="Emoji picker"
    >
      <div className="search-box" style={{ marginBottom: 8 }}>
        <Search size={13} aria-hidden="true" />
        <input
          ref={searchRef}
          type="search"
          className="input"
          style={{ padding: '5px 8px 5px 28px', fontSize: '0.82rem' }}
          placeholder="Search emojis…"
          aria-label="Search emojis"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="emoji-picker-scroll">
        {!hasResults ? (
          <div style={{ padding: 12, textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            {loadingCustom ? 'Loading emojis…' : 'No matching emojis.'}
          </div>
        ) : (
          <>
            {customGroups.map(([category, items]) => (
              <div key={`custom:${category}`} className="emoji-picker-group">
                <div className="emoji-picker-cat">{category}</div>
                <div className="emoji-picker-grid">
                  {items.map((em) => (
                    <button
                      key={`custom:${em.shortcode}`}
                      type="button"
                      className="emoji-picker-btn"
                      title={`:${em.shortcode}:`}
                      aria-label={`Insert :${em.shortcode}:`}
                      onClick={() => onSelect(`:${em.shortcode}:`, true)}
                    >
                      <img src={em.static_url || em.url} alt={`:${em.shortcode}:`} loading="lazy" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {standardGroups.map(([category, items]) => (
              <div key={`std:${category}`} className="emoji-picker-group">
                <div className="emoji-picker-cat">{category}</div>
                <div className="emoji-picker-grid">
                  {items.map((em) => (
                    <button
                      key={`std:${em.shortcode}`}
                      type="button"
                      className="emoji-picker-btn emoji-picker-glyph-btn"
                      title={`:${em.shortcode}:`}
                      aria-label={`Insert :${em.shortcode}:`}
                      onClick={() => onSelect(em.emoji, false)}
                    >
                      <span aria-hidden="true">{em.emoji}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
};
