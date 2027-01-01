import React, { useEffect, useState } from 'react';
import { CheckCheck, Mail, MessageCircle, PenSquare, RefreshCw, Trash2 } from 'lucide-react';
import type { Conversation } from '../api/types';
import { useAppActions, useAppNavigation, useAppSession } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import { usePendingActions } from '../state/usePendingActions';
import { formatFullDate, formatRelativeTime, htmlToPlainText } from '../utils/html';
import { AccountName } from './RichText';
import { Avatar } from './Avatar';
import { OfflineBanner } from './OfflineBanner';
import { CardSkeleton } from './Skeleton';
import { ViewErrorState } from './ViewErrorState';
import '../styles/features/messages.css';

export const MessagesView: React.FC = () => {
  const { client } = useAppSession();
  const { timelineVersion } = useAppNavigation();
  const {
    openInspector,
    openComposer,
    setUnreadMessagesCount,
    consumePrefetchedConversations,
    announce,
    confirm,
  } = useAppActions();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [nextMaxId, setNextMaxId] = useState<string | null>(null);
  const pending = usePendingActions();

  const isAuthenticated = Boolean(client?.isAuthenticated);

  useEffect(() => {
    if (!isAuthenticated) {
      setConversations([]);
      setNextMaxId(null);
    }
  }, [isAuthenticated]);

  const messagesState = useAsyncViewState(
    async () => {
      if (!client?.isAuthenticated) {
        return { items: [] as Conversation[], nextMaxId: null };
      }
      const prefetched = consumePrefetchedConversations?.();
      if (prefetched) {
        return prefetched;
      }
      return client.getConversations({ limit: 25 });
    },
    [client, timelineVersion],
    {
      enabled: isAuthenticated,
      fallbackError: 'Failed to load private messages',
      onSuccess: (page) => {
        setConversations(page.items);
        setNextMaxId(page.nextMaxId);
        setUnreadMessagesCount(page.items.filter((c) => c.unread).length);
      },
    },
  );

  const loading = messagesState.loading;

  useEffect(() => {
    if (!loading && !messagesState.error) {
      setUnreadMessagesCount(conversations.filter((c) => c.unread).length);
    }
  }, [conversations, loading, messagesState.error, setUnreadMessagesCount]);

  const loadOlder = async () => {
    if (!client?.isAuthenticated || !nextMaxId) return;
    await pending.run('load-older', async () => {
      try {
        const page = await client.getConversations({ max_id: nextMaxId, limit: 25 });
        setConversations((prev) => {
          const seen = new Set(prev.map((c) => c.id));
          return [...prev, ...page.items.filter((c) => !seen.has(c.id))];
        });
        setNextMaxId(page.nextMaxId);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Failed to load older conversations');
      }
    });
  };

  const handleMarkRead = async (conv: Conversation) => {
    if (!client?.isAuthenticated || !conv.unread) return;
    await pending.run(`mark-read:${conv.id}`, async () => {
      try {
        const updated = await client.markConversationRead(conv.id);
        setConversations((prev) =>
          prev.map((c) => (c.id === conv.id ? { ...c, unread: updated.unread } : c)),
        );
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Could not mark conversation read');
      }
    });
  };

  const handleOpenConversation = (conv: Conversation) => {
    if (conv.unread) {
      void handleMarkRead(conv);
    }
    if (conv.last_status) {
      openInspector({ kind: 'thread', statusId: conv.last_status.id });
    }
  };

  const handleDeleteConversation = async (conv: Conversation) => {
    if (!client?.isAuthenticated) return;
    await pending.run(`delete-conv:${conv.id}`, async () => {
      const confirmed = await confirm({
        title: 'Remove conversation?',
        description: 'Remove this conversation from your inbox? Individual posts won’t be deleted.',
        confirmLabel: 'Remove conversation',
        tone: 'danger',
      });
      if (!confirmed) return;
      try {
        await client.deleteConversation(conv.id);
        setConversations((prev) => prev.filter((c) => c.id !== conv.id));
        announce('Conversation removed from inbox');
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Could not remove conversation');
      }
    });
  };

  const unreadCount = conversations.filter((c) => c.unread).length;

  return (
    <div className="messages-view">
      <header className="center-header messages-header">
        <div className="messages-header-copy">
          <div className="messages-title-row">
            <h1 className="center-header-title">
              <Mail size={19} color="var(--accent-text)" aria-hidden="true" />
              Messages
            </h1>
            {unreadCount > 0 && (
              <span className="messages-unread-pill">{unreadCount} unread</span>
            )}
          </div>
          <div className="center-header-subtitle">Private conversations</div>
        </div>
        <div className="messages-header-actions">
          <button
            type="button"
            className="btn btn-icon messages-refresh-btn"
            aria-label="Refresh messages"
            title="Refresh messages"
            onClick={() => messagesState.retry()}
          >
            <RefreshCw size={15} className={loading ? 'spin-icon' : undefined} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm messages-compose-btn"
            onClick={() => openComposer({ initialVisibility: 'direct' })}
          >
            <PenSquare size={14} aria-hidden="true" />
            <span>New message</span>
          </button>
        </div>
      </header>

      <OfflineBanner />

      {loading ? (
        <CardSkeleton count={4} variant="row" showAvatar lines={2} label="Loading private messages" />
      ) : messagesState.error && conversations.length === 0 ? (
        <ViewErrorState
          message={messagesState.error}
          onRetry={messagesState.retry}
        />
      ) : conversations.length === 0 ? (
        <div className="empty-state messages-empty">
          <div className="messages-empty-icon" aria-hidden="true">
            <Mail size={24} />
          </div>
          <div className="messages-empty-title">No private conversations yet</div>
          <p className="messages-empty-copy">
            Direct messages on Mastodon are posts visible only to the @accounts mentioned in them.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm messages-compose-btn"
            onClick={() => openComposer({ initialVisibility: 'direct' })}
          >
            <PenSquare size={14} aria-hidden="true" />
            <span>Start a private message</span>
          </button>
        </div>
      ) : (
        <>
          {messagesState.error && (
            <ViewErrorState
              variant="banner"
              message={messagesState.error}
              onRetry={messagesState.retry}
            />
          )}
          <ul className="conversation-list" aria-label="Private conversations">
            {conversations.map((conv) => {
              const last = conv.last_status;
              const hasCw = Boolean(last?.spoiler_text);
              const previewText = last
                ? last.spoiler_text || htmlToPlainText(last.content)
                : 'No messages available';
              const participants = conv.accounts;
              const isGroup = participants.length > 1;
              const participantNames =
                participants.map((acc) => acc.display_name || acc.username).join(', ') || 'Unknown';
              const openConversationLabel = conv.unread
                ? `Open unread conversation with ${participantNames}`
                : `Open conversation with ${participantNames}`;
              return (
                <li key={conv.id}>
                  <article
                    className={`conversation-row stretched-card ${conv.unread ? 'is-unread' : ''}`.trim()}
                  >
                    <button
                      type="button"
                      className="stretched-card-trigger"
                      aria-label={openConversationLabel}
                      onClick={() => handleOpenConversation(conv)}
                    />
                    <div className={`conversation-avatars ${isGroup ? 'is-group' : ''}`}>
                      {participants.slice(0, 2).map((acc) => (
                        <button
                          key={acc.id}
                          type="button"
                          className="conversation-avatar-btn stretched-card-interactive"
                          aria-label={`View profile of ${acc.display_name || acc.username}`}
                          onClick={() => {
                            openInspector({ kind: 'profile', accountId: acc.id });
                          }}
                        >
                          <Avatar
                            src={acc.avatar_static || acc.avatar}
                            alt=""
                            className="avatar"
                          />
                        </button>
                      ))}
                    </div>

                    <div className="conversation-body">
                      <div className="conversation-header">
                        <div className="conversation-participants">
                          {participants.map((acc, idx) => (
                            <React.Fragment key={acc.id}>
                              {idx > 0 && ', '}
                              <AccountName
                                name={acc.display_name || acc.username}
                                emojis={acc.emojis}
                              />
                            </React.Fragment>
                          ))}
                          {participants.length === 1 && (
                            <span className="status-handle conversation-handle">
                              @{participants[0].acct}
                            </span>
                          )}
                        </div>

                        <div className="conversation-meta">
                          {conv.unread && (
                            <>
                              <span className="conversation-unread-dot" aria-hidden="true" />
                              <span className="sr-only">Unread</span>
                            </>
                          )}
                          {last && (
                            <time
                              dateTime={last.created_at}
                              title={formatFullDate(last.created_at)}
                              className="conversation-time"
                            >
                              {formatRelativeTime(last.created_at)}
                            </time>
                          )}
                        </div>
                      </div>

                      <div className="conversation-preview">
                        {hasCw && (
                          <span className="conversation-cw-badge">
                            <span className="sr-only">Content warning: </span>
                            Warning
                          </span>
                        )}
                        {previewText}
                      </div>

                      <div className="conversation-actions">
                        {last && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm conversation-action-btn"
                            onClick={() => {
                              if (conv.unread) void handleMarkRead(conv);
                              openComposer({ replyTo: last, initialVisibility: 'direct' });
                            }}
                          >
                            <MessageCircle size={13} aria-hidden="true" />
                            Reply
                          </button>
                        )}
                        {conv.unread && (
                          <button
                            type="button"
                            className={`btn btn-ghost btn-sm conversation-action-btn is-mark-read ${pending.isPending(`mark-read:${conv.id}`) ? 'is-pending' : ''}`.trim()}
                            disabled={pending.isPending(`mark-read:${conv.id}`)}
                            aria-busy={pending.isPending(`mark-read:${conv.id}`) || undefined}
                            onClick={() => void handleMarkRead(conv)}
                          >
                            <CheckCheck size={13} aria-hidden="true" />
                            Mark read
                          </button>
                        )}
                        <button
                          type="button"
                          className={`btn btn-ghost btn-sm conversation-action-btn is-remove ${pending.isPending(`delete-conv:${conv.id}`) ? 'is-pending' : ''}`.trim()}
                          aria-label="Remove conversation from inbox"
                          disabled={pending.isPending(`delete-conv:${conv.id}`)}
                          aria-busy={pending.isPending(`delete-conv:${conv.id}`) || undefined}
                          onClick={() => void handleDeleteConversation(conv)}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                          Remove
                        </button>
                      </div>
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>

          {nextMaxId && (
            <div className="messages-load-more">
              <button
                type="button"
                className={`btn ${pending.isPending('load-older') ? 'is-pending' : ''}`.trim()}
                disabled={pending.isPending('load-older')}
                aria-busy={pending.isPending('load-older') || undefined}
                onClick={() => void loadOlder()}
              >
                {pending.isPending('load-older') ? 'Loading older messages…' : 'Load older conversations'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
