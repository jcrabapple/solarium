import React, { useCallback } from 'react';
import { useAppActions, useAppNavigation, useAppSession, type RouteState } from '../state/AppContext';
import { ThreadContent } from './ThreadContent';
import '../styles/features/thread.css';

export interface ThreadViewProps {
  statusId: string;
}

function getBackLabel(route: RouteState | null, authed: boolean): string {
  if (!route) return authed ? 'Home' : 'Local';
  switch (route.view) {
    case 'home':
      return 'Home';
    case 'local':
      return 'Local';
    case 'federated':
      return 'Federated';
    case 'notifications':
      return 'Notifications';
    case 'messages':
      return 'Messages';
    case 'explore':
      return 'Explore';
    case 'search':
      return 'Search';
    case 'bookmarks':
      return 'Bookmarks';
    case 'favourites':
      return 'Favorites';
    case 'lists':
    case 'list':
      return route.view === 'list' && route.title ? route.title : 'Lists & Collections';
    case 'topics':
      return 'Topics';
    case 'tag':
      return `#${route.tag}`;
    case 'profile':
      return 'Profile';
    case 'settings':
      return 'Settings';
    default:
      return authed ? 'Home' : 'Local';
  }
}

export const ThreadView: React.FC<ThreadViewProps> = ({ statusId }) => {
  const { activeSession } = useAppSession();
  const { previousRoute } = useAppNavigation();
  const { navigate } = useAppActions();

  const authed = activeSession?.mode !== 'public';
  const fallbackRoute: RouteState = authed ? { view: 'home' } : { view: 'local' };
  const backTarget = previousRoute && previousRoute.view !== 'thread' ? previousRoute : fallbackRoute;
  const backLabel = getBackLabel(backTarget, authed);

  const handleBack = useCallback(() => {
    navigate(backTarget);
  }, [navigate, backTarget]);

  return (
    <section aria-label="Thread">
      <ThreadContent
        statusId={statusId}
        variant="page"
        onBack={handleBack}
        backLabel={backLabel}
      />
    </section>
  );
};
