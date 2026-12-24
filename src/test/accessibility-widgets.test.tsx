import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';

async function launchDemo(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
  });
}

describe('Post header target size and widget keyboard navigation', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('renders .status-time-link on timestamp anchors with >= 24px CSS minimum target dimensions', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    const firstCard = screen.getAllByRole('article')[0];
    const timeLink = firstCard.querySelector<HTMLAnchorElement>('a.status-time-link');
    expect(timeLink).toBeInTheDocument();
    expect(timeLink?.querySelector('time')).toBeInTheDocument();

    const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
    const timeLinkRule = css.match(/\.status-time-link\s*\{[^}]*\}/)?.[0] ?? '';
    expect(timeLinkRule).toMatch(/display:\s*inline-flex/);
    expect(timeLinkRule).toMatch(/min-width:\s*24px/);
    expect(timeLinkRule).toMatch(/min-height:\s*24px/);
    expect(timeLinkRule).toMatch(/padding:\s*2px 4px/);

    const editedBtnRule = css.match(/\.status-edited-btn\s*\{[^}]*\}/)?.[0] ?? '';
    expect(editedBtnRule).toMatch(/min-width:\s*24px/);
    expect(editedBtnRule).toMatch(/min-height:\s*24px/);
  });

  it('manages focus and Arrow/Home/End/Escape/Tab keys in the post actions menu without stealing outside-click focus', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    const firstCard = screen.getAllByRole('article')[0];
    const menuBtn = within(firstCard).getByRole('button', { name: /More post actions/i });

    // Opening the menu moves focus to the first enabled menuitem
    await user.click(menuBtn);
    const menu = within(firstCard).getByRole('menu', { name: /Post options/i });
    const items = within(menu).getAllByRole('menuitem');
    expect(items.length).toBeGreaterThanOrEqual(2);
    expect(items[0]).toHaveFocus();

    // ArrowDown advances and wraps from last back to first
    await user.keyboard('{ArrowDown}');
    expect(items[1]).toHaveFocus();

    await user.keyboard('{End}');
    expect(items[items.length - 1]).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(items[0]).toHaveFocus();

    // ArrowUp wraps from first to last, then steps backward
    await user.keyboard('{ArrowUp}');
    expect(items[items.length - 1]).toHaveFocus();

    await user.keyboard('{Home}');
    expect(items[0]).toHaveFocus();

    // Escape closes the menu and restores focus to .status-menu-btn
    await user.keyboard('{Escape}');
    expect(within(firstCard).queryByRole('menu', { name: /Post options/i })).not.toBeInTheDocument();
    expect(menuBtn).toHaveFocus();

    // Re-open and close with Tab -> restores focus to .status-menu-btn
    await user.click(menuBtn);
    expect(within(firstCard).getByRole('menu', { name: /Post options/i })).toBeInTheDocument();
    await user.keyboard('{Tab}');
    expect(within(firstCard).queryByRole('menu', { name: /Post options/i })).not.toBeInTheDocument();
    expect(menuBtn).toHaveFocus();

    // Clicking another control outside the menu dismisses it without stealing focus back to .status-menu-btn
    await user.click(menuBtn);
    expect(within(firstCard).getByRole('menu', { name: /Post options/i })).toBeInTheDocument();
    const replyBtn = within(firstCard).getByRole('button', { name: /^Reply/i });
    await user.click(replyBtn);
    expect(within(firstCard).queryByRole('menu', { name: /Post options/i })).not.toBeInTheDocument();
    expect(menuBtn).not.toHaveFocus();
  });

  it('supports roving tabIndex and ArrowRight/ArrowLeft/Home/End navigation in SettingsView tabs', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    const settingsNav = screen.getAllByRole('button', { name: /^Settings$/i })[0];
    await user.click(settingsNav);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });

    const tablist = screen.getByRole('tablist', { name: /Settings sections/i });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.length).toBeGreaterThanOrEqual(3);

    // Roving tabIndex: only the active tab has tabIndex=0
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[0]).toHaveAttribute('tabindex', '0');
    for (const inactiveTab of tabs.slice(1)) {
      expect(inactiveTab).toHaveAttribute('aria-selected', 'false');
      expect(inactiveTab).toHaveAttribute('tabindex', '-1');
    }

    // Focus first tab and navigate with ArrowRight, End, ArrowRight (wrap), ArrowLeft (wrap), Home
    tabs[0].focus();
    expect(tabs[0]).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(tabs[1]).toHaveFocus();
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[1]).toHaveAttribute('tabindex', '0');
    expect(tabs[0]).toHaveAttribute('tabindex', '-1');

    await user.keyboard('{End}');
    const lastTab = tabs[tabs.length - 1];
    expect(lastTab).toHaveFocus();
    expect(lastTab).toHaveAttribute('aria-selected', 'true');
    expect(lastTab).toHaveAttribute('tabindex', '0');

    // Wrap around from last to first with ArrowRight
    await user.keyboard('{ArrowRight}');
    expect(tabs[0]).toHaveFocus();
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');

    // Wrap around from first to last with ArrowLeft
    await user.keyboard('{ArrowLeft}');
    expect(lastTab).toHaveFocus();
    expect(lastTab).toHaveAttribute('aria-selected', 'true');

    // Jump back to first with Home
    await user.keyboard('{Home}');
    expect(tabs[0]).toHaveFocus();
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
  });
});
