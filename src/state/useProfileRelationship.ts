import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { Account, Relationship } from '../api/types';
import { useAppActions, useAppPrefs, useAppSession } from './AppContext';

export interface UseProfileRelationshipOptions {
  account: Account | null;
  rel: Relationship | null;
  setAccount: React.Dispatch<React.SetStateAction<Account | null>>;
  setRel: React.Dispatch<React.SetStateAction<Relationship | null>>;
  /** Optional key that clears pending remote-accept poll timers when changed. */
  resetKey?: string | null;
}

export interface UseProfileRelationshipResult {
  busy: boolean;
  isFollowingOrRequested: boolean;
  handleToggleFollow: () => Promise<void>;
  handleToggleMute: () => Promise<void>;
  handleToggleBlock: () => Promise<void>;
  clearPollTimers: () => void;
}

const REMOTE_FOLLOW_POLL_DELAYS_MS = [2000, 5000] as const;

export function useProfileRelationship({
  account,
  rel,
  setAccount,
  setRel,
  resetKey,
}: UseProfileRelationshipOptions): UseProfileRelationshipResult {
  const { client } = useAppSession();
  const { prefs } = useAppPrefs();
  const { bumpTimeline, notifyStatusMutation, announce, confirm } = useAppActions();
  const [busy, setBusy] = useState(false);
  const pollTimersRef = useRef<number[]>([]);
  const mountedRef = useRef(true);
  const activeAccountIdRef = useRef<string | null>(account?.id ?? null);
  activeAccountIdRef.current = account?.id ?? null;

  const clearPollTimers = useCallback(() => {
    for (const id of pollTimersRef.current) window.clearTimeout(id);
    pollTimersRef.current = [];
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPollTimers();
    };
  }, [clearPollTimers]);

  useEffect(() => clearPollTimers, [resetKey, account?.id, clearPollTimers]);

  const isFollowingOrRequested = Boolean(rel?.following || rel?.requested);

  const handleToggleFollow = useCallback(async () => {
    if (!client?.isAuthenticated || !account || !rel || busy) return;
    setBusy(true);
    clearPollTimers();
    const targetId = account.id;
    const targetAcct = account.acct;
    const targetLocked = account.locked;
    const prevRel = rel;
    const prevFollowersCount = account.followers_count;
    const wasFollowing = prevRel.following;
    const wasRequested = prevRel.requested;
    const shouldFollow = !isFollowingOrRequested;

    const optimisticRel: Relationship = shouldFollow
      ? targetLocked
        ? { ...prevRel, following: false, requested: true }
        : { ...prevRel, following: true, requested: false }
      : { ...prevRel, following: false, requested: false };

    const optimisticDelta = shouldFollow ? (targetLocked ? 0 : 1) : wasFollowing ? -1 : 0;

    setRel(optimisticRel);
    if (optimisticDelta !== 0) {
      setAccount((prev) =>
        prev && prev.id === targetId
          ? { ...prev, followers_count: Math.max(0, prev.followers_count + optimisticDelta) }
          : prev,
      );
    }

    try {
      const next = await client.followAccount(targetId, shouldFollow);
      if (!mountedRef.current || activeAccountIdRef.current !== targetId) return;

      setRel(next);
      if (next.following) {
        if (optimisticDelta !== 1) {
          setAccount((prev) =>
            prev && prev.id === targetId
              ? { ...prev, followers_count: prevFollowersCount + 1 }
              : prev,
          );
        }
        announce(`Following @${targetAcct}`);
      } else if (next.requested) {
        if (optimisticDelta !== 0) {
          setAccount((prev) =>
            prev && prev.id === targetId ? { ...prev, followers_count: prevFollowersCount } : prev,
          );
        }
        announce(
          targetLocked
            ? `Follow request sent to @${targetAcct}`
            : `Follow requested for @${targetAcct}…`,
        );
        // Remote unlocked accounts return requested:true until ActivityPub Accept arrives
        if (!targetLocked) {
          for (const delay of REMOTE_FOLLOW_POLL_DELAYS_MS) {
            const tid = window.setTimeout(() => {
              void client
                .getRelationships([targetId])
                .then((rels) => {
                  if (!mountedRef.current || activeAccountIdRef.current !== targetId) return;
                  const updated = rels[0];
                  if (!updated) return;
                  setRel(updated);
                  if (updated.following) {
                    clearPollTimers();
                    setAccount((prev) =>
                      prev && prev.id === targetId
                        ? { ...prev, followers_count: prev.followers_count + 1 }
                        : prev,
                    );
                  }
                })
                .catch(() => {});
            }, delay);
            pollTimersRef.current.push(tid);
          }
        }
      } else {
        if (wasFollowing && optimisticDelta !== -1) {
          setAccount((prev) =>
            prev && prev.id === targetId
              ? { ...prev, followers_count: Math.max(0, prevFollowersCount - 1) }
              : prev,
          );
        } else if (!wasFollowing && optimisticDelta !== 0) {
          setAccount((prev) =>
            prev && prev.id === targetId ? { ...prev, followers_count: prevFollowersCount } : prev,
          );
        }
        announce(
          wasRequested
            ? `Canceled follow request to @${targetAcct}`
            : `Unfollowed @${targetAcct}`,
        );
      }
    } catch (err) {
      if (mountedRef.current && activeAccountIdRef.current === targetId) {
        setRel(prevRel);
        if (optimisticDelta !== 0) {
          setAccount((prev) =>
            prev && prev.id === targetId ? { ...prev, followers_count: prevFollowersCount } : prev,
          );
        }
      }
      announce(err instanceof Error ? err.message : 'Follow action failed');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [
    client,
    account,
    rel,
    busy,
    clearPollTimers,
    isFollowingOrRequested,
    setRel,
    setAccount,
    announce,
  ]);

  const handleToggleMute = useCallback(async () => {
    if (!client?.isAuthenticated || !account || !rel || busy) return;
    setBusy(true);
    const targetId = account.id;
    const targetAcct = account.acct;
    const shouldMute = !rel.muting;

    try {
      const next = await client.muteAccount(
        targetId,
        shouldMute,
        shouldMute
          ? {
              notifications: prefs.defaultMuteNotifications,
              duration: prefs.defaultMuteDuration,
            }
          : undefined,
      );
      if (mountedRef.current && activeAccountIdRef.current === targetId) {
        setRel(next);
      }
      if (next.muting) {
        notifyStatusMutation?.({ type: 'accountHidden', accountId: targetId });
      }
      bumpTimeline();
      announce(next.muting ? `Muted @${targetAcct}` : `Unmuted @${targetAcct}`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Mute action failed');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [
    client,
    account,
    rel,
    busy,
    prefs.defaultMuteNotifications,
    prefs.defaultMuteDuration,
    setRel,
    bumpTimeline,
    notifyStatusMutation,
    announce,
  ]);

  const handleToggleBlock = useCallback(async () => {
    if (!client?.isAuthenticated || !account || !rel || busy) return;
    const targetId = account.id;
    const targetAcct = account.acct;
    const shouldBlock = !rel.blocking;

    if (shouldBlock) {
      const confirmed = await confirm({
        title: `Block @${targetAcct}?`,
        description: 'You won’t see their posts or notifications.',
        confirmLabel: 'Block account',
        tone: 'danger',
      });
      if (!confirmed) return;
    }

    setBusy(true);
    try {
      const next = await client.blockAccount(targetId, shouldBlock);
      if (mountedRef.current && activeAccountIdRef.current === targetId) {
        setRel(next);
      }
      if (next.blocking) {
        notifyStatusMutation?.({ type: 'accountHidden', accountId: targetId });
      }
      bumpTimeline();
      announce(next.blocking ? `Blocked @${targetAcct}` : `Unblocked @${targetAcct}`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Block action failed');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [client, account, rel, busy, confirm, setRel, bumpTimeline, notifyStatusMutation, announce]);

  return {
    busy,
    isFollowingOrRequested,
    handleToggleFollow,
    handleToggleMute,
    handleToggleBlock,
    clearPollTimers,
  };
}
