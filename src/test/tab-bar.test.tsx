import { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TabBar, type TabBarItem } from '../components/TabBar';

class MockResizeObserver {
  static instances: MockResizeObserver[] = [];
  private callback: ResizeObserverCallback;
  observed: Element[] = [];

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    MockResizeObserver.instances.push(this);
  }

  observe(target: Element) {
    this.observed.push(target);
  }

  unobserve() {}
  disconnect() {}

  trigger() {
    this.callback([], this as unknown as ResizeObserver);
  }
}

const SETTINGS_ITEMS: TabBarItem[] = [
  { id: 'preferences', label: 'Preferences' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'account', label: 'Account & Defaults' },
  { id: 'filters', label: 'Filters' },
  { id: 'moderation', label: 'Moderation' },
  { id: 'about', label: 'About & Diagnostics' },
];

function setScrollMetrics(
  el: HTMLElement,
  metrics: { clientWidth: number; scrollWidth: number; scrollLeft?: number },
) {
  Object.defineProperty(el, 'clientWidth', {
    configurable: true,
    value: metrics.clientWidth,
  });
  Object.defineProperty(el, 'scrollWidth', {
    configurable: true,
    value: metrics.scrollWidth,
  });
  if (metrics.scrollLeft !== undefined) {
    el.scrollLeft = metrics.scrollLeft;
  }
}

function makeRect(left: number, width: number): DOMRect {
  return {
    x: left,
    y: 0,
    left,
    right: left + width,
    top: 0,
    bottom: 44,
    width,
    height: 44,
    toJSON() {
      return this;
    },
  } as DOMRect;
}

function mockHorizontalLayout(
  tablist: HTMLElement,
  tabs: HTMLElement[],
  {
    clientWidth,
    tabWidths,
    scrollLeft = 0,
    containerLeft = 0,
  }: {
    clientWidth: number;
    tabWidths: number[];
    scrollLeft?: number;
    containerLeft?: number;
  },
) {
  const scrollWidth = tabWidths.reduce((sum, w) => sum + w, 0);
  setScrollMetrics(tablist, { clientWidth, scrollWidth, scrollLeft });
  tablist.getBoundingClientRect = () => makeRect(containerLeft, clientWidth);

  let offset = 0;
  tabs.forEach((tab, index) => {
    const start = offset;
    const width = tabWidths[index] ?? 100;
    offset += width;
    tab.getBoundingClientRect = () => makeRect(containerLeft + start - tablist.scrollLeft, width);
  });

  return { scrollWidth, maxScroll: Math.max(0, scrollWidth - clientWidth) };
}

function StatefulTabBar({
  items = SETTINGS_ITEMS,
  initialActive = items[0].id,
}: {
  items?: TabBarItem[];
  initialActive?: string;
}) {
  const [activeId, setActiveId] = useState(initialActive);
  return (
    <TabBar
      items={items}
      activeId={activeId}
      onSelect={setActiveId}
      ariaLabel="Settings sections"
      idPrefix="settings"
    />
  );
}

