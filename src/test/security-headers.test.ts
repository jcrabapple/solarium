import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '../..');
const CLOUDFLARE_HEADERS = readFileSync(resolve(REPO_ROOT, 'public/_headers'), 'utf8');
const NETLIFY_TOML = readFileSync(resolve(REPO_ROOT, 'netlify.toml'), 'utf8');
const CADDYFILE = readFileSync(resolve(REPO_ROOT, 'Caddyfile'), 'utf8');

function parseCloudflareGlobalHeaders(content: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const lines = content.split(/\r?\n/);
  let inGlobalBlock = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    if (!line.startsWith(' ') && !line.startsWith('\t')) {
      inGlobalBlock = trimmed === '/*';
      continue;
    }
    if (inGlobalBlock) {
      const colonIndex = trimmed.indexOf(':');
      if (colonIndex > 0) {
        const name = trimmed.slice(0, colonIndex).trim();
        const value = trimmed.slice(colonIndex + 1).trim();
        headers[name] = value;
      }
    }
  }

  return headers;
}

function parseNetlifyGlobalHeaders(content: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const blockMatch = content.match(
    /\[\[headers\]\]\s*\n\s*for\s*=\s*"\/\*"\s*\n\s*\[headers\.values\]\s*\n([\s\S]*?)(?:\n\s*\[|$)/,
  );
  if (!blockMatch) {
    return headers;
  }

  for (const line of blockMatch[1].split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const match = trimmed.match(/^([A-Za-z0-9-]+)\s*=\s*"([^"]*)"$/);
    if (match) {
      headers[match[1]] = match[2];
    }
  }

  return headers;
}

function parseCaddyGlobalHeaders(content: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const blockMatch = content.match(/^\s*header\s*\{([\s\S]*?)^\s*\}/m);
  if (!blockMatch) {
    return headers;
  }

  for (const line of blockMatch[1].split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const match = trimmed.match(/^([A-Za-z0-9-]+)\s+"([^"]*)"$/);
    if (match) {
      headers[match[1]] = match[2];
    }
  }

  return headers;
}

function parseCspDirectives(csp: string): Record<string, string[]> {
  const directives: Record<string, string[]> = {};
  for (const rawDirective of csp.split(';')) {
    const trimmed = rawDirective.trim();
    if (!trimmed) {
      continue;
    }
    const [name, ...values] = trimmed.split(/\s+/);
    directives[name] = values;
  }
  return directives;
}

const CONFIGS = [
  { name: 'public/_headers', headers: parseCloudflareGlobalHeaders(CLOUDFLARE_HEADERS), expectsHsts: true },
  { name: 'netlify.toml', headers: parseNetlifyGlobalHeaders(NETLIFY_TOML), expectsHsts: true },
  { name: 'Caddyfile', headers: parseCaddyGlobalHeaders(CADDYFILE), expectsHsts: false },
] as const;

describe('Deployment security headers consistency', () => {
  it.each(CONFIGS)('$name defines a strict Content-Security-Policy without unsafe script directives', ({ headers }) => {
    const csp = headers['Content-Security-Policy'];
    expect(csp, 'Content-Security-Policy header should be defined').toBeDefined();

    const directives = parseCspDirectives(csp);

    expect(directives['default-src']).toEqual(["'self'"]);
    expect(directives['script-src']).toEqual(["'self'"]);
    expect(directives['script-src']).not.toContain("'unsafe-inline'");
    expect(directives['script-src']).not.toContain("'unsafe-eval'");
    expect(directives['style-src']).toEqual(["'self'", "'unsafe-inline'"]);
    expect(directives['img-src']).toEqual(["'self'", 'https:', 'data:', 'blob:']);
    expect(directives['media-src']).toEqual(["'self'", 'https:', 'blob:']);
    expect(directives['connect-src']).toEqual(["'self'", 'https:', 'wss:']);
    expect(directives['font-src']).toEqual(["'self'", 'data:']);
    expect(directives['worker-src']).toEqual(["'self'"]);
    expect(directives['object-src']).toEqual(["'none'"]);
    expect(directives['base-uri']).toEqual(["'self'"]);
    expect(directives['form-action']).toEqual(["'self'"]);
    expect(directives['frame-ancestors']).toEqual(["'self'"]);
  });

  it('defines identical Content-Security-Policy and Permissions-Policy across all deployment configs', () => {
    const cspValues = CONFIGS.map((c) => c.headers['Content-Security-Policy']);
    const permissionsValues = CONFIGS.map((c) => c.headers['Permissions-Policy']);

    expect(new Set(cspValues).size).toBe(1);
    expect(new Set(permissionsValues).size).toBe(1);
    expect(permissionsValues[0]).toBe('camera=(), microphone=(), geolocation=()');
  });

  it.each(CONFIGS)('$name configures Strict-Transport-Security appropriately for its TLS termination', ({ headers, expectsHsts }) => {
    if (expectsHsts) {
      expect(headers['Strict-Transport-Security']).toBe('max-age=31536000; includeSubDomains');
    } else {
      expect(headers['Strict-Transport-Security']).toBeUndefined();
    }
  });

  it.each(CONFIGS)('$name preserves baseline security headers', ({ headers }) => {
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['X-Frame-Options']).toBe('SAMEORIGIN');
    expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin');
  });
});
