import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { Account, CredentialAccount, InstanceV2, Status } from '../api/types';
import { RestMastodonClient, type StreamEventType } from '../api/client';
import { AppProvider } from '../state/AppContext';
import { MAX_QUEUED_NEW_STATUSES, TimelineView } from '../components/TimelineView';
import * as timelineUtils from '../utils/timeline';

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly url: string;
  readonly protocols?: string | string[];
  readyState = MockWebSocket.CONNECTING;
  closeCalls = 0;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;

  constructor(url: string, protocols?: string | string[]) {
    this.url = url;
    this.protocols = protocols;
    MockWebSocket.instances.push(this);
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.(new Event('open'));
  }

  emitMessage(data: string) {
    this.onmessage?.(new MessageEvent('message', { data }));
  }

  emitError() {
    this.onerror?.(new Event('error'));
  }

  close(code = 1000, reason = '') {
    this.closeCalls += 1;
    if (this.readyState === MockWebSocket.CLOSED) return;
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.({ code, reason } as CloseEvent);
  }
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeAccount(id: string): Account {
  return {
    id,
    username: `user_${id}`,
    acct: `user_${id}@example.social`,
    display_name: `User ${id}`,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '',
    url: `https://example.social/@user_${id}`,
    avatar: 'https://example.social/avatar.png',
    avatar_static: 'https://example.social/avatar.png',
    header: '',
    header_static: '',
    followers_count: 1,
    following_count: 1,
    statuses_count: 1,
    emojis: [],
    fields: [],
  };
}

function makeCredentialAccount(id: string): CredentialAccount {
  return {
    ...makeAccount(id),
    source: {
      privacy: 'public',
      sensitive: false,
      language: 'en',
      note: '',
      fields: [],
    },
  };
}

function makeStatus(idx: number): Status {
  const id = `stream-status-${idx}`;
  return {
    id,
    created_at: '2026-12-27T12:00:00Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://example.social/statuses/${id}`,
    url: `https://example.social/@user_1/${id}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    content: `<p>Live post #${idx}</p>`,
    reblog: null,
    account: makeAccount('1'),
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };
}

