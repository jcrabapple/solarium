import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FontScale, RouteState } from '../state/AppContext';
import { useChromeScrollOffsets } from '../utils/useChromeScrollOffsets';

const tokensCss = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');
const appCss = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');

function mockElementHeight(el: Element, height: number): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      width: 390,
      height,
      top: 0,
      left: 0,
      bottom: height,
      right: 390,
      x: 0,
      y: 0,
      toJSON: () => {},
    }),
  });
}

class MockResizeObserver {
  static instances: MockResizeObserver[] = [];
  observed = new Set<Element>();
  disconnected = false;
  private callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    MockResizeObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.observed.add(target);
  }

  unobserve(target: Element): void {
    this.observed.delete(target);
  }

  disconnect(): void {
    this.disconnected = true;
    this.observed.clear();
  }

  trigger(): void {
    this.callback([], this as unknown as ResizeObserver);
  }
}

interface HarnessProps {
  active?: boolean;
  route?: RouteState;
  fontScale?: FontScale;
  showHeader?: boolean;
  headerKey?: string;
}

const ShellHarness: React.FC<HarnessProps> = ({
  active = true,
  route = { view: 'home' },
  fontScale = 'md',
  showHeader = true,
  headerKey = 'h1',
}) => {
  useChromeScrollOffsets({ active, route, fontScale });
  return (
    <>
      <main id="main-timeline" className="center-column">
        <div className="mobile-topbar" data-testid="mobile-topbar" />
        {showHeader && <header key={headerKey} className="center-header" data-testid="center-header" />}
      </main>
      <nav className="mobile-nav" data-testid="mobile-nav" />
    </>
  );
};

describe('Tokenized scroll-padding CSS (WCAG 2.2 SC 2.4.11 / C43)', () => {
  it('defines shared chrome height and scroll-padding tokens in tokens.css for desktop and mobile', () => {
    expect(tokensCss).toContain('--mobile-topbar-h: 52px;');
    expect(tokensCss).toContain('--center-header-fallback-h: 4.8rem;');
    expect(tokensCss).toContain('--mobile-nav-fallback-h: 64px;');
    expect(tokensCss).toContain('--scroll-pad-buffer: 12px;');
    expect(tokensCss).toContain('--scroll-pad-top: calc(var(--center-header-fallback-h) + var(--scroll-pad-buffer));');
    expect(tokensCss).toContain('--scroll-pad-bottom: var(--scroll-pad-buffer);');

    const mobileBlockMatch = tokensCss.match(/@media\s*\(max-width:\s*820px\)\s*\{[\s\S]*?:root\s*\{([\s\S]*?)\}\s*\}/);
    expect(mobileBlockMatch).not.toBeNull();
    const mobileTokens = mobileBlockMatch![1];
    expect(mobileTokens).toContain('--center-header-fallback-h: 4.4rem;');
    expect(mobileTokens).toContain('var(--mobile-topbar-h)');
    expect(mobileTokens).toContain('env(safe-area-inset-top, 0px)');
    expect(mobileTokens).toContain('var(--mobile-nav-fallback-h)');
    expect(mobileTokens).toContain('env(safe-area-inset-bottom, 0px)');
    expect(mobileTokens).toContain('var(--scroll-pad-buffer)');
  });

  it('applies scroll-padding on html and reuses chrome tokens in app.css without hardcoded offsets', () => {
    const htmlRule = appCss.match(/^html\s*\{([^}]*)\}/m);
    expect(htmlRule).not.toBeNull();
    expect(htmlRule![1]).toContain('scroll-padding-top: var(--scroll-pad-top);');
    expect(htmlRule![1]).toContain('scroll-padding-bottom: var(--scroll-pad-bottom);');

    const newPostsBar = appCss.match(/\.new-posts-bar\s*\{([^}]*)\}/);
    expect(newPostsBar).not.toBeNull();
    expect(newPostsBar![1]).toContain('top: calc(var(--scroll-pad-top) - var(--scroll-pad-buffer) + 8px);');
    expect(appCss).not.toContain('top: calc(4.8rem + 8px);');
    expect(appCss).not.toContain('top: calc(52px + 4.4rem + env(safe-area-inset-top, 0px));');
    expect(appCss).not.toContain('height: calc(52px + env(safe-area-inset-top, 0px));');
    expect(appCss).not.toContain('top: calc(52px + env(safe-area-inset-top, 0px));');
    expect(appCss).not.toContain('padding-bottom: calc(78px + env(safe-area-inset-bottom, 0px));');

    expect(appCss).toContain('height: calc(var(--mobile-topbar-h) + env(safe-area-inset-top, 0px));');
    expect(appCss).toContain('top: calc(var(--mobile-topbar-h) + env(safe-area-inset-top, 0px));');
    expect(appCss).toContain('padding-bottom: calc(var(--scroll-pad-bottom) + 12px);');
  });
});

