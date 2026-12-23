import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { DemoMastodonClient } from '../api/mockClient';

async function launchDemo(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
  await waitFor(() => {
    expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
  });
}

describe('Single-character keyboard shortcuts and global disable toggle (WCAG 2.2 SC 2.1.4)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1440 });
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('defaults to enabled, triggers shortcuts when enabled, and disables all 10 character shortcuts when turned off', async () => {
    const user = userEvent.setup();
    const favSpy = vi.spyOn(DemoMastodonClient.prototype, 'favouriteStatus');
    const reblogSpy = vi.spyOn(DemoMastodonClient.prototype, 'reblogStatus');

    await launchDemo(user);

    // `?` opens ShortcutsModal when enabled by default
    fireEvent.keyDown(window, { key: '?' });
    const shortcutsDialog = await screen.findByRole('dialog', { name: /Keyboard Shortcuts/i });
    const modalSwitch = within(shortcutsDialog).getByRole('switch', {
      name: /Enable single-character keyboard shortcuts/i,
    });
    expect(modalSwitch).toHaveAttribute('aria-checked', 'true');
    expect(within(shortcutsDialog).queryByRole('status')).not.toBeInTheDocument();

    // Turn off single-character shortcuts directly from ShortcutsModal (G217)
    await user.click(modalSwitch);
    expect(modalSwitch).toHaveAttribute('aria-checked', 'false');
    expect(within(shortcutsDialog).getByRole('status')).toHaveTextContent(
      /Single-character shortcuts are currently disabled/i,
    );

    // Escape still closes ShortcutsModal even when character shortcuts are disabled
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Keyboard Shortcuts/i })).not.toBeInTheDocument();
    });

    // All 10 single-character keys trigger no action or network call while disabled
    const searchInput = screen.getByLabelText(/Search posts, people, and hashtags/i);
    for (const key of ['j', 'k', 'o', 'r', 'f', 'b', 'q', 'n', '/', '?']) {
      fireEvent.keyDown(window, { key });
    }

    expect(screen.queryByRole('dialog', { name: /Keyboard Shortcuts/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Thread Inspector/i })).not.toBeInTheDocument();
    expect(document.activeElement).not.toBe(searchInput);
    expect(favSpy).not.toHaveBeenCalled();
    expect(reblogSpy).not.toHaveBeenCalled();

    favSpy.mockRestore();
    reblogSpy.mockRestore();
  });

  it('keeps preference synchronized between SettingsView and ShortcutsModal and persists across reload', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Navigate to Settings -> Accessibility & Reading
    await user.click(screen.getAllByRole('button', { name: /^Settings$/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });

    const settingsSwitch = screen.getByRole('switch', {
      name: /Enable single-character keyboard shortcuts/i,
    });
    expect(settingsSwitch).toHaveAttribute('aria-checked', 'true');

    // Toggle off in Settings
    await user.click(settingsSwitch);
    expect(settingsSwitch).toHaveAttribute('aria-checked', 'false');

    // Open ShortcutsModal via the RightRail button and verify it is synchronized
    await user.click(screen.getByRole('button', { name: /Shortcuts/i }));
    const dialog = await screen.findByRole('dialog', { name: /Keyboard Shortcuts/i });
    const modalSwitch = within(dialog).getByRole('switch', {
      name: /Enable single-character keyboard shortcuts/i,
    });
    expect(modalSwitch).toHaveAttribute('aria-checked', 'false');
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      /Single-character shortcuts are currently disabled/i,
    );

    // Verify persistence across page reload (unmount + fresh render)
    unmount();
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });
    const persistedSwitch = screen.getByRole('switch', {
      name: /Enable single-character keyboard shortcuts/i,
    });
    expect(persistedSwitch).toHaveAttribute('aria-checked', 'false');

    // Pressing `?` still does nothing after reload
    fireEvent.keyDown(window, { key: '?' });
    expect(screen.queryByRole('dialog', { name: /Keyboard Shortcuts/i })).not.toBeInTheDocument();
  });

  it('never hijacks focus to search when pressing / inside a SELECT or with Ctrl/Meta/Alt held', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    // Navigate to Settings where a <select> is rendered
    await user.click(screen.getAllByRole('button', { name: /^Settings$/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });

    const selectEl = screen.getByLabelText(/Default boost visibility/i);
    const searchInput = screen.getByLabelText(/Search posts, people, and hashtags/i);

    selectEl.focus();
    fireEvent.keyDown(selectEl, { key: '/' });
    expect(document.activeElement).not.toBe(searchInput);

    // Blur select and test with Ctrl, Meta, Alt modifiers
    (selectEl as HTMLElement).blur();
    fireEvent.keyDown(window, { key: '/', ctrlKey: true });
    expect(document.activeElement).not.toBe(searchInput);
    fireEvent.keyDown(window, { key: '/', metaKey: true });
    expect(document.activeElement).not.toBe(searchInput);
    fireEvent.keyDown(window, { key: '/', altKey: true });
    expect(document.activeElement).not.toBe(searchInput);

    // Bare `/` when enabled and outside editable controls DOES focus search
    fireEvent.keyDown(window, { key: '/' });
    expect(document.activeElement).toBe(searchInput);
  });

  it('keeps Escape and Enter working when character shortcuts are disabled', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    // Select first post via `j` while shortcuts are enabled
    fireEvent.keyDown(window, { key: 'j' });

    // Disable shortcuts via ShortcutsModal
    fireEvent.keyDown(window, { key: '?' });
    const dialog = await screen.findByRole('dialog', { name: /Keyboard Shortcuts/i });
    await user.click(
      within(dialog).getByRole('switch', { name: /Enable single-character keyboard shortcuts/i }),
    );
    await user.click(within(dialog).getByRole('button', { name: /Close shortcuts/i }));

    // Enter still opens the selected post in Thread Inspector
    fireEvent.keyDown(window, { key: 'Enter' });
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /Thread Inspector/i })).toBeInTheDocument();
    });

    // Escape still closes the Thread Inspector
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Thread Inspector/i })).not.toBeInTheDocument();
    });
  });
});
