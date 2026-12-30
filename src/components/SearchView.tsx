import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Hash, Search, Trash2, Users, X } from 'lucide-react';
import { isAbortError } from '../api/client';
import type { Account, Status, Tag } from '../api/types';
import { useAppActions, useAppCore, type SearchTab } from '../state/AppContext';
import { formatCompactNumber, htmlToPlainText } from '../utils/html';
import {
  RECENT_SEARCHES_EVENT,
  clearRecentSearches,
  loadRecentSearches,
  removeRecentSearch,
  saveRecentSearch,
} from '../utils/recentSearches';
import { AccountName } from './RichText';
import { CardSkeleton, StatusSkeleton } from './Skeleton';
import { StatusCard } from './StatusCard';
import { ViewErrorState } from './ViewErrorState';

interface SearchViewProps {
  query?: string;
  tab?: SearchTab;
}

export const SEARCH_PAGE_LIMIT = 20;
const ALL_PREVIEW_LIMIT = 10;

const SEARCH_TABS: Array<[SearchTab, string]> = [
  ['all', 'All'],
  ['posts', 'Posts'],
  ['accounts', 'Accounts'],
  ['hashtags', 'Hashtags'],
];

function dedupeById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

function dedupeTags(existing: Tag[], incoming: Tag[]): Tag[] {
  const seen = new Set(existing.map((t) => t.name.toLowerCase()));
  const merged = [...existing];
  for (const item of incoming) {
    const key = item.name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

export const SearchView: React.FC<SearchViewProps> = ({ query = '', tab = 'all' }) => {
  const { client, activeSession } = useAppCore();
  const { navigate, subscribeStatusMutation, announce } = useAppActions();
  const sessionKey = activeSession?.id ?? null;
  const trimmedQuery = query.trim();

  const [inputValue, setInputValue] = useState(query);
  const [recentQueries, setRecentQueries] = useState<string[]>(() => loadRecentSearches(sessionKey));

  const [posts, setPosts] = useState<Status[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [hashtags, setHashtags] = useState<Tag[]>([]);

  const [postsOffset, setPostsOffset] = useState(0);
  const [accountsOffset, setAccountsOffset] = useState(0);
  const [hashtagsOffset, setHashtagsOffset] = useState(0);

  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [hasMoreAccounts, setHasMoreAccounts] = useState(false);
  const [hasMoreHashtags, setHasMoreHashtags] = useState(false);

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchRetryTick, setSearchRetryTick] = useState(0);

  const tabRefs = useRef<Partial<Record<SearchTab, HTMLButtonElement | null>>>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRequestRef = useRef(0);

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
        setPosts((prev) => prev.filter((p) => p.id !== ev.statusId && p.reblog?.id !== ev.statusId));
      } else if (ev.type === 'accountHidden') {
        handleAccountHidden(ev.accountId);
      }
    });
  }, [subscribeStatusMutation, handleAccountHidden]);

  useEffect(() => {
    setInputValue(query);
  }, [query]);

  useEffect(() => {
    setRecentQueries(loadRecentSearches(sessionKey));
    const onRecentChanged = () => {
      setRecentQueries(loadRecentSearches(sessionKey));
    };
    window.addEventListener(RECENT_SEARCHES_EVENT, onRecentChanged);
    return () => window.removeEventListener(RECENT_SEARCHES_EVENT, onRecentChanged);
  }, [sessionKey]);

  useEffect(() => {
    if (!client || !trimmedQuery) {
      setPosts([]);
      setAccounts([]);
      setHashtags([]);
      setPostsOffset(0);
      setAccountsOffset(0);
      setHashtagsOffset(0);
      setHasMorePosts(false);
      setHasMoreAccounts(false);
      setHasMoreHashtags(false);
      setLoading(false);
      setLoadingMore(false);
      setSearchError(null);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const reqId = ++activeRequestRef.current;

    saveRecentSearch(sessionKey, trimmedQuery);
    setLoading(true);
    setLoadingMore(false);
    setSearchError(null);

    const searchType =
      tab === 'posts'
        ? 'statuses'
        : tab === 'accounts'
          ? 'accounts'
          : tab === 'hashtags'
            ? 'hashtags'
            : undefined;
    const limit = tab === 'all' ? ALL_PREVIEW_LIMIT : SEARCH_PAGE_LIMIT;

    void client
      .search(trimmedQuery, { type: searchType, limit, offset: 0, signal: controller.signal })
      .then((res) => {
        if (cancelled || controller.signal.aborted || activeRequestRef.current !== reqId) return;
        const nextPosts = dedupeById([], res.statuses ?? []);
        const nextAccounts = dedupeById([], res.accounts ?? []);
        const nextTags = dedupeTags([], res.hashtags ?? []);

        setPosts(nextPosts);
        setAccounts(nextAccounts);
        setHashtags(nextTags);

        setPostsOffset(res.statuses?.length ?? 0);
        setAccountsOffset(res.accounts?.length ?? 0);
        setHashtagsOffset(res.hashtags?.length ?? 0);

        setHasMorePosts(tab === 'posts' && (res.statuses?.length ?? 0) >= limit);
        setHasMoreAccounts(tab === 'accounts' && (res.accounts?.length ?? 0) >= limit);
        setHasMoreHashtags(tab === 'hashtags' && (res.hashtags?.length ?? 0) >= limit);
      })
      .catch((err) => {
        if (cancelled || controller.signal.aborted || isAbortError(err) || activeRequestRef.current !== reqId) {
          return;
        }
        setPosts([]);
        setAccounts([]);
        setHashtags([]);
        setHasMorePosts(false);
        setHasMoreAccounts(false);
        setHasMoreHashtags(false);
        setSearchError(
          err instanceof Error && err.message
            ? err.message
            : 'Search is unavailable on this server right now.',
        );
      })
      .finally(() => {
        if (!cancelled && !controller.signal.aborted && activeRequestRef.current === reqId) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [client, trimmedQuery, tab, sessionKey, searchRetryTick]);

  const handleSubmit = (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const next = inputValue.trim();
    if (!next) {
      navigate({ view: 'search', tab });
      return;
    }
    saveRecentSearch(sessionKey, next);
    navigate({ view: 'search', query: next, tab });
  };

  const handleSelectTab = useCallback(
    (nextTab: SearchTab, moveFocus = false) => {
      navigate({ view: 'search', ...(trimmedQuery ? { query: trimmedQuery } : {}), tab: nextTab });
      if (moveFocus) {
        tabRefs.current[nextTab]?.focus();
      }
    },
    [navigate, trimmedQuery],
  );

  const handleLoadMore = async () => {
    if (!client || !trimmedQuery || loadingMore || tab === 'all') return;
    const reqId = activeRequestRef.current;
    const searchType = tab === 'posts' ? 'statuses' : tab === 'accounts' ? 'accounts' : 'hashtags';
    const currentOffset =
      tab === 'posts' ? postsOffset : tab === 'accounts' ? accountsOffset : hashtagsOffset;

    setLoadingMore(true);
    try {
      const res = await client.search(trimmedQuery, {
        type: searchType,
        limit: SEARCH_PAGE_LIMIT,
        offset: currentOffset,
      });
      if (activeRequestRef.current !== reqId) return;

      if (tab === 'posts') {
        const incoming = res.statuses ?? [];
        setPosts((prev) => dedupeById(prev, incoming));
        setPostsOffset((prev) => prev + incoming.length);
        setHasMorePosts(incoming.length >= SEARCH_PAGE_LIMIT);
      } else if (tab === 'accounts') {
        const incoming = res.accounts ?? [];
        setAccounts((prev) => dedupeById(prev, incoming));
        setAccountsOffset((prev) => prev + incoming.length);
        setHasMoreAccounts(incoming.length >= SEARCH_PAGE_LIMIT);
      } else if (tab === 'hashtags') {
        const incoming = res.hashtags ?? [];
        setHashtags((prev) => dedupeTags(prev, incoming));
        setHashtagsOffset((prev) => prev + incoming.length);
        setHasMoreHashtags(incoming.length >= SEARCH_PAGE_LIMIT);
      }
    } catch (err) {
      if (activeRequestRef.current !== reqId) return;
      announce(err instanceof Error ? err.message : 'Failed to load more results');
      if (tab === 'posts') setHasMorePosts(false);
      if (tab === 'accounts') setHasMoreAccounts(false);
      if (tab === 'hashtags') setHasMoreHashtags(false);
    } finally {
      if (activeRequestRef.current === reqId) {
        setLoadingMore(false);
      }
    }
  };

  const handleRunRecent = (q: string) => {
    setInputValue(q);
    saveRecentSearch(sessionKey, q);
    navigate({ view: 'search', query: q, tab });
  };

  const handleRemoveRecent = (q: string) => {
    setRecentQueries(removeRecentSearch(sessionKey, q));
  };

  const handleClearRecent = () => {
    clearRecentSearches(sessionKey);
    setRecentQueries([]);
    announce('Cleared recent searches');
  };

  const renderAccountRow = (acc: Account) => {
    const bio = htmlToPlainText(acc.note);
    return (
      <button
        key={acc.id}
        type="button"
        className="search-account-row"
        onClick={() => navigate({ view: 'profile', accountId: acc.id })}
      >
        <img
          src={acc.avatar_static || acc.avatar}
          alt=""
          className="avatar avatar-md"
          loading="lazy"
        />
        <div className="search-account-body">
          <div className="search-account-head">
            <span className="search-account-name">
              <AccountName name={acc.display_name || acc.username} emojis={acc.emojis} />
            </span>
            <span className="search-account-acct">@{acc.acct}</span>
          </div>
          {bio && <div className="search-account-bio">{bio}</div>}
          <div className="search-account-stats">
            <span>
              <strong>{formatCompactNumber(acc.following_count)}</strong> following
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong>{formatCompactNumber(acc.followers_count)}</strong> followers
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong>{formatCompactNumber(acc.statuses_count)}</strong> posts
            </span>
          </div>
        </div>
      </button>
    );
  };

  const renderHashtagRow = (tag: Tag) => {
    const uses = tag.history?.[0]?.uses;
    const accountsCount = tag.history?.[0]?.accounts;
    return (
      <button
        key={tag.name}
        type="button"
        className="profile-field-row search-hashtag-row"
        onClick={() => navigate({ view: 'tag', tag: tag.name })}
      >
        <span className="search-hashtag-name">
          <Hash size={16} color="var(--accent-text)" aria-hidden="true" />
          <span>{tag.name}</span>
        </span>
        {uses ? (
          <span className="search-hashtag-meta">
            {Number(uses).toLocaleString()} posts
            {accountsCount ? ` · ${Number(accountsCount).toLocaleString()} people` : ''}
          </span>
        ) : (
          <span className="search-hashtag-meta">View hashtag timeline</span>
        )}
      </button>
    );
  };

  const renderEmptyState = (kind: SearchTab) => {
    if (searchError) {
      return (
        <div>
          <ViewErrorState
            title="Couldn’t complete search"
            message={searchError}
            onRetry={() => setSearchRetryTick((t) => t + 1)}
          />
          <p
            style={{
              margin: '-12px 20px 24px',
              textAlign: 'center',
              fontSize: '0.84rem',
              color: 'var(--text-muted)',
            }}
          >
            Some Mastodon servers restrict or disable full-text search, especially for signed-out sessions.
          </p>
        </div>
      );
    }

    if (kind === 'posts') {
      return (
        <div className="empty-state" role="status">
          <p style={{ margin: '0 0 6px', fontWeight: 600, color: 'var(--text-primary)' }}>
            No matching posts for “{trimmedQuery}”
          </p>
          <p style={{ margin: 0, fontSize: '0.85rem' }}>
            Some Mastodon servers disable full-text post search or limit results to posts you’ve interacted with.
          </p>
        </div>
      );
    }

    if (kind === 'accounts') {
      return (
        <div className="empty-state" role="status">
          No matching accounts found for “{trimmedQuery}”.
        </div>
      );
    }

    if (kind === 'hashtags') {
      return (
        <div className="empty-state" role="status">
          No matching hashtags found for “{trimmedQuery}”.
        </div>
      );
    }

    return (
      <div className="empty-state" role="status">
        <p style={{ margin: '0 0 6px', fontWeight: 600, color: 'var(--text-primary)' }}>
          No results found for “{trimmedQuery}”
        </p>
        <p style={{ margin: 0, fontSize: '0.85rem' }}>
          Try a different keyword, account handle, or hashtag. Some servers disable full-text post search.
        </p>
      </div>
    );
  };

  const showLoadMore =
    (tab === 'posts' && hasMorePosts) ||
    (tab === 'accounts' && hasMoreAccounts) ||
    (tab === 'hashtags' && hasMoreHashtags);

  return (
    <div className="search-view">
      <header className="center-header">
        <div>
          <h1 className="center-header-title">Search</h1>
          <div className="center-header-subtitle">
            {trimmedQuery
              ? `Results for “${trimmedQuery}” on ${activeSession?.instance ?? 'server'}`
              : `Find posts, people, and hashtags on ${activeSession?.instance ?? 'server'}`}
          </div>
        </div>
      </header>

      <form className="search-page-form" onSubmit={handleSubmit} role="search" aria-label="Search Solarium">
        <div className="search-box search-page-input-wrap">
          <Search size={16} aria-hidden="true" />
          <label htmlFor="search-page-input" className="sr-only">
            Search posts, accounts, and hashtags
          </label>
          <input
            ref={inputRef}
            id="search-page-input"
            type="search"
            className="input"
            placeholder="Search posts, accounts, #hashtags…"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
          />
          {inputValue && (
            <button
              type="button"
              className="btn btn-ghost btn-icon search-page-clear-btn"
              aria-label="Clear search query"
              onClick={() => {
                setInputValue('');
                if (trimmedQuery) {
                  navigate({ view: 'search', tab });
                }
                inputRef.current?.focus();
              }}
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
        <button type="submit" className="btn btn-primary">
          Search
        </button>
      </form>

      <div
        className="tabs-bar"
        role="tablist"
        aria-label="Search result categories"
        onKeyDown={(e) => {
          const idx = SEARCH_TABS.findIndex(([id]) => id === tab);
          if (idx === -1) return;
          let nextIdx: number | null = null;
          if (e.key === 'ArrowRight') {
            nextIdx = (idx + 1) % SEARCH_TABS.length;
          } else if (e.key === 'ArrowLeft') {
            nextIdx = (idx - 1 + SEARCH_TABS.length) % SEARCH_TABS.length;
          } else if (e.key === 'Home') {
            nextIdx = 0;
          } else if (e.key === 'End') {
            nextIdx = SEARCH_TABS.length - 1;
          }
          if (nextIdx !== null) {
            e.preventDefault();
            handleSelectTab(SEARCH_TABS[nextIdx][0], true);
          }
        }}
      >
        {SEARCH_TABS.map(([id, label]) => (
          <button
            key={id}
            ref={(el) => {
              tabRefs.current[id] = el;
            }}
            id={`search-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls={`search-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            className="tab-btn"
            onClick={() => handleSelectTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div id={`search-panel-${tab}`} role="tabpanel" aria-labelledby={`search-tab-${tab}`}>
        {!trimmedQuery ? (
          <div className="search-empty-landing">
            {recentQueries.length > 0 ? (
              <section className="search-recent-section" aria-label="Recent searches">
                <div className="search-section-header">
                  <h2 className="search-section-title">Recent searches</h2>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleClearRecent}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    Clear all
                  </button>
                </div>
                <ul className="search-recent-list">
                  {recentQueries.map((q) => (
                    <li key={q} className="search-recent-item">
                      <button
                        type="button"
                        className="search-recent-run"
                        onClick={() => handleRunRecent(q)}
                      >
                        <Clock size={14} aria-hidden="true" />
                        <span>{q}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon search-recent-remove"
                        aria-label={`Remove "${q}" from recent searches`}
                        onClick={() => handleRemoveRecent(q)}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : (
              <div className="empty-state">
                Enter a keyword, @handle, or #hashtag above to search across posts, accounts, and hashtags.
              </div>
            )}
          </div>
        ) : loading ? (
          tab === 'posts' ? (
            <StatusSkeleton count={3} label={`Searching posts for ${trimmedQuery}`} />
          ) : (
            <CardSkeleton
              count={4}
              variant="row"
              showAvatar={tab !== 'hashtags'}
              lines={2}
              label={`Searching for ${trimmedQuery}`}
            />
          )
        ) : searchError ? (
          renderEmptyState(tab)
        ) : tab === 'all' ? (
          accounts.length === 0 && hashtags.length === 0 && posts.length === 0 ? (
            renderEmptyState('all')
          ) : (
            <div className="search-all-sections">
              {accounts.length > 0 && (
                <section className="search-category-section" aria-label="Matching accounts">
                  <div className="search-section-header">
                    <h2 className="search-section-title">
                      <Users size={15} aria-hidden="true" />
                      Accounts
                    </h2>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleSelectTab('accounts')}
                    >
                      View all accounts
                    </button>
                  </div>
                  <div className="search-list-stack">
                    {accounts.slice(0, 4).map(renderAccountRow)}
                  </div>
                </section>
              )}

              {hashtags.length > 0 && (
                <section className="search-category-section" aria-label="Matching hashtags">
                  <div className="search-section-header">
                    <h2 className="search-section-title">
                      <Hash size={15} aria-hidden="true" />
                      Hashtags
                    </h2>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleSelectTab('hashtags')}
                    >
                      View all hashtags
                    </button>
                  </div>
                  <div className="search-list-stack">
                    {hashtags.slice(0, 5).map(renderHashtagRow)}
                  </div>
                </section>
              )}

              {posts.length > 0 && (
                <section className="search-category-section is-posts" aria-label="Matching posts">
                  <div className="search-section-header search-section-header-padded">
                    <h2 className="search-section-title">Posts</h2>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleSelectTab('posts')}
                    >
                      View all posts
                    </button>
                  </div>
                  <div>
                    {posts.map((s) => (
                      <StatusCard
                        key={s.id}
                        status={s}
                        onStatusChange={(updated) =>
                          setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
                        }
                        onStatusDelete={(id) =>
                          setPosts((prev) => prev.filter((p) => p.id !== id && p.reblog?.id !== id))
                        }
                        onAccountHidden={handleAccountHidden}
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>
          )
        ) : tab === 'posts' ? (
          posts.length > 0 ? (
            <div>
              {posts.map((s) => (
                <StatusCard
                  key={s.id}
                  status={s}
                  onStatusChange={(updated) =>
                    setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
                  }
                  onStatusDelete={(id) =>
                    setPosts((prev) => prev.filter((p) => p.id !== id && p.reblog?.id !== id))
                  }
                  onAccountHidden={handleAccountHidden}
                />
              ))}
            </div>
          ) : (
            renderEmptyState('posts')
          )
        ) : tab === 'accounts' ? (
          accounts.length > 0 ? (
            <div className="search-category-section">
              <div className="search-list-stack">{accounts.map(renderAccountRow)}</div>
            </div>
          ) : (
            renderEmptyState('accounts')
          )
        ) : hashtags.length > 0 ? (
          <div className="search-category-section">
            <div className="search-list-stack">{hashtags.map(renderHashtagRow)}</div>
          </div>
        ) : (
          renderEmptyState('hashtags')
        )}

        {showLoadMore && !loading && (
          <div className="search-load-more">
            <button
              type="button"
              className="btn"
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
            >
              {loadingMore ? 'Loading more…' : 'Load more'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
