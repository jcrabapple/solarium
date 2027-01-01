import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BellRing,
  Check,
  Clock,
  Flag,
  ListPlus,
  Mail,
  Pencil,
  Repeat2,
  ShieldBan,
  StickyNote,
  UserCheck,
  UserPlus,
  VolumeX,
  X,
} from 'lucide-react';
import type { Account, Relationship } from '../api/types';
import { useAppActions, useAppDirectory, useAppSession } from '../state/AppContext';
import { extractErrorMessage } from '../state/useAsyncViewState';
import { usePopoverDialog } from '../utils/usePopoverDialog';
import { ViewErrorState } from './ViewErrorState';
import '../styles/features/notifications-profile.css';

export { useProfileRelationship } from '../state/useProfileRelationship';
export type {
  UseProfileRelationshipOptions,
  UseProfileRelationshipResult,
} from '../state/useProfileRelationship';

export interface ProfilePrimaryActionsProps {
  account: Account;
  rel: Relationship;
  busy?: boolean;
  onToggleFollow: () => void | Promise<void>;
  compact?: boolean;
}

/**
 * Primary profile actions: Follow / Following / Requested toggle and Direct Message button.
 */
export const ProfilePrimaryActions: React.FC<ProfilePrimaryActionsProps> = ({
  account,
  rel,
  busy = false,
  onToggleFollow,
  compact = false,
}) => {
  const { openComposer } = useAppActions();
  const isFollowingOrRequested = Boolean(rel.following || rel.requested);

  return (
    <div style={{ display: 'flex', gap: compact ? 6 : 8, flexShrink: 0 }}>
      <button
        type="button"
        className={`btn btn-sm ${isFollowingOrRequested ? '' : 'btn-primary'} ${busy ? 'is-pending' : ''}`.trim()}
        disabled={busy}
        aria-busy={busy || undefined}
        title={
          rel.following
            ? `Unfollow @${account.acct}`
            : rel.requested
              ? `Cancel follow request to @${account.acct}`
              : `Follow @${account.acct}`
        }
        onClick={() => void onToggleFollow()}
      >
        {rel.following ? (
          <UserCheck size={14} aria-hidden="true" />
        ) : rel.requested ? (
          <Clock size={14} aria-hidden="true" />
        ) : (
          <UserPlus size={14} aria-hidden="true" />
        )}
        {rel.following ? 'Following' : rel.requested ? 'Requested' : 'Follow'}
      </button>
      <button
        type="button"
        className="btn btn-sm"
        title={`Send private message to @${account.acct}`}
        aria-label={`Send private message to @${account.username}`}
        onClick={() => openComposer({ directTo: account, initialVisibility: 'direct' })}
      >
        <Mail size={14} aria-hidden="true" />
        Message
      </button>
    </div>
  );
};

export interface ProfileRelationshipToolbarProps {
  account: Account;
  rel: Relationship;
  onRelChange: (next: Relationship) => void;
  onToggleMute: () => void | Promise<void>;
  onToggleBlock: () => void | Promise<void>;
  busy?: boolean;
  compact?: boolean;
}

/**
 * Shared profile relationship utility toolbar: Following-only controls plus Mute, Block, and Report.
 */
