import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { APP_COMMIT, GITHUB_REPO_URL } from '../utils/buildInfo';

describe('Plain UI copy and Settings About & Diagnostics', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses plain user-facing copy on the sign-in screen without OAuth or API jargon', async () => {
    render(<App />);

    expect(await screen.findByText(/A calm, sunlit room for the Fediverse/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Sign in$/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sign in \(OAuth\)/i })).not.toBeInTheDocument();

    const createBtn = screen.getByRole('button', { name: /^Create Account$/i });
    expect(createBtn).toBeInTheDocument();
    expect(createBtn.getAttribute('title') ?? '').not.toMatch(/prompt=create/i);

    expect(screen.queryByText(/API v12/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Grouped Notifs v2/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/AccountState/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Modern Mastodon Features/i)).toBeInTheDocument();
  });

  it('removes diagnostic cards from primary rails, links About Solarium to Settings diagnostics, and uses plain copy across views', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Primary rails do not show API version pill, capability card, or commit SHA
    const leftRail = screen.getByRole('complementary', { name: /Primary navigation and timeline controls/i });
    const rightRail = screen.getByRole('complementary', { name: /Companion dashboard/i });
    expect(within(leftRail).queryByText(/API v\d+/i)).not.toBeInTheDocument();
    expect(within(leftRail).queryByText(APP_COMMIT)).not.toBeInTheDocument();
    expect(within(rightRail).queryByText(/API v\d+/i)).not.toBeInTheDocument();
    expect(within(rightRail).queryByText(/5\.0 v12/i)).not.toBeInTheDocument();
    expect(within(rightRail).queryByText(/AccountState/i)).not.toBeInTheDocument();

    // Compact About Solarium footer button navigates directly to Settings -> About & Diagnostics
    const aboutTrigger = within(leftRail).getByRole('button', { name: /^About Solarium$/i });
    await user.click(aboutTrigger);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });
    const aboutTab = screen.getByRole('tab', { name: /About & Diagnostics/i });
    expect(aboutTab).toHaveAttribute('aria-selected', 'true');

    // Diagnostics panel displays server domain, version, API version, capabilities, commit, and GitHub link
    const diagPanel = screen.getByRole('tabpanel', { name: /About & Diagnostics/i });
    expect(within(diagPanel).getByText('solarium.demo')).toBeInTheDocument();
    expect(within(diagPanel).getByText('5.0.2')).toBeInTheDocument();
    expect(within(diagPanel).getByText('API v12')).toBeInTheDocument();
    expect(within(diagPanel).getByText(/Mastodon 5\.0 \(API v12\)/i)).toBeInTheDocument();
    expect(within(diagPanel).getByText('Quote Posts')).toBeInTheDocument();
    expect(within(diagPanel).getByText('Collections')).toBeInTheDocument();
    expect(within(diagPanel).getByText('Grouped Notifications')).toBeInTheDocument();
    expect(within(diagPanel).getByText('Account State')).toBeInTheDocument();
    expect(within(diagPanel).getByText(APP_COMMIT)).toBeInTheDocument();
    const repoLink = within(diagPanel).getByRole('link', { name: /GitHub repository/i });
    expect(repoLink).toHaveAttribute('href', GITHUB_REPO_URL);

    // Settings Account & Defaults and Filters tabs use plain headings without API versions or FEP codes
    await user.click(screen.getByRole('tab', { name: /Account & Defaults/i }));
    expect(screen.getByRole('heading', { name: /Posting & Account Controls/i })).toBeInTheDocument();
    expect(screen.queryByText(/Posting & Account Controls \(API v/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Default Quote Post approval policy$/i)).toBeInTheDocument();
    expect(screen.queryByText(/FEP-044f/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /^Filters$/i }));
    expect(await screen.findByText(/^Content Filters$/i)).toBeInTheDocument();
    expect(screen.queryByText(/Content Filters \(API v2\)/i)).not.toBeInTheDocument();

    // Notifications view uses plain language without REST path or v2 suffix
    await user.click(screen.getAllByRole('button', { name: /Notifications/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
    });
    expect(screen.getByText(/^Grouped notifications$/i)).toBeInTheDocument();
    expect(screen.queryByText(/Grouped Notifications v2/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Filter Policy/i }));
    expect(await screen.findByText(/^Notification Filtering Policy$/i)).toBeInTheDocument();
    expect(screen.queryByText(/\/api\/v2\/notifications\/policy/i)).not.toBeInTheDocument();
  });

  it('exposes the About & Diagnostics tab in Settings for public guest (unauthenticated) sessions', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
      if (url.pathname === '/api/v2/instance') {
        return new Response(
          JSON.stringify({
            domain: 'public.example',
            title: 'Public Example',
            version: '4.5.2',
            api_versions: { mastodon: 7 },
            configuration: {
              statuses: { max_characters: 500, max_media_attachments: 4, characters_reserved_per_url: 23 },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const user = userEvent.setup();
    render(<App />);

    const serverInput = await screen.findByLabelText(/Mastodon server domain/i);
    await user.type(serverInput, 'public.example');
    await user.click(screen.getByRole('button', { name: /Browse public timeline without signing in/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Local/i })).toBeInTheDocument();
    });

    // Click About Solarium in LeftRail while in public guest mode
    const leftRail = screen.getByRole('complementary', { name: /Primary navigation and timeline controls/i });
    await user.click(within(leftRail).getByRole('button', { name: /^About Solarium$/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });

    // Account-only tabs remain hidden, while About & Diagnostics is visible and active
    expect(screen.queryByRole('tab', { name: /Account & Defaults/i })).not.toBeInTheDocument();
    const aboutTab = screen.getByRole('tab', { name: /About & Diagnostics/i });
    expect(aboutTab).toHaveAttribute('aria-selected', 'true');

    const diagPanel = screen.getByRole('tabpanel', { name: /About & Diagnostics/i });
    expect(within(diagPanel).getByText('public.example')).toBeInTheDocument();
    expect(within(diagPanel).getByText('4.5.2')).toBeInTheDocument();
    expect(within(diagPanel).getByText('API v7')).toBeInTheDocument();
    expect(within(diagPanel).getByText(APP_COMMIT)).toBeInTheDocument();
    expect(within(diagPanel).getByRole('link', { name: /GitHub repository/i })).toHaveAttribute(
      'href',
      GITHUB_REPO_URL,
    );
  });
});
