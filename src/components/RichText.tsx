import React, { useMemo } from 'react';
import type { CustomEmoji } from '../api/types';
import { sanitizeRichHtml } from '../utils/html';
import { useApp } from '../state/AppContext';

interface RichTextProps {
  html: string;
  emojis?: CustomEmoji[];
  className?: string;
}

export const RichText: React.FC<RichTextProps> = ({ html, emojis = [], className = '' }) => {
  const { navigate, openInspector } = useApp();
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
