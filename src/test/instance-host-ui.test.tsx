import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';

describe('Instance hostname validation in AuthScreen and ExploreView', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('rejects malformed server domains in AuthScreen Sign in and Browse public timeline before calling fetch()', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const user = userEvent.setup();
    render(<App />);

    const input = await screen.findByLabelText(/Mastodon server domain/i);
    await user.type(input, 'mastodon.social@example.invalid');
    await user.click(screen.getByRole('button', { name: /^Sign in$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/valid Mastodon server domain/i);
    expect(fetchSpy).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, 'example.invalid?mastodon.social');
    await user.click(
      screen.getByRole('button', { name: /Browse public timeline without signing in/i }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/valid Mastodon server domain/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects malformed server domains in ExploreView server picker before calling fetch()', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const user = userEvent.setup();
    render(<App />);

    await user.click(
      await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }),
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    await user.click(screen.getAllByRole('button', { name: /^Explore$/i })[0]);
    const changeServerBtn = await screen.findByRole('button', { name: /Change server/i });
    await user.click(changeServerBtn);

    const serverInput = await screen.findByLabelText(/Fediverse server domain to explore/i);
    await user.type(serverInput, 'mastodon.social@example.invalid');
    await user.click(screen.getByRole('button', { name: /^Explore server$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Enter a valid server domain/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
