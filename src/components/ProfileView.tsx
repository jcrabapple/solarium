import React, { useEffect, useState } from 'react';
import { CheckCircle2, FolderHeart, ShieldBan, UserCheck, UserPlus, VolumeX } from 'lucide-react';
import type { Account, Collection, Relationship, Status } from '../api/types';
import { useApp } from '../state/AppContext';
import { RichText } from './RichText';
import { StatusCard } from './StatusCard';

interface ProfileViewProps {
  accountId: string;
}

type ProfileTab = 'posts' | 'replies' | 'media' | 'collections';

export const ProfileView: React.FC<ProfileViewProps> = ({ accountId }) => {
  const { client, currentAccount, openInspector, announce } = useApp();
  const [account, setAccount] = useState<Account | null>(null);
  const [rel, setRel] = useState<Relationship | null>(null);
  const [tab, setTab] = useState<ProfileTab>('posts');
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [inCollections, setInCollections] = useState<Collection[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!client) return;
    setLoading(true);
    void (async () => {
      try {
        const [acc, rels, cols, featuredIn] = await Promise.all([
          client.getAccount(accountId),
          client.getRelationships([accountId]),
          client.getCollections(accountId),
          client.getInCollections(accountId),
        ]);
        setAccount(acc);
        setRel(rels[0] ?? null);
        setCollections(cols);
        setInCollections(featuredIn);
      } finally {
        setLoading(false);
      }
    })();
  }, [client, accountId]);

  useEffect(() => {
    if (!client || tab === 'collections') return;
    void client
      .getAccountStatuses(accountId, {
        exclude_replies: tab === 'posts',
        only_media: tab === 'media',
      })
      .then(setStatuses);
  }, [client, accountId, tab]);

  if (loading || !account) {
    return (
      <div className="empty-state" role="status">
        Loading profile…
      </div>
    );
  }

  const isMe = currentAccount?.id === account.id;

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 className="center-header-title">{account.display_name || account.username}</h1>
          <div className="center-header-subtitle">{account.statuses_count} posts</div>
        </div>
      </header>

      {account.header && <img src={account.header_static || account.header} alt="" className="profile-banner" />}

      <div className="profile-meta-box">
        <div className="profile-top-row">
          <img src={account.avatar_static || account.avatar} alt="" className="avatar avatar-lg" />
          {!isMe && rel && client?.isAuthenticated && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className={`btn btn-sm ${rel.following ? '' : 'btn-primary'}`}
                onClick={async () => {
                  const next = await client.followAccount(account.id, !rel.following);
                  setRel(next);
                  announce(next.following ? `Followed @${account.acct}` : `Unfollowed @${account.acct}`);
                }}
              >
                {rel.following ? <UserCheck size={14} aria-hidden="true" /> : <UserPlus size={14} aria-hidden="true" />}
                {rel.following ? 'Following' : 'Follow'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-icon"
                title={rel.muting ? 'Unmute account' : 'Mute account'}
                aria-label={rel.muting ? 'Unmute account' : 'Mute account'}
                onClick={async () => {
                  const next = await client.muteAccount(account.id, !rel.muting);
                  setRel(next);
                  announce(next.muting ? 'Account muted' : 'Account unmuted');
                }}
              >
                <VolumeX size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-sm btn-icon"
                title={rel.blocking ? 'Unblock account' : 'Block account'}
                aria-label={rel.blocking ? 'Unblock account' : 'Block account'}
                onClick={async () => {
                  const next = await client.blockAccount(account.id, !rel.blocking);
                  setRel(next);
                  announce(next.blocking ? 'Account blocked' : 'Account unblocked');
                }}
              >
                <ShieldBan size={15} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <h2 style={{ margin: 0, fontSize: '1.25rem' }}>{account.display_name || account.username}</h2>
        <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem', marginBottom: 10 }}>@{account.acct}</div>
        <RichText html={account.note} emojis={account.emojis} />

        <div style={{ display: 'flex', gap: 18, marginTop: 12, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
          <span><strong style={{ color: 'var(--text-primary)' }}>{account.following_count}</strong> following</span>
          <span><strong style={{ color: 'var(--text-primary)' }}>{account.followers_count}</strong> followers</span>
          <span><strong style={{ color: 'var(--text-primary)' }}>{account.statuses_count}</strong> posts</span>
        </div>

        {account.fields.length > 0 && (
          <div className="profile-fields">
            {account.fields.map((f, i) => (
              <div key={i} className="profile-field-row">
                <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>{f.name}</span>
                <span className={f.verified_at ? 'verified-badge' : ''}>
                  {f.verified_at && <CheckCircle2 size={14} aria-label="Verified" />}
                  <RichText html={f.value} emojis={account.emojis} />
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="tabs-bar" role="tablist" aria-label="Profile sections">
        {(
          [
            ['posts', 'Posts'],
            ['replies', 'Posts & Replies'],
            ['media', 'Media'],
            ['collections', `Featured (${collections.length + inCollections.length})`],
          ] as Array<[ProfileTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className="tab-btn"
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'collections' ? (
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {collections.length === 0 && inCollections.length === 0 ? (
            <div className="empty-state">No public collections yet.</div>
          ) : (
            <>
              {collections.map((c) => (
                <div key={c.id} className="profile-field-row">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <FolderHeart size={16} color="var(--accent)" aria-hidden="true" />
                    <strong>{c.name}</strong>
                    <span style={{ color: 'var(--text-muted)' }}>({c.items_count} accounts)</span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => openInspector({ kind: 'collection', collectionId: c.id })}
                  >
                    Open
                  </button>
                </div>
              ))}
              {inCollections.map((c) => (
                <div key={`in-${c.id}`} className="profile-field-row">
                  <span>Featured in <strong>{c.name}</strong></span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => openInspector({ kind: 'collection', collectionId: c.id })}
                  >
                    View
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
      ) : statuses.length === 0 ? (
        <div className="empty-state">No posts in this tab.</div>
      ) : (
        statuses.map((st) => <StatusCard key={st.id} status={st} />)
      )}
    </div>
  );
};