describe('Managed WebSocket stream controller & visibility pause', () => {
  const originalWebSocket = globalThis.WebSocket;
  const originalHiddenDescriptor = Object.getOwnPropertyDescriptor(document, 'hidden');
  const originalOnLineDescriptor = Object.getOwnPropertyDescriptor(navigator, 'onLine');
  let hiddenValue = false;
  let onLineValue = true;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    MockWebSocket.instances = [];
    hiddenValue = false;
    onLineValue = true;

    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hiddenValue,
    });
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      get: () => onLineValue,
    });
    vi.stubGlobal('WebSocket', MockWebSocket as unknown as typeof WebSocket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.stubGlobal('WebSocket', originalWebSocket);
    if (originalHiddenDescriptor) {
      Object.defineProperty(document, 'hidden', originalHiddenDescriptor);
    } else {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    }
    if (originalOnLineDescriptor) {
      Object.defineProperty(navigator, 'onLine', originalOnLineDescriptor);
    }
  });

  it('deduplicates concurrent getInstance calls and connects directly to discovered streaming host with zero fallback', async () => {
    const instanceDeferred = createDeferred<Response>();
    let instanceFetchCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url === 'https://example.social/api/v2/instance') {
        instanceFetchCount += 1;
        return instanceDeferred.promise;
      }
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
    });

    const client = new RestMastodonClient('example.social', 'tok-123');
    const instanceReq = client.getInstance();
    const unsubscribe = client.connectStream('user', () => {});

    // No WebSocket should open before instance discovery resolves
    expect(MockWebSocket.instances).toHaveLength(0);
    // Concurrent getInstance() from connectStream must share the in-flight request
    expect(instanceFetchCount).toBe(1);

    const instanceInfo: InstanceV2 = {
      domain: 'example.social',
      title: 'Example Social',
      version: '5.0.0',
      description: 'Dedicated streaming server',
      configuration: {
        urls: { streaming: 'wss://streaming.example.social' },
      },
    };
    instanceDeferred.resolve(new Response(JSON.stringify(instanceInfo), { status: 200 }));

    await instanceReq;
    await vi.waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(1);
    });

    expect(MockWebSocket.instances[0].url).toBe(
      'wss://streaming.example.social/api/v1/streaming?stream=user',
    );
    expect(MockWebSocket.instances[0].protocols).toEqual(['tok-123']);
    expect(MockWebSocket.instances.some((ws) => ws.url.startsWith('wss://example.social/'))).toBe(
      false,
    );

    unsubscribe();
  });

  it('gates AppProvider and TimelineView streams on instance discovery and uses seeded cached streaming URL immediately', async () => {
    const instanceDeferred = createDeferred<Response>();
    const instanceInfo: InstanceV2 = {
      domain: 'example.social',
      title: 'Example Social',
      version: '5.0.0',
      description: 'Dedicated streaming server',
      configuration: {
        urls: { streaming: 'wss://streaming.example.social' },
      },
    };

    // 1) Uncached session: no instanceInfo stored yet
    const uncachedSession = {
      id: 'oauth:example.social:me-1',
      instance: 'example.social',
      accessToken: 'tok-abc',
      mode: 'oauth',
      account: makeCredentialAccount('me-1'),
      instanceInfo: null,
    };
    localStorage.setItem('solarium:sessions:v1', JSON.stringify([uncachedSession]));
    localStorage.setItem('solarium:active-session:v1', uncachedSession.id);

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url.includes('/api/v2/instance')) {
        return instanceDeferred.promise;
      }
      if (url.includes('/api/v1/accounts/verify_credentials')) {
        return Promise.resolve(
          new Response(JSON.stringify(makeCredentialAccount('me-1')), { status: 200 }),
        );
      }
      if (url.includes('/api/v1/notifications/unread_count')) {
        return Promise.resolve(new Response(JSON.stringify({ count: 0 }), { status: 200 }));
      }
      if (url.includes('/api/v1/preferences')) {
        return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
    });

    const firstRender = render(
      <AppProvider>
        <TimelineView kind="local" title="Local" subtitle="example.social" />
      </AppProvider>,
    );

    // Flush microtasks; neither user nor public:local socket should open before discovery settles
    await act(async () => {
      await Promise.resolve();
    });
    expect(MockWebSocket.instances).toHaveLength(0);

    instanceDeferred.resolve(new Response(JSON.stringify(instanceInfo), { status: 200 }));

    await waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(2);
    });
    expect(MockWebSocket.instances.every((ws) => ws.url.startsWith('wss://streaming.example.social/'))).toBe(
      true,
    );
    expect(MockWebSocket.instances.some((ws) => ws.url.startsWith('wss://example.social/'))).toBe(
      false,
    );

    firstRender.unmount();

    // 2) Cached session: instanceInfo already cached -> connects directly to seeded streaming URL immediately
    MockWebSocket.instances = [];
    const pendingSecondDiscovery = createDeferred<Response>();
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url.includes('/api/v2/instance')) {
        return pendingSecondDiscovery.promise;
      }
      if (url.includes('/api/v1/accounts/verify_credentials')) {
        return Promise.resolve(
          new Response(JSON.stringify(makeCredentialAccount('me-1')), { status: 200 }),
        );
      }
      if (url.includes('/api/v1/notifications/unread_count')) {
        return Promise.resolve(new Response(JSON.stringify({ count: 0 }), { status: 200 }));
      }
      if (url.includes('/api/v1/preferences')) {
        return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
    });

    const cachedSession = { ...uncachedSession, instanceInfo };
    localStorage.setItem('solarium:sessions:v1', JSON.stringify([cachedSession]));
    localStorage.setItem('solarium:active-session:v1', cachedSession.id);

    const secondRender = render(
      <AppProvider>
        <TimelineView kind="local" title="Local" subtitle="example.social" />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(2);
    });
    expect(MockWebSocket.instances.every((ws) => ws.url.startsWith('wss://streaming.example.social/'))).toBe(
      true,
    );
    secondRender.unmount();
  });

  it('reconnects with bounded exponential backoff, resets delay on onopen, pauses while offline, and recovers immediately on online', () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);

    const client = new RestMastodonClient('example.social', 'tok-123', {
      streamingBaseUrl: 'wss://streaming.example.social',
    });
    const unsubscribe = client.connectStream('user', () => {});
    expect(MockWebSocket.instances).toHaveLength(1);

    // 1st unexpected close -> 1000ms backoff
    MockWebSocket.instances[0].close(1006);
    vi.advanceTimersByTime(999);
    expect(MockWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(MockWebSocket.instances).toHaveLength(2);

    // 2nd unexpected close without open -> 2000ms backoff
    MockWebSocket.instances[1].close(1006);
    vi.advanceTimersByTime(1999);
    expect(MockWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(MockWebSocket.instances).toHaveLength(3);

    // 3rd unexpected close -> 4000ms backoff
    MockWebSocket.instances[2].close(1006);
    vi.advanceTimersByTime(3999);
    expect(MockWebSocket.instances).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(MockWebSocket.instances).toHaveLength(4);

    // Open succeeds -> resets backoff back to 1000ms
    MockWebSocket.instances[3].open();
    MockWebSocket.instances[3].close(1006);
    vi.advanceTimersByTime(999);
    expect(MockWebSocket.instances).toHaveLength(4);
    vi.advanceTimersByTime(1);
    expect(MockWebSocket.instances).toHaveLength(5);

    // Go offline while disconnected -> reconnect timers pause
    onLineValue = false;
    window.dispatchEvent(new Event('offline'));
    MockWebSocket.instances[4].close(1006);
    vi.advanceTimersByTime(60_000);
    expect(MockWebSocket.instances).toHaveLength(5);

    // Return online -> reconnects immediately without waiting for backoff
    onLineValue = true;
    window.dispatchEvent(new Event('online'));
    expect(MockWebSocket.instances).toHaveLength(6);

    // Firing online again while already connected does not open a duplicate socket
    window.dispatchEvent(new Event('online'));
    expect(MockWebSocket.instances).toHaveLength(6);

    unsubscribe();
  });

  it('stops automatic retries permanently on terminal auth close codes', () => {
    vi.useFakeTimers();

    for (const code of [1008, 4001, 4003, 4401, 4403]) {
      MockWebSocket.instances = [];
      const client = new RestMastodonClient('example.social', 'revoked-tok', {
        streamingBaseUrl: 'wss://streaming.example.social',
      });
      const unsubscribe = client.connectStream('user', () => {});
      expect(MockWebSocket.instances).toHaveLength(1);

      MockWebSocket.instances[0].close(code);
      vi.advanceTimersByTime(60_000);
      expect(MockWebSocket.instances).toHaveLength(1);

      // Even online or visibilitychange must not restart a terminated auth stream
      window.dispatchEvent(new Event('online'));
      hiddenValue = true;
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(20_000);
      hiddenValue = false;
      document.dispatchEvent(new Event('visibilitychange'));
      expect(MockWebSocket.instances).toHaveLength(1);

      unsubscribe();
    }
  });

  it('pauses public streams immediately and user stream after 15s grace when hidden, with 0 JSON.parse calls while paused and clean resume', () => {
    vi.useFakeTimers();

    const client = new RestMastodonClient('example.social', 'tok-123', {
      streamingBaseUrl: 'wss://streaming.example.social',
    });
    const publicEvents: Array<{ type: StreamEventType; payload: unknown }> = [];
    const userEvents: Array<{ type: StreamEventType; payload: unknown }> = [];

    const unsubPublic = client.connectStream('public:local', (ev) => publicEvents.push(ev));
    const unsubUser = client.connectStream('user', (ev) => userEvents.push(ev));

    expect(MockWebSocket.instances).toHaveLength(2);
    const publicWs = MockWebSocket.instances[0];
    const userWs = MockWebSocket.instances[1];
    publicWs.open();
    userWs.open();

    // Hide tab: public:local pauses immediately, user stays open during 15s grace
    hiddenValue = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(publicWs.readyState).toBe(MockWebSocket.CLOSED);
    expect(userWs.readyState).toBe(MockWebSocket.OPEN);

    // Return before 15s grace expires: user stays on same socket (no duplicate), public:local reopens
    vi.advanceTimersByTime(5_000);
    hiddenValue = false;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(userWs.readyState).toBe(MockWebSocket.OPEN);
    expect(MockWebSocket.instances).toHaveLength(3);
    const resumedPublicWs = MockWebSocket.instances[2];
    resumedPublicWs.open();

    // Hide tab again and let full 15s grace elapse -> both sockets close
    hiddenValue = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(resumedPublicWs.readyState).toBe(MockWebSocket.CLOSED);
    expect(userWs.readyState).toBe(MockWebSocket.OPEN);

    vi.advanceTimersByTime(15_000);
    expect(userWs.readyState).toBe(MockWebSocket.CLOSED);

    // Incoming mock messages after pause must trigger 0 JSON.parse calls and 0 event callbacks
    const parseSpy = vi.spyOn(JSON, 'parse');
    const rawUpdate = JSON.stringify({
      event: 'update',
      payload: JSON.stringify(makeStatus(999)),
    });
    parseSpy.mockClear();

    resumedPublicWs.emitMessage(rawUpdate);
    userWs.emitMessage(rawUpdate);
    expect(parseSpy).not.toHaveBeenCalled();
    expect(publicEvents).toHaveLength(0);
    expect(userEvents).toHaveLength(0);

    // Show tab again -> both reopen cleanly without duplicate connections
    hiddenValue = false;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(MockWebSocket.instances).toHaveLength(5);

    // Extra visibilitychange while already visible does not open duplicate sockets
    document.dispatchEvent(new Event('visibilitychange'));
    expect(MockWebSocket.instances).toHaveLength(5);

    // Unsubscribe cleans up sockets, timers, and listeners
    unsubPublic();
    unsubUser();
    expect(MockWebSocket.instances[3].readyState).toBe(MockWebSocket.CLOSED);
    expect(MockWebSocket.instances[4].readyState).toBe(MockWebSocket.CLOSED);

    // Firing events after unsubscribe must not open any new sockets
    hiddenValue = true;
    document.dispatchEvent(new Event('visibilitychange'));
    hiddenValue = false;
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    vi.advanceTimersByTime(60_000);
    expect(MockWebSocket.instances).toHaveLength(5);
  });

  it('caps queuedNew and queuedIdsRef to MAX_QUEUED_NEW_STATUSES when receiving 500 update events in bar mode', async () => {
    const instanceInfo: InstanceV2 = {
      domain: 'example.social',
      title: 'Example Social',
      version: '5.0.0',
      description: 'Test',
      configuration: {
        urls: { streaming: 'wss://streaming.example.social' },
      },
    };
    const session = {
      id: 'public:example.social',
      instance: 'example.social',
      accessToken: null,
      mode: 'public',
      account: null,
      instanceInfo,
    };
    localStorage.setItem('solarium:sessions:v1', JSON.stringify([session]));
    localStorage.setItem('solarium:active-session:v1', session.id);

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url.includes('/api/v2/instance')) {
        return Promise.resolve(new Response(JSON.stringify(instanceInfo), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
    });

    render(
      <AppProvider>
        <TimelineView kind="local" title="Local" subtitle="example.social" />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(1);
    });
    const ws = MockWebSocket.instances[0];
    act(() => {
      ws.open();
    });

    // Send 500 unique update events in default `bar` mode
    act(() => {
      for (let i = 1; i <= 500; i += 1) {
        ws.emitMessage(
          JSON.stringify({
            event: 'update',
            payload: JSON.stringify(makeStatus(i)),
          }),
        );
      }
    });

    // The new-posts bar must report at most MAX_QUEUED_NEW_STATUSES (250)
    const bannerBtn = await screen.findByRole('button', {
      name: new RegExp(`Show ${MAX_QUEUED_NEW_STATUSES} new posts`, 'i'),
    });
    expect(bannerBtn).toBeInTheDocument();

    // Deleting a trimmed oldest ID (stream-status-1) is a no-op because it was evicted from both structures
    act(() => {
      ws.emitMessage(JSON.stringify({ event: 'delete', payload: 'stream-status-1' }));
    });
    expect(
      screen.getByRole('button', {
        name: new RegExp(`Show ${MAX_QUEUED_NEW_STATUSES} new posts`, 'i'),
      }),
    ).toBeInTheDocument();

    // Deleting the newest retained ID (stream-status-500) decrements the queue by 1
    act(() => {
      ws.emitMessage(JSON.stringify({ event: 'delete', payload: 'stream-status-500' }));
    });
    expect(
      screen.getByRole('button', {
        name: new RegExp(`Show ${MAX_QUEUED_NEW_STATUSES - 1} new posts`, 'i'),
      }),
    ).toBeInTheDocument();

    // Re-emitting a retained ID (stream-status-499) is still deduplicated by queuedIdsRef
    act(() => {
      ws.emitMessage(
        JSON.stringify({
          event: 'update',
          payload: JSON.stringify(makeStatus(499)),
        }),
      );
    });
    expect(
      screen.getByRole('button', {
        name: new RegExp(`Show ${MAX_QUEUED_NEW_STATUSES - 1} new posts`, 'i'),
      }),
    ).toBeInTheDocument();

    // Re-emitting a trimmed oldest ID (stream-status-1) is accepted again because it was evicted from queuedIdsRef
    act(() => {
      ws.emitMessage(
        JSON.stringify({
          event: 'update',
          payload: JSON.stringify(makeStatus(1)),
        }),
      );
    });
    expect(
      screen.getByRole('button', {
        name: new RegExp(`Show ${MAX_QUEUED_NEW_STATUSES} new posts`, 'i'),
      }),
    ).toBeInTheDocument();
  });

  it('benchmark: replays 500 hidden-tab stream events with 0 JSON.parse calls and 0 filterVisibleQueuedStatuses executions', async () => {
    const instanceInfo: InstanceV2 = {
      domain: 'example.social',
      title: 'Example Social',
      version: '5.0.0',
      description: 'Test',
      configuration: {
        urls: { streaming: 'wss://streaming.example.social' },
      },
    };
    const session = {
      id: 'public:example.social',
      instance: 'example.social',
      accessToken: null,
      mode: 'public',
      account: null,
      instanceInfo,
    };
    localStorage.setItem('solarium:sessions:v1', JSON.stringify([session]));
    localStorage.setItem('solarium:active-session:v1', session.id);

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url.includes('/api/v2/instance')) {
        return Promise.resolve(new Response(JSON.stringify(instanceInfo), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
    });

    render(
      <AppProvider>
        <TimelineView kind="local" title="Local" subtitle="example.social" />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(1);
    });
    const ws = MockWebSocket.instances[0];
    act(() => {
      ws.open();
    });

    const realHrtime = process.hrtime.bigint.bind(process.hrtime);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });

    // Switch tab to hidden and advance past grace window
    hiddenValue = true;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(16_000);
    });
    expect(ws.readyState).toBe(MockWebSocket.CLOSED);

    const payloads = Array.from({ length: 500 }, (_, i) =>
      JSON.stringify({ event: 'update', payload: JSON.stringify(makeStatus(i + 1)) }),
    );
    const parseSpy = vi.spyOn(JSON, 'parse');
    const filterSpy = vi.spyOn(timelineUtils, 'filterVisibleQueuedStatuses');
    parseSpy.mockClear();
    filterSpy.mockClear();

    const startNs = realHrtime();
    for (const raw of payloads) {
      act(() => {
        ws.emitMessage(raw);
      });
    }
    const elapsedMs = Number(realHrtime() - startNs) / 1e6;

    console.log(
      `BENCHMARK_AFTER: jsonParseCalls=${parseSpy.mock.calls.length}, filterVisibleQueuedCalls=${filterSpy.mock.calls.length}, elapsedMs=${elapsedMs.toFixed(2)}`,
    );

    expect(parseSpy).toHaveBeenCalledTimes(0);
    expect(filterSpy).toHaveBeenCalledTimes(0);
  });
});
