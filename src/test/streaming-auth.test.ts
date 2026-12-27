import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RestMastodonClient, validateStreamingBaseUrl } from '../api/client';

interface CapturedWebSocket {
  url: string;
  protocols?: string | string[];
  onmessage: ((ev: { data: string }) => void) | null;
  close: ReturnType<typeof vi.fn>;
}

describe('Streaming URL validation and WebSocket subprotocol auth', () => {
  const originalWebSocket = globalThis.WebSocket;
  const originalFetch = globalThis.fetch;
  let capturedSockets: CapturedWebSocket[] = [];

  beforeEach(() => {
    capturedSockets = [];

    class MockWebSocket {
      url: string;
      protocols?: string | string[];
      onmessage: ((ev: { data: string }) => void) | null = null;
      close = vi.fn();

      constructor(url: string | URL, protocols?: string | string[]) {
        this.url = String(url);
        this.protocols = protocols;
        capturedSockets.push(this);
      }
    }

    vi.stubGlobal('WebSocket', MockWebSocket as unknown as typeof WebSocket);
  });

  afterEach(() => {
    vi.stubGlobal('WebSocket', originalWebSocket);
    vi.stubGlobal('fetch', originalFetch);
    vi.restoreAllMocks();
  });

  function mockV2Instance(streamingUrl: string | undefined) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            domain: 'example.invalid',
            title: 'Example',
            version: '4.3.0',
            description: 'Test instance',
            configuration: {
              urls: streamingUrl !== undefined ? { streaming: streamingUrl } : {},
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
  }

  it('falls back to wss://<instance> for untrusted ws:// streaming URL and sends token via Sec-WebSocket-Protocol', async () => {
    mockV2Instance('ws://stream.untrusted.invalid');

    const client = new RestMastodonClient('example.invalid', 'MARKER_ACCESS_TOKEN');
    await client.getInstance();
    const cleanup = client.connectStream('user', () => {});

    expect(capturedSockets).toHaveLength(1);
    const sock = capturedSockets[0];
    expect(sock.url).toBe('wss://example.invalid/api/v1/streaming?stream=user');
    expect(sock.url).not.toContain('MARKER_ACCESS_TOKEN');
    expect(sock.url).not.toContain('access_token');
    expect(sock.protocols).toEqual(['MARKER_ACCESS_TOKEN']);

    cleanup();
    expect(sock.close).toHaveBeenCalledTimes(1);
  });

  it('allows validated wss:// streaming URLs on the instance host or its subdomains and normalizes trailing slashes', async () => {
    mockV2Instance('wss://streaming.example.invalid/mastodon///');

    const client = new RestMastodonClient('example.invalid', 'SECRET_TOKEN');
    await client.getInstance();
    client.connectStream('user', () => {});

    expect(capturedSockets).toHaveLength(1);
    expect(capturedSockets[0].url).toBe(
      'wss://streaming.example.invalid/mastodon/api/v1/streaming?stream=user',
    );
    expect(capturedSockets[0].url).not.toContain('SECRET_TOKEN');
    expect(capturedSockets[0].url).not.toContain('access_token');
    expect(capturedSockets[0].protocols).toEqual(['SECRET_TOKEN']);
  });

  it('omits WebSocket subprotocols for unauthenticated public streams', async () => {
    mockV2Instance('wss://streaming.example.invalid');

    const client = new RestMastodonClient('example.invalid', null);
    await client.getInstance();
    client.connectStream('public:local', () => {});

    expect(capturedSockets).toHaveLength(1);
    expect(capturedSockets[0].url).toBe(
      'wss://streaming.example.invalid/api/v1/streaming?stream=public%3Alocal',
    );
    expect(capturedSockets[0].url).not.toContain('access_token');
    expect(capturedSockets[0].protocols).toBeUndefined();
  });

  it.each([
    ['insecure ws:// on same host', 'ws://example.invalid'],
    ['https:// scheme', 'https://example.invalid'],
    ['cross-origin wss://', 'wss://attacker.invalid'],
    ['suffix-spoofed hostname', 'wss://evil-example.invalid'],
    ['prefix-spoofed hostname', 'wss://example.invalid.attacker.com'],
    ['embedded credentials', 'wss://user:pass@example.invalid'],
    ['embedded username only', 'wss://user@streaming.example.invalid'],
    ['query injection attempt', 'wss://streaming.example.invalid/?access_token=evil'],
    ['fragment injection attempt', 'wss://streaming.example.invalid/#frag'],
    ['malformed URL', 'not a valid url'],
  ])('rejects %s and falls back to wss://<instance>', async (_label, badUrl) => {
    mockV2Instance(badUrl);

    const client = new RestMastodonClient('example.invalid', 'MARKER_ACCESS_TOKEN');
    await client.getInstance();
    client.connectStream('user', () => {});

    expect(capturedSockets).toHaveLength(1);
    expect(capturedSockets[0].url).toBe('wss://example.invalid/api/v1/streaming?stream=user');
    expect(capturedSockets[0].url).not.toContain('MARKER_ACCESS_TOKEN');
    expect(capturedSockets[0].protocols).toEqual(['MARKER_ACCESS_TOKEN']);
  });

  it('re-validates streamingBaseUrl inside connectStream even if mutated directly', () => {
    const client = new RestMastodonClient('example.invalid', 'MARKER_ACCESS_TOKEN', {
      streamingBaseUrl: 'wss://streaming.example.invalid',
    });
    (client as unknown as { streamingBaseUrl: string | null }).streamingBaseUrl =
      'wss://evil.invalid';

    client.connectStream('user', () => {});

    expect(capturedSockets).toHaveLength(1);
    expect(capturedSockets[0].url).toBe('wss://example.invalid/api/v1/streaming?stream=user');
    expect(capturedSockets[0].protocols).toEqual(['MARKER_ACCESS_TOKEN']);
  });

  it('dispatches parsed streaming events and ignores messages after cleanup', () => {
    const client = new RestMastodonClient('example.invalid', 'MARKER_ACCESS_TOKEN', {
      streamingBaseUrl: 'wss://example.invalid',
    });
    const received: Array<{ type: string; payload: unknown }> = [];
    const cleanup = client.connectStream('user', (ev) => received.push(ev));

    const sock = capturedSockets[0];
    sock.onmessage?.({
      data: JSON.stringify({ event: 'update', payload: JSON.stringify({ id: '42' }) }),
    });
    sock.onmessage?.({
      data: JSON.stringify({ event: 'delete', payload: '42' }),
    });

    cleanup();
    sock.onmessage?.({
      data: JSON.stringify({ event: 'delete', payload: '99' }),
    });

    expect(received).toEqual([
      { type: 'update', payload: { id: '42' } },
      { type: 'delete', payload: '42' },
    ]);
  });

  it('validateStreamingBaseUrl handles ports, subdomains, and base paths accurately', () => {
    expect(validateStreamingBaseUrl('wss://example.invalid/', 'example.invalid')).toBe(
      'wss://example.invalid',
    );
    expect(
      validateStreamingBaseUrl('wss://streaming.example.invalid:4000/sub/', 'example.invalid'),
    ).toBe('wss://streaming.example.invalid:4000/sub');
    expect(
      validateStreamingBaseUrl('wss://streaming.example.invalid', 'example.invalid:8443'),
    ).toBeNull();
    expect(
      validateStreamingBaseUrl('wss://streaming.example.invalid', 'https://example.invalid/'),
    ).toBe('wss://streaming.example.invalid');
    expect(validateStreamingBaseUrl('', 'example.invalid')).toBeNull();
    expect(validateStreamingBaseUrl(null, 'example.invalid')).toBeNull();
  });
});
