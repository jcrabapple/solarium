import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart2,
  CalendarClock,
  Clock,
  FileText,
  Image as ImageIcon,
  Layers,
  Mail,
  MessageCircle,
  Quote,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useAppActions, useAppCore, useAppOverlays } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import {
  deleteDraft,
  deleteDraftsForSession,
  listDrafts,
  type DraftRecord,
} from '../utils/drafts';
import { formatFullDate, formatRelativeTime } from '../utils/html';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { CardSkeleton } from './Skeleton';
import { ViewErrorState } from './ViewErrorState';

function describeDraftContext(draft: DraftRecord): {
  label: string;
  icon: React.ReactNode;
} {
  if (draft.directTo) {
    return {
      label: `Direct to @${draft.directTo.acct}`,
      icon: <Mail size={12} aria-hidden="true" />,
    };
  }
  if (draft.quoteStatus) {
    return {
      label: `Quote @${draft.quoteStatus.acct}`,
      icon: <Quote size={12} aria-hidden="true" />,
    };
  }
  if (draft.replyTo) {
    return {
      label:
        draft.surface === 'inline-reply'
          ? `Thread reply to @${draft.replyTo.acct}`
          : `Reply to @${draft.replyTo.acct}`,
      icon: <MessageCircle size={12} aria-hidden="true" />,
    };
  }
  if (draft.surface === 'quick') {
    return {
      label: 'Quick Compose',
      icon: <FileText size={12} aria-hidden="true" />,
    };
  }
  return {
    label: 'New Post',
    icon: <FileText size={12} aria-hidden="true" />,
  };
}

