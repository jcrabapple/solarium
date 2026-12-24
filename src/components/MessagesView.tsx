import React, { useEffect, useState } from 'react';
import { CheckCheck, Mail, MessageCircle, PenSquare, RefreshCw, Trash2 } from 'lucide-react';
import type { Conversation } from '../api/types';
import { useApp } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import { formatFullDate, formatRelativeTime, htmlToPlainText } from '../utils/html';
import { AccountName } from './RichText';
import { ViewErrorState } from './ViewErrorState';

export const MessagesView: React.FC = () => {
  const {
    client,
    openInspector,
    openComposer,
    setUnreadMessagesCount,
    timelineVersion,
    announce,
    confirm,
  } = useApp();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [nextMaxId, setNextMaxId] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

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
    if (!client?.isAuthenticated || !nextMaxId || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await client.getConversations({ max_id: nextMaxId, limit: 25 });
      setConversations((prev) => {
        const seen = new Set(prev.map((c) => c.id));
        return [...prev, ...page.items.filter((c) => !seen.has(c.id))];
      });
      setNextMaxId(page.nextMaxId);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to load older conversations');
    } finally {
      setLoadingMore(false);
    }
  };

  const handleMarkRead = async (conv: Conversation) => {
    if (!client?.isAuthenticated || !conv.unread) return;
    try {
      const updated = await client.markConversationRead(conv.id);
      setConversations((prev) =>
        prev.map((c) => (c.id === conv.id ? { ...c, unread: updated.unread } : c)),
      );
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not mark conversation read');
    }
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
  };

  const unreadCount = conversations.filter((c) => c.unread).length;

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 className="center-header-title">
            <Mail size={20} color="var(--accent-text)" aria-hidden="true" />
            Messages
          </h1>
          <div className="center-header-subtitle">
            Private direct conversations{unreadCount > 0 ? ` • ${unreadCount} unread` : ''}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Refresh messages"
            onClick={() => messagesState.retry()}
          >
            <RefreshCw size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => openComposer({ initialVisibility: 'direct' })}
          >
            <PenSquare size={14} aria-hidden="true" />
            New Message
          </button>
        </div>
      </header>

      {loading ? (
        <div className="empty-state" role="status">
          Loading private messages…
        </div>
      ) : messagesState.error && conversations.length === 0 ? (
        <ViewErrorState
          message={messagesState.error}
          onRetry={messagesState.retry}
        />
      ) : conversations.length === 0 ? (
        <div className="empty-state">
          <Mail size={28} style={{ opacity: 0.6, marginBottom: 8 }} aria-hidden="true" />
          <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>
            No private conversations yet
          </div>
          <div style={{ fontSize: '0.88rem', marginBottom: 14 }}>
            Direct messages on Mastodon are posts visible only to the @accounts mentioned in them.
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => openComposer({ initialVisibility: 'direct' })}
          >
            <PenSquare size={14} aria-hidden="true" />
            Start a private message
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
              const previewText = last
                ? last.spoiler_text
                  ? `CW: ${last.spoiler_text}`
                  : htmlToPlainText(last.content)
                : 'No messages available';
              const participants = conv.accounts;
              return (
                <li key={conv.id}>
                  <article
                    className={`conversation-row ${conv.unread ? 'is-unread' : ''}`}
                    tabIndex={0}
                  onClick={() => handleOpenConversation(conv)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      handleOpenConversation(conv);
                    }
                  }}
                >
                  <div className="conversation-avatars">
                    {participants.slice(0, 2).map((acc) => (
                      <button
                        key={acc.id}
                        type="button"
                        style={{ padding: 0, flexShrink: 0 }}
                        aria-label={`View profile of ${acc.display_name || acc.username}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openInspector({ kind: 'profile', accountId: acc.id });
                        }}
                      >
                        <img
                          src={acc.avatar_static || acc.avatar}
                          alt=""
                          className="avatar"
                        />
                      </button>
                    ))}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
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
                          <span className="status-handle" style={{ marginLeft: 6 }}>
                            @{participants[0].acct}
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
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
                            style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}
                          >
                            {formatRelativeTime(last.created_at)}
                          </time>
                        )}
                      </div>
                    </div>

                    <div className="conversation-preview">{previewText}</div>

                    <div className="conversation-actions" onClick={(e) => e.stopPropagation()}>
                      {last && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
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
                          className="btn btn-ghost btn-sm"
                          onClick={() => void handleMarkRead(conv)}
                        >
                          <CheckCheck size={13} aria-hidden="true" />
                          Mark read
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ marginLeft: 'auto', color: 'var(--text-muted)' }}
                        aria-label="Remove conversation from inbox"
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
            <div style={{ padding: 20, textAlign: 'center' }}>
              <button type="button" className="btn" disabled={loadingMore} onClick={() => void loadOlder()}>
                {loadingMore ? 'Loading older messages…' : 'Load older conversations'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
