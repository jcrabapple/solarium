import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { DemoMastodonClient } from '../api/mockClient';

describe('Streamlined LeftRail & Lists & Collections hub', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders 8 core primary nav items without Search, groups Library views, and places Settings in the footer', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const leftRail = screen.getByLabelText('Primary navigation and timeline controls');
    const mainNav = within(leftRail).getByRole('navigation', { name: 'Main sections' });
    const navButtons = within(mainNav).getAllByRole('button');
    expect(navButtons).toHaveLength(8);

    const labels = navButtons.map((btn) => btn.textContent?.replace(/\s*\(\d+\s*unread\)\s*\d+\s*$/, '').trim());
    expect(labels).toEqual([
      'Home',
      'Catch-up',
      'Notifications',
      'Messages',
      'Local',
      'Federated',
      'Explore',
      'Lists & Collections',
    ]);
    expect(within(mainNav).queryByRole('button', { name: /^Search$/i })).not.toBeInTheDocument();

    // Library starts collapsed with Topics, Bookmarks, Favorites accessible on expand
    const libraryToggle = within(leftRail).getByRole('button', { name: /Library/i });
    expect(libraryToggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(libraryToggle);
    expect(libraryToggle).toHaveAttribute('aria-expanded', 'true');
    expect(within(leftRail).getByRole('button', { name: /^Topics$/i })).toBeInTheDocument();
    expect(within(leftRail).getByRole('button', { name: /^Bookmarks$/i })).toBeInTheDocument();
    expect(within(leftRail).getByRole('button', { name: /^Favorites$/i })).toBeInTheDocument();

    await user.click(within(leftRail).getByRole('button', { name: /^Bookmarks$/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bookmarks' })).toBeInTheDocument();
    });

    // Settings sits beside About Solarium in the compact footer
    const footer = leftRail.querySelector('.rail-about-footer');
    expect(footer).not.toBeNull();
    expect(within(footer as HTMLElement).getByRole('button', { name: /^Settings$/i })).toBeInTheDocument();
    expect(within(footer as HTMLElement).getByRole('button', { name: /^About Solarium$/i })).toBeInTheDocument();

    await user.click(within(footer as HTMLElement).getByRole('button', { name: /^Settings$/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });

    // Clicking footer Settings while on the About tab switches back to Preferences
    await user.click(within(footer as HTMLElement).getByRole('button', { name: /^About Solarium$/i }));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /About & Diagnostics/i })).toHaveAttribute('aria-selected', 'true');
    });
    await user.click(within(footer as HTMLElement).getByRole('button', { name: /^Settings$/i }));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /^Preferences$/i })).toHaveAttribute('aria-selected', 'true');
    });
  }, 15000);

  it('keeps Lists & Collections permanently visible at zero items with a direct New List CTA and no duplicate manage link', async () => {
    vi.spyOn(DemoMastodonClient.prototype, 'getLists').mockResolvedValue([]);
    vi.spyOn(DemoMastodonClient.prototype, 'getCollections').mockResolvedValue([]);

    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const leftRail = screen.getByLabelText('Primary navigation and timeline controls');
    const mainNav = within(leftRail).getByRole('navigation', { name: 'Main sections' });

    // Primary nav item is visible
    expect(within(mainNav).getByRole('button', { name: /^Lists & Collections$/i })).toBeInTheDocument();

    // Lists & Collections accordion is permanently visible and expanded by default when empty
    const listsSection = within(leftRail).getByRole('region', { name: 'Lists & Collections' });
    const spacesToggle = within(listsSection).getByRole('button', { name: /^Lists & Collections$/i });
    expect(spacesToggle).toHaveAttribute('aria-expanded', 'true');
    expect(within(listsSection).getByText('No lists or collections yet')).toBeInTheDocument();
    expect(within(listsSection).queryByRole('button', { name: /Manage Lists/i })).not.toBeInTheDocument();

    // Clicking + New List opens Lists & Collections directly with the create-list form expanded
    await user.click(within(listsSection).getByRole('button', { name: /^New List$/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Lists & Collections' })).toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: /Create a new List/i })).toBeInTheDocument();
    expect(document.title).toBe('Lists & Collections — Solarium');
  }, 15000);

  it('manages both Lists and Collections inline in ListsView without redirecting to Explore and cues inspector vs timeline', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const leftRail = screen.getByLabelText('Primary navigation and timeline controls');
    const mainNav = within(leftRail).getByRole('navigation', { name: 'Main sections' });

    // Expand Lists & Collections accordion and verify inspector visual cue on collections without duplicate manage link
    const listsSection = within(leftRail).getByRole('region', { name: 'Lists & Collections' });
    const spacesToggle = within(listsSection).getByRole('button', { name: /^Lists & Collections/i });
    await user.click(spacesToggle);
    const collectionSpaceBtn = within(listsSection).getByRole('button', {
      name: /Accessible Design & Type \(opens in inspector\)/i,
    });
    expect(collectionSpaceBtn).toHaveAttribute('title', 'Opens in right inspector');
    expect(within(listsSection).queryByRole('button', { name: /Manage Lists/i })).not.toBeInTheDocument();

    // Open Lists & Collections hub in one click from primary nav
    await user.click(within(mainNav).getByRole('button', { name: /^Lists & Collections$/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Lists & Collections' })).toBeInTheDocument();
    });
    expect(screen.queryByText(/Explore → Collections/i)).not.toBeInTheDocument();

    const main = screen.getByRole('main');

    // Create, edit, and delete a List inline
    await user.click(within(main).getByRole('button', { name: /^New List$/i }));
    await user.type(within(main).getByLabelText(/List name/i), 'Daily Reading');
    await user.click(within(main).getByRole('button', { name: /^Create List$/i }));
    expect(await within(main).findByText('Daily Reading')).toBeInTheDocument();

    await user.click(within(main).getByRole('button', { name: /Edit list Daily Reading/i }));
    const editListInput = within(main).getByLabelText(/Edit list name/i);
    await user.clear(editListInput);
    await user.type(editListInput, 'Morning Reading');
    await user.click(within(main).getByRole('button', { name: /^Save changes$/i }));
    expect(await within(main).findByText('Morning Reading')).toBeInTheDocument();

    await user.click(within(main).getByRole('button', { name: /Delete list Morning Reading/i }));
    const deleteListDialog = await screen.findByRole('alertdialog');
    await user.click(within(deleteListDialog).getByRole('button', { name: /^Delete list$/i }));
    await waitFor(() => {
      expect(within(main).queryByText('Morning Reading')).not.toBeInTheDocument();
    });

    // Create, edit, and delete a Collection inline inside ListsView
    await user.click(within(main).getByRole('button', { name: /^New Collection$/i }));
    await user.type(within(main).getByLabelText(/Collection name/i), 'Indie Web Makers');
    await user.type(within(main).getByLabelText(/Description/i), 'Builders crafting open web tools');
    await user.click(within(main).getByRole('button', { name: /^Create Collection$/i }));
    expect(await within(main).findByRole('heading', { name: 'Indie Web Makers' })).toBeInTheDocument();

    await user.click(within(main).getByRole('button', { name: /Edit collection Indie Web Makers/i }));
    const editColName = within(main).getByLabelText(/^Collection name$/i);
    await user.clear(editColName);
    await user.type(editColName, 'Open Web Makers');
    await user.click(within(main).getByRole('button', { name: /^Save changes$/i }));
    expect(await within(main).findByRole('heading', { name: 'Open Web Makers' })).toBeInTheDocument();

    await user.click(within(main).getByRole('button', { name: /Delete collection Open Web Makers/i }));
    const deleteColDialog = await screen.findByRole('alertdialog');
    await user.click(within(deleteColDialog).getByRole('button', { name: /^Delete collection$/i }));
    await waitFor(() => {
      expect(within(main).queryByRole('heading', { name: 'Open Web Makers' })).not.toBeInTheDocument();
    });
  }, 20000);

  it('uses a chevron switcher trigger and requires confirmation before signing out', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const leftRail = screen.getByLabelText('Primary navigation and timeline controls');
    const mobileTopbar = document.querySelector('.mobile-topbar') as HTMLElement;
    expect(within(mobileTopbar).getByText('Demo')).toBeInTheDocument();
    const switcherBtn = within(leftRail).getByRole('button', { name: /Switch or add account/i });
    const iconSvg = switcherBtn.querySelector('svg');
    expect(iconSvg).not.toBeNull();
    expect(iconSvg?.classList.contains('lucide-chevrons-up-down')).toBe(true);
    expect(iconSvg?.classList.contains('lucide-plus')).toBe(false);

    // Open account switcher and click exit demo -> opens confirmation dialog
    await user.click(switcherBtn);
    await user.click(within(leftRail).getByRole('button', { name: /Exit demo workspace/i }));

    const confirmDialog = await screen.findByRole('alertdialog');
    expect(within(confirmDialog).getByText(/Exit demo workspace\?/i)).toBeInTheDocument();

    // Canceling keeps the session active
    await user.click(within(confirmDialog).getByRole('button', { name: /^Cancel$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();

    // Confirming removes the session and returns to the welcome screen
    await user.click(within(leftRail).getByRole('button', { name: /Exit demo workspace/i }));
    const confirmDialog2 = await screen.findByRole('alertdialog');
    await user.click(within(confirmDialog2).getByRole('button', { name: /^Exit demo$/i }));
    expect(await screen.findByText(/A calm, sunlit room for the Fediverse/i)).toBeInTheDocument();
  }, 15000);
});
