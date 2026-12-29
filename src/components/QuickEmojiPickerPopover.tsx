import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import type { CustomEmoji } from '../api/types';
import { useAppActions, useAppCore } from '../state/AppContext';
import { STANDARD_EMOJIS, STANDARD_EMOJI_CATEGORIES, type StandardEmoji } from '../utils/standardEmojis';
import { usePopoverDialog } from '../utils/usePopoverDialog';

const DEFAULT_GRID_COLUMNS = 7;

function getGridColumnCount(grid: Element): number {
  const style = window.getComputedStyle(grid);
  const tracks = style.gridTemplateColumns?.trim();
  if (tracks && tracks !== 'none') {
    const parts = tracks.split(/\s+/).filter(Boolean);
    if (parts.length > 0 && parts.every((p) => /^\d+(\.\d+)?px$/.test(p))) {
      return parts.length;
    }
  }
  return DEFAULT_GRID_COLUMNS;
}

function getVisualRows(popover: HTMLElement): HTMLButtonElement[][] {
  const grids = popover.querySelectorAll('.emoji-picker-grid');
  const rows: HTMLButtonElement[][] = [];
  for (const grid of grids) {
    const buttons = Array.from(grid.querySelectorAll<HTMLButtonElement>('.emoji-picker-btn'));
    if (buttons.length === 0) continue;

    const firstTop = buttons[0].offsetTop;
    const hasRealRows = buttons.some((b) => Math.abs(b.offsetTop - firstTop) > 2);

    if (hasRealRows) {
      let currentRow: HTMLButtonElement[] = [buttons[0]];
      let currentTop = firstTop;
      for (let i = 1; i < buttons.length; i++) {
        if (Math.abs(buttons[i].offsetTop - currentTop) > 2) {
          rows.push(currentRow);
          currentRow = [buttons[i]];
          currentTop = buttons[i].offsetTop;
        } else {
          currentRow.push(buttons[i]);
        }
      }
      rows.push(currentRow);
    } else {
      const cols = getGridColumnCount(grid);
      for (let i = 0; i < buttons.length; i += cols) {
        rows.push(buttons.slice(i, i + cols));
      }
    }
  }
  return rows;
}

interface QuickEmojiPickerPopoverProps {
  id?: string;
  wrapperRef: React.RefObject<HTMLElement | null>;
  triggerRef: React.RefObject<HTMLElement | null>;
  onSelect: (token: string, isCustom: boolean) => void;
  onClose: () => void;
  align?: 'start' | 'end';
  dialogLabel?: string;
  searchLabel?: string;
  searchPlaceholder?: string;
}

