import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertValidInstanceHost,
  beginMastodonOAuth,
  completeMastodonOAuth,
  normalizeInstanceHost,
  RestMastodonClient,
  revokeMastodonOAuthToken,
} from '../api/client';
import { loadExploreSource, saveExploreSource } from '../utils/exploreSource';

describe('strict instance host validation', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('normalizeInstanceHost', () => {
    it('accepts valid Mastodon hostnames, subdomains, explicit http(s) URLs, and IDN domains', () => {
      expect(normalizeInstanceHost('mastodon.social')).toBe('mastodon.social');
      expect(normalizeInstanceHost('  Mastodon.Social  ')).toBe('mastodon.social');
      expect(normalizeInstanceHost('https://hachyderm.io/')).toBe('hachyderm.io');
      expect(normalizeInstanceHost('https://sub.example.org/about')).toBe('sub.example.org');
      expect(normalizeInstanceHost('http://fosstodon.org')).toBe('fosstodon.org');
      expect(normalizeInstanceHost('HTTP://A.B.C.Example-Host.Social/path/to/page')).toBe(
        'a.b.c.example-host.social',
      );
      expect(normalizeInstanceHost('mastodon.social/')).toBe('mastodon.social');
      expect(normalizeInstanceHost('münchen.de')).toBe('xn--mnchen-3ya.de');
      expect(normalizeInstanceHost('https://münchen.de/about')).toBe('xn--mnchen-3ya.de');
      expect(normalizeInstanceHost('xn--mnchen-3ya.de')).toBe('xn--mnchen-3ya.de');
    });

    it('rejects authority injection, delimiter injection, whitespace, control characters, and invalid DNS syntax', () => {
      const invalidInputs = [
        '',
        '   ',
        'mastodon.social@example.invalid',
        'https://mastodon.social@example.invalid/',
        'https://mastodon.social/@alice',
        'example.invalid\\mastodon.social',
        'https://example.invalid\\mastodon.social',
        'example.invalid?mastodon.social',
        'https://example.invalid/about?mastodon.social',
        'example.invalid#mastodon.social',
        'https://example.invalid/about#section',
        'bad host.social',
        'mastodon.social\t.example',
        'mastodon.social\nexample.org',
        'mastodon.social\r\nexample.org',
        'mastodon.social\u0000.example',
        'mastodon.social:8443',
        'https://mastodon.social:8443/about',
        'ftp://mastodon.social',
        'javascript:mastodon.social',
        '//mastodon.social',
        '/mastodon.social',
        'https:///mastodon.social',
        'mastodon.social/about',
        'localhost',
        'mastodon',
        '.mastodon.social',
        'mastodon.social.',
        'mastodon..social',
        '-mastodon.social',
        'mastodon-.social',
        '127.0.0.1',
        '[::1]',
        'mastodon.social%40example.invalid',
        `${'a'.repeat(64)}.example.org`,
      ];

      for (const input of invalidInputs) {
        expect(normalizeInstanceHost(input), `expected "${input}" to be rejected`).toBe('');
      }
    });
  });

  describe('assertValidInstanceHost', () => {
    it('returns the canonical hostname for valid inputs and throws for invalid inputs', () => {
      expect(assertValidInstanceHost('https://Hachyderm.io/about')).toBe('hachyderm.io');
      expect(() => assertValidInstanceHost('mastodon.social@example.invalid')).toThrow(
        /valid Mastodon server domain/i,
      );
      expect(() => assertValidInstanceHost('bad host.social', 'Custom error')).toThrow(
        'Custom error',
      );
    });
  });

  describe('beginMastodonOAuth', () => {
    it('rejects crafted inputs before calling fetch()', async () => {
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      for (const input of [
        'mastodon.social@example.invalid',
        'example.invalid\\mastodon.social',
        'example.invalid?mastodon.social',
        'example.invalid#mastodon.social',
        'bad host.social',
      ]) {
        await expect(beginMastodonOAuth(input)).rejects.toThrow(/valid Mastodon server domain/i);
      }

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('constructs strict https URLs for valid hostnames and full https URLs', async () => {
      const fetchSpy = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ client_id: 'cid', client_secret: 'csec' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      const authUrl = await beginMastodonOAuth('https://Sub.Example.ORG/about');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0][0]).toBe('https://sub.example.org/api/v1/apps');

      const parsed = new URL(authUrl);
      expect(parsed.origin).toBe('https://sub.example.org');
      expect(parsed.pathname).toBe('/oauth/authorize');
      expect(parsed.searchParams.get('client_id')).toBe('cid');
    });
  });

  describe('completeMastodonOAuth', () => {
    it('rejects tampered pending.instance in sessionStorage before calling fetch()', async () => {
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      sessionStorage.setItem(
        'solarium:oauth:pending',
        JSON.stringify({
          instance: 'mastodon.social@example.invalid',
          clientId: 'cid',
          clientSecret: 'csec',
          redirectUri: 'https://solarium.social/',
          state: 'state-123',
          codeVerifier: 'verifier-123',
        }),
      );

      await expect(completeMastodonOAuth('auth-code', 'state-123')).rejects.toThrow(
        /invalid server domain/i,
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('revokeMastodonOAuthToken', () => {
    it('does not call fetch() when given a malformed host', async () => {
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      await revokeMastodonOAuthToken(
        'mastodon.social@example.invalid',
        'cid',
        'csec',
        'tok',
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('RestMastodonClient', () => {
    it('throws in constructor for malformed hostnames', () => {
      for (const input of [
        'mastodon.social@example.invalid',
        'example.invalid\\mastodon.social',
        'example.invalid?mastodon.social',
        'example.invalid#mastodon.social',
        'bad host.social',
      ]) {
        expect(() => new RestMastodonClient(input, null)).toThrow(/valid Mastodon server domain/i);
      }
    });

    it('rejects malformed hosts in fetchRemoteContext before calling fetch()', async () => {
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      const client = new RestMastodonClient('mastodon.social', null);
      for (const host of [
        'mastodon.social@example.invalid',
        'example.invalid\\mastodon.social',
        'example.invalid?mastodon.social',
        'example.invalid#mastodon.social',
        'bad host.social',
      ]) {
        await expect(client.fetchRemoteContext(host, '12345')).rejects.toThrow(
          /invalid remote mastodon server domain/i,
        );
      }

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('fetches remote context cleanly for a valid hostname', async () => {
      const fetchSpy = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ancestors: [], descendants: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      const client = new RestMastodonClient('mastodon.social', null);
      const ctx = await client.fetchRemoteContext('https://Hachyderm.io/about', '12345');
      expect(ctx).toEqual({ ancestors: [], descendants: [] });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0][0]).toBe('https://hachyderm.io/api/v1/statuses/12345/context');
    });
  });

  describe('exploreSource storage helpers', () => {
    it('rejects malformed hosts when saving or loading', () => {
      const scopeId = 'public:mastodon.social';
      expect(saveExploreSource(scopeId, 'mastodon.social@example.invalid')).toBeNull();
      expect(loadExploreSource(scopeId)).toBeNull();

      localStorage.setItem(
        `solarium:explore-source:v1:${scopeId}`,
        'example.invalid?mastodon.social',
      );
      expect(loadExploreSource(scopeId)).toBeNull();

      expect(saveExploreSource(scopeId, 'https://hachyderm.io/')).toBe('hachyderm.io');
      expect(loadExploreSource(scopeId)).toBe('hachyderm.io');
    });
  });
});
