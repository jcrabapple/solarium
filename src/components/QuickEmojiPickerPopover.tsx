import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Search } from 'lucide-react';
import type { CustomEmoji } from '../api/types';
import { useAppActions, useAppDirectory } from '../state/AppContext';
import {
  STANDARD_EMOJI_CATEGORIES,
  STANDARD_EMOJI_SEARCH_INDEX,
  type StandardEmoji,
} from '../utils/standardEmojis';
import { usePopoverDialog } from '../utils/usePopoverDialog';
import '../styles/features/composer.css';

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

interface VirtualHeaderRow {
  type: 'header';
  key: string;
  category: string;
  categoryId: string;
  headingId: string;
  top: number;
  height: number;
  isFirst: boolean;
}

interface VirtualItemRow {
  type: 'custom-row' | 'standard-row';
  key: string;
  items: CustomEmoji[] | StandardEmoji[];
  startIndex: number;
  category: string;
  categoryId: string;
  headingId: string;
  top: number;
  height: number;
}

interface VirtualCustomRow extends Omit<VirtualItemRow, 'type' | 'items'> {
  type: 'custom-row';
  items: CustomEmoji[];
}

interface VirtualStandardRow extends Omit<VirtualItemRow, 'type' | 'items'> {
  type: 'standard-row';
  items: StandardEmoji[];
}

