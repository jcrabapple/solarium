import React, { useEffect, useState } from 'react';
import { ExternalLink, Hash } from 'lucide-react';
import type { Status, Tag, TrendLink } from '../api/types';
import { useApp } from '../state/AppContext';
import { StatusCard } from './StatusCard';
import { CollectionsView } from './CollectionsView';

export const ExploreView: React.FC = () => {
  const { client, navigate } = useApp();
  const [tab, setTab] = useState<'posts' | 'tags' | 'links' | 'collections'>('posts');
  const [posts, setPosts] = useState<Status[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [links, setLinks] = useState<TrendLink[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!client) return;
    setLoading(true);
    void Promise.all([
      client.getTrendingStatuses(),
      client.getTrendingTags(),
      client.getTrendingLinks(),
    ])
      .then(([p, t, l]) => {
        setPosts(p);
        setTags(t);
        setLinks(l);
      })
      .finally(() => setLoading(false));
  }, [client]);

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 className="center-header-title">Explore</h1>
          <div className="center-header-subtitle">Trending across the Fediverse</div>
        </div>
      </header>

      <div className="tabs-bar" role="tablist" aria-label="Explore sections">
        <button type="button" role="tab" aria-selected={tab === 'posts'} className="tab-btn" onClick={() => setTab('posts')}>
          Trending Posts
        </button>
        <button type="button" role="tab" aria-selected={tab === 'tags'} className="tab-btn" onClick={() => setTab('tags')}>
          Hashtags
        </button>
        <button type="button" role="tab" aria-selected={tab === 'links'} className="tab-btn" onClick={() => setTab('links')}>
          News &amp; Links
        </button>
        <button type="button" role="tab" aria-selected={tab === 'collections'} className="tab-btn" onClick={() => setTab('collections')}>
          Collections
        </button>
      </div>

      {tab === 'collections' ? (
        <CollectionsView embedded />
      ) : loading ? (
        <div className="empty-state" role="status">
          Loading Explore…
        </div>
      ) : tab === 'posts' ? (
        posts.length ? posts.map((s) => <StatusCard key={s.id} status={s} />) : <div className="empty-state">No trending posts available.</div>
      ) : tab === 'tags' ? (
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {tags.map((t) => (
            <button
              key={t.name}
              type="button"
              className="profile-field-row"
              style={{ textAlign: 'left' }}
              onClick={() => navigate({ view: 'tag', tag: t.name })}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                <Hash size={16} color="var(--accent)" aria-hidden="true" />
                {t.name}
              </span>
              {t.history?.[0]?.uses && (
                <span style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                  {t.history[0].uses} posts today
                </span>
              )}
            </button>
          ))}
        </div>
      ) : (
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {links.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="preview-card" style={{ marginTop: 0 }}>
              <div className="preview-card-body">
                <div className="preview-card-provider" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{l.provider_name}</span>
                  <ExternalLink size={13} aria-hidden="true" />
                </div>
                <div className="preview-card-title">{l.title}</div>
                <div className="preview-card-desc">{l.description}</div>
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
};
