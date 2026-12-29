import { useCallback, useEffect, useRef, useState } from 'react';

export interface PendingActionsController {
  /** Reactive check for whether `key` is currently in flight. */
  isPending: (key: string) => boolean;
  /** Reactive check for whether any action (or any action with `prefix`) is in flight. */
  hasPending: (prefix?: string) => boolean;
  /** Synchronous ref-backed check for whether `key` is currently in flight. */
  isPendingSync: (key: string) => boolean;
  /**
   * Executes `task` guarded by `key`.
   * Synchronously ignores concurrent invocations for the same `key` (even within
   * the same render frame) and always releases `key` in a `finally` block.
   */
  run: <T>(key: string, task: () => Promise<T>) => Promise<T | undefined>;
}

/**
 * Local keyed pending-state hook combining a synchronous `Set<string>` ref guard
 * (to block rapid double-submits in the same render frame) with reactive state
 * so buttons/selects can reflect `disabled`, `aria-busy`, and `.is-pending`.
 */
export function usePendingActions(): PendingActionsController {
  const pendingRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const [pendingKeys, setPendingKeys] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isPending = useCallback((key: string) => pendingKeys.has(key), [pendingKeys]);

  const hasPending = useCallback(
    (prefix?: string) => {
      if (!prefix) return pendingKeys.size > 0;
      for (const key of pendingKeys) {
        if (key.startsWith(prefix)) return true;
      }
      return false;
    },
    [pendingKeys],
  );

  const isPendingSync = useCallback((key: string) => pendingRef.current.has(key), []);

  const run = useCallback(async <T,>(key: string, task: () => Promise<T>): Promise<T | undefined> => {
    if (pendingRef.current.has(key)) return undefined;
    pendingRef.current.add(key);
    if (mountedRef.current) {
      setPendingKeys(new Set(pendingRef.current));
    }
    try {
      return await task();
    } finally {
      pendingRef.current.delete(key);
      if (mountedRef.current) {
        setPendingKeys(new Set(pendingRef.current));
      }
    }
  }, []);

  return {
    isPending,
    hasPending,
    isPendingSync,
    run,
  };
}