type VirtualRow = VirtualHeaderRow | VirtualCustomRow | VirtualStandardRow;
type VirtualEmojiRow = VirtualCustomRow | VirtualStandardRow;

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
  id?: string;
  wrapperRef: React.RefObject<HTMLElement | null>;
  triggerRef: React.RefObject<HTMLElement | null>;
  onSelect: (token: string, isCustom: boolean) => void;
  onClose: () => void;
  align?: 'start' | 'end';
  preferredPlacement?: 'auto' | 'top' | 'bottom';
  boundaryRef?: React.RefObject<HTMLElement | null>;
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
  preferredPlacement = 'auto',
  boundaryRef,
  dialogLabel = 'Emoji picker',
  searchLabel = 'Search emojis',
  searchPlaceholder = 'Search emojis…',
}) => {
  const { customEmojis = [] } = useAppDirectory();
  const actions = useAppActions();
  const ensureCustomEmojis = actions?.ensureCustomEmojis;

  const idPrefix = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pendingFocusIndexRef = useRef<number | null>(null);
  const prevQueryRef = useRef('');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loadingCustom, setLoadingCustom] = useState(false);
  const [liveStatus, setLiveStatus] = useState('');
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

      const boundaryRect = boundaryRef?.current?.getBoundingClientRect() ?? null;
      const hasBoundary = Boolean(boundaryRect && boundaryRect.width > 0);
      const minLeft = hasBoundary
        ? Math.max(8, boundaryRect!.left + 12)
        : 8;
      const maxRight = hasBoundary
        ? Math.min(vpWidth - 8, boundaryRect!.right - 12)
        : vpWidth - 8;
      const maxBoundWidth = Math.max(180, maxRight - minLeft);
      const width = Math.min(DEFAULT_POPOVER_WIDTH, vpWidth - 16, maxBoundWidth);

      const rawLeft = align === 'end' ? rect.right - width : rect.left;
      const preferredLeft = Math.min(Math.max(minLeft, rawLeft), Math.max(minLeft, maxRight - width));
      const spaceBelow = vpTop + vpHeight - rect.bottom - 12;
      const spaceAbove = rect.top - vpTop - 12;
      const openAbove =
        preferredPlacement === 'top'
          ? spaceAbove >= 160 || spaceAbove >= spaceBelow
          : preferredPlacement === 'bottom'
            ? spaceBelow < 160 && spaceAbove > spaceBelow
            : spaceBelow < 260 && spaceAbove > spaceBelow;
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
  }, [triggerRef, align, preferredPlacement, boundaryRef]);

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

  const { rows, totalHeight, totalCount } = useMemo(() => {
    const list: VirtualRow[] = [];
    let offset = 0;
    let flatIndex = 0;

    customGroups.forEach(([category, items], groupIndex) => {
      const isFirst = list.length === 0;
      const headerHeight = isFirst ? HEADER_ROW_HEIGHT : HEADER_ROW_HEIGHT + GROUP_GAP;
      const categoryId = `custom:${category}`;
      const headingId = `${idPrefix}-custom-${groupIndex}`;
      list.push({
        type: 'header',
        key: `custom:cat:${category}`,
        category,
        categoryId,
        headingId,
        top: offset,
        height: headerHeight,
        isFirst,
      });
      offset += headerHeight;

      for (let i = 0; i < items.length; i += columns) {
        const rowItems = items.slice(i, i + columns);
        list.push({
          type: 'custom-row',
          key: `custom:row:${category}:${i}`,
          items: rowItems,
          startIndex: flatIndex,
          category,
          categoryId,
          headingId,
          top: offset,
          height: EMOJI_ROW_HEIGHT,
        });
        offset += EMOJI_ROW_HEIGHT;
        flatIndex += rowItems.length;
      }
    });

    standardGroups.forEach(([category, items], groupIndex) => {
      const isFirst = list.length === 0;
      const headerHeight = isFirst ? HEADER_ROW_HEIGHT : HEADER_ROW_HEIGHT + GROUP_GAP;
      const categoryId = `std:${category}`;
      const headingId = `${idPrefix}-std-${groupIndex}`;
      list.push({
        type: 'header',
        key: `std:cat:${category}`,
        category,
        categoryId,
        headingId,
        top: offset,
        height: headerHeight,
        isFirst,
      });
      offset += headerHeight;

      for (let i = 0; i < items.length; i += columns) {
        const rowItems = items.slice(i, i + columns);
        list.push({
          type: 'standard-row',
          key: `std:row:${category}:${i}`,
          items: rowItems,
          startIndex: flatIndex,
          category,
          categoryId,
          headingId,
          top: offset,
          height: EMOJI_ROW_HEIGHT,
        });
        offset += EMOJI_ROW_HEIGHT;
        flatIndex += rowItems.length;
      }
    });

    return { rows: list, totalHeight: offset, totalCount: flatIndex };
  }, [customGroups, standardGroups, columns, idPrefix]);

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

  const { itemRows, rowIndexByFlat } = useMemo(() => {
    const items: VirtualEmojiRow[] = [];
    const lookup = new Int32Array(totalCount);
    for (const row of rows) {
      if (row.type === 'header') continue;
      const ordinal = items.length;
      items.push(row);
      for (let i = 0; i < row.items.length; i++) {
        lookup[row.startIndex + i] = ordinal;
      }
    }
    return { itemRows: items, rowIndexByFlat: lookup };
  }, [rows, totalCount]);

  const visibleGroups = useMemo(() => {
    const groups: Array<{
      key: string;
      category: string;
      headingId: string;
      header?: VirtualHeaderRow;
      rows: VirtualEmojiRow[];
    }> = [];
    for (const row of visibleRows) {
      if (row.type === 'header') {
        groups.push({
          key: row.key,
          category: row.category,
          headingId: row.headingId,
          header: row,
          rows: [],
        });
      } else {
        let group = groups[groups.length - 1];
        if (!group || group.headingId !== row.headingId) {
          group = {
            key: `${row.key}:group`,
            category: row.category,
            headingId: row.headingId,
            rows: [],
          };
          groups.push(group);
        }
        group.rows.push(row);
      }
    }
    return groups;
  }, [visibleRows]);

  const hasResults = rows.length > 0;
  const effectiveActiveIndex = totalCount === 0 ? 0 : Math.min(activeIndex, totalCount - 1);

  // Roving tabindex must always point at a rendered button, even if the active
  // item scrolled out of the virtual window or was filtered away.
  let activeIsRendered = false;
  let firstRenderedFlat: number | null = null;
  for (const row of visibleRows) {
    if (row.type === 'header') continue;
    if (firstRenderedFlat === null) firstRenderedFlat = row.startIndex;
    if (
      effectiveActiveIndex >= row.startIndex &&
      effectiveActiveIndex < row.startIndex + row.items.length
    ) {
      activeIsRendered = true;
      break;
    }
  }
  const rovingIndex =
    totalCount === 0
      ? 0
      : activeIsRendered
        ? effectiveActiveIndex
        : (firstRenderedFlat ?? 0);

  if (buttonRefs.current.length !== totalCount) {
    buttonRefs.current.length = totalCount;
  }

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

  const focusEmojiAt = useCallback(
    (index: number) => {
      if (totalCount === 0) return;
      const clamped = Math.max(0, Math.min(index, totalCount - 1));
      const rowOrdinal = rowIndexByFlat[clamped];
      const row = itemRows[rowOrdinal];
      const scrollEl = scrollRef.current;
      if (row && scrollEl) {
        const viewH =
          scrollEl.clientHeight > 0
            ? scrollEl.clientHeight
            : viewportHeight > 0
              ? viewportHeight
              : DEFAULT_VIEWPORT_HEIGHT;
        let nextScrollTop = scrollEl.scrollTop;
        if (row.top < nextScrollTop) {
          nextScrollTop = row.top;
        } else if (row.top + row.height > nextScrollTop + viewH) {
          nextScrollTop = row.top + row.height - viewH;
        }
        if (nextScrollTop !== scrollEl.scrollTop) {
          scrollEl.scrollTop = nextScrollTop;
          setScrollTop(nextScrollTop);
        }
      }
      setActiveIndex(clamped);
      pendingFocusIndexRef.current = clamped;
      const btn = buttonRefs.current[clamped];
      if (btn) {
        pendingFocusIndexRef.current = null;
        btn.focus();
        btn.scrollIntoView?.({ block: 'nearest' });
      }
    },
    [totalCount, rowIndexByFlat, itemRows, viewportHeight],
  );

  // When navigating to an item whose virtual row was not rendered yet, focus it
  // as soon as the scroll update brings its row into the window.
  useEffect(() => {
    const index = pendingFocusIndexRef.current;
    if (index === null) return;
    const btn = buttonRefs.current[index];
    if (!btn) return;
    pendingFocusIndexRef.current = null;
    btn.focus();
    btn.scrollIntoView?.({ block: 'nearest' });
  }, [visibleRows, activeIndex, scrollTop]);

  const handleSearchKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'ArrowDown' && totalCount > 0) {
        e.preventDefault();
        focusEmojiAt(rovingIndex);
      }
    },
    [totalCount, rovingIndex, focusEmojiAt],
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
          const rowOrdinal = rowIndexByFlat[index];
          const row = itemRows[rowOrdinal];
          if (!row) return;
          const col = index - row.startIndex;
          const targetOrdinal = e.key === 'ArrowDown' ? rowOrdinal + 1 : rowOrdinal - 1;
          if (targetOrdinal < 0 || targetOrdinal >= itemRows.length) return;
          const targetRow = itemRows[targetOrdinal];
          const targetCol = Math.min(col, targetRow.items.length - 1);
          focusEmojiAt(targetRow.startIndex + targetCol);
          return;
        }
        default:
          return;
      }
    },
    [totalCount, rowIndexByFlat, itemRows, focusEmojiAt],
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
          <div
            aria-hidden="true"
            style={{ padding: 12, textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}
          >
            {loadingCustom ? 'Loading emojis…' : 'No matching emojis.'}
          </div>
        ) : (
          <div className="emoji-picker-virtual-list">
            {topSpacerHeight > 0 && <div aria-hidden="true" style={{ height: `${topSpacerHeight}px` }} />}
            {visibleGroups.map((group) => (
              <div key={group.key} role="group" aria-labelledby={group.headingId}>
                {group.header ? (
                  <h3
                    id={group.headingId}
                    className="emoji-picker-cat emoji-picker-virtual-cat"
                    style={{
                      height: `${group.header.height}px`,
                      paddingTop: group.header.isFirst ? 0 : `${GROUP_GAP}px`,
                    }}
                  >
                    {group.category}
                  </h3>
                ) : (
                  <h3 id={group.headingId} className="sr-only">
                    {group.category}
                  </h3>
                )}
                {group.rows.map((row) => {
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
                        {row.items.map((em, itemIdx) => {
                          const flatIndex = row.startIndex + itemIdx;
                          return (
                            <button
                              key={`custom:${em.shortcode}`}
                              ref={(el) => {
                                buttonRefs.current[flatIndex] = el;
                              }}
                              type="button"
                              tabIndex={flatIndex === rovingIndex ? 0 : -1}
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
                      {row.items.map((em, itemIdx) => {
                        const flatIndex = row.startIndex + itemIdx;
                        return (
                          <button
                            key={`std:${em.shortcode}`}
                            ref={(el) => {
                              buttonRefs.current[flatIndex] = el;
                            }}
                            type="button"
                            tabIndex={flatIndex === rovingIndex ? 0 : -1}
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
                  );
                })}
              </div>
            ))}
            {bottomSpacerHeight > 0 && <div aria-hidden="true" style={{ height: `${bottomSpacerHeight}px` }} />}
          </div>
        )}
      </div>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveStatus}
      </div>
    </div>
  );
};
