import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  RestMastodonClient,
  createAbortError,
} from '../api/client';
import type { Account, Notification, Tag } from '../api/types';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getUrl(input: RequestInfo | URL): string {
  return typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.toString()
      : input.url;
}

const SAMPLE_V2_INSTANCE = {
  domain: 'mastodon.example',
  title: 'Mastodon Example',
  version: '4.3.0',
  description: 'A v2 instance',
  configuration: {
    urls: { streaming: 'wss://streaming.mastodon.example' },
  },
};

const SAMPLE_V1_INSTANCE = {
  uri: 'legacy.example',
  title: 'Legacy Instance',
  version: '3.5.3',
  short_description: 'A v1-only instance',
  urls: { streaming_api: 'wss://legacy.example' },
};

const SAMPLE_ACCOUNT: Account = {
  id: 'acc-1',
  username: 'alice',
  acct: 'alice',
  display_name: 'Alice',
  locked: false,
  bot: false,
  created_at: '2025-01-01T00:00:00Z',
  note: '',
  url: 'https://mastodon.example/@alice',
  avatar: 'https://mastodon.example/avatar.png',
  avatar_static: 'https://mastodon.example/avatar.png',
  header: '',
  header_static: '',
  followers_count: 10,
  following_count: 10,
  statuses_count: 5,
  emojis: [],
  fields: [],
};

const SAMPLE_V1_NOTIFICATIONS: Notification[] = [
  {
    id: 'notif-1',
    type: 'follow',
    created_at: '2026-01-01T12:00:00Z',
    account: SAMPLE_ACCOUNT,
  },
];

const SAMPLE_V2_GROUPED_NOTIFICATIONS = {
  accounts: [SAMPLE_ACCOUNT],
  statuses: [],
  notification_groups: [
    {
      group_key: 'follow-1',
      notifications_count: 1,
      type: 'follow',
      most_recent_notification_id: 'notif-1',
      page_min_id: 'notif-1',
      page_max_id: 'notif-1',
      latest_page_notification_at: '2026-01-01T12:00:00Z',
      sample_account_ids: ['acc-1'],
      status_id: null,
    },
  ],
};

const SAMPLE_TAGS: Tag[] = [
  { name: 'solarium', url: 'https://mastodon.example/tags/solarium', following: true },
];

