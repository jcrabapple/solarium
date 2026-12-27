import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isAbortError } from '../api/client';
import type { Account } from '../api/types';
import { useAppCore, type MentionCandidate } from '../state/AppContext';
import { AccountName } from './RichText';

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
  const { client, mentionDirectory } = useAppCore();
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const elRef = inputRef ?? internalRef;
  const listboxId = useId();

  const [caret, setCaret] = useState(value.length);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [remoteMatches, setRemoteMatches] = useState<Account[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties | undefined>(undefined);

  // In-memory per-session search cache so backspacing or repeated lookups are instant
  const searchCacheRef = useRef<Map<string, Account[]>>(new Map());
  const latestQueryRef = useRef<string>('');
  const pendingCaretRef = useRef<number | null>(null);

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

  const suggestions = useMemo(() => {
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

  useEffect(() => {
    setActiveIndex(0);
  }, [activeMention?.query, suggestions.length]);

  const insertSuggestion = (candidate: MentionCandidate) => {
    if (!activeMention) return;
    const inserted = `@${candidate.account.acct} `;
    const nextValue = value.slice(0, activeMention.start) + inserted + value.slice(activeMention.end);
    const nextCaret = activeMention.start + inserted.length;
    pendingCaretRef.current = nextCaret;
    onChange(nextValue);
    setCaret(nextCaret);
    setDismissedAt(null);
  };

  const syncCaret = (el: HTMLTextAreaElement) => {
    const pos = el.selectionStart ?? el.value.length;
    setCaret(pos);
    const found = findActiveMention(el.value, pos);
    if (!found || found.start !== dismissedAt) {
      setDismissedAt(null);
    }
  };

  const showMenu = Boolean(activeMention && suggestions.length > 0);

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
  }, [showMenu, elRef, suggestions.length]);

  const activeSuggestion = showMenu ? suggestions[activeIndex] : undefined;
  const liveAnnouncement = activeSuggestion
    ? `${suggestions.length} mention ${suggestions.length === 1 ? 'suggestion' : 'suggestions'} available. ${
        activeSuggestion.account.display_name || activeSuggestion.account.username
      } (@${activeSuggestion.account.acct}), ${activeIndex + 1} of ${suggestions.length}.`
    : '';

  return (
    <div className="mention-field">
      <textarea
        ref={elRef}
        id={id}
        className={className}
        style={style}
        placeholder={placeholder}
        value={value}
        maxLength={maxLength}
        aria-label={ariaLabel}
        aria-controls={showMenu ? listboxId : undefined}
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
            setActiveIndex((i) => (i + 1) % suggestions.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((i) => (i - 1 + suggestions.length) % suggestions.length);
          } else if (e.key === 'Enter' || e.key === 'Tab') {
            if (!e.metaKey && !e.ctrlKey && suggestions[activeIndex]) {
              e.preventDefault();
              e.stopPropagation();
              insertSuggestion(suggestions[activeIndex]);
            }
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            if (activeMention) setDismissedAt(activeMention.start);
          }
        }}
      />

      {showMenu && (
        <ul
          id={listboxId}
          role="listbox"
          className="mention-popover"
          style={popoverStyle}
          aria-label="Mention suggestions"
        >
          {suggestions.map((cand, idx) => {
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
                aria-selected={idx === activeIndex}
                className={`mention-option ${idx === activeIndex ? 'is-active' : ''}`}
                onMouseDown={(e) => {
                  // Keep focus in textarea (especially important on mobile touch keyboards)
                  e.preventDefault();
                  insertSuggestion(cand);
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
          })}
        </ul>
      )}

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>
    </div>
  );
};
