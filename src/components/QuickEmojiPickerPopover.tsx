import React, { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import type { CustomEmoji } from '../api/types';
import { useAppActions, useAppCore } from '../state/AppContext';
import {
  STANDARD_EMOJI_CATEGORIES,
  STANDARD_EMOJI_SEARCH_INDEX,
  type StandardEmoji,
} from '../utils/standardEmojis';
import { usePopoverDialog } from '../utils/usePopoverDialog';

const DEFAULT_POPOVER_WIDTH = 328;
const DEFAULT_VIEWPORT_HEIGHT = 260;
const EMOJI_BUTTON_SIZE = 36;
const EMOJI_GRID_GAP = 4;
const EMOJI_ROW_HEIGHT = EMOJI_BUTTON_SIZE + EMOJI_GRID_GAP;
const HEADER_ROW_HEIGHT = 24;
const GROUP_GAP = 10;
const OVERSCAN_ROWS = 3;
const POPOVER_HORIZONTAL_CHROME = 24; // 10px padding * 2 + 1px border * 2 + 2px scroll padding-right

interface IndexedCustomEmoji {
  item: CustomEmoji;
  shortcodeLower: string;
  categoryLower: string;
  categoryLabel: string;
}

type VirtualRow =
  | {
      type: 'header';
      key: string;
      category: string;
      top: number;
      height: number;
      isFirst: boolean;
    }
  | {
      type: 'custom-row';
      key: string;
      items: CustomEmoji[];
      top: number;
      height: number;
    }
  | {
      type: 'standard-row';
      key: string;
      items: StandardEmoji[];
      top: number;
      height: number;
    };

function computeColumnCount(availableWidth: number): number {
  return Math.max(1, Math.floor((availableWidth + EMOJI_GRID_GAP) / (EMOJI_BUTTON_SIZE + EMOJI_GRID_GAP)));
}

function findFirstVisibleRowIndex(rows: VirtualRow[], viewTop: number): number {
  let lo = 0;
  let hi = rows.length - 1;
  let ans = rows.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].top + rows[mid].height > viewTop) {
      ans = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return ans;
}

function findLastVisibleRowIndex(rows: VirtualRow[], viewBottom: number, minIndex: number): number {
  let lo = minIndex;
  let hi = rows.length - 1;
  let ans = minIndex;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].top < viewBottom) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

interface QuickEmojiPickerPopoverProps {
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

  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [loadingCustom, setLoadingCustom] = useState(false);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties | undefined>(undefined);
  const [popoverWidth, setPopoverWidth] = useState(DEFAULT_POPOVER_WIDTH);
  const [scrollClientWidth, setScrollClientWidth] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(DEFAULT_VIEWPORT_HEIGHT);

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
      const width = Math.min(DEFAULT_POPOVER_WIDTH, vpWidth - 16);
      const rawLeft = align === 'end' ? rect.right - width : rect.left;
      const preferredLeft = Math.min(Math.max(8, rawLeft), Math.max(8, vpWidth - width - 8));
      const spaceBelow = vpTop + vpHeight - rect.bottom - 12;
      const spaceAbove = rect.top - vpTop - 12;
      const openAbove = spaceBelow < 260 && spaceAbove > spaceBelow;
      const availableHeight = Math.max(180, Math.min(320, openAbove ? spaceAbove : spaceBelow));

      setPopoverWidth(width);
      setPopoverStyle({
        position: 'fixed',
        left: `${preferredLeft}px`,
        width: `${width}px`,
        maxHeight: `${availableHeight}px`,
        ...(openAbove
          ? { bottom: `${Math.max(8, window.innerHeight - rect.top + 8)}px`, top: 'auto' }
          : { top: `${Math.max(8, rect.bottom + 8)}px`, bottom: 'auto' }),
      });

      const scrollEl = scrollRef.current;
      if (scrollEl) {
        if (scrollEl.clientHeight > 0) {
          setViewportHeight(scrollEl.clientHeight);
        }
        if (scrollEl.clientWidth > 0) {
          setScrollClientWidth(scrollEl.clientWidth);
        }
      }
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

  useEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;

    const measure = () => {
      setViewportHeight(scrollEl.clientHeight > 0 ? scrollEl.clientHeight : DEFAULT_VIEWPORT_HEIGHT);
      setScrollClientWidth(scrollEl.clientWidth);
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(scrollEl);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setScrollTop(0);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [deferredQuery]);

  const indexedCustomEmojis = useMemo<IndexedCustomEmoji[]>(() => {
    const indexed: IndexedCustomEmoji[] = [];
    for (const item of customEmojis) {
      if (item.visible_in_picker === false) continue;
      indexed.push({
        item,
        shortcodeLower: item.shortcode.toLowerCase(),
        categoryLower: (item.category ?? '').toLowerCase(),
        categoryLabel: item.category?.trim() || 'Server Emojis',
      });
    }
    return indexed;
  }, [customEmojis]);

  const normalizedQuery = deferredQuery.trim().toLowerCase();
  const isSearchPending = query !== deferredQuery;

  const customGroups = useMemo(() => {
    const grouped = new Map<string, CustomEmoji[]>();
    for (const entry of indexedCustomEmojis) {
      if (
        normalizedQuery &&
        !entry.shortcodeLower.includes(normalizedQuery) &&
        !entry.categoryLower.includes(normalizedQuery)
      ) {
        continue;
      }
      const arr = grouped.get(entry.categoryLabel);
      if (arr) {
        arr.push(entry.item);
      } else {
        grouped.set(entry.categoryLabel, [entry.item]);
      }
    }
    return Array.from(grouped.entries());
  }, [indexedCustomEmojis, normalizedQuery]);

  const standardGroups = useMemo(() => {
    const grouped = new Map<string, StandardEmoji[]>();
    for (const cat of STANDARD_EMOJI_CATEGORIES) {
      grouped.set(cat, []);
    }
    for (const entry of STANDARD_EMOJI_SEARCH_INDEX) {
      if (
        normalizedQuery &&
        !entry.shortcodeLower.includes(normalizedQuery) &&
        !entry.categoryLower.includes(normalizedQuery) &&
        !entry.keywordsLower.some((kw) => kw.includes(normalizedQuery))
      ) {
        continue;
      }
      const arr = grouped.get(entry.item.category);
      if (arr) {
        arr.push(entry.item);
      } else {
        grouped.set(entry.item.category, [entry.item]);
      }
    }
    return Array.from(grouped.entries()).filter(([, items]) => items.length > 0);
  }, [normalizedQuery]);

  const columns = useMemo(() => {
    const availableWidth =
      scrollClientWidth > 0
        ? Math.max(0, scrollClientWidth - 2)
        : Math.max(0, popoverWidth - POPOVER_HORIZONTAL_CHROME);
    return computeColumnCount(availableWidth);
  }, [scrollClientWidth, popoverWidth]);

  const { rows, totalHeight } = useMemo(() => {
    const list: VirtualRow[] = [];
    let offset = 0;

    for (const [category, items] of customGroups) {
      const isFirst = list.length === 0;
      const headerHeight = isFirst ? HEADER_ROW_HEIGHT : HEADER_ROW_HEIGHT + GROUP_GAP;
      list.push({
        type: 'header',
        key: `custom:cat:${category}`,
        category,
        top: offset,
        height: headerHeight,
        isFirst,
      });
      offset += headerHeight;

      for (let i = 0; i < items.length; i += columns) {
        list.push({
          type: 'custom-row',
          key: `custom:row:${category}:${i}`,
          items: items.slice(i, i + columns),
          top: offset,
          height: EMOJI_ROW_HEIGHT,
        });
        offset += EMOJI_ROW_HEIGHT;
      }
    }

    for (const [category, items] of standardGroups) {
      const isFirst = list.length === 0;
      const headerHeight = isFirst ? HEADER_ROW_HEIGHT : HEADER_ROW_HEIGHT + GROUP_GAP;
      list.push({
        type: 'header',
        key: `std:cat:${category}`,
        category,
        top: offset,
        height: headerHeight,
        isFirst,
      });
      offset += headerHeight;

      for (let i = 0; i < items.length; i += columns) {
        list.push({
          type: 'standard-row',
          key: `std:row:${category}:${i}`,
          items: items.slice(i, i + columns),
          top: offset,
          height: EMOJI_ROW_HEIGHT,
        });
        offset += EMOJI_ROW_HEIGHT;
      }
    }

    return { rows: list, totalHeight: offset };
  }, [customGroups, standardGroups, columns]);

