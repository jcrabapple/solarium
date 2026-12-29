import React, { useMemo } from 'react';
import type { CustomEmoji } from '../api/types';
import { buildEmojiReplacementContext, sanitizeRichHtml } from '../utils/html';
import { useAppActions, useAppSession } from '../state/AppContext';

const EMPTY_EMOJIS: CustomEmoji[] = [];
const EMPTY_MENTIONS: MentionRef[] = [];

export const AccountName: React.FC<{ name: string; emojis?: CustomEmoji[] }> = ({
  name,
  emojis = EMPTY_EMOJIS,
}) => {
  const nodes = useMemo(() => {
    if (!emojis.length || !name.includes(':')) return null;
    const ctx = buildEmojiReplacementContext(emojis);
    if (!ctx) return null;

    ctx.pattern.lastIndex = 0;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let replaced = false;
    const parts: React.ReactNode[] = [];

    while ((match = ctx.pattern.exec(name)) !== null) {
      const code = match[1];
      const emoji = ctx.emojiMap.get(code);
      if (!emoji) continue;

      replaced = true;
      if (match.index > lastIndex) {
        parts.push(name.slice(lastIndex, match.index));
      }
      parts.push(
        <img
          key={`${emoji.shortcode}-${match.index}`}
          src={emoji.safeUrl}
          alt={`:${emoji.shortcode}:`}
          title={`:${emoji.shortcode}:`}
          className="custom-emoji"
          loading="lazy"
        />,
      );
      lastIndex = match.index + match[0].length;
    }

    if (!replaced) return null;
    if (lastIndex < name.length) {
      parts.push(name.slice(lastIndex));
    }
    return parts;
  }, [name, emojis]);

  if (!nodes) return <>{name}</>;
  return <span className="account-name-rich">{nodes}</span>;
};

interface MentionRef {
  id: string;
  username: string;
  url: string;
  acct: string;
}

interface RichTextProps {
  html: string;
  emojis?: CustomEmoji[];
  mentions?: MentionRef[];
  className?: string;
}

export const RichText: React.FC<RichTextProps> = ({
  html,
  emojis = EMPTY_EMOJIS,
  mentions = EMPTY_MENTIONS,
  className = '',
}) => {
  const { client } = useAppSession();
  const { navigate, openInspector } = useAppActions();
  const safeHtml = useMemo(() => sanitizeRichHtml(html, emojis), [html, emojis]);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const anchor = (e.target as HTMLElement).closest('a');
    if (!anchor) return;

    const href = anchor.getAttribute('href') ?? '';
    const isHashtag = anchor.classList.contains('hashtag') || href.startsWith('#tag-');
    if (isHashtag) {
      e.preventDefault();
      e.stopPropagation();
      const tag = (anchor.textContent ?? '').replace(/^#/, '').trim();
      if (tag) navigate({ view: 'tag', tag });
      return;
    }

    if (href.startsWith('#account-')) {
      e.preventDefault();
      e.stopPropagation();
      const id = href.replace('#account-', '');
      if (id) openInspector({ kind: 'profile', accountId: id });
      return;
    }

    const isMention =
      anchor.classList.contains('mention') ||
      anchor.classList.contains('u-url') ||
      Boolean(anchor.closest('.h-card'));

    if (isMention && !isHashtag) {
      const normalizedHref = href.replace(/\/+$/, '');
      const textHandle = (anchor.textContent ?? '').trim().replace(/^@/, '').toLowerCase();
      const matched = mentions.find(
        (m) =>
          m.url.replace(/\/+$/, '') === normalizedHref ||
          m.username.toLowerCase() === textHandle ||
          m.acct.toLowerCase() === textHandle,
      );
      if (matched) {
        e.preventDefault();
        e.stopPropagation();
        openInspector({ kind: 'profile', accountId: matched.id });
        return;
      }

      if (client && (href.startsWith('http://') || href.startsWith('https://'))) {
        e.preventDefault();
        e.stopPropagation();
        void client
          .search(href, { type: 'accounts', limit: 1 })
          .then((res) => {
            if (res.accounts[0]) {
              openInspector({ kind: 'profile', accountId: res.accounts[0].id });
            } else {
              window.open(href, '_blank', 'noopener,noreferrer');
            }
          })
          .catch(() => {
            window.open(href, '_blank', 'noopener,noreferrer');
          });
        return;
      }
    }

    if (href.startsWith('http://') || href.startsWith('https://')) {
      e.stopPropagation();
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer');
    }
  };

  return (
    <div
      className={`rich-content ${className}`.trim()}
      onClick={handleClick}
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
};
