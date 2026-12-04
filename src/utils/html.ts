import DOMPurify from 'dompurify';
import type { CustomEmoji } from '../api/types';

function escapeAttr(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function replaceCustomEmojis(html: string, emojis: CustomEmoji[] = []): string {
  if (!emojis.length) return html;
  let result = html;
  for (const emoji of emojis) {
    const escapedCode = emoji.shortcode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`:${escapedCode}:`, 'g');
    const img = `<img src="${escapeAttr(emoji.url)}" alt=":${escapeAttr(emoji.shortcode)}:" title=":${escapeAttr(emoji.shortcode)}:" class="custom-emoji" loading="lazy" />`;
    result = result.replace(regex, img);
  }
  return result;
}

export function sanitizeRichHtml(html: string, emojis: CustomEmoji[] = []): string {
  const withEmojis = replaceCustomEmojis(html, emojis);
  const clean = DOMPurify.sanitize(withEmojis, {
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
  return clean;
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
