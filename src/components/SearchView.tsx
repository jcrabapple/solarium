import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Hash,
  Info,
  Search,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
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
  accountId?: string;
  accountLabel?: string;
  following?: boolean;
}

export const SEARCH_PAGE_LIMIT = 20;
const ALL_PREVIEW_LIMIT = 10;

const SEARCH_TABS: Array<[SearchTab, string]> = [
  ['all', 'All'],
  ['posts', 'Posts'],
  ['accounts', 'Accounts'],
  ['hashtags', 'Hashtags'],
];

export interface SearchOperatorTemplate {
  prefix: string;
  example: string;
  description: string;
  requiresAuth?: boolean;
}

export const SEARCH_OPERATORS: readonly SearchOperatorTemplate[] = [
  { prefix: 'from:', example: 'from:user', description: 'Posts by an account' },
  { prefix: 'has:', example: 'has:media', description: 'Posts with media' },
  { prefix: 'is:', example: 'is:reply', description: 'Replies only' },
  {
    prefix: 'in:',
    example: 'in:library',
    description: 'Posts you interacted with',
    requiresAuth: true,
  },
  { prefix: 'language:', example: 'language:en', description: 'Filter by language' },
  { prefix: 'before:', example: 'before:YYYY-MM-DD', description: 'Before a date' },
  { prefix: 'after:', example: 'after:YYYY-MM-DD', description: 'After a date' },
  { prefix: 'during:', example: 'during:YYYY-MM-DD', description: 'On a specific date' },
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

function formatAccountScopeLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

export const SearchView: React.FC<SearchViewProps> = ({
  query = '',
  tab = 'all',
  accountId,
  accountLabel,
  following = false,
}) => {
  const { client, capabilities, activeSession } = useAppCore();
  const { navigate, announce, ensureFullTextSearchCapability } = useAppActions();
  const sessionKey = activeSession?.id ?? null;
  const isAuthenticated = Boolean(client?.isAuthenticated);
  const trimmedQuery = query.trim();
  const activeAccountId = accountId?.trim() || undefined;
  const effectiveFollowing = Boolean(isAuthenticated && following);

  const [inputValue, setInputValue] = useState(query);
  const [recentQueries, setRecentQueries] = useState<string[]>(() => loadRecentSearches(sessionKey));
  const [resolvedAccountHandle, setResolvedAccountHandle] = useState<string | null>(
    accountLabel ? formatAccountScopeLabel(accountLabel) : null,
  );
  const [optionsOpen, setOptionsOpen] = useState(false);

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
  const operatorBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const controlsContainerRef = useRef<HTMLDivElement>(null);
  const selectionRef = useRef<{ start: number; end: number } | null>(null);
  const suppressFocusOpenRef = useRef(false);
  const activeRequestRef = useRef(0);

  useEffect(() => {
    void ensureFullTextSearchCapability?.();
  }, [ensureFullTextSearchCapability]);

  useEffect(() => {
    setInputValue(query);
  }, [query]);

  useEffect(() => {
    if (!activeAccountId) {
      setResolvedAccountHandle(null);
      return;
    }
    if (accountLabel?.trim()) {
      setResolvedAccountHandle(formatAccountScopeLabel(accountLabel));
      return;
    }
    if (!client) {
      setResolvedAccountHandle(activeAccountId);
      return;
    }
    let cancelled = false;
    setResolvedAccountHandle(activeAccountId);
    void client
      .getAccount(activeAccountId)
      .then((acc) => {
        if (!cancelled && acc?.acct) {
          setResolvedAccountHandle(formatAccountScopeLabel(acc.acct));
        }
      })
      .catch(() => {
        // Keep fallback accountId label
      });
    return () => {
      cancelled = true;
    };
  }, [activeAccountId, accountLabel, client]);

  useEffect(() => {
    if (activeAccountId && !trimmedQuery) {
      inputRef.current?.focus();
    }
  }, [activeAccountId, trimmedQuery]);

  useEffect(() => {
    if (!optionsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        controlsContainerRef.current &&
        !controlsContainerRef.current.contains(e.target as Node)
      ) {
        setOptionsOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [optionsOpen]);

  useEffect(() => {
    setRecentQueries(loadRecentSearches(sessionKey));
    const onRecentChanged = () => {
      setRecentQueries(loadRecentSearches(sessionKey));
    };
    window.addEventListener(RECENT_SEARCHES_EVENT, onRecentChanged);
    return () => window.removeEventListener(RECENT_SEARCHES_EVENT, onRecentChanged);
  }, [sessionKey]);

  const buildSearchRoute = useCallback(
    (overrides?: {
      query?: string;
      tab?: SearchTab;
      accountId?: string | null;
      accountLabel?: string | null;
      following?: boolean;
    }) => {
      const nextQuery = overrides && 'query' in overrides ? overrides.query?.trim() : trimmedQuery;
      const nextTab = overrides?.tab ?? tab;
      const nextAccountId =
        overrides && 'accountId' in overrides ? overrides.accountId || undefined : activeAccountId;
      const nextAccountLabel =
        nextAccountId
          ? overrides && 'accountLabel' in overrides
            ? overrides.accountLabel || undefined
            : resolvedAccountHandle || accountLabel || undefined
          : undefined;
      const nextFollowing =
        isAuthenticated &&
        (overrides && 'following' in overrides ? Boolean(overrides.following) : effectiveFollowing);

      return {
        view: 'search' as const,
        ...(nextQuery ? { query: nextQuery } : {}),
        tab: nextTab,
        ...(nextAccountId ? { accountId: nextAccountId } : {}),
        ...(nextAccountLabel ? { accountLabel: nextAccountLabel } : {}),
        ...(nextFollowing ? { following: true } : {}),
      };
    },
    [
      trimmedQuery,
      tab,
      activeAccountId,
      resolvedAccountHandle,
      accountLabel,
      isAuthenticated,
      effectiveFollowing,
    ],
  );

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

    const searchType: 'accounts' | 'hashtags' | 'statuses' | undefined =
      tab === 'posts'
        ? 'statuses'
        : tab === 'accounts'
          ? 'accounts'
          : tab === 'hashtags'
            ? 'hashtags'
            : undefined;
    const limit = tab === 'all' ? ALL_PREVIEW_LIMIT : SEARCH_PAGE_LIMIT;

    const searchOpts = {
      type: searchType,
      limit,
      offset: 0,
      ...(activeAccountId ? { account_id: activeAccountId } : {}),
      ...(effectiveFollowing ? { following: true } : {}),
      signal: controller.signal,
    };

    void client
      .search(trimmedQuery, searchOpts)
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
        if (
          cancelled ||
          controller.signal.aborted ||
          isAbortError(err) ||
          activeRequestRef.current !== reqId
        ) {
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
  }, [client, trimmedQuery, tab, activeAccountId, effectiveFollowing, sessionKey, searchRetryTick]);

  const handleSubmit = (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const next = inputValue.trim();
    setOptionsOpen(false);
    if (!next) {
      navigate(buildSearchRoute({ query: '' }));
      return;
    }
    saveRecentSearch(sessionKey, next);
    navigate(buildSearchRoute({ query: next }));
  };

  const handleSelectTab = useCallback(
    (nextTab: SearchTab, moveFocus = false) => {
      navigate(buildSearchRoute({ tab: nextTab }));
      if (moveFocus) {
        tabRefs.current[nextTab]?.focus();
      }
    },
    [navigate, buildSearchRoute],
  );

  const handleRemoveAccountScope = () => {
    navigate(buildSearchRoute({ accountId: null, accountLabel: null }));
    announce('Cleared account filter');
    inputRef.current?.focus();
  };

  const handleToggleFollowing = () => {
    if (!isAuthenticated) return;
    const nextFollowing = !effectiveFollowing;
    const activeInput = inputValue.trim();
    navigate(
      buildSearchRoute({
        ...(activeInput ? { query: activeInput } : {}),
        following: nextFollowing,
      }),
    );
    announce(nextFollowing ? 'Filtering to followed accounts only' : 'Showing results from all accounts');
  };

  const recordInputSelection = () => {
    const el = inputRef.current;
    if (!el) return;
    selectionRef.current = {
      start: el.selectionStart ?? inputValue.length,
      end: el.selectionEnd ?? inputValue.length,
    };
  };

  const handleInsertOperator = (op: SearchOperatorTemplate) => {
    if (op.requiresAuth && !isAuthenticated) return;
    const el = inputRef.current;
    const current = inputValue;
    const start =
      el && document.activeElement === el
        ? (el.selectionStart ?? current.length)
        : (selectionRef.current?.start ?? current.length);
    const end =
      el && document.activeElement === el
        ? (el.selectionEnd ?? current.length)
        : (selectionRef.current?.end ?? current.length);

    const before = current.slice(0, start);
    const after = current.slice(end);
    const needsLeadingSpace = before.length > 0 && !/\s$/.test(before);
    const needsTrailingSpace = after.length > 0 && !/^\s/.test(after);
    const inserted = `${needsLeadingSpace ? ' ' : ''}${op.prefix}${needsTrailingSpace ? ' ' : ''}`;
    const nextValue = `${before}${inserted}${after}`;
    const caretPos = before.length + (needsLeadingSpace ? 1 : 0) + op.prefix.length;

    setInputValue(nextValue);
    selectionRef.current = { start: caretPos, end: caretPos };

    if (el) {
      el.focus();
      requestAnimationFrame(() => {
        if (document.activeElement === el) {
          el.setSelectionRange(caretPos, caretPos);
        }
      });
    }
  };

  const handleOperatorGridKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOptionsOpen(false);
      suppressFocusOpenRef.current = true;
      inputRef.current?.focus();
      return;
    }

    const total = SEARCH_OPERATORS.length;
    let delta = 0;
    if (e.key === 'ArrowRight') delta = 1;
    else if (e.key === 'ArrowLeft') delta = -1;
    else if (e.key === 'ArrowDown') delta = 2;
    else if (e.key === 'ArrowUp') delta = -2;
    else if (e.key === 'Home') {
      e.preventDefault();
      operatorBtnRefs.current[0]?.focus();
      return;
    } else if (e.key === 'End') {
      e.preventDefault();
      operatorBtnRefs.current[total - 1]?.focus();
      return;
    } else {
      return;
    }

    e.preventDefault();
    let nextIdx = (idx + delta + total) % total;
    // Skip disabled operators (e.g. in:library when signed out)
    for (let step = 0; step < total; step += 1) {
      const candidate = SEARCH_OPERATORS[nextIdx];
      if (!candidate.requiresAuth || isAuthenticated) break;
      nextIdx = (nextIdx + (delta > 0 ? 1 : -1) + total) % total;
    }
    operatorBtnRefs.current[nextIdx]?.focus();
  };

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
        ...(activeAccountId ? { account_id: activeAccountId } : {}),
        ...(effectiveFollowing ? { following: true } : {}),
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
    navigate(buildSearchRoute({ query: q }));
  };

  const handleRemoveRecent = (q: string) => {
    setRecentQueries(removeRecentSearch(sessionKey, q));
  };

  const handleClearRecent = () => {
    clearRecentSearches(sessionKey);
    setRecentQueries([]);
    announce('Cleared recent searches');
  };

  const activeFilterCount = (activeAccountId ? 1 : 0) + (effectiveFollowing ? 1 : 0);
  const fullTextSearchUnavailable = !isAuthenticated || capabilities.fullTextSearch === false;

  const headerSubtitle = useMemo(() => {
    const serverName = activeSession?.instance ?? 'server';
    if (trimmedQuery && resolvedAccountHandle) {
      return `Results for “from:${resolvedAccountHandle} ${trimmedQuery}” on ${serverName}`;
    }
    if (trimmedQuery) {
      return `Results for “${trimmedQuery}” on ${serverName}`;
    }
    if (resolvedAccountHandle) {
      return `Search posts from ${resolvedAccountHandle} on ${serverName}`;
    }
    return `Find posts, people, and hashtags on ${serverName}`;
  }, [trimmedQuery, resolvedAccountHandle, activeSession?.instance]);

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
            {resolvedAccountHandle ? ` from ${resolvedAccountHandle}` : ''}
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
          <div className="center-header-subtitle">{headerSubtitle}</div>
        </div>
      </header>

      <div ref={controlsContainerRef} className="search-controls-shell">
        <form
          className="search-page-form"
          onSubmit={handleSubmit}
          role="search"
          aria-label="Search Solarium"
        >
          <div className="search-page-input-shell">
            <Search size={16} className="search-page-input-icon" aria-hidden="true" />
            {activeAccountId && (
              <span className="search-scope-chip" data-testid="account-scope-chip">
                <span className="search-scope-chip-label">
                  From {resolvedAccountHandle ?? activeAccountId}
                </span>
                <button
                  type="button"
                  className="search-scope-chip-remove"
                  aria-label="Remove account scope"
                  onClick={handleRemoveAccountScope}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </span>
            )}
            <label htmlFor="search-page-input" className="sr-only">
              Search posts, accounts, and hashtags
            </label>
            <input
              ref={inputRef}
              id="search-page-input"
              type="search"
              className="search-page-input"
              placeholder={
                activeAccountId
                  ? `Search posts from ${resolvedAccountHandle ?? activeAccountId}…`
                  : 'Search posts, accounts, #hashtags…'
              }
              value={inputValue}
              onFocus={() => {
                recordInputSelection();
                if (suppressFocusOpenRef.current) {
                  suppressFocusOpenRef.current = false;
                  return;
                }
                setOptionsOpen(true);
              }}
              onClick={recordInputSelection}
              onKeyUp={recordInputSelection}
              onSelect={recordInputSelection}
              onChange={(e) => {
                setInputValue(e.target.value);
                selectionRef.current = {
                  start: e.target.selectionStart ?? e.target.value.length,
                  end: e.target.selectionEnd ?? e.target.value.length,
                };
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && optionsOpen) {
                  e.preventDefault();
                  e.stopPropagation();
                  setOptionsOpen(false);
                } else if (e.key === 'ArrowDown' && optionsOpen) {
                  e.preventDefault();
                  operatorBtnRefs.current[0]?.focus();
                }
              }}
            />
            {inputValue && (
              <button
                type="button"
                className="btn btn-ghost btn-icon search-page-clear-btn"
                aria-label="Clear search query"
                onClick={() => {
                  setInputValue('');
                  if (trimmedQuery) {
                    navigate(buildSearchRoute({ query: '' }));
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

        <div className="search-filter-strip">
          <div className="search-filter-pills">
            <button
              type="button"
              className={`search-filter-pill ${effectiveFollowing ? 'is-active' : ''}`}
              aria-pressed={effectiveFollowing}
              disabled={!isAuthenticated}
              title={
                isAuthenticated
                  ? 'Limit search results to accounts you follow'
                  : 'Sign in to filter results to accounts you follow'
              }
              onClick={handleToggleFollowing}
            >
              <UserCheck size={14} aria-hidden="true" />
              <span>Following only</span>
            </button>

            <button
              type="button"
              className={`search-filter-pill search-options-trigger ${optionsOpen ? 'is-open' : ''}`}
              aria-expanded={optionsOpen}
              aria-controls="search-operators-popout"
              onClick={() => setOptionsOpen((open) => !open)}
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span>Search options</span>
              {optionsOpen ? (
                <ChevronUp size={13} aria-hidden="true" />
              ) : (
                <ChevronDown size={13} aria-hidden="true" />
              )}
            </button>
          </div>

          {activeFilterCount > 0 && (
            <span className="search-filter-count">
              {activeFilterCount} {activeFilterCount === 1 ? 'filter' : 'filters'} active
            </span>
          )}
        </div>

        {optionsOpen && (
          <section
            id="search-operators-popout"
            className="search-operators-popout"
            aria-label="Search operators"
          >
            <div className="search-operators-header">
              <span className="search-operators-title">Search Operators</span>
              <span className="search-operators-hint">Click to insert into query</span>
            </div>
            <div className="search-operators-grid">
              {SEARCH_OPERATORS.map((op, idx) => {
                const disabled = Boolean(op.requiresAuth && !isAuthenticated);
                return (
                  <button
                    key={op.prefix}
                    ref={(el) => {
                      operatorBtnRefs.current[idx] = el;
                    }}
                    type="button"
                    className="search-operator-btn"
                    disabled={disabled}
                    title={
                      disabled
                        ? 'Sign in to search posts you have interacted with'
                        : `Insert ${op.prefix} operator`
                    }
                    onMouseDown={(e) => {
                      // Prevent blur from moving selection before reading cursor position
                      e.preventDefault();
                    }}
                    onClick={() => handleInsertOperator(op)}
                    onKeyDown={(e) => handleOperatorGridKeyDown(e, idx)}
                  >
                    <code className="search-operator-code">{op.example}</code>
                    <span className="search-operator-desc">{op.description}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {fullTextSearchUnavailable && (
          <div className="search-capability-notice" role="status">
            <Info size={15} aria-hidden="true" />
            <span>
              {!isAuthenticated
                ? 'Full-text post search is unavailable while signed out. Only accounts and hashtags are searchable.'
                : 'Full-text post search is disabled on this server. Only accounts and hashtags are searchable.'}
            </span>
          </div>
        )}
      </div>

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
            {activeAccountId ? (
              <div className="empty-state">
                Enter a keyword above to search posts from{' '}
                <strong>{resolvedAccountHandle ?? activeAccountId}</strong>.
              </div>
            ) : recentQueries.length > 0 ? (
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
                          setPosts((prev) => prev.filter((p) => p.id !== id))
                        }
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
                  onStatusDelete={(id) => setPosts((prev) => prev.filter((p) => p.id !== id))}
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
