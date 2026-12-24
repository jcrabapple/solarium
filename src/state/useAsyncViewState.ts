import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';

export type AsyncViewStatus = 'loading' | 'error' | 'ready';

export interface AsyncRequestSignal {
  cancelled: boolean;
}

export interface UseAsyncViewStateOptions<T> {
  enabled?: boolean;
  fallbackError?: string;
  initialData?: T;
  onStart?: () => void;
  onSuccess?: (data: T) => void;
  onError?: (message: string, err: unknown) => void;
}

export interface AsyncViewState<T> {
  status: AsyncViewStatus;
  loading: boolean;
  error: string | null;
  data: T | undefined;
  setData: React.Dispatch<React.SetStateAction<T | undefined>>;
  retry: () => void;
}

export function extractErrorMessage(err: unknown, fallback = 'Something went wrong'): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  if (typeof err === 'string' && err.trim()) {
    return err;
  }
  return fallback;
}

export function useAsyncViewState<T>(
  loader: (signal: AsyncRequestSignal) => Promise<T>,
  deps: React.DependencyList,
  options: UseAsyncViewStateOptions<T> = {},
): AsyncViewState<T> {
  const { enabled = true, fallbackError = 'Something went wrong', initialData } = options;

  const [status, setStatus] = useState<AsyncViewStatus>(enabled ? 'loading' : 'ready');
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<T | undefined>(initialData);
  const [retryTick, setRetryTick] = useState(0);

  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const fallbackErrorRef = useRef(fallbackError);
  fallbackErrorRef.current = fallbackError;
  const onStartRef = useRef(options.onStart);
  onStartRef.current = options.onStart;
  const onSuccessRef = useRef(options.onSuccess);
  onSuccessRef.current = options.onSuccess;
  const onErrorRef = useRef(options.onError);
  onErrorRef.current = options.onError;

  const retry = useCallback(() => {
    setRetryTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setStatus('ready');
      setError(null);
      return;
    }

    const signal: AsyncRequestSignal = { cancelled: false };
    setStatus('loading');
    setError(null);
    onStartRef.current?.();

    void loaderRef
      .current(signal)
      .then((result) => {
        if (signal.cancelled) return;
        setData(result);
        setStatus('ready');
        setError(null);
        onSuccessRef.current?.(result);
      })
      .catch((err: unknown) => {
        if (signal.cancelled) return;
        const message = extractErrorMessage(err, fallbackErrorRef.current);
        setError(message);
        setStatus('error');
        onErrorRef.current?.(message, err);
      });

    return () => {
      signal.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, retryTick, ...deps]);

  return {
    status,
    loading: status === 'loading',
    error,
    data,
    setData,
    retry,
  };
}
