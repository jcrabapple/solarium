import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  beginMastodonOAuth,
  completeMastodonOAuth,
  RestMastodonClient,
} from '../api/client';
import { App } from '../App';

describe('Mastodon 5.0.0 API parity & OAuth security fixes', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('uses real Mastodon 5.0 collection paths, wrapped payloads, item IDs, and revoke/update endpoints', async () => {
    const calls: Array<{ method: string; path: string; body?: string }> = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push({
        method: init?.method ?? 'GET',
        path: url.pathname,
        body: typeof init?.body === 'string' ? init.body : undefined,
      });

      const json = (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });

      if (url.pathname === '/api/v1/accounts/verify_credentials') {
        return json({ id: '42', username: 'me', acct: 'me' });
      }
      if (url.pathname === '/api/v1/accounts/42/collections') {
        return json({
          collections: [
            {
              id: 'col-10',
              name: 'Designers',
              item_count: 2,
              created_at: '2026-12-01T00:00:00Z',
              items: [{ id: 'item-77', account_id: '99', state: 'pending' }],
            },
          ],
        });
      }
      if (url.pathname === '/api/v1/accounts/99/in_collections') {
        return json({
          collections: [
            {
              id: 'col-10',
              name: 'Designers',
              item_count: 2,
              created_at: '2026-12-01T00:00:00Z',
            },
          ],
        });
      }
      if (url.pathname === '/api/v1/collections/col-10' && init?.method === 'PUT') {
        return json({
          collection: {
            id: 'col-10',
            name: 'Updated Designers',
            item_count: 2,
            created_at: '2026-12-01T00:00:00Z',
          },
        });
      }
      if (url.pathname === '/api/v1/collections/col-10/items/item-77') {
        return json({}, 200);
      }
      if (url.pathname === '/api/v1/collections/col-10/items/item-77/revoke') {
        return json({}, 200);
      }
      return json({});
    }) as typeof fetch;

    const client = new RestMastodonClient('dmv.community', 'tok-123');
    await client.verifyCredentials();

    const mine = await client.getCollections();
    expect(mine).toHaveLength(1);
    expect(mine[0].item_count).toBe(2);
    expect(calls.some((c) => c.path === '/api/v1/collections')).toBe(false);
    expect(calls.some((c) => c.path === '/api/v1/accounts/42/collections')).toBe(true);

    const featured = await client.getInCollections('99');
    expect(featured).toHaveLength(1);
    expect(calls.some((c) => c.path === '/api/v1/accounts/99/in_collections')).toBe(true);

    const updated = await client.updateCollection('col-10', {
      name: 'Updated Designers',
      tag_name: 'Design',
      language: 'en',
    });
    expect(updated.name).toBe('Updated Designers');

    await client.removeCollectionItem('col-10', 'item-77');
    await client.revokeCollectionItem('col-10', 'item-77');

    expect(
      calls.some((c) => c.method === 'DELETE' && c.path === '/api/v1/collections/col-10/items/item-77'),
    ).toBe(true);
    expect(
      calls.some(
        (c) => c.method === 'POST' && c.path === '/api/v1/collections/col-10/items/item-77/revoke',
      ),
    ).toBe(true);
  });

  it('fails closed when OAuth state parameter is missing or mismatched', async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/v1/apps') {
        return new Response(JSON.stringify({ client_id: 'cid', client_secret: 'csec' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ access_token: 'tok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    await beginMastodonOAuth('dmv.community');
    expect(sessionStorage.getItem('solarium:oauth:pending')).toBeTruthy();

    await expect(completeMastodonOAuth('code-123', null)).rejects.toThrow(/state missing/i);
    expect(sessionStorage.getItem('solarium:oauth:pending')).toBeNull();

    const authUrl = await beginMastodonOAuth('dmv.community');
    const state = new URL(authUrl).searchParams.get('state');
    expect(state).toBeTruthy();

    await expect(completeMastodonOAuth('code-123', 'tampered')).rejects.toThrow(/state/i);
    expect(sessionStorage.getItem('solarium:oauth:pending')).toBeNull();

    const validAuthUrl = await beginMastodonOAuth('dmv.community');
    const validState = new URL(validAuthUrl).searchParams.get('state');
    const res = await completeMastodonOAuth('code-123', validState);
    expect(res.accessToken).toBe('tok');
    expect(res.clientId).toBe('cid');
    expect(res.clientSecret).toBe('csec');
  });

  it('supports Report modal, Follow Requests, Filters v2, Moderation lists, Scheduled posts, Profile editing, and clean Settings', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // 1. Report modal from another author's post menu (first post is Elena's)
    const moreBtns = await screen.findAllByRole('button', { name: /More post actions/i });
    await user.click(moreBtns[0]);
    await user.click(screen.getByRole('menuitem', { name: /Report @elena/i }));
    const reportDialog = await screen.findByRole('dialog', { name: /Report/i });
    expect(await within(reportDialog).findByText(/Be respectful/i)).toBeInTheDocument();
    await user.click(within(reportDialog).getByRole('button', { name: /Submit report/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Report/i })).not.toBeInTheDocument();
    });

    // 2. Follow requests in Notifications -> Requests tab
    await user.click(screen.getAllByRole('button', { name: /Notifications/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
    });
    const reqTab = await screen.findByRole('tab', { name: /^Requests$/i });
    await user.click(reqTab);
    expect(await screen.findByRole('tab', { name: /Requests \(2\)/i })).toBeInTheDocument();
    expect(await screen.findByText(/Follow Requests \(1\)/i)).toBeInTheDocument();
    const acceptBtns = screen.getAllByRole('button', { name: /^Accept$/i });
    await user.click(acceptBtns[0]);
    await waitFor(() => {
      expect(screen.queryByText(/Follow Requests \(1\)/i)).not.toBeInTheDocument();
    });

    // 3. Schedule a post and cancel it in Scheduled Posts modal
    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const compDialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.type(within(compDialog).getByPlaceholderText(/What’s on your mind/i), 'Future Solarium post');
    await user.click(within(compDialog).getByRole('button', { name: /^Schedule$/i }));
    const schedInput = within(compDialog).getByLabelText(/Publish at:/i) as HTMLInputElement;
    const future = new Date(Date.now() + 2 * 60 * 60_000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const localVal = `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T${pad(future.getHours())}:${pad(future.getMinutes())}`;
    await user.clear(schedInput);
    await user.type(schedInput, localVal);
    const submitSchedBtn = within(compDialog)
      .getAllByRole('button', { name: /^Schedule$/i })
      .find((b) => b.getAttribute('type') === 'submit');
    expect(submitSchedBtn).toBeTruthy();
    await user.click(submitSchedBtn!);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    // 4. Settings: verify broken controls are gone, test Filters v2 & Moderation & Scheduled queue
    await user.click(screen.getAllByRole('button', { name: /^Settings$/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('tab', { name: /Account & Defaults/i }));
    expect(screen.queryByLabelText(/spoiler_field/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/server relays/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Manage scheduled posts/i }));
    const schedModal = await screen.findByRole('dialog', { name: /Scheduled Posts/i });
    expect(await within(schedModal).findByText('Future Solarium post')).toBeInTheDocument();
    await user.click(within(schedModal).getByRole('button', { name: /Cancel post/i }));
    const confirmDialog = await screen.findByRole('alertdialog', { name: /Cancel scheduled post\?/i });
    await user.click(within(confirmDialog).getByRole('button', { name: /Delete scheduled post/i }));
    await waitFor(() => {
      expect(within(schedModal).queryByText('Future Solarium post')).not.toBeInTheDocument();
    });
    await user.click(within(schedModal).getByRole('button', { name: /Close scheduled posts/i }));

    // Edit Profile from Account & Defaults
    await user.click(screen.getByRole('button', { name: /Edit profile & fields/i }));
    const editProfDialog = await screen.findByRole('dialog', { name: /Edit Profile/i });
    const displayNameInput = within(editProfDialog).getByLabelText(/Display name/i);
    await user.clear(displayNameInput);
    await user.type(displayNameInput, 'Alex Solarium');
    await user.click(within(editProfDialog).getByRole('button', { name: /Save profile/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Edit Profile/i })).not.toBeInTheDocument();
    });
    expect(screen.getByText('Alex Solarium')).toBeInTheDocument();

    // Filters v2 tab
    await user.click(screen.getByRole('tab', { name: /^Filters$/i }));
    expect(await screen.findByText(/Spoiler \/ Movie Buzz/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /New Filter/i }));
    await user.type(screen.getByLabelText(/^Title$/i), 'AI Hype');
    await user.type(screen.getByLabelText(/Keywords or phrases/i), 'synergy');
    await user.click(screen.getByRole('button', { name: /Save filter/i }));
    expect(await screen.findByText('AI Hype')).toBeInTheDocument();

    // Editing a filter renders the Edit form inline at that filter's position (not scrolled away at the top)
    await user.click(screen.getByRole('button', { name: /Edit filter Spoiler \/ Movie Buzz/i }));
    const inlineEditHeading = screen.getByText('Edit filter');
    const inlineEditWrapper = inlineEditHeading.closest('[data-editing-filter-id]');
    expect(inlineEditWrapper).toBeInTheDocument();
    expect(inlineEditWrapper?.previousElementSibling).toHaveTextContent(/AI Hype/);
    await user.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(screen.queryByText('Edit filter')).not.toBeInTheDocument();

    // Moderation tab
    await user.click(screen.getByRole('tab', { name: /^Moderation$/i }));
    expect(await screen.findByText('spam.example')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Domain to block/i), 'bad.example');
    await user.click(screen.getByRole('button', { name: /^Block domain$/i }));
    expect(await screen.findByText('bad.example')).toBeInTheDocument();
  });
});