describe('RestMastodonClient endpoint fallback gating and caching', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('getInstance', () => {
    it.each([404, 405, 410, 501])(
      'falls back to /api/v1/instance on HTTP %i and caches v2 incompatibility for subsequent calls',
      async (status) => {
        const requestedPaths: string[] = [];
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
          const url = new URL(getUrl(input));
          requestedPaths.push(url.pathname + url.search);
          if (url.pathname === '/api/v2/instance') {
            return jsonResponse({ error: `HTTP ${status}` }, status);
          }
          if (url.pathname === '/api/v1/instance') {
            return jsonResponse(SAMPLE_V1_INSTANCE, 200);
          }
          throw new Error(`Unexpected path: ${url.pathname}`);
        });

        const client = new RestMastodonClient('legacy.example', 'token-1');

        const first = await client.getInstance();
        expect(first).toEqual({
          domain: 'legacy.example',
          title: 'Legacy Instance',
          version: '3.5.3',
          description: 'A v1-only instance',
        });
        expect(requestedPaths).toEqual(['/api/v2/instance', '/api/v1/instance']);

        const second = await client.getInstance();
        const third = await client.getInstance();
        expect(second.title).toBe('Legacy Instance');
        expect(third.title).toBe('Legacy Instance');

        // After initial v2 probe + v1 fallback (2 fetches), each subsequent call makes only 1 fetch directly to v1.
        // Without caching, 3 calls would issue 6 fetches; with caching, 3 calls issue 4 (and post-discovery calls are 50% fewer).
        expect(fetchSpy).toHaveBeenCalledTimes(4);
        expect(requestedPaths).toEqual([
          '/api/v2/instance',
          '/api/v1/instance',
          '/api/v1/instance',
          '/api/v1/instance',
        ]);
      },
    );

    it.each([401, 403, 429, 500, 502, 503, 504])(
      'does not fall back to /api/v1/instance or disable v2 on HTTP %i',
      async (status) => {
        const requestedPaths: string[] = [];
        let failFirst = true;
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
          const url = new URL(getUrl(input));
          requestedPaths.push(url.pathname + url.search);
          if (url.pathname === '/api/v2/instance') {
            if (failFirst) {
              failFirst = false;
              return jsonResponse({ error: `transient ${status}` }, status);
            }
            return jsonResponse(SAMPLE_V2_INSTANCE, 200);
          }
          throw new Error(`Unexpected fallback to ${url.pathname}`);
        });

        const client = new RestMastodonClient('mastodon.example', 'token-1');

        await expect(client.getInstance()).rejects.toThrow();
        expect(requestedPaths).toEqual(['/api/v2/instance']);
        expect((client as unknown as { streamingHostResolved: boolean }).streamingHostResolved).toBe(true);

        // Next call still uses /api/v2/instance and succeeds
        const recovered = await client.getInstance();
        expect(recovered.version).toBe('4.3.0');
        expect(requestedPaths).toEqual(['/api/v2/instance', '/api/v2/instance']);
      },
    );

    it('does not fall back or disable v2 on TimeoutError and caps stall at 15s', async () => {
      vi.useFakeTimers();
      const requestedPaths: string[] = [];
      let hangFirst = true;

      vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        const url = new URL(getUrl(input));
        requestedPaths.push(url.pathname + url.search);
        if (hangFirst) {
          hangFirst = false;
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(createAbortError()), { once: true });
          });
        }
        return Promise.resolve(jsonResponse(SAMPLE_V2_INSTANCE, 200));
      });

      const client = new RestMastodonClient('mastodon.example', 'token-1');
      const startTime = Date.now();
      const pending = client.getInstance();
      const assertion = expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });

      await vi.advanceTimersByTimeAsync(DEFAULT_REQUEST_TIMEOUT_MS);
      await assertion;

      expect(Date.now() - startTime).toBe(DEFAULT_REQUEST_TIMEOUT_MS);
      expect(requestedPaths).toEqual(['/api/v2/instance']);
      expect((client as unknown as { streamingHostResolved: boolean }).streamingHostResolved).toBe(true);

      // Subsequent call still probes /api/v2/instance
      const recovered = await client.getInstance();
      expect(recovered.domain).toBe('mastodon.example');
      expect(requestedPaths).toEqual(['/api/v2/instance', '/api/v2/instance']);
    });

    it('does not fall back or disable v2 on AbortError or network error without status', async () => {
      const requestedPaths: string[] = [];
      const errors = [createAbortError(), new TypeError('Failed to fetch')];

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = new URL(getUrl(input));
        requestedPaths.push(url.pathname + url.search);
        const nextErr = errors.shift();
        if (nextErr) throw nextErr;
        return jsonResponse(SAMPLE_V2_INSTANCE, 200);
      });

      const client = new RestMastodonClient('mastodon.example', 'token-1');

      await expect(client.getInstance()).rejects.toMatchObject({ name: 'AbortError' });
      await expect(client.getInstance()).rejects.toThrow('Failed to fetch');
      const recovered = await client.getInstance();

      expect(recovered.domain).toBe('mastodon.example');
      expect(requestedPaths).toEqual(['/api/v2/instance', '/api/v2/instance', '/api/v2/instance']);
    });

    it('isolates v2 capability flag per RestMastodonClient instance', async () => {
      const requestedUrls: string[] = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = new URL(getUrl(input));
        requestedUrls.push(`${url.host}${url.pathname}`);
        if (url.host === 'legacy.example' && url.pathname === '/api/v2/instance') {
          return jsonResponse({ error: 'Not Found' }, 404);
        }
        if (url.pathname === '/api/v1/instance') {
          return jsonResponse(SAMPLE_V1_INSTANCE, 200);
        }
        return jsonResponse(SAMPLE_V2_INSTANCE, 200);
      });

      const legacyClient = new RestMastodonClient('legacy.example', 'token-1');
      await legacyClient.getInstance();
      await legacyClient.getInstance();

      const modernClient = new RestMastodonClient('mastodon.example', 'token-2');
      const modernInstance = await modernClient.getInstance();

      expect(modernInstance.version).toBe('4.3.0');
      expect(requestedUrls).toEqual([
        'legacy.example/api/v2/instance',
        'legacy.example/api/v1/instance',
        'legacy.example/api/v1/instance',
        'mastodon.example/api/v2/instance',
      ]);
    });
  });

  describe('getGroupedNotifications', () => {
    it.each([404, 405, 410, 501])(
      'falls back to /api/v1/notifications on HTTP %i and caches v2 incompatibility',
      async (status) => {
        const requestedPaths: string[] = [];
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
          const url = new URL(getUrl(input));
          requestedPaths.push(url.pathname + url.search);
          if (url.pathname === '/api/v2/notifications') {
            return jsonResponse({ error: `HTTP ${status}` }, status);
          }
          if (url.pathname === '/api/v1/notifications') {
            return jsonResponse(SAMPLE_V1_NOTIFICATIONS, 200);
          }
          throw new Error(`Unexpected path: ${url.pathname}`);
        });

        const client = new RestMastodonClient('legacy.example', 'token-1');

        const first = await client.getGroupedNotifications({ limit: 20 });
        expect(first.notification_groups).toHaveLength(1);
        expect(first.accounts[0]?.id).toBe('acc-1');

        // Simulate tab switches and pagination on a non-v2 server
        await client.getGroupedNotifications({ types: ['mention'], limit: 20 });
        await client.getGroupedNotifications({ max_id: 'notif-1', limit: 20 });
        await client.getGroupedNotifications({ limit: 20 });

        // 1 initial v2 probe + 4 v1 fetches = 5 total (vs 8 without caching; 3 post-discovery calls take 3 fetches instead of 6 = 50% reduction)
        expect(fetchSpy).toHaveBeenCalledTimes(5);
        expect(requestedPaths).toEqual([
          '/api/v2/notifications?limit=20',
          '/api/v1/notifications?limit=20',
          '/api/v1/notifications?types%5B%5D=mention&limit=20',
          '/api/v1/notifications?max_id=notif-1&limit=20',
          '/api/v1/notifications?limit=20',
        ]);
      },
    );

    it.each([401, 403, 429, 500, 503])(
      'does not fall back to /api/v1/notifications or disable v2 on HTTP %i',
      async (status) => {
        const requestedPaths: string[] = [];
        let failFirst = true;
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
          const url = new URL(getUrl(input));
          requestedPaths.push(url.pathname);
          if (url.pathname === '/api/v2/notifications') {
            if (failFirst) {
              failFirst = false;
              return jsonResponse({ error: `HTTP ${status}` }, status);
            }
            return jsonResponse(SAMPLE_V2_GROUPED_NOTIFICATIONS, 200);
          }
          throw new Error(`Unexpected fallback to ${url.pathname}`);
        });

        const client = new RestMastodonClient('mastodon.example', 'token-1');

        await expect(client.getGroupedNotifications()).rejects.toThrow();
        expect(requestedPaths).toEqual(['/api/v2/notifications']);

        const recovered = await client.getGroupedNotifications();
        expect(recovered.notification_groups).toHaveLength(1);
        expect(requestedPaths).toEqual(['/api/v2/notifications', '/api/v2/notifications']);
      },
    );

    it('does not fall back or disable v2 on TimeoutError or AbortError and caps timeout at 15s', async () => {
      vi.useFakeTimers();
      const requestedPaths: string[] = [];
      let callIndex = 0;

      vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        const url = new URL(getUrl(input));
        requestedPaths.push(url.pathname);
        callIndex += 1;
        if (callIndex === 1) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(createAbortError()), { once: true });
          });
        }
        if (callIndex === 2) {
          return Promise.reject(createAbortError());
        }
        return Promise.resolve(jsonResponse(SAMPLE_V2_GROUPED_NOTIFICATIONS, 200));
      });

      const client = new RestMastodonClient('mastodon.example', 'token-1');
      const startTime = Date.now();
      const pending = client.getGroupedNotifications();
      const assertion = expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });

      await vi.advanceTimersByTimeAsync(DEFAULT_REQUEST_TIMEOUT_MS);
      await assertion;
      expect(Date.now() - startTime).toBe(DEFAULT_REQUEST_TIMEOUT_MS);

      await expect(client.getGroupedNotifications()).rejects.toMatchObject({ name: 'AbortError' });

      const recovered = await client.getGroupedNotifications();
      expect(recovered.notification_groups).toHaveLength(1);
      expect(requestedPaths).toEqual([
        '/api/v2/notifications',
        '/api/v2/notifications',
        '/api/v2/notifications',
      ]);
    });

    it('isolates v2 grouped notifications flag per RestMastodonClient instance', async () => {
      const requestedUrls: string[] = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = new URL(getUrl(input));
        requestedUrls.push(`${url.host}${url.pathname}`);
        if (url.host === 'legacy.example' && url.pathname === '/api/v2/notifications') {
          return jsonResponse({ error: 'Not Found' }, 404);
        }
        if (url.pathname === '/api/v1/notifications') {
          return jsonResponse(SAMPLE_V1_NOTIFICATIONS, 200);
        }
        return jsonResponse(SAMPLE_V2_GROUPED_NOTIFICATIONS, 200);
      });

      const legacyClient = new RestMastodonClient('legacy.example', 'token-1');
      await legacyClient.getGroupedNotifications();
      await legacyClient.getGroupedNotifications();

      const modernClient = new RestMastodonClient('mastodon.example', 'token-2');
      await modernClient.getGroupedNotifications();

      expect(requestedUrls).toEqual([
        'legacy.example/api/v2/notifications',
        'legacy.example/api/v1/notifications',
        'legacy.example/api/v1/notifications',
        'mastodon.example/api/v2/notifications',
      ]);
    });
  });

  describe('getFollowedTags', () => {
    it.each([400, 404, 405, 410, 422, 501])(
      'falls back to /api/v1/followed_tags on HTTP %i and caches limit=200 incompatibility',
      async (status) => {
        const requestedPaths: string[] = [];
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
          const url = new URL(getUrl(input));
          const pathWithQuery = url.pathname + url.search;
          requestedPaths.push(pathWithQuery);
          if (pathWithQuery === '/api/v1/followed_tags?limit=200') {
            return jsonResponse({ error: `HTTP ${status}` }, status);
          }
          if (pathWithQuery === '/api/v1/followed_tags') {
            return jsonResponse(SAMPLE_TAGS, 200);
          }
          throw new Error(`Unexpected path: ${pathWithQuery}`);
        });

        const client = new RestMastodonClient('legacy.example', 'token-1');

        const first = await client.getFollowedTags();
        expect(first).toEqual(SAMPLE_TAGS);

        const second = await client.getFollowedTags();
        const third = await client.getFollowedTags();
        expect(second).toEqual(SAMPLE_TAGS);
        expect(third).toEqual(SAMPLE_TAGS);

        expect(fetchSpy).toHaveBeenCalledTimes(4);
        expect(requestedPaths).toEqual([
          '/api/v1/followed_tags?limit=200',
          '/api/v1/followed_tags',
          '/api/v1/followed_tags',
          '/api/v1/followed_tags',
        ]);
      },
    );

    it.each([401, 403, 429, 500, 503])(
      'returns [] immediately without retrying or disabling limit=200 on HTTP %i',
      async (status) => {
        const requestedPaths: string[] = [];
        let failFirst = true;
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
          const url = new URL(getUrl(input));
          const pathWithQuery = url.pathname + url.search;
          requestedPaths.push(pathWithQuery);
          if (pathWithQuery === '/api/v1/followed_tags?limit=200') {
            if (failFirst) {
              failFirst = false;
              return jsonResponse({ error: `HTTP ${status}` }, status);
            }
            return jsonResponse(SAMPLE_TAGS, 200);
          }
          throw new Error(`Unexpected fallback to ${pathWithQuery}`);
        });

        const client = new RestMastodonClient('mastodon.example', 'token-1');

        const failed = await client.getFollowedTags();
        expect(failed).toEqual([]);
        expect(requestedPaths).toEqual(['/api/v1/followed_tags?limit=200']);

        const recovered = await client.getFollowedTags();
        expect(recovered).toEqual(SAMPLE_TAGS);
        expect(requestedPaths).toEqual([
          '/api/v1/followed_tags?limit=200',
          '/api/v1/followed_tags?limit=200',
        ]);
      },
    );

    it('returns [] immediately on TimeoutError, AbortError, and network error without retrying or disabling limit=200', async () => {
      vi.useFakeTimers();
      const requestedPaths: string[] = [];
      let callIndex = 0;

      vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        const url = new URL(getUrl(input));
        requestedPaths.push(url.pathname + url.search);
        callIndex += 1;
        if (callIndex === 1) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(createAbortError()), { once: true });
          });
        }
        if (callIndex === 2) {
          return Promise.reject(createAbortError());
        }
        if (callIndex === 3) {
          return Promise.reject(new TypeError('Network failure'));
        }
        return Promise.resolve(jsonResponse(SAMPLE_TAGS, 200));
      });

      const client = new RestMastodonClient('mastodon.example', 'token-1');
      const startTime = Date.now();
      const pending = client.getFollowedTags();
      await vi.advanceTimersByTimeAsync(DEFAULT_REQUEST_TIMEOUT_MS);
      expect(await pending).toEqual([]);
      expect(Date.now() - startTime).toBe(DEFAULT_REQUEST_TIMEOUT_MS);

      expect(await client.getFollowedTags()).toEqual([]);
      expect(await client.getFollowedTags()).toEqual([]);
      expect(await client.getFollowedTags()).toEqual(SAMPLE_TAGS);

      expect(requestedPaths).toEqual([
        '/api/v1/followed_tags?limit=200',
        '/api/v1/followed_tags?limit=200',
        '/api/v1/followed_tags?limit=200',
        '/api/v1/followed_tags?limit=200',
      ]);
    });

    it('returns [] with 0 fetches when unauthenticated and isolates capability flags per client', async () => {
      const requestedUrls: string[] = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = new URL(getUrl(input));
        requestedUrls.push(`${url.host}${url.pathname}${url.search}`);
        if (url.host === 'legacy.example' && url.search === '?limit=200') {
          return jsonResponse({ error: 'Unprocessable' }, 422);
        }
        return jsonResponse(SAMPLE_TAGS, 200);
      });

      const publicClient = new RestMastodonClient('mastodon.example', null);
      expect(await publicClient.getFollowedTags()).toEqual([]);
      expect(requestedUrls).toEqual([]);

      const legacyClient = new RestMastodonClient('legacy.example', 'token-1');
      await legacyClient.getFollowedTags();
      await legacyClient.getFollowedTags();

      const modernClient = new RestMastodonClient('mastodon.example', 'token-2');
      await modernClient.getFollowedTags();

      expect(requestedUrls).toEqual([
        'legacy.example/api/v1/followed_tags?limit=200',
        'legacy.example/api/v1/followed_tags',
        'legacy.example/api/v1/followed_tags',
        'mastodon.example/api/v1/followed_tags?limit=200',
      ]);
    });
  });
});
