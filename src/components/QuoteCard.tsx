import React from 'react';
import { Lock, Quote as QuoteIcon, ShieldAlert } from 'lucide-react';
import type { Quote } from '../api/types';
import { formatRelativeTime } from '../utils/html';
import { AccountName, RichText } from './RichText';
import { useApp } from '../state/AppContext';

const STATE_MESSAGES: Record<string, string> = {
  pending: 'Quoted post is awaiting author approval.',
  revoked: 'The author removed this post from being quoted.',
  deleted: 'The quoted post was deleted.',
  unauthorized: 'Quoted post is not visible to your account.',
  blocked_account: 'Quoted post is from a blocked account.',
  blocked_domain: 'Quoted post is from a blocked server.',
  muted_account: 'Quoted post is from a muted account.',
  rejected: 'Quote request was declined by the author.',
};

interface QuoteCardProps {
  quote?: Quote | null;
}

export const QuoteCard: React.FC<QuoteCardProps> = ({ quote }) => {
  const { openInspector } = useApp();

  if (!quote) return null;

  if (quote.state !== 'accepted' || !quote.quoted_status) {
    const label = STATE_MESSAGES[quote.state] ?? 'Quoted post is unavailable.';
    const Icon = quote.state === 'revoked' || quote.state === 'blocked_account' ? ShieldAlert : Lock;
    return (
      <div className="quote-card-placeholder" role="note" aria-label={label}>
        <Icon size={15} aria-hidden="true" />
        <span>{label}</span>
      </div>
    );
  }

  const target = quote.quoted_status;
  const openQuoted = () => openInspector({ kind: 'thread', statusId: target.id });
  const authorLabel = target.account.display_name || target.account.username;

  return (
    <div
      className="quote-card"
      onClick={(e) => {
        e.stopPropagation();
        if ((e.target as HTMLElement).closest('a, button')) return;
        openQuoted();
      }}
      style={{ cursor: 'pointer' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, minWidth: 0 }}>
        <img
          src={target.account.avatar_static || target.account.avatar}
          alt=""
          className="avatar avatar-sm"
          style={{ width: 22, height: 22, borderRadius: 6 }}
        />
        <strong style={{ fontSize: '0.86rem' }}>
          <AccountName name={authorLabel} emojis={target.account.emojis} />
        </strong>
        <span className="status-handle" style={{ fontSize: '0.78rem' }}>@{target.account.acct}</span>
        <button
          type="button"
          className="quote-card-open-btn"
          aria-label={`Open quoted post by ${authorLabel}`}
          onClick={(e) => {
            e.stopPropagation();
            openQuoted();
          }}
        >
          <QuoteIcon size={12} aria-hidden="true" />
          <span>{formatRelativeTime(target.created_at)}</span>
        </button>
      </div>
      <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
        <RichText html={target.content} emojis={target.emojis} mentions={target.mentions} />
      </div>
      {target.media_attachments.length > 0 && (
        <div style={{ marginTop: 6, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          Includes {target.media_attachments.length} media attachment{target.media_attachments.length > 1 ? 's' : ''}
        </div>
      )}
    </div>
  );
};
