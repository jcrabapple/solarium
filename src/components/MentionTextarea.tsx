import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isAbortError } from '../api/client';
import type { Account, Tag } from '../api/types';
import { useAppActions, useAppDirectory, useAppSession, type MentionCandidate } from '../state/AppContext';
import {
  findActiveEmoji,
  getCachedStandardEmojis,
  loadStandardEmojis,
  rankEmojiCandidates,
  type EmojiSuggestion,
} from '../utils/emojiAutocomplete';
import {
  findActiveHashtag,
  formatHashtagUsage,
  mergeHashtagCandidates,
  rankHashtagCandidates,
  resolveHashtagInsertionName,
  type HashtagCandidate,
} from '../utils/hashtagAutocomplete';
import type { StandardEmoji } from '../utils/standardEmojis';
import { AccountName } from './RichText';
import '../styles/features/composer.css';

export { findActiveEmoji, rankEmojiCandidates, type ActiveEmojiQuery, type EmojiSuggestion } from '../utils/emojiAutocomplete';
export {
  findActiveHashtag,
  rankHashtagCandidates,
  type ActiveHashtag,
  type HashtagCandidate,
} from '../utils/hashtagAutocomplete';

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
  ariaDescribedBy?: string;
  ariaInvalid?: boolean;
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
  ariaDescribedBy,
  ariaInvalid,
}) => {
  const { client } = useAppSession();
  const { mentionDirectory, customEmojis = [], tagDirectory = [] } = useAppDirectory();
  const actions = useAppActions();
  const ensureCustomEmojis = actions?.ensureCustomEmojis;
  const ensureMentionDirectory = actions?.ensureMentionDirectory;
  const ensureTagDirectory = actions?.ensureTagDirectory;
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const elRef = inputRef ?? internalRef;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listboxRef = useRef<HTMLUListElement | null>(null);
  const listboxId = useId();

  const [caret, setCaret] = useState(value.length);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [remoteMatches, setRemoteMatches] = useState<Account[]>([]);
  const [remoteHashtagMatches, setRemoteHashtagMatches] = useState<Tag[]>([]);
  const [standardEmojis, setStandardEmojis] = useState<readonly StandardEmoji[]>(
    () => getCachedStandardEmojis() ?? [],
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties | undefined>(undefined);

  // In-memory per-session search cache so backspacing or repeated lookups are instant
  const searchCacheRef = useRef<Map<string, Account[]>>(new Map());
  const latestQueryRef = useRef<string>('');
  const hashtagSearchCacheRef = useRef<Map<string, Tag[]>>(new Map());
  const latestHashtagQueryRef = useRef<string>('');
  const pendingCaretRef = useRef<number | null>(null);
  const ensuredCustomEmojisForClientRef = useRef<object | null>(null);
  const ensuredMentionDirectoryForClientRef = useRef<object | null>(null);

  const requestMentionDirectory = () => {
    if (
      client?.isAuthenticated &&
      ensureMentionDirectory &&
      ensuredMentionDirectoryForClientRef.current !== client
    ) {
      ensuredMentionDirectoryForClientRef.current = client;
      void ensureMentionDirectory();
    }
  };
  const ensuredTagDirectoryForClientRef = useRef<object | null>(null);
  const attemptedTagDirectoryRef = useRef<{ client: object; tokenStart: number } | null>(null);

  useEffect(() => {
    hashtagSearchCacheRef.current.clear();
  }, [client]);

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

  // Lazily warm mention directory when the textarea is already focused on mount or an @mention is active
  useEffect(() => {
    if (
      client?.isAuthenticated &&
      ensureMentionDirectory &&
      ensuredMentionDirectoryForClientRef.current !== client &&
      (Boolean(activeMention) || document.activeElement === elRef.current)
    ) {
      ensuredMentionDirectoryForClientRef.current = client;
      void ensureMentionDirectory();
    }
  }, [activeMention, client, elRef, ensureMentionDirectory]);

  const activeHashtag = useMemo(() => {
    if (activeMention || activeEmoji) return null;
    const found = findActiveHashtag(value, caret);
    if (!found) return null;
    if (dismissedAt === found.start) return null;
    return found;
  }, [activeMention, activeEmoji, value, caret, dismissedAt]);

  // Lazily load followed + trending hashtag directory on the first '#' trigger per session
  useEffect(() => {
    if (!activeHashtag) {
      attemptedTagDirectoryRef.current = null;
      return;
    }
    if (!client || !ensureTagDirectory) return;
    if (ensuredTagDirectoryForClientRef.current === client) return;
    const attempted = attemptedTagDirectoryRef.current;
    if (
      attempted &&
      attempted.client === client &&
      attempted.tokenStart === activeHashtag.start
    ) {
      return;
    }
    attemptedTagDirectoryRef.current = { client, tokenStart: activeHashtag.start };
    void ensureTagDirectory()
      .then((result) => {
        // Only remember success for the session; an empty/failed directory stays retryable
        // on the next hashtag token.
        if (result.length > 0) {
          ensuredTagDirectoryForClientRef.current = client;
        }
      })
      .catch(() => {
        // Leave ensured unset so a later token can retry.
      });
  }, [activeHashtag, client, ensureTagDirectory]);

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

  // Debounced live Mastodon /api/v2/search?type=hashtags for 1+ chars
  useEffect(() => {
    if (!activeHashtag || !client) {
      setRemoteHashtagMatches([]);
      return;
    }
    const q = activeHashtag.query.trim().toLowerCase();
    if (q.length < 1) {
      setRemoteHashtagMatches([]);
      return;
    }

    const cached = hashtagSearchCacheRef.current.get(q);
    if (cached) {
      setRemoteHashtagMatches(cached);
      return;
    }

    // Drop results from the previous query immediately so stale tags never display
    // while debouncing or if the new search fails.
    setRemoteHashtagMatches([]);

    latestHashtagQueryRef.current = q;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await client.search(q, {
            type: 'hashtags',
            limit: 6,
            signal: controller.signal,
          });
          if (controller.signal.aborted || latestHashtagQueryRef.current !== q) return;
          const result = res?.hashtags ?? [];
          hashtagSearchCacheRef.current.set(q, result);
          setRemoteHashtagMatches(result);
        } catch (err) {
          if (controller.signal.aborted || isAbortError(err)) return;
          if (latestHashtagQueryRef.current === q) {
            setRemoteHashtagMatches([]);
          }
        }
      })();
    }, 130);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeHashtag?.query, client]);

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

  const hashtagSuggestions = useMemo(() => {
    if (!activeHashtag) return [];
    const merged = mergeHashtagCandidates(tagDirectory, remoteHashtagMatches);
    return rankHashtagCandidates(merged, activeHashtag.query, 7);
  }, [activeHashtag, tagDirectory, remoteHashtagMatches]);

  const activeMode: 'mention' | 'emoji' | 'hashtag' | null =
    activeMention && mentionSuggestions.length > 0
      ? 'mention'
      : activeEmoji && emojiSuggestions.length > 0
        ? 'emoji'
        : activeHashtag && hashtagSuggestions.length > 0
          ? 'hashtag'
          : null;

  const activeCount =
    activeMode === 'mention'
      ? mentionSuggestions.length
      : activeMode === 'emoji'
        ? emojiSuggestions.length
        : activeMode === 'hashtag'
          ? hashtagSuggestions.length
          : 0;

  useEffect(() => {
    setActiveIndex(0);
  }, [activeMode, activeMention?.query, activeEmoji?.query, activeEmoji?.closed, activeHashtag?.query, activeCount]);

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

  const insertHashtagSuggestion = (item: HashtagCandidate) => {
    if (!activeHashtag) return;
    const tagName = resolveHashtagInsertionName(item.name, activeHashtag.query);
    const inserted = `#${tagName} `;
    const nextValue = value.slice(0, activeHashtag.start) + inserted + value.slice(activeHashtag.end);
    const nextCaret = activeHashtag.start + inserted.length;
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
    const foundHashtag = foundMention || foundEmoji ? null : findActiveHashtag(el.value, pos);
    const foundStart = foundMention?.start ?? foundEmoji?.start ?? foundHashtag?.start ?? null;
    if (foundStart === null || foundStart !== dismissedAt) {
      setDismissedAt(null);
    }
  };

  const showMenu = activeMode !== null;
  const clampedActiveIndex = activeCount > 0 ? Math.min(activeIndex, activeCount - 1) : 0;

  const dismissMenu = () => {
    const tokenStart =
      activeMention?.start ?? activeEmoji?.start ?? activeHashtag?.start ?? null;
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
      const tokenStart =
        activeMention?.start ?? activeEmoji?.start ?? activeHashtag?.start ?? null;
      if (tokenStart !== null) setDismissedAt(tokenStart);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [showMenu, activeMention?.start, activeEmoji?.start, activeHashtag?.start]);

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

  const activeMentionSuggestion =
    activeMode === 'mention' ? mentionSuggestions[clampedActiveIndex] : undefined;
  const activeEmojiSuggestion =
    activeMode === 'emoji' ? emojiSuggestions[clampedActiveIndex] : undefined;
  const activeHashtagSuggestion =
    activeMode === 'hashtag' ? hashtagSuggestions[clampedActiveIndex] : undefined;
  const liveAnnouncement = activeMentionSuggestion
    ? `${mentionSuggestions.length} mention ${mentionSuggestions.length === 1 ? 'suggestion' : 'suggestions'} available.`
    : activeEmojiSuggestion
      ? `${emojiSuggestions.length} emoji ${emojiSuggestions.length === 1 ? 'suggestion' : 'suggestions'} available.`
      : activeHashtagSuggestion
        ? `${hashtagSuggestions.length} hashtag ${hashtagSuggestions.length === 1 ? 'suggestion' : 'suggestions'} available. #${activeHashtagSuggestion.name}${
            activeHashtagSuggestion.following
              ? ', Following'
              : activeHashtagSuggestion.trending
                ? ', Trending'
                : ''
          }, ${clampedActiveIndex + 1} of ${hashtagSuggestions.length}.`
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
        aria-describedby={ariaDescribedBy || undefined}
        aria-invalid={ariaInvalid || undefined}
        aria-expanded={showMenu}
        aria-haspopup="listbox"
        aria-autocomplete="list"
        aria-controls={showMenu ? listboxId : undefined}
        onFocus={() => requestMentionDirectory()}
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
          // Never hijack Enter/Tab/Arrow keys while an IME composition is active.
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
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
              } else if (activeMode === 'hashtag' && hashtagSuggestions[clampedActiveIndex]) {
                e.preventDefault();
                e.stopPropagation();
                insertHashtagSuggestion(hashtagSuggestions[clampedActiveIndex]);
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
          aria-label={
            activeMode === 'emoji'
              ? 'Emoji suggestions'
              : activeMode === 'hashtag'
                ? 'Hashtag suggestions'
                : 'Mention suggestions'
          }
          onKeyDown={(e) => {
            if (e.target !== listboxRef.current) return;
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              dismissMenu();
              elRef.current?.focus();
              return;
            }
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((i) => (i + 1) % activeCount);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((i) => (i - 1 + activeCount) % activeCount);
            } else if (e.key === 'Enter' || e.key === 'Tab') {
              if (e.shiftKey || e.metaKey || e.ctrlKey) return;
              if (activeMode === 'mention' && mentionSuggestions[clampedActiveIndex]) {
                e.preventDefault();
                e.stopPropagation();
                insertMentionSuggestion(mentionSuggestions[clampedActiveIndex]);
              } else if (activeMode === 'emoji' && emojiSuggestions[clampedActiveIndex]) {
                e.preventDefault();
                e.stopPropagation();
                insertEmojiSuggestion(emojiSuggestions[clampedActiveIndex]);
              } else if (activeMode === 'hashtag' && hashtagSuggestions[clampedActiveIndex]) {
                e.preventDefault();
                e.stopPropagation();
                insertHashtagSuggestion(hashtagSuggestions[clampedActiveIndex]);
              }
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
            : activeMode === 'emoji'
              ? emojiSuggestions.map((item, idx) => (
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
                      </div>                    </div>
                    {item.kind === 'custom' && <span className="mention-rel-pill">Server</span>}
                  </li>
                ))
              : hashtagSuggestions.map((item, idx) => {
                  const usageLabel = formatHashtagUsage(item.uses, item.accounts);
                  const sourceLabel = item.following
                    ? 'Following'
                    : item.trending
                      ? 'Trending'
                      : null;
                  return (
                    <li
                      key={item.name.toLowerCase()}
                      id={`${listboxId}-opt-${idx}`}
                      role="option"
                      aria-selected={idx === clampedActiveIndex}
                      className={`mention-option ${idx === clampedActiveIndex ? 'is-active' : ''}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        insertHashtagSuggestion(item);
                      }}
                      onMouseEnter={() => setActiveIndex(idx)}
                    >
                      <div className="mention-option-meta">
                        <div className="mention-option-name">#{item.name}</div>
                        {usageLabel && <div className="mention-option-acct">{usageLabel}</div>}
                      </div>
                      {sourceLabel && <span className="mention-rel-pill">{sourceLabel}</span>}
                    </li>
                  );
                })}
        </ul>
      )}

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>
    </div>
  );
};