export const QuickEmojiPickerPopover: React.FC<QuickEmojiPickerPopoverProps> = ({
  id,
  wrapperRef,
  triggerRef,
  onSelect,
  onClose,
  align = 'start',
  dialogLabel = 'Emoji picker',
  searchLabel = 'Search emojis',
  searchPlaceholder = 'Search emojis…',
}) => {
  const { customEmojis = [] } = useAppCore();
  const actions = useAppActions();
  const ensureCustomEmojis = actions?.ensureCustomEmojis;

  const idPrefix = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const prevQueryRef = useRef('');
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [loadingCustom, setLoadingCustom] = useState(false);
  const [liveStatus, setLiveStatus] = useState('');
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

  // Viewport-aware fixed positioning so modal cards and rails never clip the popover
  useLayoutEffect(() => {
    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const vv = window.visualViewport;
      const vpWidth = vv ? vv.width : window.innerWidth;
      const vpHeight = vv ? vv.height : window.innerHeight;
      const vpTop = vv ? vv.offsetTop : 0;
      const width = Math.min(328, vpWidth - 16);
      const rawLeft = align === 'end' ? rect.right - width : rect.left;
      const preferredLeft = Math.min(Math.max(8, rawLeft), Math.max(8, vpWidth - width - 8));
      const spaceBelow = vpTop + vpHeight - rect.bottom - 12;
      const spaceAbove = rect.top - vpTop - 12;
      const openAbove = spaceBelow < 260 && spaceAbove > spaceBelow;
      const availableHeight = Math.max(180, Math.min(320, openAbove ? spaceAbove : spaceBelow));

      setPopoverStyle({
        position: 'fixed',
        left: `${preferredLeft}px`,
        width: `${width}px`,
        maxHeight: `${availableHeight}px`,
        ...(openAbove
          ? { bottom: `${Math.max(8, window.innerHeight - rect.top + 8)}px`, top: 'auto' }
          : { top: `${Math.max(8, rect.bottom + 8)}px`, bottom: 'auto' }),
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
  }, [triggerRef, align]);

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

  const { indexedCustomGroups, indexedStandardGroups, totalCount } = useMemo(() => {
    let offset = 0;
    const custom = customGroups.map(([category, items], groupIndex) => {
      const startIndex = offset;
      offset += items.length;
      return {
        category,
        items,
        startIndex,
        headingId: `${idPrefix}-custom-${groupIndex}`,
      };
    });
    const standard = standardGroups.map(([category, items], groupIndex) => {
      const startIndex = offset;
      offset += items.length;
      return {
        category,
        items,
        startIndex,
        headingId: `${idPrefix}-std-${groupIndex}`,
      };
    });
    return { indexedCustomGroups: custom, indexedStandardGroups: standard, totalCount: offset };
  }, [customGroups, standardGroups, idPrefix]);

  const hasResults = totalCount > 0;
  const effectiveActiveIndex = totalCount === 0 ? 0 : Math.min(activeIndex, totalCount - 1);

  // Trim stale button refs when list shrinks
  buttonRefs.current.length = totalCount;

  // Reset activeIndex on query change; otherwise keep activeIndex aligned with focused button or clamped
  useEffect(() => {
    if (prevQueryRef.current !== normalizedQuery) {
      prevQueryRef.current = normalizedQuery;
      setActiveIndex(0);
      return;
    }

    const popover = popoverRef.current;
    const activeEl = document.activeElement;
    if (popover && activeEl instanceof HTMLButtonElement && popover.contains(activeEl)) {
      const focusedIndex = buttonRefs.current.indexOf(activeEl);
      if (focusedIndex !== -1) {
        setActiveIndex(focusedIndex);
        return;
      }
    }

    setActiveIndex((prev) => (totalCount === 0 ? 0 : Math.min(prev, totalCount - 1)));
  }, [normalizedQuery, totalCount, customGroups]);

  // Live status announcements for loading, empty, and debounced search result counts
  useEffect(() => {
    if (!hasResults) {
      setLiveStatus(loadingCustom ? 'Loading emojis…' : 'No matching emojis.');
      return;
    }

    if (!normalizedQuery) {
      setLiveStatus('');
      return;
    }

    const timer = window.setTimeout(() => {
      setLiveStatus(totalCount === 1 ? '1 matching emoji.' : `${totalCount} matching emojis.`);
    }, 250);

    return () => {
      window.clearTimeout(timer);
    };
  }, [hasResults, loadingCustom, normalizedQuery, totalCount]);

  const focusEmojiAt = useCallback((index: number) => {
    const btn = buttonRefs.current[index];
    if (!btn) return;
    setActiveIndex(index);
    btn.focus();
    btn.scrollIntoView?.({ block: 'nearest' });
  }, []);

  const handleSearchKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'ArrowDown' && totalCount > 0) {
        e.preventDefault();
        focusEmojiAt(effectiveActiveIndex);
      }
    },
    [totalCount, effectiveActiveIndex, focusEmojiAt],
  );

  const handleEmojiKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      if (totalCount === 0) return;

      switch (e.key) {
        case 'ArrowRight': {
          e.preventDefault();
          focusEmojiAt(Math.min(index + 1, totalCount - 1));
          return;
        }
        case 'ArrowLeft': {
          e.preventDefault();
          focusEmojiAt(Math.max(index - 1, 0));
          return;
        }
        case 'Home': {
          e.preventDefault();
          focusEmojiAt(0);
          return;
        }
        case 'End': {
          e.preventDefault();
          focusEmojiAt(totalCount - 1);
          return;
        }
        case 'ArrowDown':
        case 'ArrowUp': {
          e.preventDefault();
          const popover = popoverRef.current;
          if (!popover) return;
          const rows = getVisualRows(popover);
          const currentBtn = buttonRefs.current[index];
          if (!currentBtn || rows.length === 0) return;

          let rowIdx = -1;
          let colIdx = -1;
          for (let r = 0; r < rows.length; r++) {
            const c = rows[r].indexOf(currentBtn);
            if (c !== -1) {
              rowIdx = r;
              colIdx = c;
              break;
            }
          }
          if (rowIdx === -1) return;

          const targetRowIdx = e.key === 'ArrowDown' ? rowIdx + 1 : rowIdx - 1;
          if (targetRowIdx < 0 || targetRowIdx >= rows.length) return;

          const targetRow = rows[targetRowIdx];
          const targetBtn = targetRow[Math.min(colIdx, targetRow.length - 1)];
          const targetIndex = buttonRefs.current.indexOf(targetBtn);
          if (targetIndex !== -1) {
            focusEmojiAt(targetIndex);
          }
          return;
        }
        default:
          return;
      }
    },
    [totalCount, focusEmojiAt],
  );

  return (
    <div
      id={id}
      ref={popoverRef}
      tabIndex={-1}
      className="emoji-picker-popover quick-emoji-popover"
      style={popoverStyle}
      role="dialog"
      aria-label={dialogLabel}
    >
      <div className="search-box emoji-picker-search">
        <Search size={13} aria-hidden="true" />
        <input
          ref={searchRef}
          type="search"
          className="input"
          style={{ padding: '5px 8px 5px 28px', fontSize: '0.82rem' }}
          placeholder={searchPlaceholder}
          aria-label={searchLabel}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleSearchKeyDown}
        />
      </div>
      <div className="emoji-picker-scroll">
        {!hasResults ? (
          <div
            aria-hidden="true"
            style={{ padding: 12, textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}
          >
            {loadingCustom ? 'Loading emojis…' : 'No matching emojis.'}
          </div>
        ) : (
          <>
            {indexedCustomGroups.map(({ category, items, startIndex, headingId }) => (
              <div
                key={`custom:${category}`}
                role="group"
                aria-labelledby={headingId}
                className="emoji-picker-group"
              >
                <h3 id={headingId} className="emoji-picker-cat">
                  {category}
                </h3>
                <div className="emoji-picker-grid">
                  {items.map((em, itemIdx) => {
                    const flatIndex = startIndex + itemIdx;
                    return (
                      <button
                        key={`custom:${em.shortcode}`}
                        ref={(el) => {
                          buttonRefs.current[flatIndex] = el;
                        }}
                        type="button"
                        tabIndex={flatIndex === effectiveActiveIndex ? 0 : -1}
                        className="emoji-picker-btn"
                        title={`:${em.shortcode}:`}
                        aria-label={`Insert :${em.shortcode}:`}
                        onFocus={() => setActiveIndex(flatIndex)}
                        onKeyDown={(e) => handleEmojiKeyDown(e, flatIndex)}
                        onClick={() => onSelect(`:${em.shortcode}:`, true)}
                      >
                        <img src={em.static_url || em.url} alt="" loading="lazy" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            {indexedStandardGroups.map(({ category, items, startIndex, headingId }) => (
              <div
                key={`std:${category}`}
                role="group"
                aria-labelledby={headingId}
                className="emoji-picker-group"
              >
                <h3 id={headingId} className="emoji-picker-cat">
                  {category}
                </h3>
                <div className="emoji-picker-grid">
                  {items.map((em, itemIdx) => {
                    const flatIndex = startIndex + itemIdx;
                    return (
                      <button
                        key={`std:${em.shortcode}`}
                        ref={(el) => {
                          buttonRefs.current[flatIndex] = el;
                        }}
                        type="button"
                        tabIndex={flatIndex === effectiveActiveIndex ? 0 : -1}
                        className="emoji-picker-btn emoji-picker-glyph-btn"
                        title={`:${em.shortcode}:`}
                        aria-label={`Insert :${em.shortcode}:`}
                        onFocus={() => setActiveIndex(flatIndex)}
                        onKeyDown={(e) => handleEmojiKeyDown(e, flatIndex)}
                        onClick={() => onSelect(em.emoji, false)}
                      >
                        <span aria-hidden="true">{em.emoji}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveStatus}
      </div>
    </div>
  );
};
