import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Bookmark,
  CornerDownRight,
  ExternalLink,
  Filter,
  Flag,
  Globe,
  Hash,
  History,
  Languages,
  Link2,
  Lock,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Quote,
  Repeat2,
  RotateCcw,
  ShieldBan,
  Star,
  Trash2,
  Unlock,
  Users,
  VolumeX,
} from 'lucide-react';
import type { CustomEmoji, QuoteApprovalPolicy, Status, Translation } from '../api/types';
import { formatFullDate, formatPostTimestamp, htmlToPlainText, safeExternalUrl } from '../utils/html';
import type { DraftMediaItem } from '../utils/drafts';
import { derivePollExpiresIn } from '../utils/poll';
import { getStatusFilterWarning } from '../utils/timeline';
import {
  useAppActions,
  useAppDirectory,
  useAppPrefs,
  useAppSession,
} from '../state/AppContext';
import { usePendingActions } from '../state/usePendingActions';
import { useOptimisticStatusActions } from '../state/useOptimisticStatusActions';
import { AccountName, RichText } from './RichText';
import { Avatar } from './Avatar';
import { LinkPreviewCard } from './LinkPreviewCard';
import { MediaGrid } from './MediaGrid';
import { PollCard } from './PollCard';
import { QuoteCard } from './QuoteCard';
import { SemanticIcon } from './SemanticIcon';
import { StatusActionButton } from './StatusActionButton';

const ListeningPill = React.lazy(() =>
  import('./ListeningPill').then((m) => ({ default: m.ListeningPill })),
);

interface FollowingAwareListeningPillProps
  extends Omit<React.ComponentProps<typeof ListeningPill>, 'followingOnly' | 'isKnownFollowing'> {
  accountId: string;
  isOwnPost: boolean;
}

const FollowingAwareListeningPill: React.FC<FollowingAwareListeningPillProps> = React.memo(
  ({ accountId, isOwnPost, ...pillProps }) => {
    const { followingAccountIds } = useAppDirectory();
    const isKnownFollowing =
      isOwnPost || Boolean(followingAccountIds?.has(accountId)) ? true : undefined;
    return (
      <React.Suspense fallback={null}>
        <ListeningPill
          {...pillProps}
          followingOnly
          accountId={accountId}
          isKnownFollowing={isKnownFollowing}
        />
      </React.Suspense>
    );
  },
);
FollowingAwareListeningPill.displayName = 'FollowingAwareListeningPill';

interface StatusCardProps {
  status: Status;
  compact?: boolean;
  selected?: boolean;
  isOp?: boolean;
  replyingTo?: { label: string; emojis?: CustomEmoji[]; isOp?: boolean; onJump?: () => void } | null;
  hideTimelineReplyCue?: boolean;
  topicTags?: string[];
  remoteOrigin?: string | null;
  onResolveRemote?: (status: Status) => Promise<Status | null>;
  onReply?: (status: Status) => void;
  onStatusChange?: (updated: Status) => void;
  onStatusDelete?: (statusId: string) => void;
  onAccountHidden?: (accountId: string) => void;
  onSelect?: () => void;
  disclosureToggleSeq?: number;
}

