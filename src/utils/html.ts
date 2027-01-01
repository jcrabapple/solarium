import DOMPurify, { type Config as DOMPurifyConfig } from 'dompurify';
import type { CustomEmoji } from '../api/types';

const RICH_HTML_PURIFY_CONFIG = {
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
} satisfies DOMPurifyConfig;

const RAW_TEXT_PARENT_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'TITLE', 'NOSCRIPT', 'XMP']);

export interface ValidatedEmoji {
  shortcode: string;
  safeUrl: string;
}

export interface EmojiReplacementContext {
  emojiMap: Map<string, ValidatedEmoji>;
  pattern: RegExp;
}

const emojiContextCache = new WeakMap<CustomEmoji[], EmojiReplacementContext | null>();

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getSafeEmojiUrl(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function buildEmojiReplacementContext(
  emojis: CustomEmoji[],
): EmojiReplacementContext | null {
  if (!emojis.length) return null;
  if (emojiContextCache.has(emojis)) {
    return emojiContextCache.get(emojis) ?? null;
  }

  const emojiMap = new Map<string, ValidatedEmoji>();
  for (const e of emojis) {
    if (!e.shortcode || !e.url) continue;
    const safeUrl = getSafeEmojiUrl(e.url);
    if (!safeUrl) continue;
    emojiMap.set(e.shortcode, { shortcode: e.shortcode, safeUrl });
  }
  if (emojiMap.size === 0) {
    emojiContextCache.set(emojis, null);
    return null;
  }

  const codeAlternation = Array.from(emojiMap.keys())
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|');
  const pattern = new RegExp(`:(${codeAlternation}):`, 'g');
  const ctx: EmojiReplacementContext = { emojiMap, pattern };
  emojiContextCache.set(emojis, ctx);
  return ctx;
}

function replaceEmojisInDomRoot(
  root: ParentNode,
  doc: Document,
  emojiMap: Map<string, ValidatedEmoji>,
  pattern: RegExp,
): void {
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    if (current.nodeType === Node.TEXT_NODE) {
      const parentTag = current.parentElement?.tagName;
      if (!parentTag || !RAW_TEXT_PARENT_TAGS.has(parentTag)) {
        textNodes.push(current as Text);
      }
    }
    current = walker.nextNode();
  }

  for (const textNode of textNodes) {
    const text = textNode.nodeValue;
    if (!text || !text.includes(':')) continue;

    pattern.lastIndex = 0;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let replaced = false;
    const replacement = doc.createDocumentFragment();

    while ((match = pattern.exec(text)) !== null) {
      const code = match[1];
      const emoji = emojiMap.get(code);
      if (!emoji) continue;

      replaced = true;
      if (match.index > lastIndex) {
        replacement.appendChild(doc.createTextNode(text.slice(lastIndex, match.index)));
      }

      const img = doc.createElement('img');
      img.setAttribute('src', emoji.safeUrl);
      img.setAttribute('alt', `:${emoji.shortcode}:`);
      img.setAttribute('title', `:${emoji.shortcode}:`);
      img.setAttribute('class', 'custom-emoji');
      img.setAttribute('loading', 'lazy');
      replacement.appendChild(img);

      lastIndex = match.index + match[0].length;
    }

    if (replaced) {
      if (lastIndex < text.length) {
        replacement.appendChild(doc.createTextNode(text.slice(lastIndex)));
      }
      textNode.parentNode?.replaceChild(replacement, textNode);
    }
  }
}

/**
 * Safely replaces `:shortcode:` custom emojis only inside DOM text nodes,
 * never inside HTML tags or attributes (such as `href`, `title`, or `alt`),
 * and only for valid `http:`/`https:` emoji URLs.
 */
export function replaceCustomEmojis(html: string, emojis: CustomEmoji[] = []): string {
  if (!html || !emojis.length || !html.includes(':')) return html;

  const ctx = buildEmojiReplacementContext(emojis);
  if (!ctx) return html;

  const template = document.createElement('template');
  template.innerHTML = html;
  const doc = template.content.ownerDocument ?? document;
  replaceEmojisInDomRoot(template.content, doc, ctx.emojiMap, ctx.pattern);
  return template.innerHTML;
}

function normalizeAnchorElements(root: ParentNode): void {
  const anchors = root.querySelectorAll('a');
  for (const anchor of anchors) {
    const rawRel = anchor.getAttribute('rel') ?? '';
    const relTokens: string[] = [];
    const seenRel = new Set<string>();

    for (const token of rawRel.trim().split(/\s+/)) {
      if (!token) continue;
      const lower = token.toLowerCase();
      if (lower === 'opener' || seenRel.has(lower)) continue;
      seenRel.add(lower);
      relTokens.push(lower);
    }

    const rawHref = anchor.getAttribute('href')?.trim() ?? '';
    const isExternalHttp = safeExternalUrl(rawHref) !== null || /^https?:/i.test(rawHref);
    const rawTarget = anchor.getAttribute('target')?.trim() ?? '';
    const hasTarget = rawTarget.length > 0;

    if (hasTarget) {
      if (rawTarget.toLowerCase() === '_blank') {
        anchor.setAttribute('target', '_blank');
      } else {
        anchor.removeAttribute('target');
      }
    } else if (anchor.hasAttribute('target')) {
      anchor.removeAttribute('target');
    }

    if (hasTarget || isExternalHttp) {
      if (!seenRel.has('noopener')) {
        seenRel.add('noopener');
        relTokens.push('noopener');
      }
      if (!seenRel.has('noreferrer')) {
        seenRel.add('noreferrer');
        relTokens.push('noreferrer');
      }
    }

    if (relTokens.length > 0) {
      anchor.setAttribute('rel', relTokens.join(' '));
    } else if (anchor.hasAttribute('rel')) {
      anchor.removeAttribute('rel');
    }
  }
}

export function sanitizeRichHtml(html: string, emojis: CustomEmoji[] = []): string {
  if (!html) return '';

  const ctx =
    emojis.length && html.includes(':') ? buildEmojiReplacementContext(emojis) : null;

  const fragment = DOMPurify.sanitize(html, {
    ...RICH_HTML_PURIFY_CONFIG,
    RETURN_DOM_FRAGMENT: true,
  });
  if (!fragment) return '';

  const doc = fragment.ownerDocument ?? document;
  normalizeAnchorElements(fragment);
  if (ctx) {
    replaceEmojisInDomRoot(fragment, doc, ctx.emojiMap, ctx.pattern);
  }

  const container = doc.createElement('div');
  container.appendChild(fragment);
  return container.innerHTML;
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

const shortMonthDayFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});

const postTimestamp12hFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const postTimestamp24hFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: false,
});

const fullDateFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const ts = date.getTime();
  if (Number.isNaN(ts)) return 'Invalid Date';
  const diffMs = Date.now() - ts;
  const sec = Math.max(1, Math.floor(diffMs / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 14) return `${day}d`;
  return shortMonthDayFormatter.format(date);
}

export function formatPostTimestamp(
  iso: string,
  mode: 'relative' | '24h' | '12h' = 'relative',
): string {
  if (mode === 'relative') return formatRelativeTime(iso);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return (mode === '12h' ? postTimestamp12hFormatter : postTimestamp24hFormatter).format(d);
}

export function formatFullDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Invalid Date';
  return fullDateFormatter.format(d);
}

export function formatCompactNumber(num: number): string {
  if (num < 1000) return String(num);
  if (num < 1_000_000) return `${(num / 1000).toFixed(num >= 10_000 ? 0 : 1)}k`;
  return `${(num / 1_000_000).toFixed(1)}M`;
}
