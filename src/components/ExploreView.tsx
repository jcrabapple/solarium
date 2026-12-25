import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Hash } from 'lucide-react';
import type { Status, Tag, TrendLink } from '../api/types';
import { useApp } from '../state/AppContext';
import { extractErrorMessage, useAsyncViewState } from '../state/useAsyncViewState';
import { StatusCard } from './StatusCard';
import { CollectionsView } from './CollectionsView';
import { CardSkeleton, StatusSkeleton } from './Skeleton';
import { ViewErrorState } from './ViewErrorState';

type ExploreTab = 'posts' | 'tags' | 'links' | 'collections';
type TrendingSection = 'posts' | 'tags' | 'links';

const EXPLORE_TABS: Array<[ExploreTab, string]> = [
  ['posts', 'Trending Posts'],
  ['tags', 'Hashtags'],
  ['links', 'News'],
  ['collections', 'Collections'],
];

export const ExploreView: React.FC = () => {
  const { client, navigate } = useApp();
  const [tab, setTab] = useState<ExploreTab>('posts');
  const [posts, setPosts] = useState<Status[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [links, setLinks] = useState<TrendLink[]>([]);
  const [postsError, setPostsError] = useState<string | null>(null);
  const [tagsError, setTagsError] = useState<string | null>(null);
  const [linksError, setLinksError] = useState<string | null>(null);
  const [retryingSection, setRetryingSection] = useState<TrendingSection | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const exploreState = useAsyncViewState(
    async () => {
      if (!client) throw new Error('Not connected');
      return Promise.allSettled([
        client.getTrendingStatuses(),
        client.getTrendingTags(),
        client.getTrendingLinks(),
      ]);
    },
    [client],
    {
      enabled: Boolean(client),
      onStart: () => {
        setPostsError(null);
        setTagsError(null);
        setLinksError(null);
      },
      onSuccess: ([postsRes, tagsRes, linksRes]) => {
        if (postsRes.status === 'fulfilled') {
          setPosts(postsRes.value);
          setPostsError(null);
        } else {
          setPosts([]);
          setPostsError(extractErrorMessage(postsRes.reason, 'Unable to load trending posts'));
        }

        if (tagsRes.status === 'fulfilled') {
          setTags(tagsRes.value);
          setTagsError(null);
        } else {
          setTags([]);
          setTagsError(extractErrorMessage(tagsRes.reason, 'Unable to load trending hashtags'));
        }

        if (linksRes.status === 'fulfilled') {
          setLinks(linksRes.value);
          setLinksError(null);
        } else {
          setLinks([]);
          setLinksError(extractErrorMessage(linksRes.reason, 'Unable to load trending news'));
        }
      },
    },
  );

  const retrySection = useCallback(
    async (section: TrendingSection) => {
      if (!client) return;
      setRetryingSection(section);
      if (section === 'posts') setPostsError(null);
      else if (section === 'tags') setTagsError(null);
      else setLinksError(null);

      try {
        if (section === 'posts') {
          const next = await client.getTrendingStatuses();
          if (mountedRef.current) setPosts(next);
        } else if (section === 'tags') {
          const next = await client.getTrendingTags();
          if (mountedRef.current) setTags(next);
        } else {
          const next = await client.getTrendingLinks();
          if (mountedRef.current) setLinks(next);
        }
      } catch (err) {
        if (!mountedRef.current) return;
        if (section === 'posts') {
          setPostsError(extractErrorMessage(err, 'Unable to load trending posts'));
        } else if (section === 'tags') {
          setTagsError(extractErrorMessage(err, 'Unable to load trending hashtags'));
        } else {
          setLinksError(extractErrorMessage(err, 'Unable to load trending news'));
        }
      } finally {
        if (mountedRef.current) {
          setRetryingSection((curr) => (curr === section ? null : curr));
        }
      }
    },
    [client],
  );

  const loading = exploreState.loading;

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
        ) : loading || retryingSection === tab ? (
          tab === 'posts' ? (
            <StatusSkeleton count={3} showMedia label="Loading trending posts" />
          ) : (
            <CardSkeleton count={5} variant="card" lines={2} label="Loading Explore" />
          )
        ) : tab === 'posts' ? (
          postsError ? (
            <ViewErrorState message={postsError} onRetry={() => void retrySection('posts')} />
          ) : posts.length ? (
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
          tagsError ? (
            <ViewErrorState message={tagsError} onRetry={() => void retrySection('tags')} />
          ) : tags.length ? (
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
            <div className="empty-state">No trending hashtags available.</div>
          )
        ) : linksError ? (
          <ViewErrorState message={linksError} onRetry={() => void retrySection('links')} />
        ) : links.length ? (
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
        ) : (
          <div className="empty-state">No trending news available.</div>
        )}
      </div>
    </div>
  );
};
