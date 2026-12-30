import React, { useEffect, useRef, useState } from 'react';
import { CalendarClock, Clock, Trash2, X } from 'lucide-react';
import type { ScheduledStatus } from '../api/types';
import { useAppActions, useAppCore, useAppOverlays } from '../state/AppContext';
import { usePaginatedFeed } from '../state/usePaginatedFeed';
import { formatFullDate } from '../utils/html';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { CardSkeleton } from './Skeleton';
import { ViewErrorState } from './ViewErrorState';

function toLocalDateTimeValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const ScheduledPostsModal: React.FC = () => {
  const { client } = useAppCore();
  const { setScheduledModalOpen, announce, confirm } = useAppActions();
  const { scheduledModalOpen, confirmDialog } = useAppOverlays();
  const cardRef = useRef<HTMLDivElement>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAt, setEditAt] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  useDialogFocusTrap(scheduledModalOpen, cardRef);

  const scheduledFeed = usePaginatedFeed<ScheduledStatus, string | null>({
    scopeKey: scheduledModalOpen ? `${client?.instance ?? 'open'}:open` : 'closed',
    deps: [client],
    enabled: scheduledModalOpen && Boolean(client?.isAuthenticated),
    initialCursor: null,
    getItemKey: (item) => item.id,
    fallbackError: 'Failed to load scheduled posts',
    loadMoreFallbackError: 'Failed to load older scheduled posts',
    onRefreshStart: () => setEditingId(null),
    onError: (message, mode) => {
      if (mode === 'nextPage') {
        announce(message);
      }
    },
    fetchPage: async ({ mode, cursor, signal }) => {
      if (!client?.isAuthenticated) {
        return { items: [], hasMore: false, nextCursor: null };
      }
      const res = await client.getScheduledStatuses({
        ...(mode === 'nextPage' && cursor ? { max_id: cursor } : {}),
        signal,
      });
      return {
        items: res.items,
        hasMore: res.nextMaxId !== null,
        nextCursor: res.nextMaxId,
      };
    },
  });

  const items = scheduledFeed.items;
  const loading = scheduledFeed.loading;
  const loadingMore = scheduledFeed.loadingMore;
  const hasMore = scheduledFeed.hasMore;
  const loadError = scheduledFeed.initialError;
  const loadMoreError = scheduledFeed.loadMoreError;
  const setItems = scheduledFeed.setItems;

  useEffect(() => {
    if (!scheduledModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDialog) return;
        e.preventDefault();
        e.stopPropagation();
        setScheduledModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [scheduledModalOpen, confirmDialog, setScheduledModalOpen]);

  if (!scheduledModalOpen || !client?.isAuthenticated) return null;

  const handleReschedule = async (id: string) => {
    if (!editAt) return;
    const target = new Date(editAt);
    if (Number.isNaN(target.getTime()) || target.getTime() < Date.now() + 5 * 60_000) {
      announce('Scheduled time must be at least 5 minutes in the future.');
      return;
    }
    setBusyId(id);
    try {
      const updated = await client.updateScheduledStatus(id, target.toISOString());
      setItems((prev) => prev.map((s) => (s.id === id ? updated : s)));
      setEditingId(null);
      announce('Updated scheduled publish time');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to reschedule post');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (id: string) => {
    const confirmed = await confirm({
      title: 'Cancel scheduled post?',
      description: 'This scheduled post will be permanently deleted and will not be published.',
      confirmLabel: 'Delete scheduled post',
      tone: 'danger',
    });
    if (!confirmed) return;
    setBusyId(id);
    try {
      await client.deleteScheduledStatus(id);
      setItems((prev) => prev.filter((s) => s.id !== id));
      announce('Canceled scheduled post');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to cancel scheduled post');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="modal-backdrop queue-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scheduled-modal-title"
      onClick={() => setScheduledModalOpen(false)}
    >
      <div
        ref={cardRef}
        className="modal-card"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <h2 id="scheduled-modal-title" style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: 8 }}>
            <CalendarClock size={18} color="var(--accent-text)" aria-hidden="true" />
            <span>Scheduled Posts ({items.length})</span>
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close scheduled posts"
            onClick={() => setScheduledModalOpen(false)}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {loading ? (
          <CardSkeleton count={3} variant="card" lines={2} label="Loading scheduled posts" />
        ) : loadError ? (
          <ViewErrorState message={loadError} onRetry={() => void scheduledFeed.retry()} />
        ) : items.length === 0 ? (
          <div className="empty-state" style={{ padding: '28px 12px' }}>
            No scheduled posts queued. Use the Schedule toggle in the composer to queue a post.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '60vh', overflowY: 'auto' }}>
            {items.map((item) => {
              const text = String(item.params?.text ?? '');
              const cw = item.params?.spoiler_text ? String(item.params.spoiler_text) : '';
              const visibility = String(item.params?.visibility ?? 'public');
              return (
                <div key={item.id} className="profile-note-box" style={{ marginTop: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-text)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Clock size={13} aria-hidden="true" />
                      {formatFullDate(item.scheduled_at)}
                    </span>
                    <span className="cap-chip">{visibility}</span>
                  </div>
                  {cw && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--fav-color)', fontWeight: 600 }}>
                      CW: {cw}
                    </div>
                  )}
                  <div style={{ fontSize: '0.88rem', whiteSpace: 'pre-wrap' }}>
                    {text || '(Media attachment)'}
                  </div>
                  {item.media_attachments.length > 0 && (
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      {item.media_attachments.length} attachment{item.media_attachments.length > 1 ? 's' : ''}
                    </div>
                  )}

                  {editingId === item.id ? (
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
                      <input
                        type="datetime-local"
                        className="input"
                        style={{ width: 'auto', flex: 1 }}
                        aria-label="New publish date and time"
                        value={editAt}
                        onChange={(e) => setEditAt(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busyId === item.id}
                        onClick={() => void handleReschedule(item.id)}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 4 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setEditingId(item.id);
                          setEditAt(toLocalDateTimeValue(item.scheduled_at));
                        }}
                      >
                        Reschedule
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--danger-color)' }}
                        disabled={busyId === item.id}
                        onClick={() => void handleCancel(item.id)}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        Cancel post
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {loadMoreError && (
              <ViewErrorState
                variant="banner"
                compact
                message={loadMoreError}
                onRetry={() => void scheduledFeed.retry()}
              />
            )}
            {hasMore && (
              <div style={{ padding: '6px 0 2px', textAlign: 'center' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={loadingMore}
                  onClick={() => void scheduledFeed.loadMore()}
                >
                  {loadingMore ? 'Loading older scheduled posts…' : 'Load older scheduled posts'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
