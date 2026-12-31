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
  let scrollIntoViewSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    MockResizeObserver.instances = [];
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    scrollIntoViewSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewSpy;
    document.documentElement.dataset.reduceMotion = 'false';
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
    Element.prototype.scrollIntoView = originalScrollIntoView;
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

    expect(screen.getByRole('button', { name: 'Scroll tabs left' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Scroll tabs right' })).toBeInTheDocument();
    expect(container.querySelector('.tabs-bar-fade-left')).toBeInTheDocument();
    expect(container.querySelector('.tabs-bar-fade-right')).toBeInTheDocument();

    // Scroll to far right edge: only left cue remains
    tablist.scrollLeft = 203;
    fireEvent.scroll(tablist);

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
});