  const { visibleRows, topSpacerHeight, bottomSpacerHeight } = useMemo(() => {
    if (rows.length === 0) {
      return { visibleRows: [] as VirtualRow[], topSpacerHeight: 0, bottomSpacerHeight: 0 };
    }
    const effectiveViewportHeight = viewportHeight > 0 ? viewportHeight : DEFAULT_VIEWPORT_HEIGHT;
    const viewTop = Math.max(0, scrollTop);
    const viewBottom = viewTop + effectiveViewportHeight;
    const firstVisibleIdx = findFirstVisibleRowIndex(rows, viewTop);
    const lastVisibleIdx = findLastVisibleRowIndex(rows, viewBottom, firstVisibleIdx);
    const startIndex = Math.max(0, firstVisibleIdx - OVERSCAN_ROWS);
    const endIndex = Math.min(rows.length - 1, lastVisibleIdx + OVERSCAN_ROWS);
    const topHeight = rows[startIndex].top;
    const lastRow = rows[endIndex];
    const bottomHeight = Math.max(0, totalHeight - (lastRow.top + lastRow.height));
    return {
      visibleRows: rows.slice(startIndex, endIndex + 1),
      topSpacerHeight: topHeight,
      bottomSpacerHeight: bottomHeight,
    };
  }, [rows, totalHeight, scrollTop, viewportHeight]);

  const hasResults = rows.length > 0;

  return (
    <div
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
        />
      </div>
      <div
        ref={scrollRef}
        className="emoji-picker-scroll"
        aria-busy={isSearchPending}
        onScroll={(e) => {
          const target = e.currentTarget;
          setScrollTop(target.scrollTop);
          if (target.clientHeight > 0 && target.clientHeight !== viewportHeight) {
            setViewportHeight(target.clientHeight);
          }
          if (target.clientWidth > 0 && target.clientWidth !== scrollClientWidth) {
            setScrollClientWidth(target.clientWidth);
          }
        }}
      >
        {!hasResults ? (
          <div style={{ padding: 12, textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            {loadingCustom ? 'Loading emojis…' : 'No matching emojis.'}
          </div>
        ) : (
          <div className="emoji-picker-virtual-list">
            {topSpacerHeight > 0 && <div aria-hidden="true" style={{ height: `${topSpacerHeight}px` }} />}
            {visibleRows.map((row) => {
              if (row.type === 'header') {
                return (
                  <div
                    key={row.key}
                    className="emoji-picker-cat emoji-picker-virtual-cat"
                    style={{
                      height: `${row.height}px`,
                      paddingTop: row.isFirst ? 0 : `${GROUP_GAP}px`,
                    }}
                  >
                    {row.category}
                  </div>
                );
              }
              if (row.type === 'custom-row') {
                return (
                  <div
                    key={row.key}
                    className="emoji-picker-grid emoji-picker-virtual-row"
                    style={{
                      height: `${row.height}px`,
                      gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                    }}
                  >
                    {row.items.map((em) => (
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
                );
              }
              return (
                <div
                  key={row.key}
                  className="emoji-picker-grid emoji-picker-virtual-row"
                  style={{
                    height: `${row.height}px`,
                    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                  }}
                >
                  {row.items.map((em) => (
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
              );
            })}
            {bottomSpacerHeight > 0 && <div aria-hidden="true" style={{ height: `${bottomSpacerHeight}px` }} />}
          </div>
        )}
      </div>
    </div>
  );
};