export const DraftsModal: React.FC = () => {
  const { activeSession, client } = useAppCore();
  const { setDraftsModalOpen, openComposer, announce, confirm } = useAppActions();
  const { draftsModalOpen, confirmDialog } = useAppOverlays();
  const cardRef = useRef<HTMLDivElement>(null);

  const [busyId, setBusyId] = useState<string | null>(null);

  useDialogFocusTrap(draftsModalOpen, cardRef);

  const sessionId = activeSession?.id ?? null;

  const draftsState = useAsyncViewState<DraftRecord[]>(
    async () => {
      if (!sessionId || !client?.isAuthenticated) return [];
      return listDrafts(sessionId);
    },
    [sessionId, client?.isAuthenticated],
    {
      enabled: draftsModalOpen && Boolean(sessionId && client?.isAuthenticated),
      fallbackError: 'Failed to load drafts',
      initialData: [],
    },
  );

  const items = draftsState.data ?? [];
  const loading = draftsState.loading;
  const loadError = draftsState.error;
  const setItems = (next: DraftRecord[] | ((prev: DraftRecord[]) => DraftRecord[])) => {
    draftsState.setData((prev) => (typeof next === 'function' ? next(prev ?? []) : next));
  };

  useEffect(() => {
    if (!draftsModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDialog) return;
        e.preventDefault();
        e.stopPropagation();
        setDraftsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [draftsModalOpen, confirmDialog, setDraftsModalOpen]);

  if (!draftsModalOpen || !client?.isAuthenticated || !sessionId) return null;

  const handleRestore = (draft: DraftRecord) => {
    setDraftsModalOpen(false);
    openComposer({ draft });
  };

  const handleDelete = async (draftId: string) => {
    setBusyId(draftId);
    try {
      await deleteDraft(sessionId, draftId);
      setItems((prev) => prev.filter((item) => item.id !== draftId));
      announce('Draft deleted');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to delete draft');
    } finally {
      setBusyId(null);
    }
  };

  const handleClearAll = async () => {
    const confirmed = await confirm({
      title: `Delete all ${items.length} saved ${items.length === 1 ? 'draft' : 'drafts'}?`,
      description: 'This permanently removes local drafts for this account on this browser.',
      confirmLabel: 'Delete all drafts',
      tone: 'danger',
    });
    if (!confirmed) return;
    setBusyId('__all__');
    try {
      await deleteDraftsForSession(sessionId);
      setItems([]);
      announce('All drafts cleared');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to clear drafts');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="modal-backdrop queue-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drafts-modal-title"
      onClick={() => setDraftsModalOpen(false)}
    >
      <div
        ref={cardRef}
        className="modal-card"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 8 }}>
          <h2
            id="drafts-modal-title"
            style={{
              margin: 0,
              fontFamily: 'var(--font-display)',
              fontSize: '1.25rem',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <FileText size={18} color="var(--accent-text)" aria-hidden="true" />
            <span>Drafts ({items.length})</span>
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {items.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ color: 'var(--danger-color)' }}
                disabled={busyId === '__all__'}
                onClick={() => void handleClearAll()}
              >
                <Trash2 size={13} aria-hidden="true" />
                Clear all
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="Close drafts"
              onClick={() => setDraftsModalOpen(false)}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {loading ? (
          <CardSkeleton count={3} variant="card" lines={2} label="Loading drafts" />
        ) : loadError ? (
          <ViewErrorState message={loadError} onRetry={draftsState.retry} />
        ) : items.length === 0 ? (
          <div className="empty-state" style={{ padding: '28px 12px' }}>
            No saved drafts for this account. Unfinished posts and replies are auto-saved here locally.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '60vh', overflowY: 'auto' }}>
            {items.map((item) => {
              const ctx = describeDraftContext(item);
              const threadItems = Array.isArray(item.threadItems) && item.threadItems.length > 1
                ? item.threadItems
                : null;
              const segmentCount = threadItems ? threadItems.length : 1;
              const totalMediaCount = threadItems
                ? threadItems.reduce((sum, seg) => sum + seg.media.length, 0)
                : item.media.length;
              const pollOptionCount = item.poll
                ? item.poll.options.filter((o) => o.trim().length > 0).length
                : 0;
              const threadPollCount = threadItems
                ? threadItems.filter((seg) => seg.poll && seg.poll.options.some((o) => o.trim().length > 0)).length
                : 0;
              const previewText =
                item.text.trim() ||
                (threadItems?.find((seg) => seg.text.trim().length > 0)?.text ?? '');
              const updatedIso = new Date(item.updatedAt).toISOString();
              return (
                <div key={item.id} className="profile-note-box" style={{ marginTop: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span
                        style={{
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          color: 'var(--accent-text)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                        }}
                      >
                        {ctx.icon}
                        {ctx.label}
                      </span>
                      {segmentCount > 1 && (
                        <span className="cap-chip draft-thread-badge">
                          <Layers size={11} aria-hidden="true" />
                          Thread · {segmentCount} posts
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span
                        style={{
                          fontSize: '0.74rem',
                          color: 'var(--text-muted)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                        title={formatFullDate(updatedIso)}
                      >
                        <Clock size={12} aria-hidden="true" />
                        {formatRelativeTime(updatedIso)}
                      </span>
                      <span className="cap-chip">{item.visibility}</span>
                    </div>
                  </div>

                  {item.showCW && item.spoilerText.trim() && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--fav-color)', fontWeight: 600 }}>
                      CW: {item.spoilerText}
                    </div>
                  )}

                  {(item.replyTo?.snippet || item.quoteStatus?.snippet) && (
                    <div
                      style={{
                        fontSize: '0.76rem',
                        color: 'var(--text-muted)',
                        borderLeft: '2px solid var(--border-strong)',
                        paddingLeft: 8,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.replyTo?.snippet || item.quoteStatus?.snippet}
                    </div>
                  )}

                  <div style={{ fontSize: '0.88rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                    {previewText.trim()
                      ? previewText.length > 260
                        ? `${previewText.slice(0, 260)}…`
                        : previewText
                      : totalMediaCount > 0
                        ? '(Media attachment)'
                        : pollOptionCount > 0 || threadPollCount > 0
                          ? '(Poll draft)'
                          : '(Empty draft)'}
                  </div>

                  {(totalMediaCount > 0 || pollOptionCount > 0 || threadPollCount > 0 || (item.scheduleOpen && item.scheduledAt)) && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {totalMediaCount > 0 && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <ImageIcon size={12} aria-hidden="true" />
                          {totalMediaCount} {totalMediaCount === 1 ? 'attachment' : 'attachments'}
                        </span>
                      )}
                      {segmentCount > 1 ? (
                        threadPollCount > 0 && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <BarChart2 size={12} aria-hidden="true" />
                            {threadPollCount} {threadPollCount === 1 ? 'poll' : 'polls'}
                          </span>
                        )
                      ) : (
                        pollOptionCount > 0 && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <BarChart2 size={12} aria-hidden="true" />
                            Poll ({pollOptionCount} {pollOptionCount === 1 ? 'option' : 'options'})
                          </span>
                        )
                      )}
                      {item.scheduleOpen && item.scheduledAt && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <CalendarClock size={12} aria-hidden="true" />
                          Scheduled: {item.scheduledAt}
                        </span>
                      )}
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 4 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busyId === item.id || busyId === '__all__'}
                      onClick={() => handleRestore(item)}
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                      Restore
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--danger-color)' }}
                      disabled={busyId === item.id || busyId === '__all__'}
                      onClick={() => void handleDelete(item.id)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
