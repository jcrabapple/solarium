import type { List } from '../api/types';
import type { ExploreTab, RouteState, SearchTab } from '../state/AppContext';

export const APP_TITLE = 'Solarium';

const MAX_TITLE_SEGMENT_LENGTH = 60;

export interface RouteTitleOptions {
  lists?: ReadonlyArray<Pick<List, 'id' | 'title'>>;
  profileName?: string | null;
  threadAuthor?: string | null;
}

const VALID_SEARCH_TABS: ReadonlySet<SearchTab> = new Set(['all', 'posts', 'accounts', 'hashtags']);
const VALID_EXPLORE_TABS: ReadonlySet<ExploreTab> = new Set(['suggestions', 'posts', 'tags', 'links']);

function truncateTitleSegment(value: string, maxLength = MAX_TITLE_SEGMENT_LENGTH): string {
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

export function formatDocumentTitle(viewLabel: string): string {
  const normalized = viewLabel.trim().replace(/\s+/g, ' ');
  return normalized ? `${normalized} — ${APP_TITLE}` : APP_TITLE;
}

export function routeToTitle(route: RouteState, options?: RouteTitleOptions): string {
  switch (route.view) {
    case 'home':
      return formatDocumentTitle('Home');
    case 'catchup':
      return formatDocumentTitle('Catch-up');
    case 'notifications':
      return formatDocumentTitle('Notifications');
    case 'messages':
      return formatDocumentTitle('Messages');
    case 'local':
      return formatDocumentTitle('Local Timeline');
    case 'federated':
      return formatDocumentTitle('Federated Timeline');
    case 'explore':
      return formatDocumentTitle('Explore');
    case 'search': {
      const query = route.query ? truncateTitleSegment(route.query) : '';
      const scope = route.accountLabel ? truncateTitleSegment(route.accountLabel) : '';
      if (query) return formatDocumentTitle(`Search: ${query}`);
      if (scope) return formatDocumentTitle(`Search: ${scope}`);
      return formatDocumentTitle('Search');
    }
    case 'bookmarks':
      return formatDocumentTitle('Bookmarks');
    case 'favourites':
      return formatDocumentTitle('Favorites');
    case 'lists':
      return formatDocumentTitle('Lists & Collections');
    case 'list': {
      const rawTitle =
        route.title?.trim() ||
        options?.lists?.find((l) => l.id === route.listId)?.title?.trim() ||
        '';
      const label = rawTitle ? truncateTitleSegment(rawTitle) : 'List';
      return formatDocumentTitle(label);
    }
    case 'topics':
      return formatDocumentTitle('Topics');
    case 'tag': {
      const cleanTag = truncateTitleSegment(route.tag.replace(/^#+/, ''));
      return formatDocumentTitle(cleanTag ? `#${cleanTag}` : 'Hashtag');
    }
    case 'profile': {
      const profileName = options?.profileName ? truncateTitleSegment(options.profileName) : '';
      return formatDocumentTitle(profileName || 'Profile');
    }
    case 'thread': {
      const author = options?.threadAuthor ? truncateTitleSegment(options.threadAuthor) : '';
      return formatDocumentTitle(author ? `Thread by ${author}` : 'Thread');
    }
    case 'settings':
      return formatDocumentTitle('Settings');
  }
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function parseSearchTab(raw: string | null): SearchTab {
  if (raw && VALID_SEARCH_TABS.has(raw as SearchTab)) {
    return raw as SearchTab;
  }
  return 'all';
}

function parseExploreTab(raw: string | null, authed: boolean): ExploreTab | undefined {
  if (!raw || !VALID_EXPLORE_TABS.has(raw as ExploreTab)) {
    return undefined;
  }
  if (raw === 'posts') {
    return undefined;
  }
  if (raw === 'suggestions' && !authed) {
    return undefined;
  }
  return raw as ExploreTab;
}

export function routeToKey(route: RouteState): string {
  return routeToPath(route);
}

export function areRoutesEqual(a: RouteState, b: RouteState): boolean {
  return routeToKey(a) === routeToKey(b);
}

export function routeToPath(route: RouteState): string {
  switch (route.view) {
    case 'home':
      return '/';
    case 'catchup':
      return '/catchup';
    case 'notifications':
      return '/notifications';
    case 'messages':
      return '/messages';
    case 'local':
      return '/local';
    case 'federated':
      return '/federated';
    case 'explore': {
      if (route.tab && route.tab !== 'posts') {
        return `/explore?tab=${encodeURIComponent(route.tab)}`;
      }
      return '/explore';
    }
    case 'search': {
      const params = new URLSearchParams();
      const q = route.query?.trim();
      if (q) params.set('q', q);
      if (route.tab && route.tab !== 'all') params.set('tab', route.tab);
      const accountId = route.accountId?.trim();
      if (accountId) {
        params.set('account_id', accountId);
        const accountLabel = route.accountLabel?.trim();
        if (accountLabel) params.set('account_label', accountLabel);
      }
      if (route.following) params.set('following', 'true');
      const qs = params.toString();
      return qs ? `/search?${qs}` : '/search';
    }
    case 'topics':
      return '/topics';
    case 'bookmarks':
      return '/bookmarks';
    case 'favourites':
      return '/favourites';
    case 'lists':
      return '/lists';
    case 'list':
      return `/lists/${encodeURIComponent(route.listId)}`;
    case 'tag':
      return `/tags/${encodeURIComponent(route.tag)}`;
    case 'profile':
      return `/profile/${encodeURIComponent(route.accountId)}`;
    case 'thread':
      return `/thread/${encodeURIComponent(route.statusId)}`;
    case 'settings':
      return '/settings';
  }
}

export function pathToRoute(pathname: string, authed: boolean, search = ''): RouteState {
  let pathOnly = pathname;
  let queryStr = search;
  const qIdx = pathname.indexOf('?');
  if (qIdx !== -1) {
    pathOnly = pathname.slice(0, qIdx);
    if (!queryStr) queryStr = pathname.slice(qIdx);
  }

  const clean = pathOnly.replace(/\/+$/, '') || '/';
  const parts = clean.split('/').filter(Boolean);

  if (parts.length === 0) {
    return authed ? { view: 'home' } : { view: 'local' };
  }

  const [first, second] = parts;
  switch (first) {
    case 'catchup':
      return authed ? { view: 'catchup' } : { view: 'local' };
    case 'notifications':
      return authed ? { view: 'notifications' } : { view: 'local' };
    case 'messages':
      return authed ? { view: 'messages' } : { view: 'local' };
    case 'local':
      return { view: 'local' };
    case 'federated':
      return { view: 'federated' };
    case 'explore': {
      const params = new URLSearchParams(queryStr);
      const tab = parseExploreTab(params.get('tab'), authed);
      return tab ? { view: 'explore', tab } : { view: 'explore' };
    }
    case 'search': {
      const params = new URLSearchParams(queryStr);
      const query = params.get('q')?.trim() || undefined;
      const tab = parseSearchTab(params.get('tab'));
      const accountId = params.get('account_id')?.trim() || undefined;
      const accountLabel = accountId ? params.get('account_label')?.trim() || undefined : undefined;
      const rawFollowing = params.get('following')?.trim().toLowerCase();
      const following = authed && (rawFollowing === 'true' || rawFollowing === '1') ? true : undefined;
      return {
        view: 'search',
        ...(query ? { query } : {}),
        tab,
        ...(accountId ? { accountId } : {}),
        ...(accountLabel ? { accountLabel } : {}),
        ...(following ? { following } : {}),
      };
    }
    case 'topics':
      return authed ? { view: 'topics' } : { view: 'explore' };
    case 'bookmarks':
      return authed ? { view: 'bookmarks' } : { view: 'local' };
    case 'favourites':
      return authed ? { view: 'favourites' } : { view: 'local' };
    case 'lists':
      if (second) return { view: 'list', listId: safeDecode(second) };
      return authed ? { view: 'lists' } : { view: 'local' };
    case 'tags':
      if (second) return { view: 'tag', tag: safeDecode(second) };
      return { view: 'explore' };
    case 'profile':
      if (second) return { view: 'profile', accountId: safeDecode(second) };
      return authed ? { view: 'home' } : { view: 'local' };
    case 'thread':
      if (second) return { view: 'thread', statusId: safeDecode(second) };
      return authed ? { view: 'home' } : { view: 'local' };
    case 'settings':
      return { view: 'settings' };
    default:
      return authed ? { view: 'home' } : { view: 'local' };
  }
}
