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

  it('preserves WAI-ARIA tablist semantics, keyboard navigation, and scrolls active tab into view', async () => {
    const user = userEvent.setup();
    render(<StatefulTabBar />);

    const tablist = screen.getByRole('tablist', { name: 'Settings sections' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs).toHaveLength(6);

    // Scroll buttons are never placed inside role="tablist"
    setScrollMetrics(tablist, { clientWidth: 506, scrollWidth: 709, scrollLeft: 0 });
    act(() => {
      MockResizeObserver.instances[0]?.trigger();
    });
    expect(within(tablist).queryByRole('button', { name: 'Scroll tabs right' })).not.toBeInTheDocument();

    scrollIntoViewSpy.mockClear();
    tabs[0].focus();
    await user.keyboard('{End}');

    const aboutTab = screen.getByRole('tab', { name: 'About & Diagnostics' });
    expect(aboutTab).toHaveFocus();
    expect(aboutTab).toHaveAttribute('aria-selected', 'true');
    expect(aboutTab).toHaveAttribute('tabindex', '0');
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'smooth',
    });

    // Respect reduced motion on keyboard navigation
    document.documentElement.dataset.reduceMotion = 'true';
    scrollIntoViewSpy.mockClear();
    await user.keyboard('{Home}');

    const prefsTab = screen.getByRole('tab', { name: 'Preferences' });
    expect(prefsTab).toHaveFocus();
    expect(prefsTab).toHaveAttribute('aria-selected', 'true');
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'auto',
    });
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
