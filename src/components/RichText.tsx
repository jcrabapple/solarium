import React, { useMemo } from 'react';
import type { CustomEmoji } from '../api/types';
import { replaceCustomEmojis, sanitizeRichHtml } from '../utils/html';
import { useAppActions, useAppSession } from '../state/AppContext';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const AccountName: React.FC<{ name: string; emojis?: CustomEmoji[] }> = ({
  name,
  emojis = [],
}) => {
  const html = useMemo(() => {
    if (!emojis.length || !name.includes(':')) return null;
    return sanitizeRichHtml(replaceCustomEmojis(escapeHtml(name), emojis));
  }, [name, emojis]);

  if (!html) return <>{name}</>;
  return <span className="account-name-rich" dangerouslySetInnerHTML={{ __html: html }} />;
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

export const RichText: React.FC<RichTextProps> = ({ html, emojis = [], mentions = [], className = '' }) => {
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
