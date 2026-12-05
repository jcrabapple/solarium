import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FolderHeart,
  History,
  Image as ImageIcon,
  Mail,
  Maximize2,
  MessageCircle,
  ShieldBan,
  UserCheck,
  UserPlus,
  VolumeX,
  X,
} from 'lucide-react';
import type { Account, CollectionWithAccounts, Relationship, Status, StatusContext, StatusEdit } from '../api/types';
import { useApp } from '../state/AppContext';
import { formatFullDate } from '../utils/html';
import { buildDescendantTree, type ThreadNode } from '../utils/thread';
import { StatusCard } from './StatusCard';
import { AccountName, RichText } from './RichText';
import { ProfileFollowingActions, ProfilePrivateNote } from './ProfileRelationshipExtras';

export const ContextualInspector: React.FC = () => {
  const {
    client,
    currentAccount,
    inspector,
    inspectorHistory,
    backInspector,
    closeInspector,
    openInspector,
    openComposer,
    timelineVersion,
    bumpTimeline,
    navigate,
    announce,
  } = useApp();

  const [loading, setLoading] = useState(false);
  const [threadStatus, setThreadStatus] = useState<Status | null>(null);
  const [threadCtx, setThreadCtx] = useState<StatusContext>({ ancestors: [], descendants: [] });
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [flashedId, setFlashedId] = useState<string | null>(null);

  const [profileAcc, setProfileAcc] = useState<Account | null>(null);
  const [profileRel, setProfileRel] = useState<Relationship | null>(null);
  const [profilePosts, setProfilePosts] = useState<Status[]>([]);
  const [followBusy, setFollowBusy] = useState(false);

  const [edits, setEdits] = useState<StatusEdit[]>([]);
  const [collectionDetail, setCollectionDetail] = useState<CollectionWithAccounts | null>(null);

  const nodeRefs = useRef<Map<string, HTMLElement>>(new Map());
  const flashTimerRef = useRef<number | null>(null);
  const followPollTimersRef = useRef<number[]>([]);

  const clearFollowPollTimers = useCallback(() => {
    for (const id of followPollTimersRef.current) window.clearTimeout(id);
    followPollTimersRef.current = [];
  }, []);

  useEffect(() => clearFollowPollTimers, [inspector, clearFollowPollTimers]);

  useEffect(() => {
    if (!client || !inspector) return;
    let cancelled = false;
    setLoading(true);
    setCollapsedIds(new Set());
    setFlashedId(null);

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
  }, [client, inspector, timelineVersion, announce]);

  const registerNodeRef = useCallback((id: string, el: HTMLElement | null) => {
    if (el) nodeRefs.current.set(id, el);
    else nodeRefs.current.delete(id);
  }, []);

  const jumpToPost = useCallback((targetId: string) => {
    const el = nodeRefs.current.get(targetId);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlashedId(targetId);
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlashedId(null), 1600);
  }, []);

  const toggleCollapse = useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const descendantTree = useMemo(
    () => (threadStatus ? buildDescendantTree(threadStatus, threadCtx.descendants) : []),
    [threadStatus, threadCtx.descendants],
  );

  // Original thread starter account ID (first ancestor, or focused status if it's the root)
  const opAccountId = threadCtx.ancestors[0]?.account.id ?? threadStatus?.account.id ?? null;

  if (!inspector) return null;

  const heading =
    inspector.kind === 'thread'
      ? 'Thread Inspector'
      : inspector.kind === 'profile'
        ? 'Profile Preview'
        : inspector.kind === 'history'
          ? 'Edit History'
          : 'Collection';

  const isProfileFollowingOrRequested = Boolean(profileRel?.following || profileRel?.requested);

  const handleToggleFollow = async () => {
    if (!client?.isAuthenticated || !profileAcc || !profileRel || followBusy) return;
    setFollowBusy(true);
    clearFollowPollTimers();
    const shouldFollow = !isProfileFollowingOrRequested;
    try {
      const next = await client.followAccount(profileAcc.id, shouldFollow);
      setProfileRel(next);
      if (next.following) {
        setProfileAcc((prev) => (prev ? { ...prev, followers_count: prev.followers_count + 1 } : prev));
        announce(`Following @${profileAcc.acct}`);
      } else if (next.requested) {
        announce(
          profileAcc.locked
            ? `Follow request sent to @${profileAcc.acct}`
            : `Follow requested for @${profileAcc.acct}…`,
        );
        // Remote unlocked accounts return requested:true until ActivityPub Accept arrives
        if (!profileAcc.locked) {
          const targetId = profileAcc.id;
          for (const delay of [2000, 5000]) {
            const tid = window.setTimeout(() => {
              void client
                .getRelationships([targetId])
                .then((rels) => {
                  const updated = rels[0];
                  if (!updated) return;
                  setProfileRel(updated);
                  if (updated.following) {
                    clearFollowPollTimers();
                    setProfileAcc((prev) =>
                      prev && prev.id === targetId ? { ...prev, followers_count: prev.followers_count + 1 } : prev,
                    );
                  }
                })
                .catch(() => {});
            }, delay);
            followPollTimersRef.current.push(tid);
          }
        }
      } else {
        if (profileRel.following) {
          setProfileAcc((prev) =>
            prev ? { ...prev, followers_count: Math.max(0, prev.followers_count - 1) } : prev,
          );
        }
        announce(
          profileRel.requested
            ? `Cancelled follow request to @${profileAcc.acct}`
            : `Unfollowed @${profileAcc.acct}`,
        );
      }
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Follow action failed');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleToggleMute = async () => {
    if (!client?.isAuthenticated || !profileAcc || !profileRel) return;
    try {
      const next = await client.muteAccount(profileAcc.id, !profileRel.muting);
      setProfileRel(next);
      bumpTimeline();
      announce(next.muting ? `Muted @${profileAcc.acct}` : `Unmuted @${profileAcc.acct}`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Mute action failed');
    }
  };

  const handleToggleBlock = async () => {
    if (!client?.isAuthenticated || !profileAcc || !profileRel) return;
    if (
      !profileRel.blocking &&
      !window.confirm(`Block @${profileAcc.acct}? You won’t see their posts or notifications.`)
    ) {
      return;
    }
    try {
      const next = await client.blockAccount(profileAcc.id, !profileRel.blocking);
      setProfileRel(next);
      bumpTimeline();
      announce(next.blocking ? `Blocked @${profileAcc.acct}` : `Unblocked @${profileAcc.acct}`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Block action failed');
    }
  };

  const maxVisualDepth = typeof window !== 'undefined' && window.innerWidth <= 600 ? 3 : 4;

  const renderBranch = (nodes: ThreadNode[], visualDepth: number): React.ReactNode =>
    nodes.map((node) => {
      const isCollapsed = collapsedIds.has(node.status.id);
      const isOp = Boolean(opAccountId && node.status.account.id === opAccountId);
      const parentAcc = node.parent?.account;
      const parentIsOp = Boolean(opAccountId && parentAcc?.id === opAccountId);
      const parentName = parentAcc ? parentAcc.display_name || `@${parentAcc.username}` : null;
      const nextVisualDepth = node.isSelfContinuation ? visualDepth : Math.min(visualDepth + 1, maxVisualDepth);
      const colorLevel = ((visualDepth - 1) % 4) + 1;

      return (
        <div
          key={node.status.id}
          ref={(el) => registerNodeRef(node.status.id, el)}
          className={`thread-node ${node.isSelfContinuation ? 'is-self-chain' : ''} ${flashedId === node.status.id ? 'is-parent-flash' : ''}`}
          data-depth={visualDepth}
        >
          <StatusCard
            status={node.status}
            compact
            isOp={isOp}
            hideTimelineReplyCue
            replyingTo={
              node.parent && parentName
                ? {
                    label: parentName,
                    emojis: parentAcc?.emojis,
                    isOp: parentIsOp,
                    onJump: () => jumpToPost(node.parent!.id),
                  }
                : null
            }
          />

          {node.children.length > 0 && (
            <div className="thread-branch-toggle-row">
              <button
                type="button"
                className="thread-branch-toggle"
                aria-expanded={!isCollapsed}
                onClick={() => toggleCollapse(node.status.id)}
              >
                {isCollapsed ? (
                  <>
                    <ChevronRight size={14} aria-hidden="true" />
                    Show {node.descendantCount} {node.descendantCount === 1 ? 'reply' : 'replies'}
                  </>
                ) : (
                  <>
                    <ChevronDown size={14} aria-hidden="true" />
                    Hide {node.descendantCount} {node.descendantCount === 1 ? 'reply' : 'replies'}
                  </>
                )}
              </button>
            </div>
          )}

          {!isCollapsed && node.children.length > 0 && (
            <div
              className={`thread-children thread-rail-level-${colorLevel} ${node.isSelfContinuation ? 'is-flat-continuation' : ''}`}
            >
              {renderBranch(node.children, nextVisualDepth)}
            </div>
          )}
        </div>
      );
    });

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

      <div className="inspector-body">
        {loading ? (
          <div className="empty-state" role="status">
            Loading…
          </div>
        ) : inspector.kind === 'thread' && threadStatus ? (
          <div className="thread-tree">
            {/* Ancestor chain leading into the focused post */}
            {threadCtx.ancestors.length > 0 && (
              <div className="thread-ancestors" aria-label="Parent posts">
                {threadCtx.ancestors.map((a, idx) => {
                  const prevParent = idx > 0 ? threadCtx.ancestors[idx - 1] : null;
                  return (
                      <div
                        key={a.id}
                        ref={(el) => registerNodeRef(a.id, el)}
                        className={`thread-ancestor-item ${flashedId === a.id ? 'is-parent-flash' : ''}`}
                      >
                        <StatusCard
                          status={a}
                          compact
                          isOp={a.account.id === opAccountId}
                          hideTimelineReplyCue
                          replyingTo={
                            prevParent
                              ? {
                                  label: prevParent.account.display_name || `@${prevParent.account.username}`,
                                  emojis: prevParent.account.emojis,
                                  isOp: prevParent.account.id === opAccountId,
                                  onJump: () => jumpToPost(prevParent.id),
                                }
                              : null
                          }
                        />
                      </div>
                  );
                })}
              </div>
            )}

            {/* Focused Post */}
            <div
              ref={(el) => registerNodeRef(threadStatus.id, el)}
              className={`thread-focus-wrap ${flashedId === threadStatus.id ? 'is-parent-flash' : ''}`}
            >
              <StatusCard
                status={threadStatus}
                compact
                isOp={threadStatus.account.id === opAccountId}
                hideTimelineReplyCue
                replyingTo={
                  threadCtx.ancestors.length > 0
                    ? {
                        label:
                          threadCtx.ancestors[threadCtx.ancestors.length - 1].account.display_name ||
                          `@${threadCtx.ancestors[threadCtx.ancestors.length - 1].account.username}`,
                        emojis: threadCtx.ancestors[threadCtx.ancestors.length - 1].account.emojis,
                        isOp:
                          threadCtx.ancestors[threadCtx.ancestors.length - 1].account.id === opAccountId,
                        onJump: () =>
                          jumpToPost(threadCtx.ancestors[threadCtx.ancestors.length - 1].id),
                      }
                    : null
                }
              />
            </div>

            {client?.isAuthenticated && (
              <div className="thread-reply-bar">
                <button
                  type="button"
                  className="thread-reply-trigger"
                  onClick={() => openComposer({ replyTo: threadStatus })}
                >
                  <MessageCircle size={16} aria-hidden="true" />
                  <span>Reply to @{threadStatus.account.username}…</span>
                  <span className="thread-reply-hints" aria-hidden="true">
                    <ImageIcon size={14} />
                    <BarChart2 size={14} />
                  </span>
                </button>
              </div>
            )}

            {/* Branching Descendant Replies */}
            {descendantTree.length > 0 ? (
              <div className="thread-descendants" aria-label="Thread replies">
                <div className="thread-section-label">
                  Replies ({threadCtx.descendants.length})
                </div>
                {renderBranch(descendantTree, 1)}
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
              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10, marginTop: profileAcc.header ? -32 : 0, marginBottom: 10 }}>
                <img
                  src={profileAcc.avatar_static || profileAcc.avatar}
                  alt=""
                  className="avatar"
                  style={{ width: 58, height: 58, border: '3px solid var(--bg-surface)' }}
                />
                {profileRel && client?.isAuthenticated && currentAccount?.id !== profileAcc.id && (
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${isProfileFollowingOrRequested ? '' : 'btn-primary'}`}
                      disabled={followBusy}
                      title={
                        profileRel.following
                          ? `Unfollow @${profileAcc.acct}`
                          : profileRel.requested
                            ? `Cancel follow request to @${profileAcc.acct}`
                            : `Follow @${profileAcc.acct}`
                      }
                      onClick={() => void handleToggleFollow()}
                    >
                      {profileRel.following ? (
                        <UserCheck size={14} aria-hidden="true" />
                      ) : profileRel.requested ? (
                        <Clock size={14} aria-hidden="true" />
                      ) : (
                        <UserPlus size={14} aria-hidden="true" />
                      )}
                      {profileRel.following ? 'Following' : profileRel.requested ? 'Requested' : 'Follow'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      title={`Send private message to @${profileAcc.acct}`}
                      aria-label={`Send private message to @${profileAcc.username}`}
                      onClick={() => openComposer({ directTo: profileAcc, initialVisibility: 'direct' })}
                    >
                      <Mail size={14} aria-hidden="true" />
                      Message
                    </button>
                  </div>
                )}
              </div>
              <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>
                <AccountName name={profileAcc.display_name || profileAcc.username} emojis={profileAcc.emojis} />
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: 10 }}>@{profileAcc.acct}</div>

              {profileRel && client?.isAuthenticated && currentAccount?.id !== profileAcc.id && (
                <div className="profile-utility-bar" role="toolbar" aria-label={`Relationship controls for @${profileAcc.username}`}>
                  {profileRel.following && (
                    <div className="profile-utility-group">
                      <ProfileFollowingActions
                        account={profileAcc}
                        rel={profileRel}
                        onRelChange={setProfileRel}
                        compact
                        showLabels
                      />
                    </div>
                  )}
                  <div className="profile-utility-mod">
                    <button
                      type="button"
                      className="btn btn-sm btn-icon profile-util-icon"
                      aria-pressed={profileRel.muting}
                      style={profileRel.muting ? { color: 'var(--fav-color)', borderColor: 'var(--fav-color)' } : undefined}
                      title={profileRel.muting ? `Unmute @${profileAcc.acct}` : `Mute @${profileAcc.acct}`}
                      aria-label={profileRel.muting ? `Unmute @${profileAcc.username}` : `Mute @${profileAcc.username}`}
                      onClick={() => void handleToggleMute()}
                    >
                      <VolumeX size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-icon profile-util-icon"
                      aria-pressed={profileRel.blocking}
                      style={profileRel.blocking ? { color: 'var(--danger-color)', borderColor: 'var(--danger-color)' } : undefined}
                      title={profileRel.blocking ? `Unblock @${profileAcc.acct}` : `Block @${profileAcc.acct}`}
                      aria-label={profileRel.blocking ? `Unblock @${profileAcc.username}` : `Block @${profileAcc.username}`}
                      onClick={() => void handleToggleBlock()}
                    >
                      <ShieldBan size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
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
              {profileRel && currentAccount?.id !== profileAcc.id && (
                <ProfilePrivateNote
                  account={profileAcc}
                  rel={profileRel}
                  onRelChange={setProfileRel}
                />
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
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                      <AccountName name={acc.display_name || acc.username} emojis={acc.emojis} />
                    </div>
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
