import type React from 'react';
import { useCallback, useRef } from 'react';
import type { IMastodonClient } from '../api/client';
import type { Status, Visibility } from '../api/types';
import { type PendingActionsController, usePendingActions } from './usePendingActions';

export interface UseOptimisticStatusActionsOptions {
  status: Status;
  client: IMastodonClient | null;
  syncUpdate: (updated: Status) => void;
  announce: (message: string, polite?: boolean) => void;
  /** Optional shared pending controller (if omitted, the hook creates its own). */
  pending?: PendingActionsController;
  /** Optional remote-status resolver called before hitting the Mastodon API. */
  resolveStatus?: (sourceStatus: Status) => Promise<Status | null>;
  /** Optional confirmation prompt invoked before applying an optimistic boost. */
  confirmBoost?: (sourceStatus: Status) => boolean | Promise<boolean>;
  /** Default visibility when boosting without an explicit override. */
  defaultBoostVisibility?: Visibility;
  /** Shared connectivity flag; when false, mutations return early with an offline notice. */
  isOnline?: boolean;
}

export interface OptimisticStatusActionsResult {
  pending: PendingActionsController;
  isPending: (key: string) => boolean;
  handleFav: (e: React.MouseEvent) => Promise<void>;
  performBoost: (visibilityOverride?: Visibility) => Promise<void>;
  handleBoost: (e: React.MouseEvent) => Promise<void>;
  handleBookmark: (e: React.MouseEvent) => Promise<void>;
}

/**
 * Shared optimistic toggle + rollback hook for Favorite, Boost, and Bookmark
 * actions on a `Status`, backed by `usePendingActions` synchronous ref guards.
 */
