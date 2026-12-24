import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart2,
  CalendarClock,
  Clock,
  FileText,
  Image as ImageIcon,
  Mail,
  MessageCircle,
  Quote,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import {
  deleteDraft,
  deleteDraftsForSession,
  listDrafts,
  type DraftRecord,
} from '../utils/drafts';
import { formatFullDate, formatRelativeTime } from '../utils/html';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';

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
  const {
    activeSession,
    client,
    draftsModalOpen,
    setDraftsModalOpen,
    openComposer,
    announce,
  } = useApp();
  const cardRef = useRef<HTMLDivElement>(null);

  const [items, setItems] = useState<DraftRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  useDialogFocusTrap(draftsModalOpen, cardRef);

  const sessionId = activeSession?.id ?? null;

  const load = useCallback(async () => {
    if (!sessionId || !client?.isAuthenticated) {
      setItems([]);
      return;
    }
    setLoading(true);
    try {
      const records = await listDrafts(sessionId);
      setItems(records);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to load drafts');
    } finally {
      setLoading(false);
    }
  }, [sessionId, client?.isAuthenticated, announce]);

  useEffect(() => {
    if (draftsModalOpen) {
      setConfirmClearAll(false);
      void load();
    }
  }, [draftsModalOpen, load]);

  useEffect(() => {
    if (!draftsModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (confirmClearAll) {
          setConfirmClearAll(false);
        } else {
          setDraftsModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [draftsModalOpen, confirmClearAll, setDraftsModalOpen]);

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
    setBusyId('__all__');
    try {
      await deleteDraftsForSession(sessionId);
      setItems([]);
      setConfirmClearAll(false);
      announce('All drafts cleared');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to clear drafts');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="modal-backdrop"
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
            {items.length > 0 && !confirmClearAll && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ color: 'var(--danger-color)' }}
                disabled={busyId === '__all__'}
                onClick={() => setConfirmClearAll(true)}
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

        {confirmClearAll && items.length > 0 && (
          <div className="alt-gate-banner" role="alert" style={{ marginBottom: 12 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>
              Delete all {items.length} saved {items.length === 1 ? 'draft' : 'drafts'} for this account?
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: 8 }}>
              This permanently removes local drafts for this account on this browser.
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setConfirmClearAll(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busyId === '__all__'}
                onClick={() => void handleClearAll()}
              >
                Delete all drafts
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="empty-state" role="status">
            Loading drafts…
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state" style={{ padding: '28px 12px' }}>
            No saved drafts for this account. Unfinished posts and replies are auto-saved here locally.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '60vh', overflowY: 'auto' }}>
            {items.map((item) => {
              const ctx = describeDraftContext(item);
              const pollOptionCount = item.poll
                ? item.poll.options.filter((o) => o.trim().length > 0).length
                : 0;
              const updatedIso = new Date(item.updatedAt).toISOString();
              return (
                <div key={item.id} className="profile-note-box" style={{ marginTop: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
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
                    {item.text.trim()
                      ? item.text.length > 260
                        ? `${item.text.slice(0, 260)}…`
                        : item.text
                      : item.media.length > 0
                        ? '(Media attachment)'
                        : pollOptionCount > 0
                          ? '(Poll draft)'
                          : '(Empty draft)'}
                  </div>

                  {(item.media.length > 0 || pollOptionCount > 0 || (item.scheduleOpen && item.scheduledAt)) && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {item.media.length > 0 && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <ImageIcon size={12} aria-hidden="true" />
                          {item.media.length} {item.media.length === 1 ? 'attachment' : 'attachments'}
                        </span>
                      )}
                      {pollOptionCount > 0 && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <BarChart2 size={12} aria-hidden="true" />
                          Poll ({pollOptionCount} {pollOptionCount === 1 ? 'option' : 'options'})
                        </span>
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
