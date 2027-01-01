import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OfflineBanner } from './OfflineBanner';
import { ExternalLink, Globe, Hash, RotateCcw, Users } from 'lucide-react';
import { isGoToSocialInstance } from '../api/capabilities';
import { normalizeInstanceHost, RestMastodonClient } from '../api/client';
import type { Account, Relationship, Status, Suggestion, Tag, TrendLink } from '../api/types';
import { useAppActions, useAppSession, type ExploreTab } from '../state/AppContext';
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
import { CardSkeleton, StatusSkeleton } from './Skeleton';
import { SuggestionCard } from './SuggestionCard';
import { TabBar } from './TabBar';
import { ViewErrorState } from './ViewErrorState';
import { FieldError } from './FormField';
import '../styles/features/explore.css';
import '../styles/features/notifications-profile.css';

type TrendingSection = 'posts' | 'tags' | 'links';

const ALL_EXPLORE_TABS: Array<[ExploreTab, string]> = [
  ['suggestions', 'For you'],
  ['posts', 'Trending Posts'],
  ['tags', 'Hashtags'],
  ['links', 'News'],
];

export interface ExploreViewProps {
  initialTab?: ExploreTab;
}

export const ExploreView: React.FC<ExploreViewProps> = ({ initialTab }) => {
  const { client, activeSession, instanceInfo } = useAppSession();
  const { navigate, subscribeStatusMutation, announce } = useAppActions();
  const homeHost = client ? normalizeInstanceHost(client.instance) : '';
  const sourceScopeId = activeSession?.id ?? (homeHost || null);
  const isGoToSocial = isGoToSocialInstance(instanceInfo);
  const isAuthenticated = Boolean(client?.isAuthenticated);

  const [tab, setTab] = useState<ExploreTab>(() => {
    if (initialTab === 'suggestions') {
      return isAuthenticated ? 'suggestions' : 'posts';
    }
    return initialTab ?? 'posts';
  });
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
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [suggestionRels, setSuggestionRels] = useState<Record<string, Relationship>>({});
  const [suggestionFollowBusy, setSuggestionFollowBusy] = useState<Record<string, boolean>>({});
  const [postsError, setPostsError] = useState<string | null>(null);
  const [tagsError, setTagsError] = useState<string | null>(null);
  const [linksError, setLinksError] = useState<string | null>(null);
  const [suggestionsError, setSuggestionsError] = useState<string | null>(null);
  const [suggestionsUnsupported, setSuggestionsUnsupported] = useState(false);
  const [trendsUnsupported, setTrendsUnsupported] = useState<Record<TrendingSection, boolean>>({
    posts: false,
    tags: false,
    links: false,
  });
  const suggestionsRef = useRef<Suggestion[]>(suggestions);
  suggestionsRef.current = suggestions;

  const handleStatusDelete = useCallback((id: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== id && p.reblog?.id !== id));
  }, []);

  const handleAccountHidden = useCallback((accountId: string) => {
    setPosts((prev) =>
      prev.filter((p) => p.account.id !== accountId && p.reblog?.account.id !== accountId),
    );
    setSuggestions((prev) => prev.filter((item) => item.account.id !== accountId));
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
    tabs: Record<ExploreTab, boolean>;
  }>(() => ({
    client: exploreClient,
    tabs: {
      suggestions: tab === 'suggestions',
      posts: tab === 'posts',
      tags: tab === 'tags',
      links: tab === 'links',
    },
  }));

  const activeRequestedTabs: Record<ExploreTab, boolean> =
    tabRequests.client === exploreClient
      ? tabRequests.tabs
      : {
          suggestions: tab === 'suggestions',
          posts: tab === 'posts',
          tags: tab === 'tags',
          links: tab === 'links',
        };

  useEffect(() => {
    setPosts([]);
    setTags([]);
    setLinks([]);
    setSuggestions([]);
    setSuggestionRels({});
    setSuggestionFollowBusy({});
    setPostsError(null);
    setTagsError(null);
    setLinksError(null);
    setSuggestionsError(null);
    setSuggestionsUnsupported(false);
    setTrendsUnsupported({ posts: false, tags: false, links: false });
    setResolvedPostIds(new Set());
    setTabRequests({
      client: exploreClient,
      tabs: {
        suggestions: tab === 'suggestions',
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
      setTabRequests((prev) => {
        const baseTabs: Record<ExploreTab, boolean> =
          prev.client === exploreClient
            ? prev.tabs
            : { suggestions: false, posts: false, tags: false, links: false };
        if (prev.client === exploreClient && baseTabs[nextTab]) return prev;
        return {
          client: exploreClient,
          tabs: { ...baseTabs, [nextTab]: true },
        };
      });
    },
    [exploreClient],
  );

  useEffect(() => {
    if (!initialTab) return;
    const resolved = initialTab === 'suggestions' && !isAuthenticated ? 'posts' : initialTab;
    selectTab(resolved);
  }, [initialTab, isAuthenticated, selectTab]);

  useEffect(() => {
    if (!isAuthenticated && tab === 'suggestions') {
      selectTab('posts');
    }
  }, [isAuthenticated, tab, selectTab]);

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

  const suggestionsState = useAsyncViewState(
    async () => {
      if (!client || !isAuthenticated) throw new Error('Not connected');
      if (typeof client.getSuggestions !== 'function') {
        const err = new Error('Not implemented') as Error & { status?: number };
        err.status = 501;
        throw err;
      }
      const nextSuggestions = await client.getSuggestions({ limit: 20 });
      const ids = nextSuggestions.map((item) => item.account.id);
      let relMap: Record<string, Relationship> = {};
      if (ids.length > 0 && typeof client.getRelationships === 'function') {
        try {
          const rels = await client.getRelationships(ids);
          relMap = Object.fromEntries(rels.map((r) => [r.id, r]));
        } catch {
          // Non-fatal: suggestions still render with default relationship state
        }
      }
      return { suggestions: nextSuggestions, relationships: relMap };
    },
    [client, isAuthenticated, isRemoteSource],
    {
      enabled: Boolean(client && isAuthenticated && !isRemoteSource && activeRequestedTabs.suggestions),
      fallbackError: 'Unable to load account suggestions',
      onStart: () => {
        setSuggestionsError(null);
      },
      onSuccess: (result) => {
        if (result.suggestions.length === 0 && !isRemoteSource && isGoToSocial) {
          setSuggestions([]);
          setSuggestionRels({});
          setSuggestionsError(null);
          setSuggestionsUnsupported(true);
          return;
        }
        setSuggestionsUnsupported(false);
        setSuggestions(result.suggestions);
        setSuggestionRels(result.relationships);
        setSuggestionsError(null);
      },
      onError: (message, err) => {
        setSuggestions([]);
        setSuggestionRels({});
        if (isTrendsUnsupportedError(err)) {
          setSuggestionsError(null);
          setSuggestionsUnsupported(true);
          return;
        }
        setSuggestionsError(message);
      },
    },
  );

  const handleSuggestionFollowToggle = useCallback(
    async (account: Account) => {
      if (!client?.isAuthenticated) return;
      const currentRel = suggestionRels[account.id];
      const nextFollow = !(currentRel?.following || currentRel?.requested);
      const displayName = account.display_name || account.username;

      setSuggestionFollowBusy((prev) => ({ ...prev, [account.id]: true }));
      try {
        const updated = await client.followAccount(account.id, nextFollow);
        setSuggestionRels((prev) => ({ ...prev, [account.id]: updated }));
        announce(
          updated.following
            ? `Following ${displayName}`
            : updated.requested
              ? `Follow request sent to ${displayName}`
              : `Unfollowed ${displayName}`,
        );
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Could not update follow status');
      } finally {
        setSuggestionFollowBusy((prev) => ({ ...prev, [account.id]: false }));
      }
    },
    [client, suggestionRels, announce],
  );

  const handleSuggestionDismiss = useCallback(
    async (account: Account) => {
      if (!client?.isAuthenticated) return;
      const displayName = account.display_name || account.username;
      const prevList = suggestionsRef.current;
      const removedIndex = prevList.findIndex((item) => item.account.id === account.id);
      if (removedIndex === -1) return;
      const removedItem = prevList[removedIndex];

      setSuggestions((prev) => prev.filter((item) => item.account.id !== account.id));
      announce(`Dismissed suggestion for ${displayName}`);

      try {
        await client.dismissSuggestion(account.id);
      } catch {
        setSuggestions((prev) => {
          if (prev.some((item) => item.account.id === account.id)) return prev;
          const next = [...prev];
          const insertAt = Math.min(removedIndex, next.length);
          next.splice(insertAt, 0, removedItem);
          return next;
        });
        announce(`Could not dismiss suggestion for ${displayName}. Please try again.`);
      }
    },
    [client, announce],
  );

  const handleOpenProfile = useCallback(
    (accountId: string) => {
      navigate({ view: 'profile', accountId });
    },
    [navigate],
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

  const exploreTabs = useMemo(
    () =>
      isAuthenticated
        ? ALL_EXPLORE_TABS
        : ALL_EXPLORE_TABS.filter(([id]) => id !== 'suggestions'),
    [isAuthenticated],
  );

  const suggestedServers = SUGGESTED_EXPLORE_SERVERS.filter(
    (host) => host !== activeExploreHost && host !== homeHost,
  );

  const loading =
    tab === 'suggestions'
      ? !isRemoteSource && suggestionsState.loading
      : tab === 'posts'
        ? postsState.loading
        : tab === 'tags'
          ? tagsState.loading
          : linksState.loading;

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
          aria-invalid={Boolean(serverInputError) || undefined}
          aria-describedby={serverInputError ? `${idPrefix}-server-input-error` : undefined}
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
      <FieldError id={`${idPrefix}-server-input-error`} message={serverInputError} />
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

      <OfflineBanner />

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

      <TabBar
        items={exploreTabs.map(([id, label]) => ({ id, label }))}
        activeId={tab}
        onSelect={selectTab}
        ariaLabel="Explore sections"
        idPrefix="explore"
      />

      <div id={`explore-panel-${tab}`} role="tabpanel" aria-labelledby={`explore-tab-${tab}`}>
        {tab === 'suggestions' ? (
          isRemoteSource ? (
            <section
              className="explore-fallback-card"
              aria-label="Personalized suggestions unavailable on remote server"
            >
              <div className="explore-fallback-header">
                <Users size={18} color="var(--accent-text)" aria-hidden="true" />
                <h2 className="explore-fallback-title">
                  Personalized suggestions require your home server
                </h2>
              </div>
              <p className="explore-fallback-desc">
                Follow recommendations are personalized using your account on{' '}
                {homeHost || 'your home server'} and aren’t available while browsing{' '}
                {remoteHost}. Switch back to {homeHost || 'your home server'} to see accounts
                recommended for you, or browse Trending Posts on {remoteHost}.
              </p>
              <div className="explore-fallback-actions">
                {homeHost && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => selectExploreServer(null)}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>Use {homeHost}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => selectTab('posts')}
                >
                  Browse Trending Posts
                </button>
              </div>
            </section>
          ) : loading ? (
            <CardSkeleton count={4} variant="card" lines={2} label="Loading account suggestions" />
          ) : suggestionsUnsupported ? (
            <section
              className="explore-fallback-card"
              aria-label="Personalized suggestions unavailable"
            >
              <div className="explore-fallback-header">
                <Users size={18} color="var(--accent-text)" aria-hidden="true" />
                <h2 className="explore-fallback-title">
                  {homeHost || 'This server'} doesn’t publish follow suggestions
                </h2>
              </div>
              <p className="explore-fallback-desc">
                Personalized account recommendations aren’t supported by this server right now.
                You can still discover active accounts through Trending Posts, Hashtags, and News.
              </p>
              <div className="explore-fallback-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => selectTab('posts')}
                >
                  Browse Trending Posts
                </button>
              </div>
            </section>
          ) : suggestionsError ? (
            <ViewErrorState
              message={suggestionsError}
              onRetry={() => suggestionsState.retry()}
            />
          ) : suggestions.length ? (
            <>
              <div className="explore-suggestions-intro">
                Accounts recommended for you on <strong>{homeHost || 'your server'}</strong>
              </div>
              <div className="explore-suggestions-list">
                {suggestions.map((item) => (
                  <SuggestionCard
                    key={item.account.id}
                    suggestion={item}
                    relationship={suggestionRels[item.account.id]}
                    followBusy={Boolean(suggestionFollowBusy[item.account.id])}
                    onFollowToggle={(acc) => void handleSuggestionFollowToggle(acc)}
                    onDismiss={(acc) => void handleSuggestionDismiss(acc)}
                    onOpenProfile={handleOpenProfile}
                  />
                ))}
              </div>
            </>
          ) : (
            <div className="empty-state">
              <p style={{ margin: 0, fontWeight: 600 }}>No account suggestions right now.</p>
              <p style={{ marginTop: 6, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                Check back later or explore trending conversations across the Fediverse.
              </p>
              <button
                type="button"
                className="btn btn-sm"
                style={{ marginTop: 12 }}
                onClick={() => selectTab('posts')}
              >
                Browse Trending Posts
              </button>
            </div>
          )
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