export function useOptimisticStatusActions({
  status,
  client,
  syncUpdate,
  announce,
  pending: externalPending,
  resolveStatus,
  confirmBoost,
  defaultBoostVisibility,
  isOnline,
}: UseOptimisticStatusActionsOptions): OptimisticStatusActionsResult {
  const internalPending = usePendingActions();
  const pending = externalPending ?? internalPending;

  const isOffline = useCallback(
    () =>
      isOnline === false ||
      (isOnline === undefined && typeof navigator !== 'undefined' && navigator.onLine === false),
    [isOnline],
  );

  const statusRef = useRef<Status>(status);
  statusRef.current = status;

  const syncUpdateRef = useRef(syncUpdate);
  syncUpdateRef.current = syncUpdate;

  const resolveStatusRef = useRef(resolveStatus);
  resolveStatusRef.current = resolveStatus;

  const confirmBoostRef = useRef(confirmBoost);
  confirmBoostRef.current = confirmBoost;

  const handleFav = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      if (!client?.isAuthenticated) return;
      if (isOffline()) {
        announce('You are offline. Reconnect to favorite posts.');
        return;
      }
      await pending.run('fav', async () => {
        const prevStatus = statusRef.current;
        const nextFav = !prevStatus.favourited;
        const optimisticStatus: Status = {
          ...prevStatus,
          favourited: nextFav,
          favourites_count: Math.max(0, prevStatus.favourites_count + (nextFav ? 1 : -1)),
        };
        statusRef.current = optimisticStatus;
        syncUpdateRef.current(optimisticStatus);
        try {
          const target = resolveStatusRef.current
            ? await resolveStatusRef.current(prevStatus)
            : prevStatus;
          if (!target) {
            const rolledBack: Status = {
              ...statusRef.current,
              favourited: prevStatus.favourited,
              favourites_count: prevStatus.favourites_count,
            };
            statusRef.current = rolledBack;
            syncUpdateRef.current(rolledBack);
            return;
          }
          const next = await client.favouriteStatus(target.id, nextFav);
          statusRef.current = next;
          syncUpdateRef.current(next);
          announce(next.favourited ? 'Favorited post' : 'Removed favorite', false);
        } catch (err) {
          const rolledBack: Status = {
            ...statusRef.current,
            favourited: prevStatus.favourited,
            favourites_count: prevStatus.favourites_count,
          };
          statusRef.current = rolledBack;
          syncUpdateRef.current(rolledBack);
          announce(err instanceof Error ? err.message : 'Failed to update favorite');
        }
      });
    },
    [client, pending, announce, isOffline],
  );

  const performBoost = useCallback(
    async (visibilityOverride?: Visibility) => {
      if (!client?.isAuthenticated) return;
      if (isOffline()) {
        announce('You are offline. Reconnect to boost posts.');
        return;
      }
      await pending.run('boost', async () => {
        const prevStatus = statusRef.current;
        if (!prevStatus.reblogged && confirmBoostRef.current) {
          const res = confirmBoostRef.current(prevStatus);
          const confirmed = typeof res === 'boolean' ? res : await res;
          if (!confirmed) return;
        }
        const nextBoost = !prevStatus.reblogged;
        const optimisticStatus: Status = {
          ...prevStatus,
          reblogged: nextBoost,
          reblogs_count: Math.max(0, prevStatus.reblogs_count + (nextBoost ? 1 : -1)),
        };
        statusRef.current = optimisticStatus;
        syncUpdateRef.current(optimisticStatus);
        try {
          const target = resolveStatusRef.current
            ? await resolveStatusRef.current(prevStatus)
            : prevStatus;
          if (!target) {
            const rolledBack: Status = {
              ...statusRef.current,
              reblogged: prevStatus.reblogged,
              reblogs_count: prevStatus.reblogs_count,
            };
            statusRef.current = rolledBack;
            syncUpdateRef.current(rolledBack);
            return;
          }
          const next = await client.reblogStatus(
            target.id,
            nextBoost,
            nextBoost ? (visibilityOverride ?? defaultBoostVisibility) : undefined,
          );
          const actualNext = next.reblog ?? next;
          statusRef.current = actualNext;
          syncUpdateRef.current(actualNext);
          announce(actualNext.reblogged ? 'Boosted post' : 'Unboosted post', false);
        } catch (err) {
          const rolledBack: Status = {
            ...statusRef.current,
            reblogged: prevStatus.reblogged,
            reblogs_count: prevStatus.reblogs_count,
          };
          statusRef.current = rolledBack;
          syncUpdateRef.current(rolledBack);
          announce(err instanceof Error ? err.message : 'Failed to update boost');
        }
      });
    },
    [client, pending, defaultBoostVisibility, announce, isOffline],
  );

  const handleBoost = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      await performBoost();
    },
    [performBoost],
  );

  const handleBookmark = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      if (!client?.isAuthenticated) return;
      if (isOffline()) {
        announce('You are offline. Reconnect to bookmark posts.');
        return;
      }
      await pending.run('bookmark', async () => {
        const prevStatus = statusRef.current;
        const nextBookmarked = !prevStatus.bookmarked;
        const optimisticStatus: Status = {
          ...prevStatus,
          bookmarked: nextBookmarked,
        };
        statusRef.current = optimisticStatus;
        syncUpdateRef.current(optimisticStatus);
        try {
          const target = resolveStatusRef.current
            ? await resolveStatusRef.current(prevStatus)
            : prevStatus;
          if (!target) {
            const rolledBack: Status = {
              ...statusRef.current,
              bookmarked: prevStatus.bookmarked,
            };
            statusRef.current = rolledBack;
            syncUpdateRef.current(rolledBack);
            return;
          }
          const next = await client.bookmarkStatus(target.id, nextBookmarked);
          statusRef.current = next;
          syncUpdateRef.current(next);
          announce(next.bookmarked ? 'Saved to bookmarks' : 'Removed bookmark');
        } catch (err) {
          const rolledBack: Status = {
            ...statusRef.current,
            bookmarked: prevStatus.bookmarked,
          };
          statusRef.current = rolledBack;
          syncUpdateRef.current(rolledBack);
          announce(err instanceof Error ? err.message : 'Failed to update bookmark');
        }
      });
    },
    [client, pending, announce, isOffline],
  );

  return {
    pending,
    isPending: pending.isPending,
    handleFav,
    performBoost,
    handleBoost,
    handleBookmark,
  };
}
