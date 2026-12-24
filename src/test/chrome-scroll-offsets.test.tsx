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

  beforeEach(() => {
    MockResizeObserver.instances = [];
    document.documentElement.style.removeProperty('--scroll-pad-top');
    document.documentElement.style.removeProperty('--scroll-pad-bottom');
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
    window.matchMedia = originalMatchMedia;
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
      observer.trigger();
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
});
