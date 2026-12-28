import type { CustomEmoji } from '../api/types';
import type { StandardEmoji } from './standardEmojis';

export interface ActiveEmojiQuery {
  /** Index of the opening `:` in the input string */
  start: number;
  /** Caret index (exclusive end of the active token) */
  end: number;
  /** Characters typed after the opening `:` (without any trailing `:`) */
  query: string;
  /** True when the user has already typed a closing `:` (e.g. `:joy:`) */
  closed: boolean;
}

export type EmojiSuggestion =
  | {
      kind: 'custom';
      shortcode: string;
      url: string;
      category?: string;
    }
  | {
      kind: 'unicode';
      shortcode: string;
      emoji: string;
      category: string;
    };

let cachedStandardEmojis: readonly StandardEmoji[] | null = null;
let standardEmojiPromise: Promise<readonly StandardEmoji[]> | null = null;

/**
 * Lazily loads the curated standard Unicode emoji catalog into a separate chunk
 * so the main entry bundle stays lean.
 */
export function loadStandardEmojis(): Promise<readonly StandardEmoji[]> {
  if (cachedStandardEmojis) {
    return Promise.resolve(cachedStandardEmojis);
  }
  if (!standardEmojiPromise) {
    standardEmojiPromise = import('./standardEmojis').then((mod) => {
      cachedStandardEmojis = mod.STANDARD_EMOJIS;
      return cachedStandardEmojis;
    });
  }
  return standardEmojiPromise;
}

export function getCachedStandardEmojis(): readonly StandardEmoji[] | null {
  return cachedStandardEmojis;
}

/**
 * Detects an active `:shortcode` (or closed `:shortcode:`) emoji query immediately before the caret.
 * Requires at least 2 characters after `:` and a leading boundary (start of text, whitespace, or opening punctuation)
 * so URLs (`https://`), times (`12:30`), and emoticons (`:)`) do not trigger false positives.
 */
export function findActiveEmoji(text: string, caret: number): ActiveEmojiQuery | null {
  const before = text.slice(0, caret);
  const match = before.match(/(^|[\s([{"']):([a-zA-Z0-9_+-]{2,32})(:?)$/);
  if (!match) return null;
  const query = match[2] ?? '';
  const closed = match[3] === ':';
  const start = caret - query.length - 1 - (closed ? 1 : 0);
  return { start, end: caret, query, closed };
}

export function rankEmojiCandidates(
  customEmojis: readonly CustomEmoji[],
  standardEmojis: readonly StandardEmoji[],
  rawQuery: string,
  closed = false,
  limit = 8,
): EmojiSuggestion[] {
  const q = rawQuery.trim().toLowerCase();
  if (q.length < 2) return [];

  const scored: Array<{ item: EmojiSuggestion; score: number }> = [];
  const seenKeys = new Set<string>();

  for (const em of customEmojis) {
    if (em.visible_in_picker === false || !em.shortcode) continue;
    const code = em.shortcode.toLowerCase();
    let score = 0;
    if (code === q) {
      score = 125;
    } else if (!closed && code.startsWith(q)) {
      score = 115;
    } else if (!closed && code.includes(q)) {
      score = 54;
    } else {
      continue;
    }
    const key = `custom:${code}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    scored.push({
      item: {
        kind: 'custom',
        shortcode: em.shortcode,
        url: em.static_url || em.url,
        category: em.category,
      },
      score,
    });
  }

  for (const em of standardEmojis) {
    const code = em.shortcode.toLowerCase();
    const keywords = em.keywords ?? [];
    let score = 0;
    if (code === q) {
      score = 120;
    } else if (keywords.some((kw) => kw === q)) {
      score = 112;
    } else if (!closed && code.startsWith(q)) {
      score = 100;
    } else if (!closed && keywords.some((kw) => kw.startsWith(q))) {
      score = 78;
    } else if (!closed && code.includes(q)) {
      score = 50;
    } else if (!closed && keywords.some((kw) => kw.includes(q))) {
      score = 32;
    } else {
      continue;
    }
    const key = `unicode:${code}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    scored.push({
      item: {
        kind: 'unicode',
        shortcode: em.shortcode,
        emoji: em.emoji,
        category: em.category,
      },
      score,
    });
  }

  scored.sort((a, b) => b.score - a.score || a.item.shortcode.localeCompare(b.item.shortcode));
  return scored.slice(0, limit).map((s) => s.item);
}