export const ProfileRelationshipToolbar: React.FC<ProfileRelationshipToolbarProps> = ({
  account,
  rel,
  onRelChange,
  onToggleMute,
  onToggleBlock,
  busy = false,
  compact = false,
}) => {
  const { openReportModal } = useAppActions();
  const iconSize = compact ? 14 : 15;

  return (
    <div
      className="profile-utility-bar"
      role="toolbar"
      aria-label={`Relationship controls for @${account.username}`}
    >
      {rel.following && (
        <div className="profile-utility-group">
          <ProfileFollowingActions
            account={account}
            rel={rel}
            onRelChange={onRelChange}
            compact={compact}
            showLabels
          />
        </div>
      )}
      <div className="profile-utility-mod">
        <button
          type="button"
          className="btn btn-sm btn-icon profile-util-icon"
          disabled={busy}
          aria-pressed={rel.muting}
          style={rel.muting ? { color: 'var(--fav-color)', borderColor: 'var(--fav-color)' } : undefined}
          title={rel.muting ? `Unmute @${account.acct}` : `Mute @${account.acct}`}
          aria-label={rel.muting ? `Unmute @${account.username}` : `Mute @${account.username}`}
          onClick={() => void onToggleMute()}
        >
          <VolumeX size={iconSize} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn btn-sm btn-icon profile-util-icon"
          disabled={busy}
          aria-pressed={rel.blocking}
          style={rel.blocking ? { color: 'var(--danger-color)', borderColor: 'var(--danger-color)' } : undefined}
          title={rel.blocking ? `Unblock @${account.acct}` : `Block @${account.acct}`}
          aria-label={rel.blocking ? `Unblock @${account.username}` : `Block @${account.username}`}
          onClick={() => void onToggleBlock()}
        >
          <ShieldBan size={iconSize} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn btn-sm btn-icon profile-util-icon"
          title={`Report @${account.acct}`}
          aria-label={`Report @${account.username}`}
          onClick={() => openReportModal({ account })}
        >
          <Flag size={iconSize} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

interface ProfileFollowingActionsProps {
  account: Account;
  rel: Relationship;
  onRelChange: (next: Relationship) => void;
  compact?: boolean;
  showLabels?: boolean;
}

/**
 * Following-only relationship controls: Notify Bell, Hide/Show Boosts, and List membership picker.
 */
export const ProfileFollowingActions: React.FC<ProfileFollowingActionsProps> = ({
  account,
  rel,
  onRelChange,
  compact = false,
  showLabels = false,
}) => {
  const { client } = useAppSession();
  const { lists } = useAppDirectory();
  const { navigate, closeInspector, bumpTimeline, announce } = useAppActions();
  const [busy, setBusy] = useState<string | null>(null);
  const [listsOpen, setListsOpen] = useState(false);
  const [memberListIds, setMemberListIds] = useState<Set<string>>(new Set());
  const [loadingLists, setLoadingLists] = useState(false);
  const [listsError, setListsError] = useState<string | null>(null);
  const listsSeqRef = useRef(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listsTriggerRef = useRef<HTMLButtonElement>(null);
  const listsPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listsSeqRef.current += 1;
    setListsOpen(false);
    setListsError(null);
  }, [account.id]);

  const loadAccountLists = useCallback(async () => {
    if (!client?.isAuthenticated) return;
    const seq = ++listsSeqRef.current;
    setLoadingLists(true);
    setListsError(null);
    try {
      const accLists = await client.getAccountLists(account.id);
      if (listsSeqRef.current !== seq) return;
      setMemberListIds(new Set(accLists.map((l) => l.id)));
    } catch (err) {
      if (listsSeqRef.current !== seq) return;
      setListsError(extractErrorMessage(err, 'Could not load list memberships'));
    } finally {
      if (listsSeqRef.current === seq) {
        setLoadingLists(false);
      }
    }
  }, [client, account.id]);

  const { closeAndRestoreFocus: closeListsPopover } = usePopoverDialog({
    open: listsOpen,
    onClose: () => setListsOpen(false),
    wrapperRef: wrapRef,
    popoverRef: listsPopoverRef,
    triggerRef: listsTriggerRef,
  });

  if (!client?.isAuthenticated || !rel.following) return null;

  const iconSize = compact ? 14 : 15;

  const handleToggleNotify = async () => {
    if (busy) return;
    setBusy('notify');
    try {
      const next = await client.followAccount(account.id, true, { notify: !rel.notifying });
      onRelChange(next);
      announce(
        next.notifying
          ? `Notifications turned on for @${account.acct}`
          : `Notifications turned off for @${account.acct}`,
      );
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not update post notifications');
    } finally {
      setBusy(null);
    }
  };

  const handleToggleReblogs = async () => {
    if (busy) return;
    setBusy('reblogs');
    try {
      const next = await client.followAccount(account.id, true, { reblogs: !rel.showing_reblogs });
      onRelChange(next);
      bumpTimeline();
      announce(
        next.showing_reblogs
          ? `Showing boosts from @${account.acct}`
          : `Hiding boosts from @${account.acct}`,
      );
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not update boost visibility');
    } finally {
      setBusy(null);
    }
  };

  const handleToggleEndorse = async () => {
    if (busy || typeof client.endorseAccount !== 'function') return;
    setBusy('endorse');
    try {
      const next = await client.endorseAccount(account.id, !rel.endorsed);
      onRelChange(next);
      announce(
        next.endorsed
          ? `Endorsed @${account.acct} on your profile`
          : `Removed endorsement for @${account.acct}`,
      );
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not update endorsement');
    } finally {
      setBusy(null);
    }
  };

  const handleOpenLists = async () => {
    const nextOpen = !listsOpen;
    setListsOpen(nextOpen);
    if (!nextOpen) {
      listsSeqRef.current += 1;
      return;
    }
    await loadAccountLists();
  };

  const handleToggleList = async (listId: string, listTitle: string) => {
    const inList = memberListIds.has(listId);
    setBusy(`list:${listId}`);
    try {
      if (inList) {
        await client.removeListAccounts(listId, [account.id]);
        setMemberListIds((prev) => {
          const next = new Set(prev);
          next.delete(listId);
          return next;
        });
        announce(`Removed @${account.username} from “${listTitle}”`);
      } else {
        await client.addListAccounts(listId, [account.id]);
        setMemberListIds((prev) => new Set(prev).add(listId));
        announce(`Added @${account.username} to “${listTitle}”`);
      }
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not update list membership');
    } finally {
      setBusy(null);
    }
  };

  const btnClass = showLabels ? 'btn btn-sm profile-util-btn' : 'btn btn-sm btn-icon';

  return (
    <>
      <button
        type="button"
        className={btnClass}
        disabled={busy === 'notify'}
        aria-pressed={rel.notifying}
        style={
          rel.notifying
            ? { color: 'var(--accent-text)', borderColor: 'var(--accent)', background: 'var(--accent-soft)' }
            : undefined
        }
        title={
          rel.notifying
            ? `Stop post notifications from @${account.acct}`
            : `Notify when @${account.acct} posts`
        }
        aria-label={
          rel.notifying
            ? `Stop post notifications from @${account.username}`
            : `Notify when @${account.username} posts`
        }
        onClick={() => void handleToggleNotify()}
      >
        {rel.notifying ? (
          <BellRing size={iconSize} aria-hidden="true" />
        ) : (
          <Bell size={iconSize} aria-hidden="true" />
        )}
        {showLabels && <span>{rel.notifying ? 'Notifying' : 'Notify'}</span>}
      </button>

      <button
        type="button"
        className={btnClass}
        disabled={busy === 'reblogs'}
        aria-pressed={!rel.showing_reblogs}
        style={
          !rel.showing_reblogs
            ? { color: 'var(--fav-color)', borderColor: 'var(--fav-color)' }
            : undefined
        }
        title={
          rel.showing_reblogs
            ? `Hide boosts from @${account.acct}`
            : `Boosts hidden — click to show boosts from @${account.acct}`
        }
        aria-label={
          rel.showing_reblogs
            ? `Hide boosts from @${account.username}`
            : `Show boosts from @${account.username}`
        }
        onClick={() => void handleToggleReblogs()}
      >
        <Repeat2
          size={iconSize}
          aria-hidden="true"
          style={!rel.showing_reblogs ? { opacity: 0.7 } : undefined}
        />
        {showLabels && <span>{rel.showing_reblogs ? 'Boosts' : 'No boosts'}</span>}
      </button>

      <button
        type="button"
        className={btnClass}
        disabled={busy === 'endorse'}
        aria-pressed={rel.endorsed}
        style={
          rel.endorsed
            ? { color: 'var(--accent-text)', borderColor: 'var(--accent)', background: 'var(--accent-soft)' }
            : undefined
        }
        title={
          rel.endorsed
            ? `Remove endorsement for @${account.acct}`
            : `Endorse @${account.acct} on your profile`
        }
        aria-label={
          rel.endorsed
            ? `Remove endorsement for @${account.username}`
            : `Endorse @${account.username}`
        }
        onClick={() => void handleToggleEndorse()}
      >
        <Award size={iconSize} aria-hidden="true" />
        {showLabels && <span>{rel.endorsed ? 'Endorsed' : 'Endorse'}</span>}
      </button>

      <div className={`list-picker-wrap ${showLabels ? 'align-left' : ''}`} ref={wrapRef}>
        <button
          ref={listsTriggerRef}
          type="button"
          className={btnClass}
          aria-haspopup="dialog"
          aria-expanded={listsOpen}
          title={`Add or remove @${account.acct} from lists`}
          aria-label={`Manage lists for @${account.username}`}
          onClick={() => void handleOpenLists()}
        >
          <ListPlus size={iconSize} aria-hidden="true" />
          {showLabels && <span>Lists</span>}
        </button>

        {listsOpen && (
          <div
            ref={listsPopoverRef}
            tabIndex={-1}
            className="list-picker-popover"
            role="dialog"
            aria-label={`Lists for @${account.username}`}
          >
            <div className="list-picker-header">
              <span>Add to Lists</span>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                style={{ width: 24, height: 24 }}
                aria-label="Close list picker"
                onClick={closeListsPopover}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
            {loadingLists ? (
              <div style={{ padding: '10px 8px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                Loading lists…
              </div>
            ) : listsError ? (
              <div style={{ padding: '6px' }}>
                <ViewErrorState
                  variant="banner"
                  compact
                  message={listsError}
                  onRetry={() => void loadAccountLists()}
                />
              </div>
            ) : lists.length === 0 ? (
              <div style={{ padding: '8px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                <div>No lists yet.</div>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ marginTop: 8, width: '100%' }}
                  onClick={() => {
                    setListsOpen(false);
                    closeInspector();
                    navigate({ view: 'lists' });
                  }}
                >
                  Create a list
                </button>
              </div>
            ) : (
              <div className="list-picker-items">
                {lists.map((list) => {
                  const checked = memberListIds.has(list.id);
                  return (
                    <label key={list.id} className="list-picker-item">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={busy === `list:${list.id}`}
                        onChange={() => void handleToggleList(list.id, list.title)}
                      />
                      <span className="list-picker-title">{list.title}</span>
                      {list.exclusive && <span className="cap-chip is-on">Exclusive</span>}
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
};

interface ProfilePrivateNoteProps {
  account: Account;
  rel: Relationship;
  onRelChange: (next: Relationship) => void;
}

/**
 * Private personal note attached to an account (`POST /api/v1/accounts/:id/note`).
 */
export const ProfilePrivateNote: React.FC<ProfilePrivateNoteProps> = ({
  account,
  rel,
  onRelChange,
}) => {
  const { client } = useAppSession();
  const { announce } = useAppActions();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(rel.note ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(rel.note ?? '');
    setEditing(false);
  }, [account.id, rel.note]);

  if (!client?.isAuthenticated) return null;

  const handleSave = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const next = await client.setAccountNote(account.id, draft.trim());
      onRelChange(next);
      setEditing(false);
      announce(next.note ? 'Saved private note' : 'Cleared private note');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not save private note');
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <form className="profile-note-box" onSubmit={handleSave}>
        <label
          htmlFor={`private-note-${account.id}`}
          className="profile-note-label"
        >
          <StickyNote size={13} aria-hidden="true" />
          Private note (only visible to you)
        </label>
        <textarea
          id={`private-note-${account.id}`}
          className="textarea"
          style={{ minHeight: 62, fontSize: '0.84rem', padding: '7px 9px' }}
          placeholder={`Add a private reminder about @${account.username}…`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={saving}
            onClick={() => {
              setDraft(rel.note ?? '');
              setEditing(false);
            }}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
            <Check size={13} aria-hidden="true" />
            {saving ? 'Saving…' : 'Save note'}
          </button>
        </div>
      </form>
    );
  }

  if (rel.note) {
    return (
      <div className="profile-note-box">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span className="profile-note-label">
            <StickyNote size={13} aria-hidden="true" />
            Private note
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ padding: '2px 7px', fontSize: '0.76rem' }}
            onClick={() => setEditing(true)}
          >
            <Pencil size={12} aria-hidden="true" />
            Edit
          </button>
        </div>
        <div style={{ fontSize: '0.84rem', color: 'var(--text-primary)', whiteSpace: 'pre-wrap' }}>
          {rel.note}
        </div>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 10 }}>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        style={{ padding: '4px 8px', fontSize: '0.78rem', color: 'var(--text-muted)' }}
        onClick={() => setEditing(true)}
      >
        <StickyNote size={13} aria-hidden="true" />
        Add private note
      </button>
    </div>
  );
};
