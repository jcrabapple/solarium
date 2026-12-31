import { performance } from 'node:perf_hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Account, Status, Tag } from '../api/types';
import {
  buildEnabledTagsMatcher,
  buildFollowedTagDisplayMap,
  computeTopicTagsById,
} from '../components/TopicsView';

function makeAccount(id = 'acc-1', username = 'alice'): Account {
  return {
    id,
    username,
    acct: `${username}@mastodon.example`,
    display_name: username,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '',
    url: `https://mastodon.example/@${username}`,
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
}

function makeStatus(
  id: string,
  content: string,
  tags: Array<{ name: string; url?: string }> = [],
  reblog: Status | null = null,
): Status {
  return {
    id,
    created_at: '2026-01-01T00:00:00Z',
    edited_at: null,
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://mastodon.example/statuses/${id}`,
    url: `https://mastodon.example/@alice/${id}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    content,
    reblog,
    account: makeAccount(),
    media_attachments: [],
    mentions: [],
    tags: tags.map((t) => ({
      name: t.name,
      url: t.url ?? `https://mastodon.example/tags/${t.name}`,
    })),
    emojis: [],
    card: null,
    poll: null,
    favourited: false,
    reblogged: false,
    bookmarked: false,
    muted: false,
  };
}

function makeTag(name: string): Tag {
  return {
    name,
    url: `https://mastodon.example/tags/${name}`,
    following: true,
  };
}

/**
 * Legacy per-pair RegExp + linear followedTags.find implementation for equivalence testing.
 */
