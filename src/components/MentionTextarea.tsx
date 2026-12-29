import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isAbortError } from '../api/client';
import type { Account } from '../api/types';
import { useAppActions, useAppCore, type MentionCandidate } from '../state/AppContext';
import {
  findActiveEmoji,
  getCachedStandardEmojis,
  loadStandardEmojis,
  rankEmojiCandidates,
  type EmojiSuggestion,
} from '../utils/emojiAutocomplete';
import type { StandardEmoji } from '../utils/standardEmojis';
import { AccountName } from './RichText';

export { findActiveEmoji, rankEmojiCandidates, type ActiveEmojiQuery, type EmojiSuggestion } from '../utils/emojiAutocomplete';

export interface ActiveMention {
  start: number;
  end: number;
  query: string;
}

export function findActiveMention(text: string, caret: number): ActiveMention | null {
  const before = text.slice(0, caret);
  const match = before.match(/(^|[\s([{"'])@([a-zA-Z0-9_.-]*(?:@[a-zA-Z0-9_.-]*)?)$/);
  if (!match) return null;
  const query = match[2] ?? '';
  const start = caret - query.length - 1; // index of '@'
  return { start, end: caret, query };
}

export function rankMentionCandidates(
  candidates: MentionCandidate[],
  rawQuery: string,
): MentionCandidate[] {
  const q = rawQuery.trim().toLowerCase();

  const scored: Array<{ item: MentionCandidate; score: number }> = [];
  for (const item of candidates) {
    const u = item.account.username.toLowerCase();
    const acct = item.account.acct.toLowerCase();
    const name = (item.account.display_name || '').toLowerCase();

    let matchScore = 0;
    if (!q) {
      matchScore = 10;
    } else if (u.startsWith(q) || acct.startsWith(q)) {
      matchScore = 100;
    } else if (name.startsWith(q)) {
      matchScore = 80;
    } else if (u.includes(q) || acct.includes(q)) {
      matchScore = 45;
    } else if (name.includes(q)) {
      matchScore = 25;
    } else {
      continue;
    }

    const relScore =
      item.following && item.followedBy
        ? 55
        : item.following
          ? 38
          : item.followedBy
            ? 22
            : 0;

    scored.push({ item, score: matchScore + relScore });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 7).map((s) => s.item);
}

interface MentionTextareaProps {
  id?: string;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
  className?: string;
  style?: React.CSSProperties;
  placeholder?: string;
  value: string;
  maxLength?: number;
  onChange: (next: string) => void;
  ariaLabel?: string;
}

export const MentionTextarea: React.FC<MentionTextareaProps> = ({
  id,
  inputRef,
  className = 'textarea',
  style,
  placeholder,
  value,
  maxLength,
  onChange,
  ariaLabel,
}) => {
  const { client, mentionDirectory, customEmojis = [] } = useAppCore();
  const actions = useAppActions();
  const ensureCustomEmojis = actions?.ensureCustomEmojis;
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const elRef = inputRef ?? internalRef;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listboxRef = useRef<HTMLUListElement | null>(null);
  const listboxId = useId();

  const [caret, setCaret] = useState(value.length);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [remoteMatches, setRemoteMatches] = useState<Account[]>([]);
  const [standardEmojis, setStandardEmojis] = useState<readonly StandardEmoji[]>(
    () => getCachedStandardEmojis() ?? [],
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties | undefined>(undefined);

  // In-memory per-session search cache so backspacing or repeated lookups are instant
  const searchCacheRef = useRef<Map<string, Account[]>>(new Map());
  const latestQueryRef = useRef<string>('');
  const pendingCaretRef = useRef<number | null>(null);
  const ensuredCustomEmojisForClientRef = useRef<object | null>(null);

  useLayoutEffect(() => {
    if (pendingCaretRef.current === null) return;
    const pos = pendingCaretRef.current;
    pendingCaretRef.current = null;
    const el = elRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(pos, pos);
  }, [value, elRef]);

  const activeMention = useMemo(() => {
    const found = findActiveMention(value, caret);
    if (!found) return null;
    if (dismissedAt === found.start) return null;
    return found;
  }, [value, caret, dismissedAt]);

  const activeEmoji = useMemo(() => {
    if (activeMention) return null;
    const found = findActiveEmoji(value, caret);
    if (!found) return null;
    if (dismissedAt === found.start) return null;
    return found;
  }, [activeMention, value, caret, dismissedAt]);

  // Lazily load standard Unicode emojis and server custom emojis only when the user types `:shortcode`
  useEffect(() => {
    if (!activeEmoji) return;
    let cancelled = false;
    if (standardEmojis.length === 0) {
      void loadStandardEmojis().then((list) => {
        if (!cancelled) setStandardEmojis(list);
      });
    }
    if (
      client &&
      customEmojis.length === 0 &&
      ensureCustomEmojis &&
      ensuredCustomEmojisForClientRef.current !== client
    ) {
      ensuredCustomEmojisForClientRef.current = client;
      void ensureCustomEmojis();
    }
    return () => {
      cancelled = true;
    };
  }, [activeEmoji, standardEmojis.length, client, customEmojis.length, ensureCustomEmojis]);

  // Fast local lookup (0ms)
  const directoryById = useMemo(() => {
    const map = new Map<string, MentionCandidate>();
    for (const entry of mentionDirectory) {
      map.set(entry.account.id, entry);
    }
    return map;
  }, [mentionDirectory]);

  // Debounced live Mastodon /api/v1/accounts/search for 1+ chars
  useEffect(() => {
    if (!activeMention || !client) {
      setRemoteMatches([]);
      return;
    }
    const q = activeMention.query.trim().toLowerCase();
    if (q.length < 1) {
      setRemoteMatches([]);
      return;
    }

    const cached = searchCacheRef.current.get(q);
    if (cached) {
      setRemoteMatches(cached);
      return;
    }

    latestQueryRef.current = q;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          // Run following-prioritized search and general account search in parallel for fast, relevant hits
          const [followingHits, generalHits] = await Promise.all([
            client.isAuthenticated
              ? client.searchAccounts(q, { following: true, limit: 6, signal: controller.signal })
              : Promise.resolve([]),
            client.searchAccounts(q, { limit: 6, signal: controller.signal }),
          ]);
          if (controller.signal.aborted || latestQueryRef.current !== q) return;
          const merged = new Map<string, Account>();
          for (const a of [...followingHits, ...generalHits]) {
            if (!merged.has(a.id)) merged.set(a.id, a);
          }
          const result = Array.from(merged.values());
          searchCacheRef.current.set(q, result);
          setRemoteMatches(result);
        } catch (err) {
          if (controller.signal.aborted || isAbortError(err)) return;
        }
      })();
    }, 130);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeMention?.query, client]);

  const mentionSuggestions = useMemo(() => {
    if (!activeMention) return [];
    const merged = new Map<string, MentionCandidate>();
    for (const c of mentionDirectory) {
      merged.set(c.account.id, c);
    }
    for (const acc of remoteMatches) {
      if (!merged.has(acc.id)) {
        const known = directoryById.get(acc.id);
        merged.set(acc.id, known ?? { account: acc, following: false, followedBy: false });
      }
    }
    return rankMentionCandidates(Array.from(merged.values()), activeMention.query);
  }, [activeMention, mentionDirectory, remoteMatches, directoryById]);

  const emojiSuggestions = useMemo(() => {
    if (!activeEmoji) return [];
    return rankEmojiCandidates(customEmojis, standardEmojis, activeEmoji.query, activeEmoji.closed);
  }, [activeEmoji, customEmojis, standardEmojis]);

  const activeMode: 'mention' | 'emoji' | null =
    activeMention && mentionSuggestions.length > 0
      ? 'mention'
      : activeEmoji && emojiSuggestions.length > 0
        ? 'emoji'
        : null;

  const activeCount =
    activeMode === 'mention'
      ? mentionSuggestions.length
      : activeMode === 'emoji'
        ? emojiSuggestions.length
        : 0;

  useEffect(() => {
    setActiveIndex(0);
  }, [activeMode, activeMention?.query, activeEmoji?.query, activeEmoji?.closed, activeCount]);

  const insertMentionSuggestion = (candidate: MentionCandidate) => {
    if (!activeMention) return;
    const inserted = `@${candidate.account.acct} `;
    const nextValue = value.slice(0, activeMention.start) + inserted + value.slice(activeMention.end);
    const nextCaret = activeMention.start + inserted.length;
    pendingCaretRef.current = nextCaret;
    onChange(nextValue);
    setCaret(nextCaret);
    setDismissedAt(null);
  };

  const insertEmojiSuggestion = (item: EmojiSuggestion) => {
    if (!activeEmoji) return;
    const inserted = item.kind === 'unicode' ? `${item.emoji} ` : `:${item.shortcode}: `;
    const nextValue = value.slice(0, activeEmoji.start) + inserted + value.slice(activeEmoji.end);
    const nextCaret = activeEmoji.start + inserted.length;
    pendingCaretRef.current = nextCaret;
    onChange(nextValue);
    setCaret(nextCaret);
    setDismissedAt(null);
  };

  const syncCaret = (el: HTMLTextAreaElement) => {
    const pos = el.selectionStart ?? el.value.length;
    setCaret(pos);
    const foundMention = findActiveMention(el.value, pos);
    const foundEmoji = foundMention ? null : findActiveEmoji(el.value, pos);
    const foundStart = foundMention?.start ?? foundEmoji?.start ?? null;
    if (foundStart === null || foundStart !== dismissedAt) {
      setDismissedAt(null);
    }
  };

  const showMenu = activeMode !== null;
  const clampedActiveIndex = activeCount > 0 ? Math.min(activeIndex, activeCount - 1) : 0;

  const dismissMenu = () => {
    const tokenStart = activeMention?.start ?? activeEmoji?.start ?? null;
    if (tokenStart !== null) setDismissedAt(tokenStart);
  };

  // Dismiss fixed popover on outside pointer interaction so adjacent controls are never obscured
  useEffect(() => {
    if (!showMenu) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && containerRef.current?.contains(target)) {
        return;
      }
      const tokenStart = activeMention?.start ?? activeEmoji?.start ?? null;
      if (tokenStart !== null) setDismissedAt(tokenStart);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [showMenu, activeMention?.start, activeEmoji?.start]);

  // Keep the active option scrolled into view during keyboard navigation
  useEffect(() => {
    if (!showMenu) return;
    const activeOption = document.getElementById(`${listboxId}-opt-${clampedActiveIndex}`);
    activeOption?.scrollIntoView?.({ block: 'nearest' });
  }, [showMenu, clampedActiveIndex, listboxId]);

  // Anchor popover with `position: fixed` so modal-card or rail overflow never clips suggestions
  useLayoutEffect(() => {
    if (!showMenu) {
      setPopoverStyle(undefined);
      return;
    }
    const updatePosition = () => {
      const el = elRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vv = window.visualViewport;
      const vpHeight = vv ? vv.height : window.innerHeight;
      const vpTop = vv ? vv.offsetTop : 0;
      const spaceBelow = vpTop + vpHeight - rect.bottom - 10;
      const spaceAbove = rect.top - vpTop - 10;
      const openAbove = spaceBelow < 180 && spaceAbove > spaceBelow;
      const maxHeight = Math.max(120, Math.min(240, openAbove ? spaceAbove : spaceBelow));

      setPopoverStyle({
        left: `${Math.max(8, rect.left)}px`,
        width: `${Math.min(rect.width, window.innerWidth - 16)}px`,
        maxHeight: `${maxHeight}px`,
        ...(openAbove
          ? { bottom: `${Math.max(8, window.innerHeight - rect.top + 4)}px`, top: 'auto' }
          : { top: `${rect.bottom + 4}px`, bottom: 'auto' }),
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
  }, [showMenu, elRef, activeCount]);

  const liveAnnouncement =
    activeMode === 'mention'
      ? `${mentionSuggestions.length} mention ${mentionSuggestions.length === 1 ? 'suggestion' : 'suggestions'} available.`
      : activeMode === 'emoji'
        ? `${emojiSuggestions.length} emoji ${emojiSuggestions.length === 1 ? 'suggestion' : 'suggestions'} available.`
        : '';

  return (
    <div
      ref={containerRef}
      className="mention-field"
      onBlur={(e) => {
        if (!showMenu) return;
        const nextTarget = e.relatedTarget as Node | null;
        if (nextTarget && containerRef.current?.contains(nextTarget)) {
          return;
        }
        dismissMenu();
      }}
    >
      <textarea
        ref={elRef}
        id={id}
        className={className}
        style={style}
        placeholder={placeholder}
        value={value}
        maxLength={maxLength}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={showMenu}
        aria-haspopup="listbox"
        aria-autocomplete="list"
        aria-controls={showMenu ? listboxId : undefined}
        aria-activedescendant={showMenu ? `${listboxId}-opt-${clampedActiveIndex}` : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          syncCaret(e.target);
        }}
        onClick={(e) => syncCaret(e.currentTarget)}
        onKeyUp={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter' && e.key !== 'Tab' && e.key !== 'Escape') {
            syncCaret(e.currentTarget);
          }
        }}
        onKeyDown={(e) => {
          if (!showMenu) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex((i) => (i + 1) % activeCount);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((i) => (i - 1 + activeCount) % activeCount);
          } else if (e.key === 'Enter' || e.key === 'Tab') {
            if (!e.shiftKey && !e.metaKey && !e.ctrlKey) {
              if (activeMode === 'mention' && mentionSuggestions[clampedActiveIndex]) {
                e.preventDefault();
                e.stopPropagation();
                insertMentionSuggestion(mentionSuggestions[clampedActiveIndex]);
              } else if (activeMode === 'emoji' && emojiSuggestions[clampedActiveIndex]) {
                e.preventDefault();
                e.stopPropagation();
                insertEmojiSuggestion(emojiSuggestions[clampedActiveIndex]);
              }
            }
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            dismissMenu();
          }
        }}
      />

      {showMenu && (
        <ul
          ref={listboxRef}
          id={listboxId}
          role="listbox"
          tabIndex={0}
          className="mention-popover"
          style={popoverStyle}
          aria-label={activeMode === 'emoji' ? 'Emoji suggestions' : 'Mention suggestions'}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              dismissMenu();
              elRef.current?.focus();
            }
          }}
        >
          {activeMode === 'mention'
            ? mentionSuggestions.map((cand, idx) => {
                const relLabel =
                  cand.following && cand.followedBy
                    ? 'Mutual'
                    : cand.following
                      ? 'Following'
                      : cand.followedBy
                        ? 'Follows you'
                        : null;
                return (
                  <li
                    key={cand.account.id}
                    id={`${listboxId}-opt-${idx}`}
                    role="option"
                    aria-selected={idx === clampedActiveIndex}
                    className={`mention-option ${idx === clampedActiveIndex ? 'is-active' : ''}`}
                    onMouseDown={(e) => {
                      // Keep focus in textarea (especially important on mobile touch keyboards)
                      e.preventDefault();
                      insertMentionSuggestion(cand);
                    }}
                    onMouseEnter={() => setActiveIndex(idx)}
                  >
                    <img
                      src={cand.account.avatar_static || cand.account.avatar}
                      alt=""
                      className="avatar avatar-sm"
                      style={{ width: 28, height: 28 }}
                    />
                    <div className="mention-option-meta">
                      <div className="mention-option-name">
                        <AccountName
                          name={cand.account.display_name || cand.account.username}
                          emojis={cand.account.emojis}
                        />
                      </div>
                      <div className="mention-option-acct">@{cand.account.acct}</div>
                    </div>
                    {relLabel && <span className="mention-rel-pill">{relLabel}</span>}
                  </li>
                );
              })
            : emojiSuggestions.map((item, idx) => (
                <li
                  key={`${item.kind}:${item.shortcode}`}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={idx === clampedActiveIndex}
                  className={`mention-option ${idx === clampedActiveIndex ? 'is-active' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    insertEmojiSuggestion(item);
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                >
                  {item.kind === 'custom' ? (
                    <img
                      src={item.url}
                      alt=""
                      className="emoji-option-img"
                      loading="lazy"
                    />
                  ) : (
                    <span className="emoji-option-glyph" aria-hidden="true">
                      {item.emoji}
                    </span>
                  )}
                  <div className="mention-option-meta">
                    <div className="mention-option-name">:{item.shortcode}:</div>
                    <div className="mention-option-acct">
                      {item.kind === 'custom' ? item.category || 'Server emoji' : item.category}
                    </div>
                  </div>
                  {item.kind === 'custom' && <span className="mention-rel-pill">Server</span>}
                </li>
              ))}
        </ul>
      )}

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>
    </div>
  );
};
