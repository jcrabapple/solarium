import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Globe, Hash, RotateCcw } from 'lucide-react';
import { isGoToSocialInstance } from '../api/capabilities';
import { normalizeInstanceHost, RestMastodonClient } from '../api/client';
import type { Status, Tag, TrendLink } from '../api/types';
import { useAppActions, useAppCore } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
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
  const { navigate, subscribeStatusMutation, announce } = useAppActions();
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
  const [trendsUnsupported, setTrendsUnsupported] = useState<Record<TrendingSection, boolean>>({
    posts: false,
    tags: false,
    links: false,
  });

  const handleStatusDelete = useCallback((id: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== id && p.reblog?.id !== id));
  }, []);

  const handleAccountHidden = useCallback((accountId: string) => {
    setPosts((prev) =>
      prev.filter((p) => p.account.id !== accountId && p.reblog?.account.id !== accountId),
    );
  }, []);

  useEffect(() => {
    if (!subscribeStatusMutation) return;
    return subscribeStatusMutation((ev) => {
      if (ev.type === 'updated') {
        const unwrapped = ev.status.reblog ?? ev.status;
        setPosts((prev) =>
          prev.map((p) =>
            p.id === unwrapped.id
              ? unwrapped
              : p.reblog?.id === unwrapped.id
                ? { ...p, reblog: unwrapped }
                : p,
          ),
        );
      } else if (ev.type === 'deleted') {
        handleStatusDelete(ev.statusId);
      } else if (ev.type === 'accountHidden') {
        handleAccountHidden(ev.accountId);
      }
    });
  }, [subscribeStatusMutation, handleStatusDelete, handleAccountHidden]);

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

  const [tabRequests, setTabRequests] = useState<{
    client: typeof exploreClient;
    tabs: Record<TrendingSection, boolean>;
  }>(() => ({
    client: exploreClient,
    tabs: { posts: true, tags: false, links: false },
  }));

  const activeRequestedTabs: Record<TrendingSection, boolean> =
    tabRequests.client === exploreClient
      ? tabRequests.tabs
      : {
          posts: tab === 'posts',
          tags: tab === 'tags',
          links: tab === 'links',
        };

  useEffect(() => {
    setPosts([]);
    setTags([]);
    setLinks([]);
    setPostsError(null);
    setTagsError(null);
    setLinksError(null);
    setTrendsUnsupported({ posts: false, tags: false, links: false });
    setResolvedPostIds(new Set());
    setTabRequests({
      client: exploreClient,
      tabs: {
        posts: tab === 'posts',
        tags: tab === 'tags',
        links: tab === 'links',
      },
    });
    // Reset only when exploreClient changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exploreClient]);

  const selectTab = useCallback(
    (nextTab: ExploreTab) => {
      setTab(nextTab);
      if (nextTab === 'posts' || nextTab === 'tags' || nextTab === 'links') {
        setTabRequests((prev) => {
          const baseTabs: Record<TrendingSection, boolean> =
            prev.client === exploreClient
              ? prev.tabs
              : { posts: false, tags: false, links: false };
          if (prev.client === exploreClient && baseTabs[nextTab]) return prev;
          return {
            client: exploreClient,
            tabs: { ...baseTabs, [nextTab]: true },
          };
        });
      }
    },
    [exploreClient],
  );

  const postsState = useAsyncViewState(
    async () => {
      if (!exploreClient) throw new Error('Not connected');
      return exploreClient.getTrendingStatuses();
    },
    [exploreClient],
    {
      enabled: Boolean(exploreClient && activeRequestedTabs.posts),
      fallbackError: 'Unable to load trending posts',
      onStart: () => {
        setPostsError(null);
        setResolvedPostIds(new Set());
      },
      onSuccess: (nextPosts) => {
        if (nextPosts.length === 0 && !isRemoteSource && isGoToSocial) {
          setPosts([]);
          setPostsError(null);
          setTrendsUnsupported((prev) => ({ ...prev, posts: true }));
          return;
        }
        setTrendsUnsupported((prev) => ({ ...prev, posts: false }));
        setPosts(nextPosts);
        setPostsError(null);
      },
      onError: (message, err) => {
        setPosts([]);
        if (isTrendsUnsupportedError(err)) {
          setPostsError(null);
          setTrendsUnsupported((prev) => ({ ...prev, posts: true }));
          return;
        }
        setPostsError(message);
      },
    },
  );

  const tagsState = useAsyncViewState(
    async () => {
      if (!exploreClient) throw new Error('Not connected');
      return exploreClient.getTrendingTags();
    },
    [exploreClient],
    {
      enabled: Boolean(exploreClient && activeRequestedTabs.tags),
      fallbackError: 'Unable to load trending hashtags',
      onStart: () => {
        setTagsError(null);
      },
      onSuccess: (nextTags) => {
        if (nextTags.length === 0 && !isRemoteSource && isGoToSocial) {
          setTags([]);
          setTagsError(null);
          setTrendsUnsupported((prev) => ({ ...prev, tags: true }));
          return;
        }
        setTrendsUnsupported((prev) => ({ ...prev, tags: false }));
        setTags(nextTags);
        setTagsError(null);
      },
      onError: (message, err) => {
        setTags([]);
        if (isTrendsUnsupportedError(err)) {
          setTagsError(null);
          setTrendsUnsupported((prev) => ({ ...prev, tags: true }));
          return;
        }
        setTagsError(message);
      },
    },
  );

  const linksState = useAsyncViewState(
    async () => {
      if (!exploreClient) throw new Error('Not connected');
      return exploreClient.getTrendingLinks();
    },
    [exploreClient],
    {
      enabled: Boolean(exploreClient && activeRequestedTabs.links),
      fallbackError: 'Unable to load trending news',
      onStart: () => {
        setLinksError(null);
      },
      onSuccess: (nextLinks) => {
        if (nextLinks.length === 0 && !isRemoteSource && isGoToSocial) {
          setLinks([]);
          setLinksError(null);
          setTrendsUnsupported((prev) => ({ ...prev, links: true }));
          return;
        }
        setTrendsUnsupported((prev) => ({ ...prev, links: false }));
        setLinks(nextLinks);
        setLinksError(null);
      },
      onError: (message, err) => {
        setLinks([]);
        if (isTrendsUnsupportedError(err)) {
          setLinksError(null);
          setTrendsUnsupported((prev) => ({ ...prev, links: true }));
          return;
        }
        setLinksError(message);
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
    (section: TrendingSection) => {
      if (!exploreClient) return;
      if (section === 'posts') postsState.retry();
      else if (section === 'tags') tagsState.retry();
      else linksState.retry();
    },
    [exploreClient, postsState, tagsState, linksState],
  );

  const exploreTabs = showCollectionsTab
    ? ALL_EXPLORE_TABS
    : ALL_EXPLORE_TABS.filter(([id]) => id !== 'collections');

  const suggestedServers = SUGGESTED_EXPLORE_SERVERS.filter(
    (host) => host !== activeExploreHost && host !== homeHost,
  );

  const loading =
    tab === 'posts'
      ? postsState.loading
      : tab === 'tags'
        ? tagsState.loading
        : tab === 'links'
          ? linksState.loading
          : false;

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
            selectTab(exploreTabs[(i + 1) % exploreTabs.length][0]);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            selectTab(exploreTabs[(i - 1 + exploreTabs.length) % exploreTabs.length][0]);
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
            onClick={() => selectTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div id={`explore-panel-${tab}`} role="tabpanel" aria-labelledby={`explore-tab-${tab}`}>
        {tab === 'collections' ? (
          <CollectionsView embedded />
        ) : loading ? (
          tab === 'posts' ? (
            <StatusSkeleton count={3} showMedia label="Loading trending posts" />
          ) : (
            <CardSkeleton count={5} variant="card" lines={2} label="Loading Explore" />
          )
        ) : trendsUnsupported[tab] ? (
          <section className="explore-fallback-card" aria-label="Explore another Fediverse server">
            <div className="explore-fallback-header">
              <Globe size={18} color="var(--accent-text)" aria-hidden="true" />
              <h2 className="explore-fallback-title">
                {activeExploreHost || 'This server'} doesn’t publish trending feeds
              </h2>
            </div>
            <p className="explore-fallback-desc">
              {!isRemoteSource && isGoToSocial
                ? 'GoToSocial servers stay lightweight and don’t generate trending posts, hashtags, or news. Pick a public Fediverse server below to browse trends — replies, boosts, and favorites still go through your own account.'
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
                  onAccountHidden={handleAccountHidden}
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
