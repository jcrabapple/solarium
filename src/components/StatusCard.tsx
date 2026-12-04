import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CornerDownRight,
  ExternalLink,
  Globe,
  Hash,
  History,
  Link2,
  Lock,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Quote,
  Repeat2,
  ShieldBan,
  Star,
  Trash2,
  Unlock,
  VolumeX,
} from 'lucide-react';
import type { CustomEmoji, Status } from '../api/types';
import { formatCompactNumber, formatFullDate, formatRelativeTime, safeHostname } from '../utils/html';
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
  onStatusDelete?: (statusId: string) => void;
  onAccountHidden?: (accountId: string) => void;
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
  onStatusDelete,
  onAccountHidden,
  onSelect,
}) => {
  const {
    client,
    capabilities,
    currentAccount,
    prefs,
    navigate,
    openInspector,
    openComposer,
    bumpTimeline,
    announce,
  } = useApp();

  const boostedBy = status.reblog ? status.account : null;
  const actual = status.reblog ?? status;

  const [localStatus, setLocalStatus] = useState<Status>(actual);
  const [cwOpen, setCwOpen] = useState(prefs.autoExpandCW || !actual.spoiler_text);
  const filterTitle = getStatusFilterWarning(status);
  const [filterRevealed, setFilterRevealed] = useState(!filterTitle);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLocalStatus(status.reblog ?? status);
    setCwOpen(prefs.autoExpandCW || !(status.reblog ?? status).spoiler_text);
    setFilterRevealed(!getStatusFilterWarning(status));
  }, [status, prefs.autoExpandCW]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!menuWrapRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [menuOpen]);

  const syncUpdate = (updated: Status) => {
    const unwrapped = updated.reblog ?? updated;
    setLocalStatus(unwrapped);
    onStatusChange?.(status.reblog ? { ...status, reblog: unwrapped } : unwrapped);
  };

  const canInteract = Boolean(client?.isAuthenticated);
  const isOwnPost = Boolean(canInteract && currentAccount && currentAccount.id === localStatus.account.id);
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

  const handleCopyLink = async () => {
    setMenuOpen(false);
    const link = localStatus.url || localStatus.uri;
    try {
      await navigator.clipboard.writeText(link);
      announce('Copied post link');
    } catch {
      announce('Could not copy link');
    }
  };

  const handleEdit = () => {
    setMenuOpen(false);
    openComposer({ editStatus: localStatus });
  };

  const handleDelete = async () => {
    setMenuOpen(false);
    if (!client?.isAuthenticated) return;
    if (!window.confirm('Delete this post permanently?')) return;
    try {
      await client.deleteStatus(localStatus.id);
      onStatusDelete?.(localStatus.id);
      bumpTimeline();
      announce('Post deleted');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not delete post');
    }
  };

  const handleMuteAuthor = async () => {
    setMenuOpen(false);
    if (!client?.isAuthenticated) return;
    try {
      await client.muteAccount(localStatus.account.id, true);
      onAccountHidden?.(localStatus.account.id);
      announce(`Muted @${localStatus.account.acct}`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not mute account');
    }
  };

  const handleBlockAuthor = async () => {
    setMenuOpen(false);
    if (!client?.isAuthenticated) return;
    if (!window.confirm(`Block @${localStatus.account.acct}? You won’t see their posts or notifications.`)) return;
    try {
      await client.blockAccount(localStatus.account.id, true);
      onAccountHidden?.(localStatus.account.id);
      announce(`Blocked @${localStatus.account.acct}`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not block account');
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

  const openThread = () => {
    onSelect?.();
    openInspector({ kind: 'thread', statusId: localStatus.id });
  };

  return (
    <article
      className={`status-card ${compact ? 'is-compact' : ''} ${selected ? 'is-selected' : ''}`}
      tabIndex={0}
      onClick={openThread}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          openThread();
        }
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

                <span className="status-time" title={formatFullDate(localStatus.created_at)} onClick={(e) => e.stopPropagation()}>
                  <VisibilityIcon size={12} aria-label={`Visibility: ${localStatus.visibility}`} />
                  {localStatus.edited_at && (
                    <button
                      type="button"
                      className="btn-ghost"
                      title="View edit history"
                      aria-label="View post edit history"
                      style={{ padding: '1px 4px', borderRadius: 4, display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: '0.74rem' }}
                      onClick={() => openInspector({ kind: 'history', statusId: localStatus.id })}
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

                  <div className="status-menu-wrap" ref={menuWrapRef}>
                    <button
                      type="button"
                      className="status-menu-btn"
                      aria-label="More post actions"
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      onClick={() => setMenuOpen((v) => !v)}
                    >
                      <MoreHorizontal size={15} aria-hidden="true" />
                    </button>
                    {menuOpen && (
                      <div className="status-menu-popover" role="menu" aria-label="Post options">
                        <button type="button" role="menuitem" className="status-menu-item" onClick={() => void handleCopyLink()}>
                          <Link2 size={14} aria-hidden="true" />
                          <span>Copy link</span>
                        </button>
                        {localStatus.url && (
                          <a
                            href={localStatus.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            role="menuitem"
                            className="status-menu-item"
                            style={{ textDecoration: 'none' }}
                            onClick={() => setMenuOpen(false)}
                          >
                            <ExternalLink size={14} aria-hidden="true" />
                            <span>Open original</span>
                          </a>
                        )}
                        {isOwnPost && (
                          <>
                            <div className="status-menu-sep" role="separator" />
                            <button type="button" role="menuitem" className="status-menu-item" onClick={handleEdit}>
                              <Pencil size={14} aria-hidden="true" />
                              <span>Edit post</span>
                            </button>
                            <button type="button" role="menuitem" className="status-menu-item is-danger" onClick={() => void handleDelete()}>
                              <Trash2 size={14} aria-hidden="true" />
                              <span>Delete post</span>
                            </button>
                          </>
                        )}
                        {canInteract && !isOwnPost && (
                          <>
                            <div className="status-menu-sep" role="separator" />
                            <button type="button" role="menuitem" className="status-menu-item" onClick={() => void handleMuteAuthor()}>
                              <VolumeX size={14} aria-hidden="true" />
                              <span>Mute @{localStatus.account.username}</span>
                            </button>
                            <button type="button" role="menuitem" className="status-menu-item is-danger" onClick={() => void handleBlockAuthor()}>
                              <ShieldBan size={14} aria-hidden="true" />
                              <span>Block @{localStatus.account.username}</span>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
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
                <RichText
                  html={localStatus.content}
                  emojis={localStatus.emojis}
                  mentions={localStatus.mentions}
                />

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
                        {localStatus.card.provider_name || safeHostname(localStatus.card.url)}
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
