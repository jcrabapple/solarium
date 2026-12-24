import type { RouteState, SearchTab } from '../state/AppContext';

const VALID_SEARCH_TABS: ReadonlySet<SearchTab> = new Set(['all', 'posts', 'accounts', 'hashtags']);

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

export function routeToPath(route: RouteState): string {
  switch (route.view) {
    case 'home':
      return '/';
    case 'notifications':
      return '/notifications';
    case 'messages':
      return '/messages';
    case 'local':
      return '/local';
    case 'federated':
      return '/federated';
    case 'explore':
      return '/explore';
    case 'search': {
      const params = new URLSearchParams();
      const q = route.query?.trim();
      if (q) params.set('q', q);
      if (route.tab && route.tab !== 'all') params.set('tab', route.tab);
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
    case 'notifications':
      return authed ? { view: 'notifications' } : { view: 'local' };
    case 'messages':
      return authed ? { view: 'messages' } : { view: 'local' };
    case 'local':
      return { view: 'local' };
    case 'federated':
      return { view: 'federated' };
    case 'explore':
      return { view: 'explore' };
    case 'search': {
      const params = new URLSearchParams(queryStr);
      const query = params.get('q')?.trim() || undefined;
      const tab = parseSearchTab(params.get('tab'));
      return { view: 'search', ...(query ? { query } : {}), tab };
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
    case 'settings':
      return { view: 'settings' };
    default:
      return authed ? { view: 'home' } : { view: 'local' };
  }
}
