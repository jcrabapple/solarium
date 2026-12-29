import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';

describe('Server-first AuthScreen layout, validation, modal focus, and copy', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('orders server sign-in first with Sign in as primary CTA and interactive demo as a footer link on landing', async () => {
    render(<App />);

    const authPanel = await screen.findByRole('region', { name: /Connect to Mastodon/i });
    const domainInput = within(authPanel).getByLabelText(/Mastodon server domain/i);
    const signInBtn = within(authPanel).getByRole('button', { name: /^Sign in$/i });
    const createBtn = within(authPanel).getByRole('button', { name: /^Create Account$/i });
    const publicBtn = within(authPanel).getByRole('button', {
      name: /Browse public timeline without signing in/i,
    });
    const demoBtn = within(authPanel).getByRole('button', { name: /Try interactive demo/i });

    expect(signInBtn).toHaveClass('btn-primary');
    expect(authPanel.querySelector('.compose-cta')).toBeNull();
    expect(demoBtn).toHaveClass('auth-demo-link');

    // DOM order: input -> Sign in -> Create Account -> Browse public timeline -> Try interactive demo
    expect(
      domainInput.compareDocumentPosition(signInBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      signInBtn.compareDocumentPosition(createBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      createBtn.compareDocumentPosition(publicBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      publicBtn.compareDocumentPosition(demoBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('omits the interactive demo trigger inside the Connect another server modal', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Open account switcher in LeftRail and click Connect another server
    const accountSwitcher = screen.getByRole('button', { name: /Switch or add account/i });
    await user.click(accountSwitcher);
    await user.click(await screen.findByRole('button', { name: /Connect another server/i }));

    const dialog = await screen.findByRole('dialog', { name: /Connect another server/i });
    expect(within(dialog).getByLabelText(/Mastodon server domain/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^Sign in$/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^Create Account$/i })).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: /Browse public timeline without signing in/i }),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: /demo/i }),
    ).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Want to look around first/i)).not.toBeInTheDocument();
  });

  it('guards Sign in, Create Account, and Browse public timeline against empty input without calling fetch()', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const user = userEvent.setup();
    render(<App />);

    const input = await screen.findByLabelText(/Mastodon server domain/i);
    expect(input).toHaveValue('');

    // Empty Sign in
    await user.click(screen.getByRole('button', { name: /^Sign in$/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Mastodon server domain/i);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(fetchSpy).not.toHaveBeenCalled();

    // Selecting a suggested server chip populates the input and clears the alert
    const chip = screen.getByRole('button', { name: 'mastodon.social' });
    await user.click(chip);
    expect(input).toHaveValue('mastodon.social');
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Clear and test Create Account with whitespace-only input
    await user.clear(input);
    await user.type(input, '   ');
    await user.click(screen.getByRole('button', { name: /^Create Account$/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Mastodon server domain/i);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Clear and test Browse public timeline with empty input
    await user.clear(input);
    await user.click(
      screen.getByRole('button', { name: /Browse public timeline without signing in/i }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(/Mastodon server domain/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('uses plain user-facing copy in .auth-hero without Elk, Phanpy, or WCAG references', async () => {
    render(<App />);

    const hero = await screen.findByRole('region', { name: /About Solarium/i });
    const heroText = hero.textContent ?? '';

    expect(heroText).not.toMatch(/\bElk\b/i);
    expect(heroText).not.toMatch(/\bPhanpy\b/i);
    expect(heroText).not.toMatch(/\bWCAG\b/i);
    expect(heroText).toMatch(/Focused Timeline/i);
    expect(heroText).toMatch(/Calm Boosts Strip/i);
  });
});