function legacyTopicTagsById(
  statuses: ReadonlyArray<Status>,
  enabledTags: ReadonlyArray<string>,
  followedTags: ReadonlyArray<Tag>,
): Map<string, string[]> {
  const enabledTagSet = new Set(enabledTags);
  const map = new Map<string, string[]>();
  for (const st of statuses) {
    const actual = st.reblog ?? st;
    const matched: string[] = [];
    const seen = new Set<string>();
    for (const t of actual.tags) {
      const lower = t.name.toLowerCase();
      if (enabledTagSet.has(lower) && !seen.has(lower)) {
        seen.add(lower);
        matched.push(t.name);
      }
    }
    if (matched.length === 0) {
      const text = actual.content.replace(/<[^>]+>/g, ' ');
      for (const tag of enabledTags) {
        const re = new RegExp(`#${tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        if (re.test(text) && !seen.has(tag)) {
          seen.add(tag);
          const display = followedTags.find((ft) => ft.name.toLowerCase() === tag)?.name ?? tag;
          matched.push(display);
        }
      }
    }
    if (matched.length > 0) {
      map.set(actual.id, matched);
    }
  }
  return map;
}

function runNewMatcher(
  statuses: ReadonlyArray<Status>,
  enabledTags: ReadonlyArray<string>,
  followedTags: ReadonlyArray<Tag>,
): Map<string, string[]> {
  const enabledTagSet = new Set(enabledTags);
  const displayMap = buildFollowedTagDisplayMap(followedTags);
  const combinedRe = buildEnabledTagsMatcher(enabledTags);
  return computeTopicTagsById(statuses, enabledTagSet, combinedRe, displayMap);
}

describe('TopicsView precompiled hashtag matcher and display map', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds followedTagDisplayMap keeping first-seen casing', () => {
    const followed = [
      makeTag('TypeScript'),
      makeTag('typescript'),
      makeTag('DevOps'),
      makeTag('RustLang'),
    ];
    const map = buildFollowedTagDisplayMap(followed);
    expect(map.get('typescript')).toBe('TypeScript');
    expect(map.get('devops')).toBe('DevOps');
    expect(map.get('rustlang')).toBe('RustLang');
    expect(map.size).toBe(3);
  });

  it('returns null matcher and empty map when enabledTags is empty', () => {
    const statuses = [
      makeStatus('s1', '<p>Hello #rust</p>', [{ name: 'rust' }]),
      makeStatus('s2', '<p>Hello #typescript</p>', []),
    ];
    const followed = [makeTag('Rust'), makeTag('TypeScript')];

    expect(buildEnabledTagsMatcher([])).toBeNull();
    const result = runNewMatcher(statuses, [], followed);
    const legacy = legacyTopicTagsById(statuses, [], followed);
    expect(result).toEqual(legacy);
    expect(result.size).toBe(0);
  });

  it('matches legacy behavior across actual.tags hits, HTML fallback, reblogs, duplicates, prefix overlaps, and regex-special chars', () => {
    const followedTags: Tag[] = [
      makeTag('Dev'),
      makeTag('DevOps'),
      makeTag('TypeScript'),
      makeTag('typescript'), // duplicate with different casing — first-seen wins
      makeTag('Node.js'),
      makeTag('A+B'),
      makeTag('Foo(Bar)'),
      makeTag('Test[1]'),
      makeTag('Dollar$1'),
      makeTag('Rust'),
    ];

    const enabledTags = [
      'dev',
      'devops',
      'typescript',
      'node.js',
      'a+b',
      'foo(bar)',
      'test[1]',
      'dollar$1',
      'rust',
      'unfollowedtag',
    ];

    const innerReblogged = makeStatus(
      'orig-reblog',
      '<p>Boosted fallback <a href="/tags/devops">#DEVOPS</a> and #dev</p>',
      [],
    );

    const statuses: Status[] = [
      // 1. Primary fast path via actual.tags (preserves actual.tags casing and skips fallback)
      makeStatus(
        'fast-path',
        '<p>Mentions #rust in HTML too</p>',
        [{ name: 'TypeScript' }, { name: 'TYPESCRIPT' }, { name: 'other' }],
      ),
      // 2. HTML fallback with case-insensitive duplicates and first-seen display casing
      makeStatus(
        'fallback-dups',
        '<p>Loving <span>#typescript</span> and <a href="#">#TYPESCRIPT</a>!</p>',
        [{ name: 'unrelated' }],
      ),
      // 3. Prefix-overlapping tags: #devops should match DevOps, not Dev; #developer should match neither
      makeStatus('prefix-devops', '<p>Shipping #devops pipelines</p>', []),
      makeStatus('prefix-dev', '<p>Happy #dev life</p>', []),
      makeStatus('prefix-nonmatch', '<p>Hiring a #developer today</p>', []),
      makeStatus('prefix-both', '<p>From #dev to #devops</p>', []),
      // 4. Reblog unwrapping (keyed by actual.id = 'orig-reblog')
      makeStatus('wrapper-boost', '', [], innerReblogged),
      // 5. Regex-special characters in tag names
      makeStatus(
        'special-chars',
        '<p>Using #node.js and #a+b and #dollar$1 today</p>',
        [],
      ),
      // 6. Regex-special non-match: nodeXjs must NOT match node.js (dot must be escaped)
      makeStatus('special-dot-escaped', '<p>Not matching #nodeXjs here</p>', []),
      // 7. Tag in enabledTags but absent from followedTags falls back to lowercased tag
      makeStatus('unfollowed-fallback', '<p>Check out #UnfollowedTag!</p>', []),
      // 8. Status with no hashtags at all
      makeStatus('no-tags', '<p>Just a regular post without hashes.</p>', []),
    ];

    const expected = legacyTopicTagsById(statuses, enabledTags, followedTags);
    const actual = runNewMatcher(statuses, enabledTags, followedTags);

    expect(Array.from(actual.keys()).sort()).toEqual(Array.from(expected.keys()).sort());
    for (const [id, expectedTags] of expected.entries()) {
      const actualTags = actual.get(id);
      expect(actualTags).toBeDefined();
      expect([...(actualTags ?? [])].sort()).toEqual([...expectedTags].sort());
    }

    // Explicit assertions on key cases
    expect(actual.get('fast-path')).toEqual(['TypeScript']);
    expect(actual.get('fallback-dups')).toEqual(['TypeScript']);
    expect(actual.get('prefix-devops')).toEqual(['DevOps']);
    expect(actual.get('prefix-dev')).toEqual(['Dev']);
    expect(actual.has('prefix-nonmatch')).toBe(false);
    expect(actual.get('prefix-both')).toEqual(['Dev', 'DevOps']);
    expect(actual.get('orig-reblog')).toEqual(['DevOps', 'Dev']);
    expect(actual.has('wrapper-boost')).toBe(false);
    expect(actual.get('special-chars')).toEqual(['Node.js', 'A+B', 'Dollar$1']);
    expect(actual.has('special-dot-escaped')).toBe(false);
    expect(actual.get('unfollowed-fallback')).toEqual(['unfollowedtag']);
    expect(actual.has('no-tags')).toBe(false);
  });

  it('compiles at most one RegExp across a multi-status, multi-tag dataset and meets the <5ms target for 500 statuses and 100 tags', () => {
    const tagCount = 100;
    const statusCount = 500;

    const followedTags: Tag[] = Array.from({ length: tagCount }, (_, i) =>
      makeTag(`TopicTag${i}`),
    );
    const enabledTags = followedTags.map((t) => t.name.toLowerCase());
    const statuses: Status[] = Array.from({ length: statusCount }, (_, i) =>
      makeStatus(
        `st-${i}`,
        `<p>Update ${i} discussing <a href="https://mastodon.example/tags/topictag${i % tagCount}">#topictag${i % tagCount}</a> and #topictag${(i + 7) % tagCount} in the wild.</p>`,
        [],
      ),
    );

    const OriginalRegExp = globalThis.RegExp;
    let regexpCompilations = 0;
    const CountingRegExp = new Proxy(OriginalRegExp, {
      construct(target, args, newTarget) {
        regexpCompilations += 1;
        return Reflect.construct(target, args, newTarget);
      },
      apply(target, thisArg, args) {
        regexpCompilations += 1;
        return Reflect.apply(target, thisArg, args);
      },
    });
    vi.stubGlobal('RegExp', CountingRegExp);

    const enabledTagSet = new Set(enabledTags);
    const displayMap = buildFollowedTagDisplayMap(followedTags);
    const combinedRe = buildEnabledTagsMatcher(enabledTags);
    const compilationsAfterBuild = regexpCompilations;
    expect(compilationsAfterBuild).toBe(1);

    const result = computeTopicTagsById(statuses, enabledTagSet, combinedRe, displayMap);
    expect(regexpCompilations).toBe(1);
    expect(result.size).toBe(statusCount);
    expect(result.get('st-0')).toEqual(['TopicTag0', 'TopicTag7']);
    expect(result.get('st-499')).toEqual(['TopicTag99', 'TopicTag6']);

    vi.unstubAllGlobals();

    // Benchmark 500 fallback statuses x 100 tags (warm up + median of 5 runs)
    computeTopicTagsById(statuses, enabledTagSet, combinedRe, displayMap);
    const samples: number[] = [];
    for (let run = 0; run < 5; run += 1) {
      const start = performance.now();
      const out = computeTopicTagsById(statuses, enabledTagSet, combinedRe, displayMap);
      const elapsed = performance.now() - start;
      expect(out.size).toBe(statusCount);
      samples.push(elapsed);
    }
    samples.sort((a, b) => a - b);
    const medianMs = samples[Math.floor(samples.length / 2)];
    expect(medianMs).toBeLessThan(5);
  });
});