describe('useChromeScrollOffsets dynamic chrome height sync', () => {
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalMatchMedia = window.matchMedia;
  const originalRequestAnimationFrame = window.requestAnimationFrame;
  const originalCancelAnimationFrame = window.cancelAnimationFrame;

  let rafCallbacks: Map<number, FrameRequestCallback>;
  let nextRafId: number;
  let cancelAnimationFrameSpy: ReturnType<typeof vi.fn>;

  const flushAnimationFrames = () => {
    const entries = Array.from(rafCallbacks.entries());
    rafCallbacks.clear();
    for (const [, cb] of entries) {
      cb(performance.now());
    }
  };

  beforeEach(() => {
    MockResizeObserver.instances = [];
    rafCallbacks = new Map();
    nextRafId = 1;
    cancelAnimationFrameSpy = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });
    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    window.cancelAnimationFrame = cancelAnimationFrameSpy as unknown as typeof window.cancelAnimationFrame;
    document.documentElement.style.removeProperty('--scroll-pad-top');
    document.documentElement.style.removeProperty('--scroll-pad-bottom');
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
    window.matchMedia = originalMatchMedia;
    window.requestAnimationFrame = originalRequestAnimationFrame;
    window.cancelAnimationFrame = originalCancelAnimationFrame;
    vi.restoreAllMocks();
    document.documentElement.style.removeProperty('--scroll-pad-top');
    document.documentElement.style.removeProperty('--scroll-pad-bottom');
  });

  it('syncs --scroll-pad-top and --scroll-pad-bottom on desktop and updates when header resizes', () => {
    const { getByTestId, unmount } = render(<ShellHarness />);
    const topbar = getByTestId('mobile-topbar');
    const header = getByTestId('center-header');
    const mobileNav = getByTestId('mobile-nav');

    topbar.style.display = 'none';
    mobileNav.style.display = 'none';
    mockElementHeight(header, 72);

    const observer = MockResizeObserver.instances[0];
    expect(observer.observed.has(topbar)).toBe(true);
    expect(observer.observed.has(header)).toBe(true);
    expect(observer.observed.has(mobileNav)).toBe(true);

    act(() => {
      observer.trigger();
      flushAnimationFrames();
    });

    expect(document.documentElement.style.getPropertyValue('--scroll-pad-top')).toBe(
      'calc(72px + var(--scroll-pad-buffer))',
    );
    expect(document.documentElement.style.getPropertyValue('--scroll-pad-bottom')).toBe(
      'var(--scroll-pad-buffer)',
    );

    // Simulate header wrapping to 2 lines at lg text scale
    mockElementHeight(header, 108);
    act(() => {
      observer.trigger();
      flushAnimationFrames();
    });

    expect(document.documentElement.style.getPropertyValue('--scroll-pad-top')).toBe(
      'calc(108px + var(--scroll-pad-buffer))',
    );

    unmount();
    expect(observer.disconnected).toBe(true);
    expect(document.documentElement.style.getPropertyValue('--scroll-pad-top')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--scroll-pad-bottom')).toBe('');
  });

  it('sums mobile-topbar + center-header and measures mobile-nav on mobile breakpoint changes', () => {
    const mediaListeners = new Set<() => void>();
    const addEventListener = vi.fn((_event: string, cb: () => void) => {
      mediaListeners.add(cb);
    });
    const removeEventListener = vi.fn((_event: string, cb: () => void) => {
      mediaListeners.delete(cb);
    });
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      media: '(max-width: 820px)',
      onchange: null,
      addEventListener,
      removeEventListener,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    });

    const { getByTestId, unmount } = render(<ShellHarness />);
    const topbar = getByTestId('mobile-topbar');
    const header = getByTestId('center-header');
    const mobileNav = getByTestId('mobile-nav');

    mockElementHeight(topbar, 52);
    mockElementHeight(header, 68);
    mockElementHeight(mobileNav, 64);

    act(() => {
      mediaListeners.forEach((cb) => cb());
      flushAnimationFrames();
    });

    expect(document.documentElement.style.getPropertyValue('--scroll-pad-top')).toBe(
      'calc(120px + var(--scroll-pad-buffer))',
    );
    expect(document.documentElement.style.getPropertyValue('--scroll-pad-bottom')).toBe(
      'calc(64px + var(--scroll-pad-buffer))',
    );

    // Simulate crossing 820px to desktop where mobile chrome is hidden
    topbar.style.display = 'none';
    mobileNav.style.display = 'none';
    mockElementHeight(header, 76);

    act(() => {
      mediaListeners.forEach((cb) => cb());
      flushAnimationFrames();
    });

    expect(document.documentElement.style.getPropertyValue('--scroll-pad-top')).toBe(
      'calc(76px + var(--scroll-pad-buffer))',
    );
    expect(document.documentElement.style.getPropertyValue('--scroll-pad-bottom')).toBe(
      'var(--scroll-pad-buffer)',
    );

    unmount();
    expect(removeEventListener).toHaveBeenCalledTimes(1);
    expect(mediaListeners.size).toBe(0);
  });

  it('observes lazily mounted .center-header elements after Suspense resolution', async () => {
    const { rerender, getByTestId } = render(<ShellHarness showHeader={false} />);
    const topbar = getByTestId('mobile-topbar');
    const mobileNav = getByTestId('mobile-nav');
    topbar.style.display = 'none';
    mobileNav.style.display = 'none';

    rerender(<ShellHarness showHeader={true} headerKey="lazy-settings" />);
    const header = getByTestId('center-header');
    mockElementHeight(header, 94);

    // Flush MutationObserver microtask
    await act(async () => {
      await Promise.resolve();
    });

    const observer = MockResizeObserver.instances[MockResizeObserver.instances.length - 1];
    expect(observer.observed.has(header)).toBe(true);

    act(() => {
      flushAnimationFrames();
    });

    expect(document.documentElement.style.getPropertyValue('--scroll-pad-top')).toBe(
      'calc(94px + var(--scroll-pad-buffer))',
    );
  });

  it('falls back cleanly to static CSS tokens when ResizeObserver is unavailable', () => {
    // @ts-expect-error simulating environment without ResizeObserver
    globalThis.ResizeObserver = undefined;

    expect(() => render(<ShellHarness />)).not.toThrow();
    expect(document.documentElement.style.getPropertyValue('--scroll-pad-top')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--scroll-pad-bottom')).toBe('');
  });

  it('performs only a single layout measurement pass on initial mount', () => {
    const getComputedStyleSpy = vi.spyOn(window, 'getComputedStyle');
    render(<ShellHarness />);

    // 3 chrome elements (.mobile-topbar, .center-header, .mobile-nav) measured once each
    expect(getComputedStyleSpy).toHaveBeenCalledTimes(3);
    expect(rafCallbacks.size).toBe(0);
  });

  it('ignores nested post container mutations inside #main-timeline without querying .center-header or recalculating offsets', async () => {
    const OriginalMutationObserver = globalThis.MutationObserver;
    let mutationCallbackCount = 0;
    class CountingMutationObserver extends OriginalMutationObserver {
      constructor(callback: MutationCallback) {
        super((records, obs) => {
          mutationCallbackCount += 1;
          callback(records, obs);
        });
      }
    }
    globalThis.MutationObserver = CountingMutationObserver;

    const TimelineShell: React.FC = () => {
      useChromeScrollOffsets({ active: true, route: { view: 'home' }, fontScale: 'md' });
      return (
        <>
          <main id="main-timeline" className="center-column">
            <div className="mobile-topbar" data-testid="mobile-topbar" />
            <div data-testid="timeline-view-root">
              <header className="center-header" data-testid="center-header" />
              <section data-testid="post-list" />
            </div>
          </main>
          <nav className="mobile-nav" data-testid="mobile-nav" />
        </>
      );
    };

    try {
      const { getByTestId } = render(<TimelineShell />);
      const mainTimeline = document.getElementById('main-timeline')!;
      const topbar = getByTestId('mobile-topbar');
      const header = getByTestId('center-header');
      const mobileNav = getByTestId('mobile-nav');
      const postList = getByTestId('post-list');

      topbar.style.display = 'none';
      mobileNav.style.display = 'none';
      mockElementHeight(header, 72);

      act(() => {
        MockResizeObserver.instances[0].trigger();
        flushAnimationFrames();
      });

      const querySpy = vi.spyOn(mainTimeline, 'querySelector');
      const rectSpy = vi.spyOn(header, 'getBoundingClientRect');
      const setPropertySpy = vi.spyOn(document.documentElement.style, 'setProperty');
      mutationCallbackCount = 0;

      // Simulate streaming & pagination post appends inside nested <section>
      for (let i = 0; i < 20; i += 1) {
        const article = document.createElement('article');
        article.className = 'status-card';
        article.textContent = `Post ${i}`;
        postList.appendChild(article);
      }

      await act(async () => {
        await Promise.resolve();
        flushAnimationFrames();
      });

      expect(mutationCallbackCount).toBe(0);
      expect(querySpy).not.toHaveBeenCalled();
      expect(rectSpy).not.toHaveBeenCalled();
      expect(setPropertySpy).not.toHaveBeenCalled();
    } finally {
      globalThis.MutationObserver = OriginalMutationObserver;
    }
  });

  it('coalesces consecutive resize and ResizeObserver triggers within one frame into a single measurement pass', () => {
    const { getByTestId, unmount } = render(<ShellHarness />);
    const topbar = getByTestId('mobile-topbar');
    const header = getByTestId('center-header');
    const mobileNav = getByTestId('mobile-nav');

    topbar.style.display = 'none';
    mobileNav.style.display = 'none';
    mockElementHeight(header, 84);

    const rectSpy = vi.spyOn(header, 'getBoundingClientRect');
    rectSpy.mockClear();

    const observer = MockResizeObserver.instances[0];
    act(() => {
      window.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('resize'));
      observer.trigger();
      window.dispatchEvent(new Event('resize'));
      observer.trigger();
    });

    // No synchronous layout read before rAF flushes, and only one rAF queued
    expect(rectSpy).not.toHaveBeenCalled();
    expect(rafCallbacks.size).toBe(1);

    act(() => {
      flushAnimationFrames();
    });

    expect(rectSpy).toHaveBeenCalledTimes(1);
    expect(document.documentElement.style.getPropertyValue('--scroll-pad-top')).toBe(
      'calc(84px + var(--scroll-pad-buffer))',
    );

    // Pending rAF handle is canceled on unmount
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(rafCallbacks.size).toBe(1);

    unmount();
    expect(cancelAnimationFrameSpy).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(0);
  });

  it('skips root CSS setProperty writes when computed chrome heights are unchanged', () => {
    const { getByTestId } = render(<ShellHarness />);
    const topbar = getByTestId('mobile-topbar');
    const header = getByTestId('center-header');
    const mobileNav = getByTestId('mobile-nav');

    topbar.style.display = 'none';
    mobileNav.style.display = 'none';
    mockElementHeight(header, 72);

    const setPropertySpy = vi.spyOn(document.documentElement.style, 'setProperty');
    const removePropertySpy = vi.spyOn(document.documentElement.style, 'removeProperty');

    const observer = MockResizeObserver.instances[0];
    act(() => {
      observer.trigger();
      flushAnimationFrames();
    });

    expect(setPropertySpy).toHaveBeenCalledTimes(2);
    expect(removePropertySpy).not.toHaveBeenCalled();

    // Trigger again with identical heights
    setPropertySpy.mockClear();
    removePropertySpy.mockClear();

    act(() => {
      observer.trigger();
      flushAnimationFrames();
    });

    expect(setPropertySpy).not.toHaveBeenCalled();
    expect(removePropertySpy).not.toHaveBeenCalled();
  });

  it('reuses ResizeObserver and preserves root scroll-padding properties across route and fontScale changes', () => {
    const { getByTestId, rerender } = render(<ShellHarness route={{ view: 'home' }} fontScale="md" />);
    const topbar = getByTestId('mobile-topbar');
    const header = getByTestId('center-header');
    const mobileNav = getByTestId('mobile-nav');

    topbar.style.display = 'none';
    mobileNav.style.display = 'none';
    mockElementHeight(header, 72);

    const initialObserver = MockResizeObserver.instances[0];
    act(() => {
      initialObserver.trigger();
      flushAnimationFrames();
    });

    const removePropertySpy = vi.spyOn(document.documentElement.style, 'removeProperty');

    rerender(<ShellHarness route={{ view: 'local' }} fontScale="md" />);

    expect(MockResizeObserver.instances).toHaveLength(1);
    expect(initialObserver.disconnected).toBe(false);
    expect(removePropertySpy).not.toHaveBeenCalled();
    expect(document.documentElement.style.getPropertyValue('--scroll-pad-top')).toBe(
      'calc(72px + var(--scroll-pad-buffer))',
    );

    // Simulate header growing when fontScale changes to lg
    mockElementHeight(header, 96);
    rerender(<ShellHarness route={{ view: 'local' }} fontScale="lg" />);

    expect(MockResizeObserver.instances).toHaveLength(1);
    expect(initialObserver.disconnected).toBe(false);

    act(() => {
      flushAnimationFrames();
    });

    expect(document.documentElement.style.getPropertyValue('--scroll-pad-top')).toBe(
      'calc(96px + var(--scroll-pad-buffer))',
    );
  });

  it('observes depth-2 async headers (e.g. ProfileView skeleton-to-header swap) and Suspense view swaps', async () => {
    const AsyncViewShell: React.FC<{ stage: 'suspense' | 'profile-loading' | 'profile-loaded' }> = ({ stage }) => {
      useChromeScrollOffsets({ active: true, route: { view: 'profile', accountId: '1' }, fontScale: 'md' });
      return (
        <>
          <main id="main-timeline" className="center-column">
            <div className="mobile-topbar" data-testid="mobile-topbar" />
            {stage === 'suspense' ? (
              <div key="fallback" data-testid="suspense-fallback">
                Loading view...
              </div>
            ) : (
              <div key="profile-root" data-testid="profile-root">
                {stage === 'profile-loading' ? (
                  <div className="profile-header-skeleton" data-testid="profile-skeleton" />
                ) : (
                  <header className="center-header" data-testid="profile-header" />
                )}
                <section data-testid="profile-posts" />
              </div>
            )}
          </main>
          <nav className="mobile-nav" data-testid="mobile-nav" />
        </>
      );
    };

    const { rerender, getByTestId } = render(<AsyncViewShell stage="suspense" />);
    const topbar = getByTestId('mobile-topbar');
    const mobileNav = getByTestId('mobile-nav');
    topbar.style.display = 'none';
    mobileNav.style.display = 'none';

    // Step 1: Suspense resolves to ProfileView loading skeleton (no .center-header yet)
    rerender(<AsyncViewShell stage="profile-loading" />);
    await act(async () => {
      await Promise.resolve();
      flushAnimationFrames();
    });

    // Step 2: Async profile load swaps skeleton for depth-2 <header className="center-header"> inside same root <div>
    rerender(<AsyncViewShell stage="profile-loaded" />);
    const profileHeader = getByTestId('profile-header');
    mockElementHeight(profileHeader, 88);

    await act(async () => {
      await Promise.resolve();
    });

    const observer = MockResizeObserver.instances[0];
    expect(MockResizeObserver.instances).toHaveLength(1);
    expect(observer.observed.has(profileHeader)).toBe(true);

    act(() => {
      flushAnimationFrames();
    });

    expect(document.documentElement.style.getPropertyValue('--scroll-pad-top')).toBe(
      'calc(88px + var(--scroll-pad-buffer))',
    );
    expect(document.documentElement.style.getPropertyValue('--scroll-pad-bottom')).toBe(
      'var(--scroll-pad-buffer)',
    );
  });

  it('measures depth-3 ThreadView headers and detects dynamic header swaps inside div.thread-page', async () => {
    const ThreadShell: React.FC<{ headerKey: string }> = ({ headerKey }) => {
      useChromeScrollOffsets({ active: true, route: { view: 'home' }, fontScale: 'md' });
      return (
        <>
          <main id="main-timeline" className="center-column">
            <div className="mobile-topbar" data-testid="mobile-topbar" />
            <section data-testid="thread-section">
              <div className="thread-page" data-testid="thread-page">
                <header key={headerKey} className="center-header" data-testid="thread-header" />
              </div>
            </section>
          </main>
          <nav className="mobile-nav" data-testid="mobile-nav" />
        </>
      );
    };

    const { rerender, getByTestId } = render(<ThreadShell headerKey="thread-a" />);
    const topbar = getByTestId('mobile-topbar');
    const mobileNav = getByTestId('mobile-nav');
    const firstHeader = getByTestId('thread-header');
    topbar.style.display = 'none';
    mobileNav.style.display = 'none';
    mockElementHeight(firstHeader, 80);

    const observer = MockResizeObserver.instances[0];
    expect(observer.observed.has(firstHeader)).toBe(true);

    act(() => {
      observer.trigger();
      flushAnimationFrames();
    });
    expect(document.documentElement.style.getPropertyValue('--scroll-pad-top')).toBe(
      'calc(80px + var(--scroll-pad-buffer))',
    );

    // Replace the header in place inside div.thread-page with a taller one
    rerender(<ThreadShell headerKey="thread-b" />);
    const secondHeader = getByTestId('thread-header');
    expect(secondHeader).not.toBe(firstHeader);
    mockElementHeight(secondHeader, 112);

    await act(async () => {
      await Promise.resolve();
    });

    expect(observer.observed.has(firstHeader)).toBe(false);
    expect(observer.observed.has(secondHeader)).toBe(true);

    act(() => {
      flushAnimationFrames();
    });
    expect(document.documentElement.style.getPropertyValue('--scroll-pad-top')).toBe(
      'calc(112px + var(--scroll-pad-buffer))',
    );
  });
});