const StatusCardInner: React.FC<StatusCardProps> = ({
  status,
  compact = false,
  selected = false,
  isOp = false,
  replyingTo = null,
  hideTimelineReplyCue = false,
  topicTags,
  remoteOrigin = null,
  onResolveRemote,
  onReply,
  onStatusChange,
  onStatusDelete,
  onAccountHidden,
  onSelect,
  disclosureToggleSeq = 0,
}) => {
  const {
    client,
    activeSession,
    capabilities,
    currentAccount,
    isOnline,
  } = useAppSession();
  const offline = isOnline === false;
  const { prefs } = useAppPrefs();
  const {
    navigate,
    openInspector,
    openComposer,
    openReportModal,
    openFilterPostModal,
    openGuestInteraction,
    notifyStatusMutation,
    announce,
    confirm,
  } = useAppActions();

  const boostedBy = status.reblog ? status.account : null;
  const actual = status.reblog ?? status;

  const [localStatus, setLocalStatus] = useState<Status>(actual);
  const [cwOpen, setCwOpen] = useState(prefs.autoExpandCW || !actual.spoiler_text);
  const [mediaRevealToggleSeq, setMediaRevealToggleSeq] = useState(0);
  const lastDisclosureToggleSeqRef = useRef(disclosureToggleSeq);
  const effectiveStatus = status.reblog ? { ...status, reblog: localStatus } : localStatus;
  const filterTitle = getStatusFilterWarning(effectiveStatus);
  const [filterRevealed, setFilterRevealed] = useState(!filterTitle);
  const pending = usePendingActions();
  const [menuOpen, setMenuOpen] = useState(false);
  const [translation, setTranslation] = useState<Translation | null>(null);
  const [translating, setTranslating] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuPopoverRef = useRef<HTMLDivElement>(null);

  const getEnabledMenuItems = (): HTMLElement[] => {
    if (!menuPopoverRef.current) return [];
    return Array.from(
      menuPopoverRef.current.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled]):not([aria-disabled="true"])',
      ),
    );
  };

  const closeMenuAndRestoreFocus = () => {
    setMenuOpen(false);
    menuButtonRef.current?.focus();
  };

  useEffect(() => {
    setLocalStatus(status.reblog ?? status);
    setCwOpen(prefs.autoExpandCW || !(status.reblog ?? status).spoiler_text);
    setFilterRevealed(!getStatusFilterWarning(status));
    setTranslation(null);
  }, [status, prefs.autoExpandCW]);

  useEffect(() => {
    if (disclosureToggleSeq === lastDisclosureToggleSeqRef.current) return;
    lastDisclosureToggleSeqRef.current = disclosureToggleSeq;
    if (disclosureToggleSeq <= 0) return;
    if (localStatus.spoiler_text) {
      setCwOpen((prev) => !prev);
    } else if (localStatus.sensitive && localStatus.media_attachments.length > 0) {
      setMediaRevealToggleSeq((prev) => prev + 1);
    }
  }, [disclosureToggleSeq, localStatus.spoiler_text, localStatus.sensitive, localStatus.media_attachments.length]);

  useEffect(() => {
    if (!menuOpen) return;
    getEnabledMenuItems()[0]?.focus();
    const onPointerDown = (e: MouseEvent) => {
      if (!menuWrapRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeMenuAndRestoreFocus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [menuOpen]);

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = getEnabledMenuItems();
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      closeMenuAndRestoreFocus();
      return;
    }
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % items.length;
      items[nextIndex]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      const nextIndex = currentIndex <= 0 ? items.length - 1 : currentIndex - 1;
      items[nextIndex]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      e.stopPropagation();
      items[items.length - 1]?.focus();
    }
  };

  const syncUpdate = (updated: Status) => {
    const unwrapped = updated.reblog ?? updated;
    setLocalStatus(unwrapped);
    const nextWrapped = status.reblog ? { ...status, reblog: unwrapped } : unwrapped;
    if (getStatusFilterWarning(nextWrapped)) {
      setFilterRevealed(false);
    }
    onStatusChange?.(nextWrapped);
    notifyStatusMutation?.({ type: 'updated', status: unwrapped });
  };

  const ensureLocalStatus = async (
    sourceStatus: Status = localStatus,
    skipLocalSync = false,
  ): Promise<Status | null> => {
    if (!remoteOrigin || !onResolveRemote) return sourceStatus;
    if (!client?.isAuthenticated) {
      announce(`Sign in to interact with or inspect posts from ${remoteOrigin}`);
      return null;
    }
    const resolved = await onResolveRemote(sourceStatus);
    if (!resolved) {
      announce(`Could not import post from ${remoteOrigin} — try opening the original link`);
      return null;
    }
    if (!skipLocalSync) setLocalStatus(resolved);
    return resolved;
  };

  const openAuthorProfile = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (remoteOrigin) {
      if (!client?.isAuthenticated) {
        announce(`Sign in to view profiles from ${remoteOrigin}`);
        return;
      }
      const resolved = await client.resolveAccount(localStatus.account.url || localStatus.account.acct);
      if (resolved) {
        openInspector({ kind: 'profile', accountId: resolved.id });
        return;
      }
      announce(`Could not resolve @${localStatus.account.acct} on your server`);
      return;
    }
    openInspector({ kind: 'profile', accountId: localStatus.account.id });
  };

  const canInteract = Boolean(client?.isAuthenticated);
  const isOwnPost = Boolean(canInteract && currentAccount && currentAccount.id === localStatus.account.id);
  const canTranslate = Boolean(client && capabilities.translation && localStatus.content.trim().length > 0);
  const preferredLang = (
    prefs.translationTargetLang ||
    currentAccount?.source?.language ||
    (typeof navigator !== 'undefined' ? navigator.language : 'en') ||
    'en'
  )
    .split('-')[0]
    .toLowerCase();
  const postLang = localStatus.language?.split('-')[0].toLowerCase() || null;
  const showInlineTranslate = Boolean(
    canTranslate &&
      !translation &&
      (prefs.alwaysOfferTranslate || (postLang && postLang !== preferredLang)),
  );
  const boostAllowed =
    localStatus.visibility !== 'direct' &&
    (localStatus.visibility !== 'private' || isOwnPost);
  const canBoost = canInteract && boostAllowed;
  const quoteApproval = localStatus.quote_approval;
  const quoteAllowed =
    capabilities.quoteAuthoring &&
    (canInteract
      ? quoteApproval?.current_user !== 'denied'
      : !quoteApproval ||
        quoteApproval.automatic.includes(localStatus.visibility) ||
        quoteApproval.manual.includes(localStatus.visibility)) &&
    localStatus.visibility !== 'private' &&
    localStatus.visibility !== 'direct';

  const { isPending, handleFav, performBoost, handleBoost, handleBookmark } =
    useOptimisticStatusActions({
      status: localStatus,
      client,
      syncUpdate,
      announce,
      pending,
      isOnline: !offline,
      resolveStatus: (sourceStatus) => ensureLocalStatus(sourceStatus, true),
      confirmBoost: prefs.confirmBeforeBoost
        ? (sourceStatus) =>
            confirm({
              title: 'Boost post?',
              description: `Boost this post by @${sourceStatus.account.acct} to your followers?`,
              confirmLabel: 'Boost post',
              tone: 'default',
            })
        : undefined,
      defaultBoostVisibility: prefs.defaultBoostVisibility,
    });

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

  const handleTranslate = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setMenuOpen(false);
    if (!client || !capabilities.translation || translating) return;
    if (translation) {
      setTranslation(null);
      return;
    }
    setTranslating(true);
    try {
      const target = await ensureLocalStatus();
      if (!target) return;
      const res = await client.translateStatus(target.id, preferredLang);
      setTranslation(res);
      announce(`Translated post from ${res.detected_source_language || 'detected language'}`, false);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Translation failed on this server');
    } finally {
      setTranslating(false);
    }
  };

  const handleToggleMuteConversation = async () => {
    setMenuOpen(false);
    if (!client?.isAuthenticated) return;
    await pending.run('mute-conv', async () => {
      try {
        const target = await ensureLocalStatus();
        if (!target) return;
        const next = await client.muteStatus(target.id, !target.muted);
        syncUpdate(next);
        announce(next.muted ? 'Conversation muted' : 'Conversation unmuted');
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Could not update conversation mute');
      }
    });
  };

  const handleDeleteAndRedraft = async () => {
    setMenuOpen(false);
    if (!client?.isAuthenticated) return;
    await pending.run('delete-redraft', async () => {
      const hadMedia = localStatus.media_attachments.length > 0;
      const confirmed = await confirm({
        title: 'Delete and redraft post?',
        description: 'Delete this post and re-open it in the composer as a new draft?',
        confirmLabel: 'Delete & redraft',
        tone: 'danger',
      });
      if (!confirmed) return;

      let draftText = htmlToPlainText(localStatus.content);
      let draftSpoiler = localStatus.spoiler_text ?? '';
      try {
        const src = await client.getStatusSource(localStatus.id);
        draftText = src.text;
        draftSpoiler = src.spoiler_text ?? '';
      } catch {
        // fall back to HTML-derived plain text
      }

      try {
        // Capture every metadata field from localStatus before DELETE so a malformed or
        // partial delete response can never discard the user's redraft context.
        const canPreserveMedia = capabilities.mediaRedraft;
        const replyToId = localStatus.in_reply_to_id ?? null;
        const quoteRef = localStatus.quote ?? null;
        let quoteStatus: Status | null = quoteRef?.quoted_status ?? null;
        const quoteStatusId = quoteStatus?.id ?? quoteRef?.quoted_status_id ?? null;
        const quoteApproval = localStatus.quote_approval ?? null;
        let quotePolicy: QuoteApprovalPolicy | undefined;
        if (quoteApproval) {
          const auto = quoteApproval.automatic;
          if (auto.includes('public')) quotePolicy = 'public';
          else if (auto.includes('followers')) quotePolicy = 'followers';
          else quotePolicy = 'nobody';
        }
        const pollData = localStatus.poll ?? null;
        const initialPoll = pollData
          ? {
              options: pollData.options.map((o) => o.title),
              multiple: pollData.multiple,
              expiresIn: derivePollExpiresIn(
                pollData.expires_at,
                localStatus.created_at,
                capabilities.minPollExpiration,
                capabilities.maxPollExpiration,
              ),
            }
          : null;
        const initialLanguage = localStatus.language || undefined;
        const initialSensitive = Boolean(localStatus.sensitive);
        const initialVisibility = localStatus.visibility;

        const deleted = canPreserveMedia
          ? await client.deleteStatus(localStatus.id, { deleteMedia: false })
          : await client.deleteStatus(localStatus.id);
        const returnedAttachments = Array.isArray(deleted?.media_attachments)
          ? deleted.media_attachments
          : [];
        const preservedMedia: DraftMediaItem[] = canPreserveMedia
          ? returnedAttachments.map((m) => ({
              id: m.id,
              type: m.type,
              previewUrl: m.preview_url || m.url || null,
              description: m.description ?? '',
              focus: m.meta?.focus ?? null,
              uploadedAt: Date.now(),
            }))
          : [];

        const redraftNotice =
          hadMedia && (!canPreserveMedia || preservedMedia.length === 0)
            ? 'This server did not preserve the original media attachments when deleting the post — re-attach them before publishing.'
            : hadMedia && preservedMedia.length < localStatus.media_attachments.length
              ? 'Some original media attachments could not be preserved by the server — check or re-attach missing media before publishing.'
              : null;

        let replyToStatus: Status | null = null;
        if (replyToId) {
          try {
            replyToStatus = await client.getStatus(replyToId);
          } catch {
            replyToStatus = null;
          }
        }

        if (!quoteStatus && quoteStatusId) {
          try {
            quoteStatus = await client.getStatus(quoteStatusId);
          } catch {
            quoteStatus = null;
          }
        }

        onStatusDelete?.(localStatus.id);
        notifyStatusMutation?.({ type: 'deleted', statusId: localStatus.id });
        openComposer({
          replyTo: replyToStatus,
          initialReplyToId: replyToId,
          quoteStatus,
          initialQuoteStatusId: quoteStatusId,
          initialText: draftText,
          initialSpoiler: draftSpoiler,
          initialShowCW: Boolean(draftSpoiler),
          initialVisibility,
          initialLanguage,
          initialSensitive,
          initialMedia: preservedMedia.length > 0 ? preservedMedia : undefined,
          initialQuotePolicy: quotePolicy,
          initialPoll,
          redraftNotice,
        });
        announce('Post deleted — ready to redraft');
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Could not delete post for redraft');
      }
    });
  };

  const handleDelete = async () => {
    setMenuOpen(false);
    if (!client?.isAuthenticated) return;
    await pending.run('delete', async () => {
      const confirmed = await confirm({
        title: 'Delete post?',
        description: 'This post will be permanently deleted and cannot be recovered.',
        confirmLabel: 'Delete post',
        tone: 'danger',
      });
      if (!confirmed) return;
      try {
        await client.deleteStatus(localStatus.id, { deleteMedia: true });
        onStatusDelete?.(localStatus.id);
        notifyStatusMutation?.({ type: 'deleted', statusId: localStatus.id });
        announce('Post deleted');
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Could not delete post');
      }
    });
  };

  const handleMuteAuthor = async () => {
    setMenuOpen(false);
    if (!client?.isAuthenticated) return;
    await pending.run('mute-author', async () => {
      try {
        await client.muteAccount(localStatus.account.id, true, {
          notifications: prefs.defaultMuteNotifications,
          duration: prefs.defaultMuteDuration,
        });
        onAccountHidden?.(localStatus.account.id);
        notifyStatusMutation?.({ type: 'accountHidden', accountId: localStatus.account.id });
        announce(`Muted @${localStatus.account.acct}`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Could not mute account');
      }
    });
  };

  const handleBlockAuthor = async () => {
    setMenuOpen(false);
    if (!client?.isAuthenticated) return;
    await pending.run('block-author', async () => {
      const confirmed = await confirm({
        title: `Block @${localStatus.account.acct}?`,
        description: 'You won’t see their posts or notifications.',
        confirmLabel: 'Block account',
        tone: 'danger',
      });
      if (!confirmed) return;
      try {
        await client.blockAccount(localStatus.account.id, true);
        onAccountHidden?.(localStatus.account.id);
        notifyStatusMutation?.({ type: 'accountHidden', accountId: localStatus.account.id });
        announce(`Blocked @${localStatus.account.acct}`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Could not block account');
      }
    });
  };

  const VisibilityIcon =
    localStatus.visibility === 'private'
      ? Lock
      : localStatus.visibility === 'direct'
        ? Mail
        : localStatus.visibility === 'unlisted'
          ? Unlock
          : Globe;

  const openThread = async () => {
    onSelect?.();
    if (remoteOrigin && onResolveRemote) {
      const resolved = await ensureLocalStatus();
      if (resolved) {
        openInspector({ kind: 'thread', statusId: resolved.id });
      }
      return;
    }
    openInspector({ kind: 'thread', statusId: localStatus.id });
  };

  const authorLabel = localStatus.account.display_name || localStatus.account.username;
  const fullCreatedAt = formatFullDate(localStatus.created_at);

  return (
    <article
      className={`status-card stretched-card ${compact ? 'is-compact' : ''} ${selected ? 'is-selected' : ''}`.trim()}
    >
      <button
        type="button"
        className="stretched-card-trigger"
        aria-label={`Open thread by ${authorLabel} (@${localStatus.account.acct})`}
        onClick={() => void openThread()}
      />
      {topicTags && topicTags.length > 0 && (
        <div
          className="topic-reason-row"
          aria-label={`Matched topics: ${topicTags.map((t) => `#${t}`).join(', ')}`}
        >
          {topicTags.map((tag) => (
            <button
              key={tag}
              type="button"
              className="topic-reason-pill stretched-card-interactive"
              onClick={() => navigate({ view: 'tag', tag })}
              title={`View #${tag} timeline`}
            >
              <Hash size={12} aria-hidden="true" />
              <span>{tag}</span>
            </button>
          ))}
        </div>
      )}

      {remoteOrigin && (
        <div className="status-context-row" style={{ color: 'var(--accent-text)' }}>
          <Globe size={13} aria-hidden="true" />
          <span className="remote-origin-badge">Fetched from {remoteOrigin}</span>
        </div>
      )}

      {localStatus.muted && (
        <div className="status-context-row" style={{ color: 'var(--text-muted)' }}>
          <BellOff size={13} aria-hidden="true" />
          <span>Conversation muted</span>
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
        <div className="status-context-row thread-parent-row">
          <CornerDownRight size={13} aria-hidden="true" />
          {replyingTo.onJump ? (
            <button
              type="button"
              className="thread-parent-chip stretched-card-interactive"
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

      {!replyingTo && !hideTimelineReplyCue && !boostedBy && localStatus.in_reply_to_id && (
        <div className="status-context-row">
          <CornerDownRight size={13} aria-hidden="true" />
          <span>
            {(() => {
              if (localStatus.mentions.length > 0) {
                const primary =
                  (localStatus.in_reply_to_account_id
                    ? localStatus.mentions.find((m) => m.id === localStatus.in_reply_to_account_id)
                    : undefined) ?? localStatus.mentions[0];
                const others = localStatus.mentions.length - 1;
                return `Replying to @${primary.username}${others > 0 ? ` and ${others} other${others > 1 ? 's' : ''}` : ''}`;
              }
              if (
                localStatus.in_reply_to_account_id &&
                localStatus.in_reply_to_account_id === localStatus.account.id
              ) {
                return `Replying to @${localStatus.account.username}`;
              }
              return 'Replying to a post';
            })()}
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
              className="stretched-card-interactive"
              onClick={(e) => void openAuthorProfile(e)}
              aria-label={`View profile of ${localStatus.account.display_name || localStatus.account.username}`}
              style={{ padding: 0, flexShrink: 0 }}
            >
              <Avatar
                src={localStatus.account.avatar_static || localStatus.account.avatar}
                alt=""
                className={`avatar ${compact ? 'avatar-sm' : ''}`}
              />
            </button>

            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="status-author-line">
                <button
                  type="button"
                  className="status-author-btn stretched-card-interactive"
                  onClick={(e) => void openAuthorProfile(e)}
                >
                  <AccountName
                    name={localStatus.account.display_name || localStatus.account.username}
                    emojis={localStatus.account.emojis}
                  />
                </button>
                {isOp && <span className="op-badge">OP</span>}
                <span className="status-handle">@{localStatus.account.acct}</span>

                <span className="status-time" title={fullCreatedAt}>
                  <SemanticIcon icon={VisibilityIcon} size={12} label={`Visibility: ${localStatus.visibility}`} />
                  {localStatus.edited_at && (
                    <button
                      type="button"
                      className="btn-ghost status-edited-btn stretched-card-interactive"
                      title="View edit history"
                      onClick={() => openInspector({ kind: 'history', statusId: localStatus.id })}
                    >
                      <History size={12} aria-hidden="true" />
                      Edited<span className="sr-only">, view post edit history</span>
                    </button>
                  )}
                  {(() => {
                    const safeStatusUrl = safeExternalUrl(localStatus.url);
                    return safeStatusUrl ? (
                      <a
                        href={safeStatusUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="status-time-link stretched-card-interactive"
                        title={`Open original post • ${fullCreatedAt}`}
                      >
                        <time dateTime={localStatus.created_at}>
                          {formatPostTimestamp(localStatus.created_at, prefs.timeFormat)}
                        </time>
                      </a>
                    ) : (
                      <time dateTime={localStatus.created_at}>
                        {formatPostTimestamp(localStatus.created_at, prefs.timeFormat)}
                      </time>
                    );
                  })()}

                  <div className="status-menu-wrap" ref={menuWrapRef}>
                    <button
                      ref={menuButtonRef}
                      type="button"
                      className="status-menu-btn stretched-card-interactive"
                      aria-label="More post actions"
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      onClick={() => setMenuOpen((v) => !v)}
                      onKeyDown={(e) => {
                        if (!menuOpen && e.key === 'ArrowDown') {
                          e.preventDefault();
                          e.stopPropagation();
                          setMenuOpen(true);
                        }
                      }}
                    >
                      <MoreHorizontal size={15} aria-hidden="true" />
                    </button>
                    {menuOpen && (
                      <div
                        ref={menuPopoverRef}
                        className="status-menu-popover"
                        role="menu"
                        aria-label="Post options"
                        onKeyDown={handleMenuKeyDown}
                      >
                        <button type="button" role="menuitem" className="status-menu-item" onClick={() => void handleCopyLink()}>
                          <Link2 size={14} aria-hidden="true" />
                          <span>Copy link</span>
                        </button>
                        {(() => {
                          const safeStatusUrl = safeExternalUrl(localStatus.url);
                          return safeStatusUrl ? (
                            <a
                              href={safeStatusUrl}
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
                          ) : null;
                        })()}
                        <button
                          type="button"
                          role="menuitem"
                          className="status-menu-item"
                          onClick={async () => {
                            setMenuOpen(false);
                            const target = await ensureLocalStatus();
                            if (!target) return;
                            openInspector({ kind: 'reactions', statusId: target.id, tab: 'reblogs' });
                          }}
                        >
                          <Users size={14} aria-hidden="true" />
                          <span>Show reactions</span>
                        </button>
                        {canTranslate && (
                          <button
                            type="button"
                            role="menuitem"
                            className="status-menu-item"
                            onClick={() => void handleTranslate()}
                          >
                            <Languages size={14} aria-hidden="true" />
                            <span>{translation ? 'Show original' : 'Translate post'}</span>
                          </button>
                        )}
                        {canBoost && !localStatus.reblogged && (
                          <button
                            type="button"
                            role="menuitem"
                            className="status-menu-item"
                            onClick={() => {
                              setMenuOpen(false);
                              void performBoost('unlisted');
                            }}
                          >
                            <Repeat2 size={14} aria-hidden="true" />
                            <span>Boost as unlisted</span>
                          </button>
                        )}
                        {canInteract && (
                          <>
                            <button
                              type="button"
                              role="menuitem"
                              className={`status-menu-item ${isPending('mute-conv') ? 'is-pending' : ''}`.trim()}
                              disabled={isPending('mute-conv')}
                              aria-busy={isPending('mute-conv') || undefined}
                              onClick={() => void handleToggleMuteConversation()}
                            >
                              {localStatus.muted ? (
                                <Bell size={14} aria-hidden="true" />
                              ) : (
                                <BellOff size={14} aria-hidden="true" />
                              )}
                              <span>{localStatus.muted ? 'Unmute conversation' : 'Mute conversation'}</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="status-menu-item"
                              onClick={async () => {
                                setMenuOpen(false);
                                const target = await ensureLocalStatus();
                                if (!target) return;
                                openFilterPostModal({ status: target, onApplied: syncUpdate });
                              }}
                            >
                              <Filter size={14} aria-hidden="true" />
                              <span>Filter this post</span>
                            </button>
                          </>
                        )}
                        {isOwnPost && (
                          <>
                            <div className="status-menu-sep" role="separator" />
                            <button type="button" role="menuitem" className="status-menu-item" onClick={handleEdit}>
                              <Pencil size={14} aria-hidden="true" />
                              <span>Edit post</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className={`status-menu-item ${isPending('delete-redraft') ? 'is-pending' : ''}`.trim()}
                              disabled={isPending('delete-redraft') || isPending('delete')}
                              aria-busy={isPending('delete-redraft') || undefined}
                              onClick={() => void handleDeleteAndRedraft()}
                            >
                              <RotateCcw size={14} aria-hidden="true" />
                              <span>Delete &amp; redraft</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className={`status-menu-item is-danger ${isPending('delete') ? 'is-pending' : ''}`.trim()}
                              disabled={isPending('delete') || isPending('delete-redraft')}
                              aria-busy={isPending('delete') || undefined}
                              onClick={() => void handleDelete()}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                              <span>Delete post</span>
                            </button>
                          </>
                        )}
                        {canInteract && !isOwnPost && (
                          <>
                            <div className="status-menu-sep" role="separator" />
                            <button
                              type="button"
                              role="menuitem"
                              className={`status-menu-item ${isPending('mute-author') ? 'is-pending' : ''}`.trim()}
                              disabled={isPending('mute-author')}
                              aria-busy={isPending('mute-author') || undefined}
                              onClick={() => void handleMuteAuthor()}
                            >
                              <VolumeX size={14} aria-hidden="true" />
                              <span>Mute @{localStatus.account.username}</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className={`status-menu-item is-danger ${isPending('block-author') ? 'is-pending' : ''}`.trim()}
                              disabled={isPending('block-author')}
                              aria-busy={isPending('block-author') || undefined}
                              onClick={() => void handleBlockAuthor()}
                            >
                              <ShieldBan size={14} aria-hidden="true" />
                              <span>Block @{localStatus.account.username}</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="status-menu-item is-danger"
                              onClick={() => {
                                setMenuOpen(false);
                                openReportModal({ account: localStatus.account, status: localStatus });
                              }}
                            >
                              <Flag size={14} aria-hidden="true" />
                              <span>Report @{localStatus.account.username}…</span>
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
                  <span>Content warning: {localStatus.spoiler_text}</span>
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

                {showInlineTranslate && (
                  <div className="translate-trigger-row">
                    <button
                      type="button"
                      className="translate-trigger-btn stretched-card-interactive"
                      disabled={translating}
                      onClick={(e) => void handleTranslate(e)}
                    >
                      <Languages size={13} aria-hidden="true" />
                      <span>{translating ? 'Translating…' : 'Translate'}</span>
                    </button>
                  </div>
                )}

                {translation && (
                  <div className="translation-box" onClick={(e) => e.stopPropagation()}>
                    <div className="translation-header">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <Languages size={13} aria-hidden="true" />
                        Translated from {(translation.detected_source_language || 'auto').toUpperCase()} via{' '}
                        {translation.provider}
                      </span>
                      <button
                        type="button"
                        className="translate-trigger-btn"
                        onClick={() => setTranslation(null)}
                      >
                        Show original
                      </button>
                    </div>
                    {translation.spoiler_text && (
                      <div style={{ fontSize: '0.82rem', fontWeight: 700, marginBottom: 4 }}>
                        Content warning: {translation.spoiler_text}
                      </div>
                    )}
                    <RichText
                      html={translation.content}
                      emojis={localStatus.emojis}
                      mentions={localStatus.mentions}
                    />
                    {translation.poll?.options && translation.poll.options.length > 0 && (
                      <ul className="translation-extra-list">
                        {translation.poll.options.map((opt, idx) => (
                          <li key={idx}>{opt.title}</li>
                        ))}
                      </ul>
                    )}
                    {translation.media_attachments && translation.media_attachments.some((m) => m.description) && (
                      <div className="translation-extra-list">
                        {translation.media_attachments
                          .filter((m) => m.description)
                          .map((m, idx) => (
                            <div key={m.id}>
                              <strong>ALT {idx + 1}:</strong> {m.description}
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )}

                <MediaGrid
                  attachments={localStatus.media_attachments}
                  sensitive={localStatus.sensitive && !localStatus.spoiler_text}
                  toggleRevealSeq={mediaRevealToggleSeq}
                />

                {localStatus.poll && (
                  <PollCard
                    poll={localStatus.poll}
                    onUpdated={(poll) => syncUpdate({ ...localStatus, poll })}
                  />
                )}

                <QuoteCard quote={localStatus.quote} />

                {localStatus.card && !localStatus.quote && localStatus.media_attachments.length === 0 && (
                  <LinkPreviewCard card={localStatus.card} stopPropagation />
                )}

                {prefs.fediscrobbleEnabled &&
                  prefs.fediscrobbleShowOnPosts &&
                  (prefs.fediscrobbleFollowingOnly ? (
                    <FollowingAwareListeningPill
                      fields={localStatus.account.fields}
                      note={localStatus.account.note}
                      timestamp={localStatus.created_at}
                      variant="post"
                      status={localStatus}
                      originalPostsOnly={prefs.fediscrobbleOriginalPostsOnly}
                      showArtwork={prefs.fediscrobbleShowArtwork}
                      requireVerified={prefs.fediscrobbleRequireVerified}
                      accountId={localStatus.account.id}
                      isOwnPost={isOwnPost}
                      sessionKey={activeSession?.id}
                      mastodonClient={client}
                    />
                  ) : (
                    <React.Suspense fallback={null}>
                      <ListeningPill
                        fields={localStatus.account.fields}
                        note={localStatus.account.note}
                        timestamp={localStatus.created_at}
                        variant="post"
                        status={localStatus}
                        originalPostsOnly={prefs.fediscrobbleOriginalPostsOnly}
                        showArtwork={prefs.fediscrobbleShowArtwork}
                        requireVerified={prefs.fediscrobbleRequireVerified}
                        followingOnly={false}
                        accountId={localStatus.account.id}
                        isKnownFollowing={undefined}
                        sessionKey={activeSession?.id}
                        mastodonClient={client}
                      />
                    </React.Suspense>
                  ))}
              </>
            )}

            <div className="status-actions">
              <StatusActionButton
                label="Reply"
                count={localStatus.replies_count}
                icon={<MessageCircle size={19} aria-hidden="true" />}
                onClick={async () => {
                  if (!canInteract) {
                    openGuestInteraction({ action: 'reply', status: localStatus });
                    return;
                  }
                  const target = await ensureLocalStatus();
                  if (!target) return;
                  if (onReply) {
                    onReply(target);
                  } else {
                    openInspector({ kind: 'thread', statusId: target.id, focusReply: true });
                  }
                }}
              />

              <StatusActionButton
                label="Boost"
                count={localStatus.reblogs_count}
                className={[
                  localStatus.reblogged ? 'is-boosted' : '',
                  canInteract && offline ? 'is-offline-guarded' : '',
                ]
                  .filter(Boolean)
                  .join(' ') || undefined}
                disabled={!boostAllowed}
                ariaDisabled={canInteract && offline}
                title={canInteract && offline ? 'Paused while offline' : undefined}
                pending={isPending('boost')}
                pressed={Boolean(localStatus.reblogged)}
                icon={<Repeat2 size={19} aria-hidden="true" />}
                onClick={
                  canInteract
                    ? handleBoost
                    : () => openGuestInteraction({ action: 'boost', status: localStatus })
                }
              />

              <StatusActionButton
                label="Favorite"
                count={localStatus.favourites_count}
                className={[
                  localStatus.favourited ? 'is-faved' : '',
                  canInteract && offline ? 'is-offline-guarded' : '',
                ]
                  .filter(Boolean)
                  .join(' ') || undefined}
                ariaDisabled={canInteract && offline}
                title={canInteract && offline ? 'Paused while offline' : undefined}
                pending={isPending('fav')}
                pressed={Boolean(localStatus.favourited)}
                icon={<Star size={19} fill={localStatus.favourited ? 'currentColor' : 'none'} aria-hidden="true" />}
                onClick={
                  canInteract
                    ? handleFav
                    : () => openGuestInteraction({ action: 'favourite', status: localStatus })
                }
              />

              {capabilities.quoteAuthoring && (
                <StatusActionButton
                  label="Quote"
                  count={localStatus.quotes_count}
                  hideZeroCount
                  disabled={!quoteAllowed}
                  title={
                    !quoteAllowed
                      ? 'Author disabled quotes on this post'
                      : canInteract
                        ? 'Quote this post'
                        : 'Sign in or interact to quote this post'
                  }
                  icon={<Quote size={18} aria-hidden="true" />}
                  onClick={async () => {
                    if (!canInteract) {
                      openGuestInteraction({ action: 'quote', status: localStatus });
                      return;
                    }
                    const target = await ensureLocalStatus();
                    if (target) openComposer({ quoteStatus: target });
                  }}
                />
              )}

              <button
                type="button"
                className={[
                  'action-btn',
                  localStatus.bookmarked ? 'is-bookmarked' : '',
                  isPending('bookmark') ? 'is-pending' : '',
                  canInteract && offline ? 'is-offline-guarded' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                disabled={isPending('bookmark')}
                aria-disabled={(canInteract && offline) || undefined}
                title={canInteract && offline ? 'Paused while offline' : undefined}
                aria-pressed={Boolean(localStatus.bookmarked)}
                aria-busy={isPending('bookmark') || undefined}
                aria-label={localStatus.bookmarked ? 'Remove bookmark' : 'Bookmark post'}
                onClick={
                  canInteract
                    ? handleBookmark
                    : () => openGuestInteraction({ action: 'bookmark', status: localStatus })
                }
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

export const StatusCard = React.memo(StatusCardInner);
StatusCard.displayName = 'StatusCard';
