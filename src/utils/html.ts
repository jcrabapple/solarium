import DOMPurify from 'dompurify';
import type { CustomEmoji } from '../api/types';

function escapeAttr(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceEmojisInPlainText(text: string, emojiMap: Map<string, CustomEmoji>, pattern: RegExp): string {
  return text.replace(pattern, (match, code: string) => {
    const emoji = emojiMap.get(code);
    if (!emoji) return match;
    return `<img src="${escapeAttr(emoji.url)}" alt=":${escapeAttr(emoji.shortcode)}:" title=":${escapeAttr(emoji.shortcode)}:" class="custom-emoji" loading="lazy" />`;
  });
}

/**
 * Safely replaces `:shortcode:` custom emojis only inside text content,
 * never inside HTML tags or attributes (such as `href` or `title`).
 */
export function replaceCustomEmojis(html: string, emojis: CustomEmoji[] = []): string {
  if (!emojis.length || !html.includes(':')) return html;

  const emojiMap = new Map<string, CustomEmoji>();
  for (const e of emojis) {
    if (e.shortcode && e.url) emojiMap.set(e.shortcode, e);
  }
  if (emojiMap.size === 0) return html;

  const codeAlternation = Array.from(emojiMap.keys())
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|');
  const pattern = new RegExp(`:(${codeAlternation}):`, 'g');

  // Split around HTML tags so attributes (`<a href="https://example.com/:code:">`) are untouched
  const parts = html.split(/(<[^>]+>)/g);
  for (let i = 0; i < parts.length; i += 2) {
    if (parts[i] && parts[i].includes(':')) {
      parts[i] = replaceEmojisInPlainText(parts[i], emojiMap, pattern);
    }
  }
  return parts.join('');
}

export function sanitizeRichHtml(html: string, emojis: CustomEmoji[] = []): string {
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p',
      'br',
      'span',
      'a',
      'strong',
      'b',
      'em',
      'i',
      'u',
      'del',
      's',
      'code',
      'pre',
      'blockquote',
      'ul',
      'ol',
      'li',
      'img',
    ],
    ALLOWED_ATTR: ['href', 'class', 'rel', 'target', 'title', 'src', 'alt', 'loading'],
    ALLOW_DATA_ATTR: false,
  });
  return replaceCustomEmojis(clean, emojis);
}

export function htmlToPlainText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Counts characters using Mastodon's server rules:
 * - Every `http(s)://` URL counts as `reservedPerUrl` characters (default 23).
 * - Remote mentions `@user@domain.tld` count only `@user` toward the limit.
 */
export function countMastodonCharacters(text: string, reservedPerUrl = 23): number {
  if (!text) return 0;
  const placeholder = 'x'.repeat(Math.max(1, reservedPerUrl));
  const withNormalizedUrls = text.replace(/https?:\/\/[^\s<>()]+/gi, (match) => {
    const trailing = match.match(/[.,!?;:)\]]+$/)?.[0] ?? '';
    return placeholder + trailing;
  });
  const withNormalizedMentions = withNormalizedUrls.replace(
    /(^|[\s([{"'])(@[a-zA-Z0-9_.-]+)@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+/g,
    '$1$2',
  );
  return Array.from(withNormalizedMentions).length;
}

/**
 * Validates that an external URL uses an explicit `http:` or `https:` scheme.
 * Returns the trimmed URL string if valid, or `null` for non-HTTP schemes,
 * scheme-relative URLs, control characters, or malformed input.
 */
export function safeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? trimmed : null;
  } catch {
    return null;
  }
}

export function safeHostname(rawUrl: string | null | undefined): string {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return rawUrl.replace(/^https?:\/\//i, '').split('/')[0] || '';
  }
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const sec = Math.max(1, Math.floor(diffMs / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 14) return `${day}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatPostTimestamp(
  iso: string,
  mode: 'relative' | '24h' | '12h' = 'relative',
): string {
  if (mode === 'relative') return formatRelativeTime(iso);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: mode === '12h',
  });
}

export function formatFullDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function formatCompactNumber(num: number): string {
  if (num < 1000) return String(num);
  if (num < 1_000_000) return `${(num / 1000).toFixed(num >= 10_000 ? 0 : 1)}k`;
  return `${(num / 1_000_000).toFixed(1)}M`;
}
