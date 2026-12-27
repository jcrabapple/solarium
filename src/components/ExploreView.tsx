import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Globe, Hash, RotateCcw } from 'lucide-react';
import { isGoToSocialInstance } from '../api/capabilities';
import { normalizeInstanceHost, RestMastodonClient } from '../api/client';
import type { Status, Tag, TrendLink } from '../api/types';
import { useAppActions, useAppCore } from '../state/AppContext';
import { extractErrorMessage, useAsyncViewState } from '../state/useAsyncViewState';
import {
  EXPLORE_SOURCE_EVENT,
  isTrendsUnsupportedError,
  loadExploreSource,
  saveExploreSource,
  SUGGESTED_EXPLORE_SERVERS,
} from '../utils/exploreSource';
import { safeExternalUrl } from '../utils/html';
import { StatusCard } from './StatusCard';
import { CollectionsView } from './CollectionsView';
import { CardSkeleton, StatusSkeleton } from './Skeleton';
import { ViewErrorState } from './ViewErrorState';

type ExploreTab = 'posts' | 'tags' | 'links' | 'collections';
type TrendingSection = 'posts' | 'tags' | 'links';

const ALL_EXPLORE_TABS: Array<[ExploreTab, string]> = [
  ['posts', 'Trending Posts'],
  ['tags', 'Hashtags'],
  ['links', 'News'],
  ['collections', 'Collections'],
];

