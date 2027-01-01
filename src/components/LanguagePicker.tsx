import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, Search } from 'lucide-react';
import {
  filterLanguageOptions,
  getAllLanguageOptions,
  getLanguageDisplayName,
  getLanguageOption,
  loadRecentLanguages,
  normalizeLanguageCode,
  saveRecentLanguage,
  type LanguageOption,
} from '../utils/languages';
import { usePopoverDialog } from '../utils/usePopoverDialog';
import '../styles/features/language-picker.css';

export interface LanguagePickerProps {
  value: string;
  onChange: (code: string) => void;
  id?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  allowAuto?: boolean;
  autoLabel?: string;
  compact?: boolean;
  align?: 'start' | 'end';
  disabled?: boolean;
  dialogLabel?: string;
  searchPlaceholder?: string;
}

interface PickerItem {
  code: string;
  label: string;
  section: 'auto' | 'recent' | 'all';
}

export const LanguagePicker: React.FC<LanguagePickerProps> = ({
  value,
  onChange,
  id,
  ariaLabel,
  ariaLabelledBy,
  allowAuto = false,
  autoLabel = 'Auto (account or browser)',
  compact = false,
  align = 'start',
  disabled = false,
  dialogLabel = 'Select language',
  searchPlaceholder = 'Search languages or codes...',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [keyboardNavCount, setKeyboardNavCount] = useState(0);
  const [liveStatus, setLiveStatus] = useState('');
  const [recentCodes, setRecentCodes] = useState<string[]>(() => loadRecentLanguages());
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties | undefined>(undefined);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const navigationSourceRef = useRef<'keyboard' | 'pointer' | null>(null);

  const popoverId = useId();
  const listboxId = useId();
  const recentHeadingId = useId();
  const allHeadingId = useId();
  const valueId = useId();

  const normalizedValue = normalizeLanguageCode(value);
  const allOptions = useMemo<LanguageOption[]>(() => getAllLanguageOptions(), []);

  const handleClose = () => {
    setOpen(false);
    setQuery('');
    setActiveIndex(0);
    navigationSourceRef.current = null;
  };

  const { closeAndRestoreFocus } = usePopoverDialog({
    open,
    onClose: handleClose,
    wrapperRef,
    popoverRef,
    triggerRef,
    initialFocusRef: searchRef,
  });

  // Viewport-aware fixed positioning so modal cards and scrolling panels never clip the popover
  useLayoutEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const vv = window.visualViewport;
      const vpWidth = vv ? vv.width : window.innerWidth;
      const vpHeight = vv ? vv.height : window.innerHeight;
      const vpTop = vv ? vv.offsetTop : 0;
      const desiredWidth = compact ? 272 : Math.max(272, Math.round(rect.width));
      const width = Math.min(desiredWidth, vpWidth - 16);
      const rawLeft = align === 'end' ? rect.right - width : rect.left;
      const preferredLeft = Math.min(Math.max(8, rawLeft), Math.max(8, vpWidth - width - 8));
      const spaceBelow = vpTop + vpHeight - rect.bottom - 12;
      const spaceAbove = rect.top - vpTop - 12;
      const openAbove = spaceBelow < 220 && spaceAbove > spaceBelow;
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
  }, [open, align, compact]);

  const trimmedQuery = query.trim();

  const { autoItem, recentItems, allItems, flatItems } = useMemo(() => {
    const lowerQuery = trimmedQuery.toLowerCase();
    const showAuto =
      allowAuto &&
      (!lowerQuery ||
        autoLabel.toLowerCase().includes(lowerQuery) ||
        'auto'.includes(lowerQuery) ||
        'default'.includes(lowerQuery));

    const autoEntry: PickerItem | null = showAuto
      ? { code: '', label: autoLabel, section: 'auto' }
      : null;

    if (trimmedQuery) {
      const filtered = filterLanguageOptions(allOptions, trimmedQuery);
      const mappedAll: PickerItem[] = filtered.map((opt) => ({
        code: opt.code,
        label: opt.label,
        section: 'all',
      }));
      const flat = [...(autoEntry ? [autoEntry] : []), ...mappedAll];
      return { autoItem: autoEntry, recentItems: [], allItems: mappedAll, flatItems: flat };
    }

    const recentSet = new Set<string>();
    const recentList: PickerItem[] = [];
    for (const code of recentCodes) {
      const opt = getLanguageOption(code);
      if (!opt || recentSet.has(opt.code)) continue;
      recentSet.add(opt.code);
      recentList.push({ code: opt.code, label: opt.label, section: 'recent' });
    }

    const remainingAll: PickerItem[] = allOptions
      .filter((opt) => !recentSet.has(opt.code))
      .map((opt) => ({
        code: opt.code,
        label: opt.label,
        section: 'all',
      }));

    const flat = [...(autoEntry ? [autoEntry] : []), ...recentList, ...remainingAll];
    return { autoItem: autoEntry, recentItems: recentList, allItems: remainingAll, flatItems: flat };
  }, [allowAuto, autoLabel, trimmedQuery, allOptions, recentCodes]);

  const clampedActiveIndex =
    flatItems.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), flatItems.length - 1);

  const selectCode = (code: string) => {
    const normalized = normalizeLanguageCode(code);
    if (normalized) {
      setRecentCodes(saveRecentLanguage(normalized));
    }
    onChange(normalized);
    setQuery('');
    setActiveIndex(0);
    closeAndRestoreFocus();
  };

  const handleToggleOpen = () => {
    if (disabled) return;
    if (open) {
      closeAndRestoreFocus();
    } else {
      setRecentCodes(loadRecentLanguages());
      setQuery('');
      setActiveIndex(0);
      setOpen(true);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (flatItems.length > 0) {
        navigationSourceRef.current = 'keyboard';
        setActiveIndex((prev) => (prev + 1) % flatItems.length);
        setKeyboardNavCount((prev) => prev + 1);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flatItems.length > 0) {
        navigationSourceRef.current = 'keyboard';
        setActiveIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length);
        setKeyboardNavCount((prev) => prev + 1);
      }
    } else if (e.key === 'Home') {
      e.preventDefault();
      if (flatItems.length > 0) {
        navigationSourceRef.current = 'keyboard';
        setActiveIndex(0);
        setKeyboardNavCount((prev) => prev + 1);
      }
    } else if (e.key === 'End') {
      e.preventDefault();
      if (flatItems.length > 0) {
        navigationSourceRef.current = 'keyboard';
        setActiveIndex(flatItems.length - 1);
        setKeyboardNavCount((prev) => prev + 1);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (clampedActiveIndex >= 0 && flatItems[clampedActiveIndex]) {
        selectCode(flatItems[clampedActiveIndex].code);
      }
    }
  };

  const triggerDisplayLabel = normalizedValue
    ? getLanguageDisplayName(normalizedValue)
    : compact
      ? 'Auto'
      : autoLabel;

  const activeItem = clampedActiveIndex >= 0 ? flatItems[clampedActiveIndex] : null;
  const activeOptionId = activeItem ? `${listboxId}-opt-${activeItem.code || 'auto'}` : undefined;

  useEffect(() => {
    if (!open || !activeOptionId || navigationSourceRef.current !== 'keyboard') return;
    navigationSourceRef.current = null;
    document.getElementById(activeOptionId)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeOptionId, keyboardNavCount]);

  useEffect(() => {
    if (!open) {
      setLiveStatus('');
      return;
    }
    if (flatItems.length === 0) {
      setLiveStatus('No matching languages.');
      return;
    }
    if (!trimmedQuery) {
      setLiveStatus('');
      return;
    }
    const timer = window.setTimeout(() => {
      setLiveStatus(
        flatItems.length === 1
          ? '1 matching language.'
          : `${flatItems.length} matching languages.`,
      );
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [open, flatItems.length, trimmedQuery]);

  let runningIndex = 0;

  const renderOption = (item: PickerItem) => {
    const idx = runningIndex++;
    const isSelected = item.code === normalizedValue;
    const isActive = idx === clampedActiveIndex;
    const optionId = `${listboxId}-opt-${item.code || 'auto'}`;

    return (
      <button
        key={`${item.section}:${item.code || 'auto'}`}
        id={optionId}
        type="button"
        role="option"
        tabIndex={-1}
        aria-selected={isSelected}
        className={`language-picker-option${isSelected ? ' is-selected' : ''}${isActive ? ' is-active' : ''}`}
        onMouseEnter={() => {
          navigationSourceRef.current = 'pointer';
          setActiveIndex(idx);
        }}
        onClick={() => selectCode(item.code)}
      >
        <span className="language-picker-option-label">{item.label}</span>
        {isSelected && <Check size={14} className="language-picker-check" aria-hidden="true" />}
      </button>
    );
  };

  return (
    <div className={`language-picker-wrap${compact ? ' is-compact' : ''}`} ref={wrapperRef}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={`language-picker-trigger${compact ? ' is-compact' : ''}${open ? ' is-open' : ''}`}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-labelledby={ariaLabelledBy ? `${ariaLabelledBy} ${valueId}` : undefined}
        aria-label={
          !ariaLabelledBy && ariaLabel ? `${ariaLabel}: ${triggerDisplayLabel}` : undefined
        }
        title={ariaLabel ? `${ariaLabel}: ${triggerDisplayLabel}` : triggerDisplayLabel}
        onClick={handleToggleOpen}
      >
        <Globe size={14} className="language-picker-globe" aria-hidden="true" />
        <span id={valueId} className="language-picker-trigger-label">
          {triggerDisplayLabel}
        </span>
        <ChevronDown size={14} className="language-picker-chevron" aria-hidden="true" />
      </button>

      {open && (
        <div
          ref={popoverRef}
          id={popoverId}
          tabIndex={-1}
          className="language-picker-popover"
          style={popoverStyle}
          role="dialog"
          aria-label={dialogLabel}
        >
          <div className="language-picker-search">
            <div className="search-box">
              <Search size={13} aria-hidden="true" />
              <input
                ref={searchRef}
                type="text"
                className="input"
                role="combobox"
                aria-expanded={flatItems.length > 0}
                aria-autocomplete="list"
                aria-controls={listboxId}
                aria-activedescendant={activeOptionId}
                aria-label="Search languages or codes"
                placeholder={searchPlaceholder}
                value={query}
                onChange={(e) => {
                  navigationSourceRef.current = null;
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleSearchKeyDown}
              />
            </div>
          </div>

          {flatItems.length === 0 && (
            <div className="language-picker-empty">No matching languages.</div>
          )}

          <div
            id={listboxId}
            className="language-picker-list"
            role="listbox"
            tabIndex={-1}
            aria-label={dialogLabel}
            hidden={flatItems.length === 0}
          >
            {autoItem && (
              <div className="language-picker-group" role="group" aria-label="Automatic language">
                {renderOption(autoItem)}
              </div>
            )}

            {recentItems.length > 0 && (
              <div
                className="language-picker-group"
                role="group"
                aria-labelledby={recentHeadingId}
              >
                <div
                  id={recentHeadingId}
                  className="language-picker-section"
                  role="presentation"
                >
                  Recent
                </div>
                {recentItems.map(renderOption)}
              </div>
            )}

            {allItems.length > 0 && (
              <div
                className="language-picker-group"
                role="group"
                aria-labelledby={!trimmedQuery ? allHeadingId : undefined}
                aria-label={trimmedQuery ? 'Matching languages' : undefined}
              >
                {!trimmedQuery && (
                  <div
                    id={allHeadingId}
                    className="language-picker-section"
                    role="presentation"
                  >
                    All languages
                  </div>
                )}
                {allItems.map(renderOption)}
              </div>
            )}
          </div>

          <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
            {liveStatus}
          </div>
        </div>
      )}
    </div>
  );
};
