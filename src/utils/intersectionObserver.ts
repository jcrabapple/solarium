export type IntersectionCallback = (isIntersecting: boolean) => void;

interface SharedObserverEntry {
  observer: IntersectionObserver;
  callbacks: Map<Element, IntersectionCallback>;
}

const observerRegistry = new WeakMap<
  typeof IntersectionObserver,
  Map<string, SharedObserverEntry>
>();

/**
 * Observes an element using a shared IntersectionObserver pooled by rootMargin.
 * Unsubscribes and disconnects the observer once all observed elements for that
 * rootMargin unmount. Falls back cleanly to a no-op when IntersectionObserver
 * is unavailable.
 */
export function observeElement(
  el: Element,
  rootMargin: string,
  callback: IntersectionCallback,
): () => void {
  const IO = typeof IntersectionObserver !== 'undefined' ? IntersectionObserver : null;
  if (!IO) {
    return () => {};
  }

  let byMargin = observerRegistry.get(IO);
  if (!byMargin) {
    byMargin = new Map<string, SharedObserverEntry>();
    observerRegistry.set(IO, byMargin);
  }

  let shared = byMargin.get(rootMargin);
  if (!shared) {
    const callbacks = new Map<Element, IntersectionCallback>();
    const observer = new IO(
      (entries) => {
        for (const entry of entries) {
          const cb = callbacks.get(entry.target);
          if (cb) {
            cb(entry.isIntersecting);
          }
        }
      },
      { rootMargin },
    );
    shared = { observer, callbacks };
    byMargin.set(rootMargin, shared);
  }

  shared.callbacks.set(el, callback);
  shared.observer.observe(el);

  return () => {
    shared!.callbacks.delete(el);
    shared!.observer.unobserve(el);
    if (shared!.callbacks.size === 0) {
      shared!.observer.disconnect();
      byMargin!.delete(rootMargin);
    }
  };
}