export const ExploreView: React.FC = () => {
  const { client, activeSession, instanceInfo, capabilities } = useAppCore();
  const { navigate, announce } = useAppActions();
  const homeHost = client ? normalizeInstanceHost(client.instance) : '';
  const sourceScopeId = activeSession?.id ?? (homeHost || null);
  const isGoToSocial = isGoToSocialInstance(instanceInfo);
  const showCollectionsTab = capabilities?.collections ?? true;

  const [tab, setTab] = useState<ExploreTab>('posts');
  const [remoteHost, setRemoteHost] = useState<string | null>(() => {
    const saved = loadExploreSource(sourceScopeId);
    return saved && saved !== homeHost ? saved : null;
  });
  const [serverPickerOpen, setServerPickerOpen] = useState(false);
  const [serverInput, setServerInput] = useState('');
  const [serverInputError, setServerInputError] = useState<string | null>(null);

  const [posts, setPosts] = useState<Status[]>([]);
  const [resolvedPostIds, setResolvedPostIds] = useState<Set<string>>(new Set());
  const [tags, setTags] = useState<Tag[]>([]);
  const [links, setLinks] = useState<TrendLink[]>([]);
  const [postsError, setPostsError] = useState<string | null>(null);
  const [tagsError, setTagsError] = useState<string | null>(null);
  const [linksError, setLinksError] = useState<string | null>(null);
  const [trendsUnsupported, setTrendsUnsupported] = useState(false);
  const [retryingSection, setRetryingSection] = useState<TrendingSection | null>(null);
  const mountedRef = useRef(true);

  const handleStatusDelete = useCallback((id: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== id));
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!showCollectionsTab && tab === 'collections') {
      setTab('posts');
    }
  }, [showCollectionsTab, tab]);

  useEffect(() => {
    const syncSource = () => {
      const saved = loadExploreSource(sourceScopeId);
      setRemoteHost(saved && saved !== homeHost ? saved : null);
    };
    syncSource();
    window.addEventListener(EXPLORE_SOURCE_EVENT, syncSource);
    return () => window.removeEventListener(EXPLORE_SOURCE_EVENT, syncSource);
  }, [sourceScopeId, homeHost]);

  const activeExploreHost = remoteHost ?? homeHost;
  const isRemoteSource = Boolean(remoteHost && remoteHost !== homeHost);

  const exploreClient = useMemo(() => {
    if (!client) return null;
    if (isRemoteSource && remoteHost) {
      return new RestMastodonClient(remoteHost, null);
    }
    return client;
  }, [client, isRemoteSource, remoteHost]);

  const exploreState = useAsyncViewState(
    async () => {
      if (!exploreClient) throw new Error('Not connected');
      return Promise.allSettled([
        exploreClient.getTrendingStatuses(),
        exploreClient.getTrendingTags(),
        exploreClient.getTrendingLinks(),
      ]);
    },
    [exploreClient],
    {
      enabled: Boolean(exploreClient),
      onStart: () => {
        setPostsError(null);
        setTagsError(null);
        setLinksError(null);
        setTrendsUnsupported(false);
        setResolvedPostIds(new Set());
      },
      onSuccess: ([postsRes, tagsRes, linksRes]) => {
        const statusesEmptyOrUnsupported =
          postsRes.status === 'fulfilled'
            ? postsRes.value.length === 0
            : isTrendsUnsupportedError(postsRes.reason);
        const tagsEmptyOrUnsupported =
          tagsRes.status === 'fulfilled'
            ? tagsRes.value.length === 0
            : isTrendsUnsupportedError(tagsRes.reason);
        const linksEmptyOrUnsupported =
          linksRes.status === 'fulfilled'
            ? linksRes.value.length === 0
            : isTrendsUnsupportedError(linksRes.reason);
        const anyUnsupportedError =
          (postsRes.status === 'rejected' && isTrendsUnsupportedError(postsRes.reason)) ||
          (tagsRes.status === 'rejected' && isTrendsUnsupportedError(tagsRes.reason)) ||
          (linksRes.status === 'rejected' && isTrendsUnsupportedError(linksRes.reason));

        if (
          statusesEmptyOrUnsupported &&
          tagsEmptyOrUnsupported &&
          linksEmptyOrUnsupported &&
          ((!isRemoteSource && isGoToSocial) || anyUnsupportedError)
        ) {
          setPosts([]);
          setTags([]);
          setLinks([]);
          setPostsError(null);
          setTagsError(null);
          setLinksError(null);
          setTrendsUnsupported(true);
          return;
        }

        setTrendsUnsupported(false);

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

  const selectExploreServer = useCallback(
    (rawHost: string | null) => {
      setServerInputError(null);
      if (!rawHost) {
        saveExploreSource(sourceScopeId, null);
        setRemoteHost(null);
        setServerPickerOpen(false);
        setServerInput('');
        if (homeHost) announce(`Switched Explore back to ${homeHost}`);
        return;
      }
      const normalized = normalizeInstanceHost(rawHost);
      if (!normalized) {
        setServerInputError('Enter a valid server domain (e.g. mastodon.social).');
        return;
      }
      if (normalized === homeHost) {
        saveExploreSource(sourceScopeId, null);
        setRemoteHost(null);
        setServerPickerOpen(false);
        setServerInput('');
        announce(`Exploring trends on ${homeHost}`);
        return;
      }
      saveExploreSource(sourceScopeId, normalized);
      setRemoteHost(normalized);
      setServerPickerOpen(false);
      setServerInput('');
      announce(`Exploring trends from ${normalized}`);
    },
    [sourceScopeId, homeHost, announce],
  );

  const handleServerFormSubmit = (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    selectExploreServer(serverInput);
  };

  const handleResolveRemoteStatus = useCallback(
    async (remoteStatus: Status): Promise<Status | null> => {
      if (!client?.isAuthenticated) return null;
      const lookup = remoteStatus.url || remoteStatus.uri;
      if (!lookup) return null;
      const resolved = await client.resolveStatus(lookup);
      if (!resolved) return null;
      setPosts((prev) => prev.map((p) => (p.id === remoteStatus.id ? resolved : p)));
      setResolvedPostIds((prev) => {
        const next = new Set(prev);
        next.add(resolved.id);
        return next;
      });
      return resolved;
    },
    [client],
  );

  const retrySection = useCallback(
    async (section: TrendingSection) => {
      if (!exploreClient) return;
      setRetryingSection(section);
      if (section === 'posts') setPostsError(null);
      else if (section === 'tags') setTagsError(null);
      else setLinksError(null);

      try {
        if (section === 'posts') {
          const next = await exploreClient.getTrendingStatuses();
          if (mountedRef.current) setPosts(next);
        } else if (section === 'tags') {
          const next = await exploreClient.getTrendingTags();
          if (mountedRef.current) setTags(next);
        } else {
          const next = await exploreClient.getTrendingLinks();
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
    [exploreClient],
  );

  const exploreTabs = showCollectionsTab
    ? ALL_EXPLORE_TABS
    : ALL_EXPLORE_TABS.filter(([id]) => id !== 'collections');

  const suggestedServers = SUGGESTED_EXPLORE_SERVERS.filter(
    (host) => host !== activeExploreHost && host !== homeHost,
  );

  const loading = exploreState.loading;

  const renderServerChooser = (idPrefix: string) => (
    <div className="explore-server-chooser">
      <div className="explore-server-chips" role="group" aria-label="Suggested Explore servers">
        {suggestedServers.map((host) => (
          <button
            key={host}
            type="button"
            className="btn btn-sm explore-server-chip"
            onClick={() => selectExploreServer(host)}
          >
            <Globe size={13} aria-hidden="true" />
            <span>{host}</span>
          </button>
        ))}
        {isRemoteSource && homeHost && (
          <button
            type="button"
            className="btn btn-sm explore-server-chip"
            onClick={() => selectExploreServer(null)}
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>Use {homeHost}</span>
          </button>
        )}
      </div>

      <form className="explore-server-form" onSubmit={handleServerFormSubmit}>
        <label htmlFor={`${idPrefix}-server-input`} className="sr-only">
          Fediverse server domain to explore
        </label>
        <input
          id={`${idPrefix}-server-input`}
          type="text"
          className="input"
          placeholder="Or enter a server (e.g. dmv.community)"
          value={serverInput}
          onChange={(e) => {
            setServerInput(e.target.value);
            if (serverInputError) setServerInputError(null);
          }}
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={!serverInput.trim()}>
          Explore server
        </button>
      </form>
      {serverInputError && (
        <div role="alert" style={{ fontSize: '0.8rem', color: 'var(--danger-color)' }}>
          {serverInputError}
        </div>
      )}
    </div>
  );

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 className="center-header-title">Explore</h1>
          <div className="center-header-subtitle">
            {isRemoteSource && remoteHost
              ? `Trending on ${remoteHost}`
              : 'Trending across the Fediverse'}
          </div>
        </div>
        {client && (
          <button
            type="button"
            className={`btn btn-sm ${isRemoteSource ? 'btn-primary' : ''}`}
            aria-expanded={serverPickerOpen}
            aria-controls="explore-server-picker"
            onClick={() => setServerPickerOpen((v) => !v)}
          >
            <Globe size={14} aria-hidden="true" />
            <span>{isRemoteSource && remoteHost ? remoteHost : 'Change server'}</span>
          </button>
        )}
      </header>

      {serverPickerOpen && (
        <section
          id="explore-server-picker"
          className="explore-server-bar"
          aria-label="Choose Explore server"
        >
          <div className="explore-server-bar-title">
            <span>
              Browse trending posts, hashtags, and news from any public Mastodon server.
              {isRemoteSource && homeHost
                ? ` Interactions still resolve through ${homeHost}.`
                : ''}
            </span>
          </div>
          {renderServerChooser('explore-bar')}
        </section>
      )}

      <div
        className="tabs-bar"
        role="tablist"
        aria-label="Explore sections"
        onKeyDown={(e) => {
          const i = exploreTabs.findIndex(([id]) => id === tab);
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            setTab(exploreTabs[(i + 1) % exploreTabs.length][0]);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setTab(exploreTabs[(i - 1 + exploreTabs.length) % exploreTabs.length][0]);
          }
        }}
      >
        {exploreTabs.map(([id, label]) => (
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
        ) : trendsUnsupported ? (
          <section className="explore-fallback-card" aria-label="Explore another Fediverse server">
            <div className="explore-fallback-header">
              <Globe size={18} color="var(--accent-text)" aria-hidden="true" />
              <h2 className="explore-fallback-title">
                {activeExploreHost || 'This server'} doesn’t publish trending feeds
              </h2>
            </div>
            <p className="explore-fallback-desc">
              {!isRemoteSource && isGoToSocial
                ? 'GoToSocial servers stay lightweight and don’t generate trending posts, hashtags, or news. Pick a public Fediverse server below to browse trends — replies, boosts, and favourites still go through your own account.'
                : 'This server doesn’t expose trending feeds right now. Pick another public Fediverse server below to browse trends — interactions will still resolve through your own account.'}
            </p>
            {renderServerChooser('explore-fallback')}
          </section>
        ) : tab === 'posts' ? (
          postsError ? (
            <ViewErrorState message={postsError} onRetry={() => void retrySection('posts')} />
          ) : posts.length ? (
            posts.map((s) => {
              const postOrigin = isRemoteSource && !resolvedPostIds.has(s.id) ? remoteHost : null;
              return (
                <StatusCard
                  key={s.id}
                  status={s}
                  remoteOrigin={postOrigin}
                  onResolveRemote={postOrigin ? handleResolveRemoteStatus : undefined}
                  onStatusDelete={handleStatusDelete}
                />
              );
            })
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
            {links.map((l, idx) => {
              const safeLinkUrl = safeExternalUrl(l.url);
              const cardBody = (
                <div className="preview-card-body">
                  <div className="preview-card-provider" style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{l.provider_name}</span>
                    {safeLinkUrl && <ExternalLink size={13} aria-hidden="true" />}
                  </div>
                  <div className="preview-card-title">{l.title}</div>
                  <div className="preview-card-desc">{l.description}</div>
                </div>
              );
              return safeLinkUrl ? (
                <a
                  key={l.url || idx}
                  href={safeLinkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="preview-card"
                  style={{ marginTop: 0 }}
                >
                  {cardBody}
                </a>
              ) : (
                <div
                  key={l.url || idx}
                  className="preview-card"
                  style={{ marginTop: 0 }}
                >
                  {cardBody}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty-state">No trending news available.</div>
        )}
      </div>
    </div>
  );
};
