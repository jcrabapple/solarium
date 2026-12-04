import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FolderHeart,
  History,
  Maximize2,
  Send,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type { Account, CollectionWithAccounts, Relationship, Status, StatusContext, StatusEdit } from '../api/types';
import { useApp } from '../state/AppContext';
import { formatFullDate } from '../utils/html';
import { StatusCard } from './StatusCard';
import { RichText } from './RichText';

export const ContextualInspector: React.FC = () => {
  const {
    client,
    inspector,
    inspectorHistory,
    backInspector,
    closeInspector,
    openInspector,
    navigate,
    announce,
    bumpTimeline,
  } = useApp();

  const [loading, setLoading] = useState(false);
  const [threadStatus, setThreadStatus] = useState<Status | null>(null);
  const [threadCtx, setThreadCtx] = useState<StatusContext>({ ancestors: [], descendants: [] });
  const [replyText, setReplyText] = useState('');
  const [replySending, setReplySending] = useState(false);

  const [profileAcc, setProfileAcc] = useState<Account | null>(null);
  const [profileRel, setProfileRel] = useState<Relationship | null>(null);
  const [profilePosts, setProfilePosts] = useState<Status[]>([]);

  const [edits, setEdits] = useState<StatusEdit[]>([]);
  const [collectionDetail, setCollectionDetail] = useState<CollectionWithAccounts | null>(null);

  useEffect(() => {
    if (!client || !inspector) return;
    let cancelled = false;
    setLoading(true);

    void (async () => {
      try {
        if (inspector.kind === 'thread') {
          const [st, ctx] = await Promise.all([
            client.getStatus(inspector.statusId),
            client.getStatusContext(inspector.statusId),
          ]);
          if (!cancelled) {
            setThreadStatus(st);
            setThreadCtx(ctx);
          }
        } else if (inspector.kind === 'profile') {
          const [acc, posts, rels] = await Promise.all([
            client.getAccount(inspector.accountId),
            client.getAccountStatuses(inspector.accountId, { exclude_replies: true }),
            client.getRelationships([inspector.accountId]),
          ]);
          if (!cancelled) {
            setProfileAcc(acc);
            setProfilePosts(posts.slice(0, 6));
            setProfileRel(rels[0] ?? null);
          }
        } else if (inspector.kind === 'history') {
          const list = await client.getStatusHistory(inspector.statusId);
          if (!cancelled) setEdits(list);
        } else if (inspector.kind === 'collection') {
          const detail = await client.getCollection(inspector.collectionId);
          if (!cancelled) setCollectionDetail(detail);
        }
      } catch (err) {
        if (!cancelled) announce(err instanceof Error ? err.message : 'Unable to load inspector details');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [client, inspector, announce]);

  if (!inspector) return null;

  const heading =
    inspector.kind === 'thread'
      ? 'Thread Inspector'
      : inspector.kind === 'profile'
        ? 'Profile Preview'
        : inspector.kind === 'history'
          ? 'Edit History'
          : 'Collection';

  const handleQuickReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client?.isAuthenticated || !threadStatus || !replyText.trim()) return;
    setReplySending(true);
    try {
      const mention = `@${threadStatus.account.acct} `;
      const body = replyText.trim().startsWith('@') ? replyText.trim() : `${mention}${replyText.trim()}`;
      const created = await client.createStatus({
        status: body,
        in_reply_to_id: threadStatus.id,
        visibility: threadStatus.visibility,
      });
      setThreadCtx((prev) => ({ ...prev, descendants: [...prev.descendants, created] }));
      setReplyText('');
      bumpTimeline();
      announce('Reply posted');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to post reply');
    } finally {
      setReplySending(false);
    }
  };

  const handleToggleFollow = async () => {
    if (!client?.isAuthenticated || !profileAcc || !profileRel) return;
    try {
      const next = await client.followAccount(profileAcc.id, !profileRel.following);
      setProfileRel(next);
      announce(next.following ? `Following @${profileAcc.acct}` : `Unfollowed @${profileAcc.acct}`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Follow action failed');
    }
  };

  return (
    <section className="inspector-panel" aria-label={heading}>
      <header className="inspector-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {inspectorHistory.length > 1 && (
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Back in inspector" onClick={backInspector}>
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
          )}
          <strong style={{ fontSize: '0.92rem' }}>{heading}</strong>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {inspector.kind === 'profile' && profileAcc && (
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              title="Open full profile in center column"
              aria-label="Open full profile in center column"
              onClick={() => {
                navigate({ view: 'profile', accountId: profileAcc.id });
                closeInspector();
              }}
            >
              <Maximize2 size={15} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close inspector (Escape)"
            onClick={closeInspector}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div style={{ overflowY: 'auto', flex: 1 }}>
        {loading ? (
          <div className="empty-state" role="status">
            Loading…
          </div>
        ) : inspector.kind === 'thread' && threadStatus ? (
          <div>
            {threadCtx.ancestors.map((a) => (
              <StatusCard key={a.id} status={a} compact />
            ))}
            <div style={{ background: 'var(--accent-soft)' }}>
              <StatusCard status={threadStatus} compact />
            </div>

            {client?.isAuthenticated && (
              <form
                onSubmit={handleQuickReply}
                style={{
                  padding: 12,
                  borderBottom: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <label htmlFor="inspector-reply" className="sr-only">
                  Reply to {threadStatus.account.display_name || threadStatus.account.username}
                </label>
                <textarea
                  id="inspector-reply"
                  className="textarea"
                  style={{ minHeight: 68 }}
                  placeholder={`Reply to @${threadStatus.account.username}…`}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={!replyText.trim() || replySending}>
                    <Send size={13} aria-hidden="true" />
                    {replySending ? 'Replying…' : 'Reply'}
                  </button>
                </div>
              </form>
            )}

            {threadCtx.descendants.length > 0 ? (
              <div>
                <div style={{ padding: '10px 14px 4px', fontSize: '0.76rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                  Replies ({threadCtx.descendants.length})
                </div>
                {threadCtx.descendants.map((d) => (
                  <StatusCard key={d.id} status={d} compact />
                ))}
              </div>
            ) : (
              <div style={{ padding: 18, fontSize: '0.84rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                No replies yet. Start the conversation above.
              </div>
            )}
          </div>
        ) : inspector.kind === 'profile' && profileAcc ? (
          <div>
            {profileAcc.header && (
              <img src={profileAcc.header_static || profileAcc.header} alt="" style={{ width: '100%', height: 110, objectFit: 'cover', display: 'block' }} />
            )}
            <div style={{ padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: profileAcc.header ? -32 : 0, marginBottom: 8 }}>
                <img
                  src={profileAcc.avatar_static || profileAcc.avatar}
                  alt=""
                  className="avatar"
                  style={{ width: 58, height: 58, border: '3px solid var(--bg-surface)' }}
                />
                {profileRel && client?.isAuthenticated && (
                  <button
                    type="button"
                    className={`btn btn-sm ${profileRel.following ? '' : 'btn-primary'}`}
                    onClick={handleToggleFollow}
                  >
                    {profileRel.following ? <UserCheck size={14} aria-hidden="true" /> : <UserPlus size={14} aria-hidden="true" />}
                    {profileRel.following ? 'Following' : 'Follow'}
                  </button>
                )}
              </div>
              <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{profileAcc.display_name || profileAcc.username}</div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: 10 }}>@{profileAcc.acct}</div>
              <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                <RichText html={profileAcc.note} emojis={profileAcc.emojis} />
              </div>
              <div style={{ display: 'flex', gap: 14, marginTop: 12, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                <span><strong style={{ color: 'var(--text-primary)' }}>{profileAcc.following_count}</strong> following</span>
                <span><strong style={{ color: 'var(--text-primary)' }}>{profileAcc.followers_count}</strong> followers</span>
              </div>
              {profileAcc.fields.length > 0 && (
                <div className="profile-fields">
                  {profileAcc.fields.map((f, i) => (
                    <div key={i} className="profile-field-row" style={{ fontSize: '0.8rem' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{f.name}</span>
                      <span className={f.verified_at ? 'verified-badge' : ''}>
                        {f.verified_at && <CheckCircle2 size={13} aria-label="Verified link" />}
                        <RichText html={f.value} emojis={profileAcc.emojis} />
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div style={{ borderTop: '1px solid var(--border-subtle)' }}>
              {profilePosts.map((p) => (
                <StatusCard key={p.id} status={p} compact />
              ))}
            </div>
          </div>
        ) : inspector.kind === 'history' ? (
          <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {edits.map((ed, idx) => (
              <div
                key={idx}
                style={{
                  padding: 12,
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-canvas)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: 6 }}>
                  <History size={13} aria-hidden="true" />
                  <span>{idx === 0 ? 'Original' : `Revision ${idx}`} • {formatFullDate(ed.created_at)}</span>
                </div>
                <RichText html={ed.content} emojis={ed.emojis} />
              </div>
            ))}
          </div>
        ) : inspector.kind === 'collection' && collectionDetail ? (
          <div style={{ padding: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <FolderHeart size={18} color="var(--accent)" aria-hidden="true" />
              <h3 style={{ margin: 0, fontSize: '1.05rem' }}>{collectionDetail.collection.name}</h3>
            </div>
            {collectionDetail.collection.description && (
              <p style={{ margin: '0 0 12px', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                {collectionDetail.collection.description}
              </p>
            )}
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 12 }}>
              {collectionDetail.accounts.length} curated accounts
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {collectionDetail.accounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => openInspector({ kind: 'profile', accountId: acc.id })}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: 10,
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-canvas)',
                    textAlign: 'left',
                  }}
                >
                  <img src={acc.avatar_static || acc.avatar} alt="" className="avatar avatar-sm" />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{acc.display_name || acc.username}</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>@{acc.acct}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
};
