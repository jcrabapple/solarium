import React, { useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CornerDownRight,
  Globe,
  Hash,
  History,
  Lock,
  Mail,
  MessageCircle,
  Quote,
  Repeat2,
  Star,
  Unlock,
} from 'lucide-react';
import type { CustomEmoji, Status } from '../api/types';
import { formatCompactNumber, formatFullDate, formatRelativeTime, htmlToPlainText } from '../utils/html';
import { getStatusFilterWarning } from '../utils/timeline';
import { useApp } from '../state/AppContext';
import { AccountName, RichText } from './RichText';
import { MediaGrid } from './MediaGrid';
import { PollCard } from './PollCard';
import { QuoteCard } from './QuoteCard';

interface StatusCardProps {
  status: Status;
  compact?: boolean;
  selected?: boolean;
  isOp?: boolean;
  replyingTo?: { label: string; emojis?: CustomEmoji[]; isOp?: boolean; onJump?: () => void } | null;
  hideTimelineReplyCue?: boolean;
  topicTags?: string[];
  onStatusChange?: (updated: Status) => void;
  onSelect?: () => void;
}

export const StatusCard: React.FC<StatusCardProps> = ({
  status,
  compact = false,
  selected = false,
  isOp = false,
  replyingTo = null,
  hideTimelineReplyCue = false,
  topicTags,
  onStatusChange,
  onSelect,
}) => {
  const { client, capabilities, prefs, navigate, openInspector, openComposer, announce } = useApp();

  const boostedBy = status.reblog ? status.account : null;
  const actual = status.reblog ?? status;

  const [localStatus, setLocalStatus] = useState<Status>(actual);
  const [cwOpen, setCwOpen] = useState(prefs.autoExpandCW || !actual.spoiler_text);
  const filterTitle = getStatusFilterWarning(status);
  const [filterRevealed, setFilterRevealed] = useState(!filterTitle);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Keep synced when prop status ID changes
  React.useEffect(() => {
    setLocalStatus(status.reblog ?? status);
    setCwOpen(prefs.autoExpandCW || !(status.reblog ?? status).spoiler_text);
    setFilterRevealed(!getStatusFilterWarning(status));
  }, [status, prefs.autoExpandCW]);

  const syncUpdate = (updated: Status) => {
    const unwrapped = updated.reblog ?? updated;
    setLocalStatus(unwrapped);
    onStatusChange?.(status.reblog ? { ...status, reblog: unwrapped } : unwrapped);
  };

  const canInteract = Boolean(client?.isAuthenticated);
  const canQuote =
    canInteract &&
    capabilities.quoteAuthoring &&
    localStatus.quote_approval?.current_user !== 'denied' &&
    localStatus.visibility !== 'private' &&
    localStatus.visibility !== 'direct';

  const handleFav = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!client?.isAuthenticated || busyAction) return;
    setBusyAction('fav');
    try {
      const next = await client.favouriteStatus(localStatus.id, !localStatus.favourited);
      syncUpdate(next);
      announce(next.favourited ? 'Favourited post' : 'Removed favourite', false);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to update favourite');
    } finally {
      setBusyAction(null);
    }
  };

  const handleBoost = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!client?.isAuthenticated || busyAction) return;
    setBusyAction('boost');
    try {
      const next = await client.reblogStatus(localStatus.id, !localStatus.reblogged);
      const actualNext = next.reblog ?? next;
      syncUpdate(actualNext);
      announce(actualNext.reblogged ? 'Boosted post' : 'Unboosted post', false);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to update boost');
    } finally {
      setBusyAction(null);
    }
  };

  const handleBookmark = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!client?.isAuthenticated || busyAction) return;
    setBusyAction('bookmark');
    try {
      const next = await client.bookmarkStatus(localStatus.id, !localStatus.bookmarked);
      syncUpdate(next);
      announce(next.bookmarked ? 'Saved to bookmarks' : 'Removed bookmark');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to update bookmark');
    } finally {
      setBusyAction(null);
    }
  };

  const VisibilityIcon =
    localStatus.visibility === 'private'
      ? Lock
      : localStatus.visibility === 'direct'
        ? Mail
        : localStatus.visibility === 'unlisted'
          ? Unlock
          : Globe;

  const ariaSummary = `${localStatus.account.display_name || localStatus.account.username}: ${htmlToPlainText(localStatus.content).slice(0, 120)}`;

  return (
    <article
      className={`status-card ${compact ? 'is-compact' : ''} ${selected ? 'is-selected' : ''}`}
      aria-label={ariaSummary}
      onClick={() => {
        onSelect?.();
        openInspector({ kind: 'thread', statusId: localStatus.id });
      }}
      style={{ cursor: 'pointer' }}
    >
      {topicTags && topicTags.length > 0 && (
        <div
          className="topic-reason-row"
          aria-label={`Matched topics: ${topicTags.map((t) => `#${t}`).join(', ')}`}
          onClick={(e) => e.stopPropagation()}
        >
          {topicTags.map((tag) => (
            <button
              key={tag}
              type="button"
              className="topic-reason-pill"
              onClick={() => navigate({ view: 'tag', tag })}
              title={`View #${tag} timeline`}
            >
              <Hash size={12} aria-hidden="true" />
              <span>{tag}</span>
            </button>
          ))}
        </div>
      )}

      {boostedBy && (
        <div className="status-context-row" style={{ color: 'var(--boost-color)' }}>
          <Repeat2 size={14} aria-hidden="true" />
          <span>
            <AccountName name={boostedBy.display_name || boostedBy.username} emojis={boostedBy.emojis} /> boosted
          </span>
        </div>
      )}

      {replyingTo && (
        <div className="status-context-row thread-parent-row" onClick={(e) => e.stopPropagation()}>
          <CornerDownRight size={13} aria-hidden="true" />
          {replyingTo.onJump ? (
            <button
              type="button"
              className="thread-parent-chip"
              onClick={replyingTo.onJump}
              title="Jump to parent post"
            >
              <span>
                Replying to <strong><AccountName name={replyingTo.label} emojis={replyingTo.emojis} /></strong>
              </span>
              {replyingTo.isOp && <span className="op-badge">OP</span>}
            </button>
          ) : (
            <span>
              Replying to <strong><AccountName name={replyingTo.label} emojis={replyingTo.emojis} /></strong>
              {replyingTo.isOp && <span className="op-badge" style={{ marginLeft: 5 }}>OP</span>}
            </span>
          )}
        </div>
      )}

      {!replyingTo && !hideTimelineReplyCue && !boostedBy && localStatus.in_reply_to_id && localStatus.mentions.length > 0 && (
        <div className="status-context-row">
          <CornerDownRight size={13} aria-hidden="true" />
          <span>
            Replying to @{localStatus.mentions[0].username}
            {localStatus.mentions.length > 1 ? ` and ${localStatus.mentions.length - 1} other${localStatus.mentions.length > 2 ? 's' : ''}` : ''}
          </span>
        </div>
      )}

      {!filterRevealed && filterTitle ? (
        <div className="filter-banner" onClick={(e) => e.stopPropagation()}>
          <span className="cw-label">
            <AlertTriangle size={16} aria-hidden="true" />
            Filtered: {filterTitle}
          </span>
          <button type="button" className="btn btn-sm" onClick={() => setFilterRevealed(true)}>
            Show anyway
          </button>
        </div>
      ) : (
        <>
          <div className="status-header">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openInspector({ kind: 'profile', accountId: localStatus.account.id });
              }}
              aria-label={`View profile of ${localStatus.account.display_name || localStatus.account.username}`}
              style={{ padding: 0, flexShrink: 0 }}
            >
              <img
                src={localStatus.account.avatar_static || localStatus.account.avatar}
                alt=""
                className={`avatar ${compact ? 'avatar-sm' : ''}`}
              />
            </button>

            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="status-author-line">
                <button
                  type="button"
                  className="status-author-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    openInspector({ kind: 'profile', accountId: localStatus.account.id });
                  }}
                >
                  <AccountName
                    name={localStatus.account.display_name || localStatus.account.username}
                    emojis={localStatus.account.emojis}
                  />
                </button>
                {isOp && <span className="op-badge">OP</span>}
                <span className="status-handle">@{localStatus.account.acct}</span>

                <span className="status-time" title={formatFullDate(localStatus.created_at)}>
                  <VisibilityIcon size={12} aria-label={`Visibility: ${localStatus.visibility}`} />
                  {localStatus.edited_at && (
                    <button
                      type="button"
                      className="btn-ghost"
                      title="View edit history"
                      aria-label="View post edit history"
                      style={{ padding: '1px 4px', borderRadius: 4, display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: '0.74rem' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        openInspector({ kind: 'history', statusId: localStatus.id });
                      }}
                    >
                      <History size={12} aria-hidden="true" />
                      Edited
                    </button>
                  )}
                  {localStatus.url ? (
                    <a
                      href={localStatus.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      style={{ color: 'inherit' }}
                      title={`Open original post • ${formatFullDate(localStatus.created_at)}`}
                    >
                      <time dateTime={localStatus.created_at}>
                        {formatRelativeTime(localStatus.created_at)}
                      </time>
                    </a>
                  ) : (
                    <time dateTime={localStatus.created_at}>
                      {formatRelativeTime(localStatus.created_at)}
                    </time>
                  )}
                </span>
              </div>
            </div>
          </div>

          <div className="status-body">
            {localStatus.spoiler_text && (
              <div className="cw-banner" onClick={(e) => e.stopPropagation()}>
                <span className="cw-label">
                  <AlertTriangle size={15} aria-hidden="true" />
                  <span>CW: {localStatus.spoiler_text}</span>
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-expanded={cwOpen}
                  onClick={() => setCwOpen((v) => !v)}
                >
                  {cwOpen ? 'Hide' : 'Show post'}
                </button>
              </div>
            )}

            {cwOpen && (
              <>
                <RichText html={localStatus.content} emojis={localStatus.emojis} />

                <MediaGrid
                  attachments={localStatus.media_attachments}
                  sensitive={localStatus.sensitive && !localStatus.spoiler_text}
                />

                {localStatus.poll && (
                  <PollCard
                    poll={localStatus.poll}
                    onUpdated={(poll) => syncUpdate({ ...localStatus, poll })}
                  />
                )}

                <QuoteCard quote={localStatus.quote} />

                {localStatus.card && !localStatus.quote && localStatus.media_attachments.length === 0 && (
                  <a
                    href={localStatus.card.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="preview-card"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {localStatus.card.image && (
                      <img src={localStatus.card.image} alt="" className="preview-card-img" loading="lazy" />
                    )}
                    <div className="preview-card-body">
                      <div className="preview-card-provider">
                        {localStatus.card.provider_name || new URL(localStatus.card.url).hostname}
                      </div>
                      <div className="preview-card-title">{localStatus.card.title}</div>
                      {localStatus.card.description && (
                        <div className="preview-card-desc">{localStatus.card.description}</div>
                      )}
                      {localStatus.card.authors && localStatus.card.authors.length > 0 && (
                        <div className="preview-card-authors">
                          <span>By {localStatus.card.authors.map((a) => a.name).join(', ')}</span>
                        </div>
                      )}
                    </div>
                  </a>
                )}
              </>
            )}

            <div className="status-actions" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="action-btn"
                disabled={!canInteract}
                aria-label={`Reply (${localStatus.replies_count})`}
                onClick={() => openComposer({ replyTo: localStatus })}
              >
                <MessageCircle size={19} aria-hidden="true" />
                <span>{formatCompactNumber(localStatus.replies_count)}</span>
              </button>

              <button
                type="button"
                className={`action-btn ${localStatus.reblogged ? 'is-boosted' : ''}`}
                disabled={!canInteract || localStatus.visibility === 'direct' || localStatus.visibility === 'private'}
                aria-pressed={Boolean(localStatus.reblogged)}
                aria-label={`Boost (${localStatus.reblogs_count})`}
                onClick={handleBoost}
              >
                <Repeat2 size={19} aria-hidden="true" />
                <span>{formatCompactNumber(localStatus.reblogs_count)}</span>
              </button>

              <button
                type="button"
                className={`action-btn ${localStatus.favourited ? 'is-faved' : ''}`}
                disabled={!canInteract}
                aria-pressed={Boolean(localStatus.favourited)}
                aria-label={`Favourite (${localStatus.favourites_count})`}
                onClick={handleFav}
              >
                <Star size={19} fill={localStatus.favourited ? 'currentColor' : 'none'} aria-hidden="true" />
                <span>{formatCompactNumber(localStatus.favourites_count)}</span>
              </button>

              {capabilities.quoteAuthoring && (
                <button
                  type="button"
                  className="action-btn"
                  disabled={!canQuote}
                  title={canQuote ? 'Quote this post (Mastodon 4.5+/5.0)' : 'Author disabled quotes on this post'}
                  aria-label="Quote post"
                  onClick={() => openComposer({ quoteStatus: localStatus })}
                >
                  <Quote size={18} aria-hidden="true" />
                  {typeof localStatus.quotes_count === 'number' && localStatus.quotes_count > 0 && (
                    <span>{formatCompactNumber(localStatus.quotes_count)}</span>
                  )}
                </button>
              )}

              <button
                type="button"
                className={`action-btn ${localStatus.bookmarked ? 'is-bookmarked' : ''}`}
                disabled={!canInteract}
                aria-pressed={Boolean(localStatus.bookmarked)}
                aria-label={localStatus.bookmarked ? 'Remove bookmark' : 'Bookmark post'}
                onClick={handleBookmark}
              >
                <Bookmark size={18} fill={localStatus.bookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
              </button>
            </div>
          </div>
        </>
      )}
    </article>
  );
};
