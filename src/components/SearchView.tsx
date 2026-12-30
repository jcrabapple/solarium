import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OfflineBanner } from './OfflineBanner';
import { Clock, Hash, Search, Trash2, Users, X } from 'lucide-react';
import type { Account, Status, Tag } from '../api/types';
import { useAppActions, useAppCore, type SearchTab } from '../state/AppContext';
import { usePaginatedFeed } from '../state/usePaginatedFeed';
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
import { TabBar } from './TabBar';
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

type SearchFeedItem =
  | { kind: 'post'; id: string; status: Status }
  | { kind: 'account'; id: string; account: Account }
  | { kind: 'hashtag'; id: string; tag: Tag };

function getSearchFeedItemKey(item: SearchFeedItem): string {
  return `${item.kind}:${item.id}`;
}

export const SearchView: React.FC<SearchViewProps> = ({ query = '', tab = 'all' }) => {
  const { client, activeSession } = useAppCore();
  const { navigate, subscribeStatusMutation, announce } = useAppActions();
  const sessionKey = activeSession?.id ?? null;
  const trimmedQuery = query.trim();

  const [inputValue, setInputValue] = useState(query);
  const [recentQueries, setRecentQueries] = useState<string[]>(() => loadRecentSearches(sessionKey));

  const inputRef = useRef<HTMLInputElement>(null);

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

  const searchFeed = usePaginatedFeed<SearchFeedItem, number>({
    scopeKey: `${sessionKey ?? ''}|${trimmedQuery}|${tab}`,
    deps: [client],
    enabled: Boolean(client && trimmedQuery),
    initialCursor: 0,
    getItemKey: getSearchFeedItemKey,
    fallbackError: 'Search is unavailable on this server right now.',
    loadMoreFallbackError: 'Failed to load more results',
    onRefreshStart: () => {
      if (trimmedQuery) {
        saveRecentSearch(sessionKey, trimmedQuery);
      }
    },
    onError: (message, mode) => {
      if (mode === 'nextPage') {
        announce(message);
      }
    },
    fetchPage: async ({ mode, cursor, signal }) => {
      if (!client || !trimmedQuery) {
        return { items: [], hasMore: false, nextCursor: 0 };
      }

      const searchType =
        tab === 'posts'
          ? 'statuses'
          : tab === 'accounts'
            ? 'accounts'
            : tab === 'hashtags'
              ? 'hashtags'
              : undefined;
      const limit = tab === 'all' ? ALL_PREVIEW_LIMIT : SEARCH_PAGE_LIMIT;
      const offset = mode === 'refresh' ? 0 : (cursor ?? 0);

      const res = await client.search(
        trimmedQuery,
        mode === 'refresh'
          ? { type: searchType, limit, offset: 0, signal }
          : { type: searchType, limit: SEARCH_PAGE_LIMIT, offset },
      );

      if (tab === 'all') {
        const items: SearchFeedItem[] = [
          ...(res.accounts ?? []).map((account) => ({
            kind: 'account' as const,
            id: account.id,
            account,
          })),
          ...(res.hashtags ?? []).map((tag) => ({
            kind: 'hashtag' as const,
            id: tag.name.toLowerCase(),
            tag,
          })),
          ...(res.statuses ?? []).map((status) => ({
            kind: 'post' as const,
            id: status.id,
            status,
          })),
        ];
        return { items, hasMore: false, nextCursor: 0 };
      }

      if (tab === 'posts') {
        const incoming = res.statuses ?? [];
        return {
          items: incoming.map((status) => ({ kind: 'post' as const, id: status.id, status })),
          hasMore: incoming.length >= limit,
          nextCursor: offset + incoming.length,
        };
      }

      if (tab === 'accounts') {
        const incoming = res.accounts ?? [];
        return {
          items: incoming.map((account) => ({
            kind: 'account' as const,
            id: account.id,
            account,
          })),
          hasMore: incoming.length >= limit,
          nextCursor: offset + incoming.length,
        };
      }

      const incoming = res.hashtags ?? [];
      return {
        items: incoming.map((tag) => ({
          kind: 'hashtag' as const,
          id: tag.name.toLowerCase(),
          tag,
        })),
        hasMore: incoming.length >= limit,
        nextCursor: offset + incoming.length,
      };
    },
  });

  const posts = useMemo(
    () =>
      searchFeed.items
        .filter((item): item is Extract<SearchFeedItem, { kind: 'post' }> => item.kind === 'post')
        .map((item) => item.status),
    [searchFeed.items],
  );
  const accounts = useMemo(
    () =>
      searchFeed.items
        .filter(
          (item): item is Extract<SearchFeedItem, { kind: 'account' }> => item.kind === 'account',
        )
        .map((item) => item.account),
    [searchFeed.items],
  );
  const hashtags = useMemo(
    () =>
      searchFeed.items
        .filter(
          (item): item is Extract<SearchFeedItem, { kind: 'hashtag' }> => item.kind === 'hashtag',
        )
        .map((item) => item.tag),
    [searchFeed.items],
  );

  const hasMorePosts = tab === 'posts' && searchFeed.hasMore;
  const hasMoreAccounts = tab === 'accounts' && searchFeed.hasMore;
  const hasMoreHashtags = tab === 'hashtags' && searchFeed.hasMore;
  const loading = searchFeed.loading;
  const loadingMore = searchFeed.loadingMore;
  const searchError = searchFeed.initialError;
  const loadMoreError = searchFeed.loadMoreError;

  const updatePost = useCallback(
    (updated: Status) => {
      const unwrapped = updated.reblog ?? updated;
      searchFeed.setItems((prev) =>
        prev.map((item) => {
          if (item.kind !== 'post') return item;
          if (item.status.id === unwrapped.id) {
            return { ...item, status: unwrapped };
          }
          if (item.status.reblog?.id === unwrapped.id) {
            return { ...item, status: { ...item.status, reblog: unwrapped } };
          }
          return item;
        }),
      );
    },
    [searchFeed.setItems],
  );

  const deletePost = useCallback(
    (id: string) => {
      searchFeed.setItems((prev) =>
        prev.filter(
          (item) => !(item.kind === 'post' && (item.id === id || item.status.reblog?.id === id)),
        ),
      );
    },
    [searchFeed.setItems],
  );

  const handleAccountHidden = useCallback(
    (accountId: string) => {
      searchFeed.setItems((prev) =>
        prev.filter(
          (item) =>
            !(
              item.kind === 'post' &&
              (item.status.account.id === accountId ||
                item.status.reblog?.account.id === accountId)
            ),
        ),
      );
    },
    [searchFeed.setItems],
  );

  useEffect(() => {
    if (!subscribeStatusMutation) return;
    return subscribeStatusMutation((ev) => {
      if (ev.type === 'updated') {
        updatePost(ev.status);
      } else if (ev.type === 'deleted') {
        deletePost(ev.statusId);
      } else if (ev.type === 'accountHidden') {
        handleAccountHidden(ev.accountId);
      }
    });
  }, [subscribeStatusMutation, updatePost, deletePost, handleAccountHidden]);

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
    (nextTab: SearchTab) => {
      navigate({ view: 'search', ...(trimmedQuery ? { query: trimmedQuery } : {}), tab: nextTab });
    },
    [navigate, trimmedQuery],
  );

  const handleLoadMore = async () => {
    if (!client || !trimmedQuery || tab === 'all') return;
    await searchFeed.loadMore();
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
            onRetry={() => void searchFeed.retry()}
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

      <OfflineBanner />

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

      <TabBar
        items={SEARCH_TABS.map(([id, label]) => ({ id, label }))}
        activeId={tab}
        onSelect={handleSelectTab}
        ariaLabel="Search result categories"
        idPrefix="search"
      />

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
                        onStatusChange={updatePost}
                        onStatusDelete={deletePost}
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
                  onStatusChange={updatePost}
                  onStatusDelete={deletePost}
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

        {loadMoreError && !loading && (
          <ViewErrorState
            variant="banner"
            message={loadMoreError}
            onRetry={() => void searchFeed.retry()}
          />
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