describe('TabBar overflow cues, scroll buttons, and keyboard navigation', () => {
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalScrollIntoView = Element.prototype.scrollIntoView;
  const originalRequestAnimationFrame = window.requestAnimationFrame;
  const originalCancelAnimationFrame = window.cancelAnimationFrame;
  let scrollIntoViewSpy: ReturnType<typeof vi.fn>;
  let nextRafId = 1;
  let pendingRafs: Map<number, FrameRequestCallback>;

  const flushAnimationFrames = () => {
    act(() => {
      const callbacks = Array.from(pendingRafs.values());
      pendingRafs.clear();
      for (const callback of callbacks) {
        callback(performance.now());
      }
    });
  };

  beforeEach(() => {
    MockResizeObserver.instances = [];
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    scrollIntoViewSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewSpy;
    document.documentElement.dataset.reduceMotion = 'false';

    nextRafId = 1;
    pendingRafs = new Map();
    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      pendingRafs.set(id, cb);
      return id;
    });
    window.cancelAnimationFrame = vi.fn((id: number) => {
      pendingRafs.delete(id);
    });
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
    Element.prototype.scrollIntoView = originalScrollIntoView;
    window.requestAnimationFrame = originalRequestAnimationFrame;
    window.cancelAnimationFrame = originalCancelAnimationFrame;
    delete document.documentElement.dataset.reduceMotion;
  });

  it('hides edge fades and scroll buttons when all tabs fit without overflow', () => {
    const { container } = render(<StatefulTabBar />);
    const tablist = screen.getByRole('tablist', { name: 'Settings sections' });
    setScrollMetrics(tablist, { clientWidth: 600, scrollWidth: 500, scrollLeft: 0 });

    act(() => {
      MockResizeObserver.instances[0]?.trigger();
    });

    expect(screen.queryByRole('button', { name: 'Scroll tabs left' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Scroll tabs right' })).not.toBeInTheDocument();
    expect(container.querySelector('.tabs-bar-fade-left')).not.toBeInTheDocument();
    expect(container.querySelector('.tabs-bar-fade-right')).not.toBeInTheDocument();
  });

  it('shows right fade and scroll button on initial overflow and toggles edges as scrollLeft changes', () => {
    const { container } = render(<StatefulTabBar />);
    const tablist = screen.getByRole('tablist', { name: 'Settings sections' });

    setScrollMetrics(tablist, { clientWidth: 506, scrollWidth: 709, scrollLeft: 0 });
    act(() => {
      MockResizeObserver.instances[0]?.trigger();
    });

    expect(screen.queryByRole('button', { name: 'Scroll tabs left' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Scroll tabs right' })).toBeInTheDocument();
    expect(container.querySelector('.tabs-bar-fade-left')).not.toBeInTheDocument();
    expect(container.querySelector('.tabs-bar-fade-right')).toBeInTheDocument();

    // Scroll to middle: both left and right cues appear
    tablist.scrollLeft = 100;
    fireEvent.scroll(tablist);
    flushAnimationFrames();

    expect(screen.getByRole('button', { name: 'Scroll tabs left' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Scroll tabs right' })).toBeInTheDocument();
    expect(container.querySelector('.tabs-bar-fade-left')).toBeInTheDocument();
    expect(container.querySelector('.tabs-bar-fade-right')).toBeInTheDocument();

    // Scroll to far right edge: only left cue remains
    tablist.scrollLeft = 203;
    fireEvent.scroll(tablist);
    flushAnimationFrames();

    expect(screen.getByRole('button', { name: 'Scroll tabs left' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Scroll tabs right' })).not.toBeInTheDocument();
    expect(container.querySelector('.tabs-bar-fade-left')).toBeInTheDocument();
    expect(container.querySelector('.tabs-bar-fade-right')).not.toBeInTheDocument();
  });

  it('steps scroll position cleanly via scrollBy and respects reduced-motion preference', async () => {
    const user = userEvent.setup();
    render(<StatefulTabBar />);
    const tablist = screen.getByRole('tablist', { name: 'Settings sections' });

    const scrollByMock = vi.fn(({ left }: ScrollToOptions) => {
      tablist.scrollLeft = Math.max(0, Math.min(203, tablist.scrollLeft + (left ?? 0)));
      fireEvent.scroll(tablist);
    });
    tablist.scrollBy = scrollByMock as unknown as typeof tablist.scrollBy;

    setScrollMetrics(tablist, { clientWidth: 500, scrollWidth: 703, scrollLeft: 0 });
    act(() => {
      MockResizeObserver.instances[0]?.trigger();
    });

    await user.click(screen.getByRole('button', { name: 'Scroll tabs right' }));
    expect(scrollByMock).toHaveBeenCalledWith({ left: 375, behavior: 'smooth' });
    flushAnimationFrames();

    // Enable reduced motion and scroll back left
    document.documentElement.dataset.reduceMotion = 'true';
    scrollByMock.mockClear();

    await user.click(screen.getByRole('button', { name: 'Scroll tabs left' }));
    expect(scrollByMock).toHaveBeenCalledWith({ left: -375, behavior: 'auto' });
  });

  it('preserves WAI-ARIA tablist semantics, keyboard navigation, and scrolls active tab horizontally without scrollIntoView', async () => {
    const user = userEvent.setup();
    render(<StatefulTabBar />);

    const tablist = screen.getByRole('tablist', { name: 'Settings sections' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs).toHaveLength(6);

    // 6 tabs totaling 709px inside a 506px container (maxScroll = 203)
    const { maxScroll } = mockHorizontalLayout(tablist, tabs, {
      clientWidth: 506,
      tabWidths: [100, 110, 130, 80, 110, 179],
      scrollLeft: 0,
    });
    const scrollToMock = vi.fn(({ left }: ScrollToOptions) => {
      tablist.scrollLeft = Math.max(0, Math.min(maxScroll, left ?? 0));
      fireEvent.scroll(tablist);
    });
    tablist.scrollTo = scrollToMock as unknown as typeof tablist.scrollTo;

    // Scroll buttons are never placed inside role="tablist"
    act(() => {
      MockResizeObserver.instances[0]?.trigger();
    });
    expect(within(tablist).queryByRole('button', { name: 'Scroll tabs right' })).not.toBeInTheDocument();

    scrollIntoViewSpy.mockClear();
    scrollToMock.mockClear();
    tabs[0].focus();
    expect(scrollToMock).not.toHaveBeenCalled();

    await user.keyboard('{End}');

    const aboutTab = screen.getByRole('tab', { name: 'About & Diagnostics' });
    expect(aboutTab).toHaveFocus();
    expect(aboutTab).toHaveAttribute('aria-selected', 'true');
    expect(aboutTab).toHaveAttribute('tabindex', '0');
    expect(scrollToMock).toHaveBeenCalledWith({
      left: maxScroll,
      behavior: 'smooth',
    });
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();

    // Respect reduced motion on keyboard navigation
    document.documentElement.dataset.reduceMotion = 'true';
    scrollToMock.mockClear();
    await user.keyboard('{Home}');

    const prefsTab = screen.getByRole('tab', { name: 'Preferences' });
    expect(prefsTab).toHaveFocus();
    expect(prefsTab).toHaveAttribute('aria-selected', 'true');
    expect(scrollToMock).toHaveBeenCalledWith({
      left: 0,
      behavior: 'auto',
    });
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();
  });

  it('reveals an off-screen initial activeId on mount with behavior auto without scrolling window', () => {
    const windowScrollToSpy = vi.spyOn(window, 'scrollTo');
    const scrollerScrollToMock = vi.fn();
    const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
    const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const originalScrollWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    const originalScrollTo = HTMLElement.prototype.scrollTo;

    const tabOffsets: Record<string, { left: number; width: number }> = {
      'settings-tab-preferences': { left: 0, width: 120 },
      'settings-tab-notifications': { left: 120, width: 120 },
      'settings-tab-account': { left: 240, width: 160 },
      'settings-tab-filters': { left: 400, width: 100 },
      'settings-tab-moderation': { left: 500, width: 120 },
      'settings-tab-about': { left: 620, width: 180 },
    };

    try {
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
        configurable: true,
        get() {
          return this.getAttribute?.('role') === 'tablist' ? 390 : 0;
        },
      });
      Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
        configurable: true,
        get() {
          return this.getAttribute?.('role') === 'tablist' ? 800 : 0;
        },
      });
      HTMLElement.prototype.getBoundingClientRect = function () {
        if (this.getAttribute?.('role') === 'tablist') {
          return makeRect(0, 390);
        }
        const entry = tabOffsets[this.id];
        if (entry) {
          const parentScrollLeft = this.parentElement?.scrollLeft ?? 0;
          return makeRect(entry.left - parentScrollLeft, entry.width);
        }
        return makeRect(0, 0);
      };
      HTMLElement.prototype.scrollTo = scrollerScrollToMock as unknown as typeof HTMLElement.prototype.scrollTo;

      render(<StatefulTabBar initialActive="moderation" />);

      // moderation tab spans [500, 620]; with 390px viewport + 44px inline padding:
      // target = 620 - 390 + 44 = 274 (clamped within [0, 410])
      expect(scrollerScrollToMock).toHaveBeenCalledTimes(1);
      expect(scrollerScrollToMock).toHaveBeenCalledWith({
        left: 274,
        behavior: 'auto',
      });
      expect(scrollIntoViewSpy).not.toHaveBeenCalled();
      expect(windowScrollToSpy).not.toHaveBeenCalled();
    } finally {
      windowScrollToSpy.mockRestore();
      HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
      HTMLElement.prototype.scrollTo = originalScrollTo;
      if (originalClientWidth) {
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth);
      } else {
        delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
      }
      if (originalScrollWidth) {
        Object.defineProperty(HTMLElement.prototype, 'scrollWidth', originalScrollWidth);
      } else {
        delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollWidth;
      }
    }
  });

  it('applies 44px inline scroll padding on both edges, skips scrolling visible tabs, and falls back to scrollLeft', async () => {
    const user = userEvent.setup();
    render(<StatefulTabBar />);

    const tablist = screen.getByRole('tablist', { name: 'Settings sections' });
    const tabs = within(tablist).getAllByRole('tab');

    // 6 tabs: [0..120], [120..240], [240..380], [380..480], [480..600], [600..760] => scrollWidth = 760, clientWidth = 400, maxScroll = 360
    mockHorizontalLayout(tablist, tabs, {
      clientWidth: 400,
      tabWidths: [120, 120, 140, 100, 120, 160],
      scrollLeft: 0,
    });
    const scrollToMock = vi.fn(({ left }: ScrollToOptions) => {
      tablist.scrollLeft = Math.max(0, Math.min(360, left ?? 0));
      fireEvent.scroll(tablist);
    });
    tablist.scrollTo = scrollToMock as unknown as typeof tablist.scrollTo;

    act(() => {
      MockResizeObserver.instances[0]?.trigger();
    });
    scrollToMock.mockClear();

    // Selecting tab 1 ([120..240]) is fully within [0..356] -> no scroll
    await user.click(tabs[1]);
    expect(scrollToMock).not.toHaveBeenCalled();

    // Selecting tab 3 ([380..480]) exceeds right visible edge (400 - 44 = 356) -> scroll to 480 - 400 + 44 = 124
    await user.click(tabs[3]);
    expect(scrollToMock).toHaveBeenCalledWith({ left: 124, behavior: 'smooth' });
    flushAnimationFrames();

    // Scroll far right (scrollLeft = 300), then select tab 2 ([240..380]) which is behind left edge (300 + 44 = 344)
    tablist.scrollLeft = 300;
    fireEvent.scroll(tablist);
    flushAnimationFrames();
    scrollToMock.mockClear();

    await user.click(tabs[2]);
    // target = 240 - 44 = 196
    expect(scrollToMock).toHaveBeenCalledWith({ left: 196, behavior: 'smooth' });

    // Remove scrollTo to verify scrollLeft fallback + overflow cue update
    tablist.scrollTo = undefined as unknown as typeof tablist.scrollTo;
    await user.click(tabs[5]);
    expect(tablist.scrollLeft).toBe(360);
    expect(screen.getByRole('button', { name: 'Scroll tabs left' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Scroll tabs right' })).not.toBeInTheDocument();
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();
  });

  function spyLayoutReads(
    el: HTMLElement,
    initial: { clientWidth: number; scrollWidth: number; scrollLeft: number },
  ) {
    let clientWidth = initial.clientWidth;
    let scrollWidth = initial.scrollWidth;
    let scrollLeft = initial.scrollLeft;

    const counts = {
      clientWidth: 0,
      scrollWidth: 0,
      scrollLeft: 0,
    };

    Object.defineProperty(el, 'clientWidth', {
      configurable: true,
      get() {
        counts.clientWidth += 1;
        return clientWidth;
      },
    });
    Object.defineProperty(el, 'scrollWidth', {
      configurable: true,
      get() {
        counts.scrollWidth += 1;
        return scrollWidth;
      },
    });
    Object.defineProperty(el, 'scrollLeft', {
      configurable: true,
      get() {
        counts.scrollLeft += 1;
        return scrollLeft;
      },
      set(next: number) {
        scrollLeft = next;
      },
    });

    return {
      counts,
      reset() {
        counts.clientWidth = 0;
        counts.scrollWidth = 0;
        counts.scrollLeft = 0;
      },
      setMetrics(next: Partial<{ clientWidth: number; scrollWidth: number; scrollLeft: number }>) {
        if (next.clientWidth !== undefined) clientWidth = next.clientWidth;
        if (next.scrollWidth !== undefined) scrollWidth = next.scrollWidth;
        if (next.scrollLeft !== undefined) scrollLeft = next.scrollLeft;
      },
    };
  }

  it('triggers zero post-mount layout reads across 20 re-renders with fresh identical items arrays', () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <TabBar
        items={SETTINGS_ITEMS.map((item) => ({ ...item }))}
        activeId="preferences"
        onSelect={onSelect}
        ariaLabel="Settings sections"
        idPrefix="settings"
      />,
    );

    const tablist = screen.getByRole('tablist', { name: 'Settings sections' });
    const spy = spyLayoutReads(tablist, { clientWidth: 500, scrollWidth: 700, scrollLeft: 0 });

    for (let i = 0; i < 20; i += 1) {
      rerender(
        <TabBar
          items={SETTINGS_ITEMS.map((item) => ({ ...item }))}
          activeId="preferences"
          onSelect={onSelect}
          ariaLabel="Settings sections"
          idPrefix="settings"
        />,
      );
    }

    expect(spy.counts.scrollWidth).toBe(0);
    expect(spy.counts.clientWidth).toBe(0);
    expect(spy.counts.scrollLeft).toBe(0);
  });

  it('coalesces multiple scroll events within one animation frame and cancels pending rAF on unmount', () => {
    const { unmount } = render(<StatefulTabBar />);
    const tablist = screen.getByRole('tablist', { name: 'Settings sections' });
    const spy = spyLayoutReads(tablist, { clientWidth: 500, scrollWidth: 700, scrollLeft: 0 });

    // Dispatch multiple scroll events before the frame flushes
    spy.setMetrics({ scrollLeft: 40 });
    fireEvent.scroll(tablist);
    spy.setMetrics({ scrollLeft: 80 });
    fireEvent.scroll(tablist);
    spy.setMetrics({ scrollLeft: 120 });
    fireEvent.scroll(tablist);

    // No synchronous layout reads before rAF flushes
    expect(spy.counts.scrollWidth).toBe(0);
    expect(spy.counts.clientWidth).toBe(0);
    expect(spy.counts.scrollLeft).toBe(0);
    expect(window.requestAnimationFrame).toHaveBeenCalledTimes(1);

    // Flush the animation frame: updateOverflow runs once
    flushAnimationFrames();
    expect(spy.counts.scrollWidth).toBe(1);
    expect(spy.counts.clientWidth).toBe(1);
    expect(spy.counts.scrollLeft).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Scroll tabs left' })).toBeInTheDocument();

    // Schedule another scroll event and unmount before it flushes
    spy.reset();
    fireEvent.scroll(tablist);
    expect(pendingRafs.size).toBe(1);

    unmount();
    expect(window.cancelAnimationFrame).toHaveBeenCalledTimes(1);
    expect(pendingRafs.size).toBe(0);

    flushAnimationFrames();
    expect(spy.counts.scrollWidth).toBe(0);
  });

  it('falls back to synchronous scroll measurement when requestAnimationFrame is unavailable', () => {
    window.requestAnimationFrame = undefined as unknown as typeof window.requestAnimationFrame;

    render(<StatefulTabBar />);
    const tablist = screen.getByRole('tablist', { name: 'Settings sections' });
    const spy = spyLayoutReads(tablist, { clientWidth: 500, scrollWidth: 700, scrollLeft: 100 });

    fireEvent.scroll(tablist);

    expect(spy.counts.scrollWidth).toBe(1);
    expect(spy.counts.clientWidth).toBe(1);
    expect(screen.getByRole('button', { name: 'Scroll tabs left' })).toBeInTheDocument();
  });

  it('omits window resize listener when ResizeObserver exists and registers it only as fallback', () => {
    const addEventListenerSpy = vi.spyOn(window, 'addEventListener');
    const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');

    try {
      // With ResizeObserver present
      const { unmount } = render(<StatefulTabBar />);
      const resizeAddsWithRO = addEventListenerSpy.mock.calls.filter(([type]) => type === 'resize');
      expect(resizeAddsWithRO).toHaveLength(0);
      unmount();

      // With ResizeObserver unavailable
      addEventListenerSpy.mockClear();
      removeEventListenerSpy.mockClear();
      globalThis.ResizeObserver = undefined as unknown as typeof ResizeObserver;

      const fallback = render(<StatefulTabBar />);
      const resizeAddsWithoutRO = addEventListenerSpy.mock.calls.filter(([type]) => type === 'resize');
      expect(resizeAddsWithoutRO).toHaveLength(1);

      const tablist = screen.getByRole('tablist', { name: 'Settings sections' });
      const spy = spyLayoutReads(tablist, { clientWidth: 400, scrollWidth: 700, scrollLeft: 0 });

      fireEvent(window, new Event('resize'));
      expect(spy.counts.scrollWidth).toBe(1);
      expect(spy.counts.clientWidth).toBe(1);

      fallback.unmount();
      const resizeRemovesWithoutRO = removeEventListenerSpy.mock.calls.filter(([type]) => type === 'resize');
      expect(resizeRemovesWithoutRO).toHaveLength(1);
    } finally {
      addEventListenerSpy.mockRestore();
      removeEventListenerSpy.mockRestore();
    }
  });

  it('re-checks overflow when dynamic string or nested JSX tab labels change', () => {
    const onSelect = vi.fn();
    const renderReactionItems = (reblogsCount: number | null, favouritesCount: number | null): TabBarItem[] => [
      {
        id: 'reblogs',
        label: (
          <>
            <span>Boosted by</span>
            {reblogsCount !== null && <span className="reactions-tab-count">{reblogsCount}</span>}
          </>
        ),
      },
      {
        id: 'favourites',
        label: (
          <>
            <span>Favorited by</span>
            {favouritesCount !== null && <span className="reactions-tab-count">{favouritesCount}</span>}
          </>
        ),
      },
    ];

    const { rerender } = render(
      <TabBar
        items={renderReactionItems(12, 5)}
        activeId="reblogs"
        onSelect={onSelect}
        ariaLabel="Post reactions"
        idPrefix="reactions"
      />,
    );

    const tablist = screen.getByRole('tablist', { name: 'Post reactions' });
    const spy = spyLayoutReads(tablist, { clientWidth: 300, scrollWidth: 300, scrollLeft: 0 });

    // Identical JSX counts in fresh array -> no layout read
    rerender(
      <TabBar
        items={renderReactionItems(12, 5)}
        activeId="reblogs"
        onSelect={onSelect}
        ariaLabel="Post reactions"
        idPrefix="reactions"
      />,
    );
    expect(spy.counts.scrollWidth).toBe(0);

    // Updated nested JSX count -> triggers layout read and updates overflow cues
    spy.setMetrics({ scrollWidth: 420 });
    rerender(
      <TabBar
        items={renderReactionItems(1200, 5)}
        activeId="reblogs"
        onSelect={onSelect}
        ariaLabel="Post reactions"
        idPrefix="reactions"
      />,
    );
    expect(spy.counts.scrollWidth).toBe(1);
    expect(spy.counts.clientWidth).toBe(1);
    expect(screen.getByRole('button', { name: 'Scroll tabs right' })).toBeInTheDocument();

    // Dynamic string label change (like NotificationsView / ProfileView) -> triggers layout read
    spy.reset();
    rerender(
      <TabBar
        items={[
          { id: 'all', label: 'All' },
          { id: 'requests', label: 'Requests (3)' },
        ]}
        activeId="all"
        onSelect={onSelect}
        ariaLabel="Notification filters"
        idPrefix="notif"
      />,
    );
    expect(spy.counts.scrollWidth).toBe(1);

    spy.reset();
    rerender(
      <TabBar
        items={[
          { id: 'all', label: 'All' },
          { id: 'requests', label: 'Requests (4)' },
        ]}
        activeId="all"
        onSelect={onSelect}
        ariaLabel="Notification filters"
        idPrefix="notif"
      />,
    );
    expect(spy.counts.scrollWidth).toBe(1);
  });

  it('transfers focus between scroll buttons when activating them with Enter and Space at scroll edges', async () => {
    const user = userEvent.setup();
    render(<StatefulTabBar />);
    const tablist = screen.getByRole('tablist', { name: 'Settings sections' });

    tablist.scrollBy = vi.fn(({ left }: ScrollToOptions) => {
      tablist.scrollLeft = Math.max(0, Math.min(203, tablist.scrollLeft + (left ?? 0)));
      fireEvent.scroll(tablist);
    }) as unknown as typeof tablist.scrollBy;

    setScrollMetrics(tablist, { clientWidth: 500, scrollWidth: 703, scrollLeft: 0 });
    act(() => {
      MockResizeObserver.instances[0]?.trigger();
    });

    scrollIntoViewSpy.mockClear();

    const rightBtn = screen.getByRole('button', { name: 'Scroll tabs right' });
    rightBtn.focus();
    expect(rightBtn).toHaveFocus();

    await user.keyboard('{Enter}');
    flushAnimationFrames();

    expect(screen.queryByRole('button', { name: 'Scroll tabs right' })).not.toBeInTheDocument();
    const leftBtn = screen.getByRole('button', { name: 'Scroll tabs left' });
    expect(leftBtn).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();

    await user.keyboard(' ');
    flushAnimationFrames();

    expect(screen.queryByRole('button', { name: 'Scroll tabs left' })).not.toBeInTheDocument();
    const restoredRightBtn = screen.getByRole('button', { name: 'Scroll tabs right' });
    expect(restoredRightBtn).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();
  });

  it('transfers focus to the active tab when a resize removes overflow while a scroll button holds focus', () => {
    render(<StatefulTabBar initialActive="filters" />);
    const tablist = screen.getByRole('tablist', { name: 'Settings sections' });

    setScrollMetrics(tablist, { clientWidth: 500, scrollWidth: 703, scrollLeft: 0 });
    act(() => {
      MockResizeObserver.instances[0]?.trigger();
    });

    const rightBtn = screen.getByRole('button', { name: 'Scroll tabs right' });
    rightBtn.focus();
    expect(rightBtn).toHaveFocus();

    // Widen container so all tabs fit without overflow on either side
    setScrollMetrics(tablist, { clientWidth: 800, scrollWidth: 703, scrollLeft: 0 });
    act(() => {
      MockResizeObserver.instances[0]?.trigger();
    });

    expect(screen.queryByRole('button', { name: 'Scroll tabs right' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Scroll tabs left' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Filters' })).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('does not steal focus on resize when a scroll button unmounts without holding focus', () => {
    render(
      <div>
        <button type="button">Outside control</button>
        <StatefulTabBar />
      </div>,
    );
    const tablist = screen.getByRole('tablist', { name: 'Settings sections' });

    setScrollMetrics(tablist, { clientWidth: 500, scrollWidth: 703, scrollLeft: 0 });
    act(() => {
      MockResizeObserver.instances[0]?.trigger();
    });

    const outsideBtn = screen.getByRole('button', { name: 'Outside control' });
    outsideBtn.focus();
    expect(outsideBtn).toHaveFocus();

    setScrollMetrics(tablist, { clientWidth: 800, scrollWidth: 703, scrollLeft: 0 });
    act(() => {
      MockResizeObserver.instances[0]?.trigger();
    });

    expect(screen.queryByRole('button', { name: 'Scroll tabs right' })).not.toBeInTheDocument();
    expect(outsideBtn).toHaveFocus();
  });
});
