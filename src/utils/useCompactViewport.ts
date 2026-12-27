import { useEffect, useState } from 'react';

export const COMPACT_VIEWPORT_QUERY = '(max-width: 1180px)';

function getCompactViewportMatch(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia(COMPACT_VIEWPORT_QUERY).matches;
  }
  return window.innerWidth <= 1180;
}

/**
 * Reactively tracks whether the viewport matches the compact drawer breakpoint
 * (`(max-width: 1180px)`) using `window.matchMedia` and its `change` event.
 */
export function useCompactViewport(): boolean {
  const [isCompact, setIsCompact] = useState<boolean>(getCompactViewportMatch);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const mql = window.matchMedia(COMPACT_VIEWPORT_QUERY);
    setIsCompact(mql.matches);

    const onChange = (event: MediaQueryListEvent) => {
      setIsCompact(event.matches);
    };

    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }

    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, []);

  return isCompact;
}
