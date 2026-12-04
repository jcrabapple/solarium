import React, { useEffect, useState } from 'react';
import { ExternalLink, Hash } from 'lucide-react';
import type { Status, Tag, TrendLink } from '../api/types';
import { useApp } from '../state/AppContext';
import { StatusCard } from './StatusCard';
import { CollectionsView } from './CollectionsView';

type ExploreTab = 'posts' | 'tags' | 'links' | 'collections';
const EXPLORE_TABS: Array<[ExploreTab, string]> = [
  ['posts', 'Trending Posts'],
  ['tags', 'Hashtags'],
  ['links', 'News & Links'],
  ['collections', 'Collections'],
];

export const ExploreView: React.FC = () => {
  const { client, navigate } = useApp();
  const [tab, setTab] = useState<ExploreTab>('posts');
  const [posts, setPosts] = useState<Status[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [links, setLinks] = useState<TrendLink[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    setLoading(true);
    void Promise.all([
      client.getTrendingStatuses(),
      client.getTrendingTags(),
      client.getTrendingLinks(),
    ])
      .then(([p, t, l]) => {
        if (cancelled) return;
        setPosts(p);
        setTags(t);
        setLinks(l);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client]);

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 className="center-header-title">Explore</h1>
          <div className="center-header-subtitle">Trending across the Fediverse</div>
        </div>
      </header>

      <div
        className="tabs-bar"
        role="tablist"
        aria-label="Explore sections"
        onKeyDown={(e) => {
          const i = EXPLORE_TABS.findIndex(([id]) => id === tab);
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            setTab(EXPLORE_TABS[(i + 1) % EXPLORE_TABS.length][0]);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setTab(EXPLORE_TABS[(i - 1 + EXPLORE_TABS.length) % EXPLORE_TABS.length][0]);
          }
        }}
      >
        {EXPLORE_TABS.map(([id, label]) => (
          <button
            key={id}
            id={`explore-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls={`explore-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            className="tab-btn"
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div id={`explore-panel-${tab}`} role="tabpanel" aria-labelledby={`explore-tab-${tab}`}>
        {tab === 'collections' ? (
          <CollectionsView embedded />
        ) : loading ? (
          <div className="empty-state" role="status">
            Loading Explore…
          </div>
        ) : tab === 'posts' ? (
          posts.length ? (
            posts.map((s) => (
              <StatusCard
                key={s.id}
                status={s}
                onStatusDelete={(id) => setPosts((prev) => prev.filter((p) => p.id !== id))}
              />
            ))
          ) : (
            <div className="empty-state">No trending posts available.</div>
          )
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
                  <Hash size={16} color="var(--accent-text)" aria-hidden="true" />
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
    </div>
  );
};
