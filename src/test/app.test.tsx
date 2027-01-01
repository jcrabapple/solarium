import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';

describe('Solarium Mastodon 5.0 Client UI', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('launches Demo mode, renders 3-zone layout, Boosts Carousel, Quote Posts, Thread Inspector, Composer, and Collections', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Welcome screen
    expect(await screen.findByText(/A calm, sunlit room for the Fediverse/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Try interactive demo/i }));

    // Center timeline + Left & Right rails
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });
    expect(await screen.findByText(/3 grouped boosts/i)).toBeInTheDocument();
    expect(screen.queryByText(/5\.0 v12/i)).not.toBeInTheDocument();

    // Verify Timeline Lens, Lists & Collections, and Trending widgets start collapsed by default and expand on click
    const lensToggle = screen.getByRole('button', { name: /Timeline Lens/i });
    const listsSection = screen.getByRole('region', { name: 'Lists & Collections' });
    const spacesToggle = within(listsSection).getByRole('button', { name: /^Lists & Collections/i });
    const trendingToggle = screen.getByRole('button', { name: /Trending/i });
    expect(lensToggle).toHaveAttribute('aria-expanded', 'false');
    expect(spacesToggle).toHaveAttribute('aria-expanded', 'false');
    expect(trendingToggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(lensToggle);
    expect(lensToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('switch', { name: /Boosts carousel/i })).toBeInTheDocument();
    await user.click(lensToggle);

    // Open a post in the Right-Rail Contextual Thread Inspector via the card's primary action button
    const firstPost = screen.getAllByRole('article')[0];
    await user.click(within(firstPost).getByRole('button', { name: /^Open thread by/i }));
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /Thread Inspector/i })).toBeInTheDocument();
    });
    expect(await screen.findByText(/Replies \(2\)/i)).toBeInTheDocument();
    // Verify explicit parent reply chips & branch collapse toggle
    const threadRegion = screen.getByRole('region', { name: /Thread Inspector/i });
    expect(within(threadRegion).getByRole('button', { name: /Replying to Samira Osei/i })).toBeInTheDocument();
    const collapseBtn = within(threadRegion).getByRole('button', { name: /Hide 1 reply/i });
    await user.click(collapseBtn);
    expect(within(threadRegion).getByRole('button', { name: /Show 1 reply/i })).toBeInTheDocument();

    // Close inspector
    await user.click(screen.getByRole('button', { name: /Close inspector/i }));

    // Toggle ALT description reader on media post
    const altButtons = screen.getAllByRole('button', { name: /^ALT description for attachment \d+$/i });
    await user.click(altButtons[0]);
    expect(screen.getByRole('region', { name: /Image description/i })).toBeInTheDocument();

    // Open New Post composer modal, test @mention autocomplete, & publish a post
    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    const textbox = within(dialog).getByPlaceholderText(/What’s on your mind/i);
    await user.type(textbox, 'Hi @el');
    await waitFor(() => {
      expect(within(dialog).getByRole('listbox', { name: /Mention suggestions/i })).toBeInTheDocument();
    });
    await user.keyboard('{Enter}');
    expect((textbox as HTMLTextAreaElement).value).toContain('@elena@typo.social ');
    await user.type(textbox, 'Hello from Solarium on Mastodon 5.0!');
    await user.click(within(dialog).getByRole('button', { name: /^Publish$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Hello from Solarium on Mastodon 5.0!/i)).toBeInTheDocument();
    });

    // Navigate to Topics via Library accordion, verify highlighted matched topic pills, filter hashtags, and save default
    await user.click(screen.getByRole('button', { name: /Library/i }));
    const topicsNav = screen.getAllByRole('button', { name: /^Topics$/i })[0];
    await user.click(topicsNav);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Topics' })).toBeInTheDocument();
    });
    expect(await screen.findByText(/All 5 followed hashtags/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /^Design$/i }).length).toBeGreaterThan(0);
    });

    await user.click(screen.getByRole('button', { name: /^Filters/i }));
    const filtersDialog = screen.getByRole('dialog', { name: /Topics Filters/i });
    const designChip = within(filtersDialog).getByRole('checkbox', { name: /#Design/i });
    expect(designChip).toHaveAttribute('aria-checked', 'true');
    await user.click(designChip);
    expect(designChip).toHaveAttribute('aria-checked', 'false');
    await user.click(within(filtersDialog).getByRole('button', { name: /Save as Default/i }));
    await user.click(within(filtersDialog).getByRole('button', { name: /^Done$/i }));
    expect(screen.getByText(/4 of 5 followed hashtags/i)).toBeInTheDocument();

    // Navigate to Explore and confirm the 4 signed-in discovery tabs render (no personal Collections tab)
    const exploreNav = screen.getAllByRole('button', { name: /^Explore$/i })[0];
    await user.click(exploreNav);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Explore' })).toBeInTheDocument();
    });
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'For you',
      'Trending Posts',
      'Hashtags',
      'News',
    ]);
    expect(screen.queryByRole('tab', { name: /^Collections$/i })).not.toBeInTheDocument();

    // Navigate to Lists & Collections to verify personal Collections live there
    const mainNav = screen.getByRole('navigation', { name: 'Main sections' });
    await user.click(within(mainNav).getByRole('button', { name: /^Lists & Collections$/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Accessible Design & Type/i })).toBeInTheDocument();
    });

    // Return to Topics and confirm saved default filter persisted
    await user.click(screen.getAllByRole('button', { name: /^Topics$/i })[0]);
    await waitFor(() => {
      expect(screen.getByText(/4 of 5 followed hashtags/i)).toBeInTheDocument();
    });

    // Open mobile navigation & search drawers cleanly
    const mobileMenuBtn = screen.getByRole('button', { name: /Open navigation menu and timeline filters/i });
    expect(mobileMenuBtn.querySelector('.mobile-menu-avatar')).toBeInTheDocument();
    expect(mobileMenuBtn.querySelector('.mobile-menu-cue')).toBeInTheDocument();
    await user.click(mobileMenuBtn);
    expect(screen.getByRole('button', { name: /Close navigation menu/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Close navigation menu/i }));

    const mobileSearchBtn = screen.getByRole('button', { name: /Open search and discover/i });
    expect(mobileSearchBtn.querySelector('.mobile-menu-cue')).toBeInTheDocument();
    await user.click(mobileSearchBtn);
    expect(screen.getByRole('button', { name: /Close search drawer/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Close search drawer/i }));

    // Navigate to Notifications v2 and verify unread badge clears + clean path URL updates
    expect(screen.getAllByText(/6 unread/i).length).toBeGreaterThan(0);
    const notifsNav = screen.getAllByRole('button', { name: /Notifications/i })[0];
    await user.click(notifsNav);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
    });
    expect(window.location.pathname).toBe('/notifications');
    expect(screen.getByText(/Grouped notifications/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText(/6 unread/i)).not.toBeInTheDocument();
    });

    // Verify post overflow menu on own post (Edit/Delete) and another user's post (Mute/Block)
    await user.click(screen.getAllByRole('button', { name: /^Home$/i })[0]);
    await waitFor(() => {
      expect(window.location.pathname).toBe('/');
    });
    const moreBtns = await screen.findAllByRole('button', { name: /More post actions/i });
    await user.click(moreBtns[0]);
    expect(screen.getByRole('menuitem', { name: /Copy link/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Edit post/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Delete post/i })).toBeInTheDocument();

    await user.click(moreBtns[1]);
    expect(screen.getByRole('menuitem', { name: /Mute @elena/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Block @elena/i })).toBeInTheDocument();
  });

  it('defaults to Sunroom Dusk theme and allows switching between Sunroom Daylight and all legacy themes', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(document.documentElement.dataset.theme).toBe('sunroom');
    expect(document.documentElement.dataset.accent).toBe('amber');

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    await user.click(screen.getAllByRole('button', { name: /^Settings$/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Sunroom Daylight/i }));
    expect(document.documentElement.dataset.theme).toBe('sunroom-light');

    await user.click(screen.getByRole('button', { name: /Deep Ink Dark/i }));
    expect(document.documentElement.dataset.theme).toBe('dark');

    await user.click(screen.getByRole('button', { name: /Warm Paper Light/i }));
    expect(document.documentElement.dataset.theme).toBe('light');

    await user.click(screen.getByRole('button', { name: /High Contrast \(AAA\)/i }));
    expect(document.documentElement.dataset.theme).toBe('high-contrast');

    await user.click(screen.getByRole('button', { name: /^Sunroom Dusk$/i }));
    expect(document.documentElement.dataset.theme).toBe('sunroom');
  });

  it('shows a pin button when Trending is expanded and keeps Trending expanded by default when pinned', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Collapsed by default; pin button is not shown while collapsed
    const trendingToggle = screen.getByRole('button', { name: /Trending/i });
    expect(trendingToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: /Pin open by default/i })).not.toBeInTheDocument();

    // Expanding reveals the pin button
    await user.click(trendingToggle);
    expect(trendingToggle).toHaveAttribute('aria-expanded', 'true');
    const pinBtn = screen.getByRole('button', { name: /Pin open by default/i });
    expect(pinBtn).toHaveAttribute('aria-pressed', 'false');

    // Pinning persists the preference and remains open on reload
    await user.click(pinBtn);
    const unpinBtn = screen.getByRole('button', { name: /Unpin open by default/i });
    expect(unpinBtn).toHaveAttribute('aria-pressed', 'true');

    unmount();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });
    expect(await screen.findByRole('button', { name: /Trending/i })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /Unpin open by default/i })).toHaveAttribute('aria-pressed', 'true');

    // Unpinning clears the default pin
    await user.click(screen.getByRole('button', { name: /Unpin open by default/i }));
    expect(screen.getByRole('button', { name: /Pin open by default/i })).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows GitHub repo link on the signed-out screen and links About Solarium from the left rail to Settings diagnostics', async () => {
    const user = userEvent.setup();
    render(<App />);

    const signedOutRepoLink = await screen.findByRole('link', { name: /GitHub repository/i });
    expect(signedOutRepoLink).toHaveAttribute('href', 'https://github.com/jcrabapple/solarium');

    await user.click(screen.getByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const leftRail = screen.getByRole('complementary', { name: /Primary navigation and timeline controls/i });
    const aboutButton = within(leftRail).getByRole('button', { name: /^About Solarium$/i });

    // Left rail profile card displays following and followers counts
    expect(within(leftRail).getByText('218')).toBeInTheDocument();
    expect(within(leftRail).getByText('following')).toBeInTheDocument();
    expect(within(leftRail).getByText('642')).toBeInTheDocument();
    expect(within(leftRail).getByText('followers')).toBeInTheDocument();

    // Clicking About Solarium opens Settings -> About & Diagnostics with commit & GitHub link
    await user.click(aboutButton);
    const aboutRegion = await screen.findByRole('region', { name: /About Solarium/i });
    expect(within(aboutRegion).getByRole('link', { name: /GitHub repository/i })).toHaveAttribute(
      'href',
      'https://github.com/jcrabapple/solarium',
    );
    expect(within(aboutRegion).getByText(/^[0-9a-f]{7,}$|^dev$/i)).toBeInTheDocument();
  });
});
