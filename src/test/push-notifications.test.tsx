import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { detectCapabilities } from '../api/capabilities';
import { RestMastodonClient } from '../api/client';
import { arrayBufferToBase64Url, urlBase64ToUint8Array } from '../utils/push';
import { App } from '../App';

describe('Browser Web Push notifications & per-type alert controls', () => {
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

  it('extracts VAPID public key from instance capabilities and round-trips base64url VAPID bytes', () => {
    const sampleVapid =
      'BLXDZ1wgmSIiRcDKBPeXMzCHDzVzmCDLdhxf5KbdS3epmegtF6depDoWkoBoa6WCZEotDDVjH6YuTuMIFCWh38E=';
    const caps = detectCapabilities({
      domain: 'dmv.community',
      title: 'DMV.Community',
      version: '5.0.0',
      description: '',
      api_versions: { mastodon: 12 },
      configuration: { vapid: { public_key: sampleVapid } },
    });
    expect(caps.vapidPublicKey).toBe(sampleVapid);

    const bytes = urlBase64ToUint8Array(sampleVapid);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBe(65);
    expect(arrayBufferToBase64Url(bytes.buffer as ArrayBuffer)).toBe(sampleVapid.replace(/=+$/, ''));
  });

  it('calls Mastodon v1 push/subscription GET, POST (standard:true), PUT, and DELETE cleanly', async () => {
    const requests: Array<{ method: string; path: string; body?: Record<string, unknown> }> = [];
    let hasSub = false;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      const parsedBody =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      requests.push({ method, path: url.pathname, body: parsedBody });

      if (url.pathname === '/api/v1/push/subscription') {
        if (method === 'GET' && !hasSub) {
          return new Response(JSON.stringify({ error: 'Record not found' }), { status: 404 });
        }
        if (method === 'POST') {
          hasSub = true;
          const data = (parsedBody?.data ?? {}) as { policy?: string; alerts?: Record<string, boolean> };
          return new Response(
            JSON.stringify({
              id: 'sub-1',
              endpoint: 'https://push.example/123',
              standard: true,
              server_key: 'VAPID_KEY',
              policy: data.policy ?? 'all',
              alerts: data.alerts ?? {},
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (method === 'PUT') {
          const data = (parsedBody?.data ?? {}) as { policy?: string; alerts?: Record<string, boolean> };
          return new Response(
            JSON.stringify({
              id: 'sub-1',
              endpoint: 'https://push.example/123',
              standard: true,
              server_key: 'VAPID_KEY',
              policy: data.policy ?? 'followed',
              alerts: data.alerts ?? {},
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (method === 'DELETE') {
          hasSub = false;
          return new Response('{}', { status: 200 });
        }
      }

      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const client = new RestMastodonClient('dmv.community', 'tok-123');
    expect(await client.getPushSubscription()).toBeNull();

    const created = await client.createPushSubscription({
      subscription: {
        endpoint: 'https://push.example/123',
        keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
      },
      data: {
        policy: 'all',
        alerts: { mention: true, favourite: false, quote: true },
      },
    });
    expect(created.standard).toBe(true);
    expect(created.alerts.favourite).toBe(false);

    const postReq = requests.find((r) => r.method === 'POST');
    expect((postReq?.body?.subscription as { standard?: boolean })?.standard).toBe(true);

    const updated = await client.updatePushSubscription({
      data: { policy: 'followed', alerts: { mention: true, reblog: false } },
    });
    expect(updated.policy).toBe('followed');
    expect(updated.alerts.reblog).toBe(false);

    await client.deletePushSubscription();
    expect(requests.some((r) => r.method === 'DELETE' && r.path === '/api/v1/push/subscription')).toBe(true);
  });

  it('lets users enable browser push notifications and toggle individual notification types & policy in Settings', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Jump from Notifications -> Push settings
    await user.click(screen.getAllByRole('button', { name: /Notifications/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /Push settings/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: /^Notifications$/i })).toHaveAttribute('aria-selected', 'true');

    // Enable browser push notifications
    const masterSwitch = await screen.findByRole('switch', {
      name: /Enable browser push notifications/i,
    });
    expect(masterSwitch).toHaveAttribute('aria-checked', 'false');

    // Dependent push controls should be hidden while browser push is disabled
    expect(screen.queryByText(/Subscribed \(Demo mode\)/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Who can send push notifications/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^All on$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^All off$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Recommended$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Favorites/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Mentions & private messages/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Collection updates/i })).not.toBeInTheDocument();

    await user.click(masterSwitch);
    await waitFor(() => {
      expect(masterSwitch).toHaveAttribute('aria-checked', 'true');
    });
    expect(screen.getByText(/Subscribed \(Demo mode\)/i)).toBeInTheDocument();

    // Change push policy
    const policySelect = screen.getByLabelText(/Who can send push notifications/i);
    await user.selectOptions(policySelect, 'followed');
    expect((policySelect as HTMLSelectElement).value).toBe('followed');

    // Toggle individual notification types on & off
    const favSwitch = screen.getByRole('switch', { name: /Favorites/i });
    expect(favSwitch).toHaveAttribute('aria-checked', 'true');
    await user.click(favSwitch);
    await waitFor(() => {
      expect(favSwitch).toHaveAttribute('aria-checked', 'false');
    });

    const collectionUpdateSwitch = screen.getByRole('switch', { name: /Collection updates/i });
    expect(collectionUpdateSwitch).toHaveAttribute('aria-checked', 'false');
    await user.click(collectionUpdateSwitch);
    await waitFor(() => {
      expect(collectionUpdateSwitch).toHaveAttribute('aria-checked', 'true');
    });

    // Bulk buttons: All off -> All on -> Recommended
    await user.click(screen.getByRole('button', { name: /^All off$/i }));
    await waitFor(() => {
      expect(screen.getByRole('switch', { name: /Mentions & private messages/i })).toHaveAttribute(
        'aria-checked',
        'false',
      );
    });
    await user.click(screen.getByRole('button', { name: /^Recommended$/i }));
    await waitFor(() => {
      expect(screen.getByRole('switch', { name: /Mentions & private messages/i })).toHaveAttribute(
        'aria-checked',
        'true',
      );
    });

    // Disable browser push notifications
    await user.click(masterSwitch);
    await waitFor(() => {
      expect(masterSwitch).toHaveAttribute('aria-checked', 'false');
    });

    // Dependent push controls should disappear again when push is turned off
    expect(screen.queryByText(/Subscribed \(Demo mode\)/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Who can send push notifications/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^All on$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^All off$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Recommended$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Favorites/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Mentions & private messages/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Collection updates/i })).not.toBeInTheDocument();
  });
});
