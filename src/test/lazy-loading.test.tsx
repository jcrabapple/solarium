import { Suspense, lazy } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { ErrorBoundary } from '../components/ErrorBoundary';

describe('Lazy loading, demo session restore, and keyboard shortcuts', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('restores a persisted demo session from localStorage by dynamically importing mockClient', async () => {
    const persistedDemoSession = {
      id: 'demo:solarium.demo',
      instance: 'solarium.demo',
      accessToken: 'demo-token',
      mode: 'demo',
      account: null,
      instanceInfo: null,
    };
    localStorage.setItem('solarium:sessions:v1', JSON.stringify([persistedDemoSession]));
    localStorage.setItem('solarium:active-session:v1', persistedDemoSession.id);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
      expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
    });
    expect(screen.getByText(/3 grouped boosts/i)).toBeInTheDocument();
  });

  it('restores a persisted demo session from legacy solis:* localStorage keys', async () => {
    const legacyDemoSession = {
      id: 'demo:solarium.demo',
      instance: 'solarium.demo',
      accessToken: 'demo-token',
      mode: 'demo',
      account: null,
      instanceInfo: null,
    };
    localStorage.setItem('solis:sessions:v1', JSON.stringify([legacyDemoSession]));
    localStorage.setItem('solis:active-session:v1', legacyDemoSession.id);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
      expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
    });
    expect(screen.getByText(/3 grouped boosts/i)).toBeInTheDocument();
  });

  it('supports global keyboard shortcuts (n, ?, /, Escape) with lazy-loaded modals and inspector', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
      expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
    });

    // `n` opens lazy ComposerModal, Escape closes it
    await user.keyboard('n');
    expect(await screen.findByRole('dialog', { name: /New Post/i })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    // `?` opens lazy ShortcutsModal, Escape closes it
    await user.keyboard('?');
    expect(await screen.findByRole('dialog', { name: /Keyboard Shortcuts/i })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Keyboard Shortcuts/i })).not.toBeInTheDocument();
    });

    // `/` focuses the search input in RightRail
    await user.keyboard('/');
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByLabelText(/Search posts, people, and hashtags/i));
    });
    (document.activeElement as HTMLElement).blur();

    // Opening a post loads lazy ContextualInspector and Escape closes it
    const firstCard = screen.getAllByRole('article')[0];
    await user.click(within(firstCard).getByRole('button', { name: /^Open thread by/i }));
    expect(await screen.findByRole('region', { name: /Thread Inspector/i })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Thread Inspector/i })).not.toBeInTheDocument();
    });
  });

  it('catches lazy chunk load failures cleanly inside ErrorBoundary', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const BrokenLazyView = lazy(() =>
      Promise.reject(new Error('Failed to fetch dynamically imported module')),
    );

    render(
      <ErrorBoundary>
        <Suspense fallback={<div>Loading…</div>}>
          <BrokenLazyView />
        </Suspense>
      </ErrorBoundary>,
    );

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument();
    expect(screen.getByText(/Failed to fetch dynamically imported module/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Try again/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Return Home/i })).toBeInTheDocument();

    consoleErrorSpy.mockRestore();
  });
});
