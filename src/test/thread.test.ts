import { afterEach, describe, expect, it, vi } from 'vitest';
import { RestMastodonClient } from '../api/client';
import type { Account, Status } from '../api/types';
import {
  MAX_REMOTE_CONTEXT_ANCESTORS,
  MAX_REMOTE_CONTEXT_DESCENDANTS,
  buildDescendantTree,
  extractUnrolledThread,
  mergeRemoteContext,
  parseRemoteStatusRef,
} from '../utils/thread';

function makeAccount(id: string): Account {
  return {
    id,
    username: id,
    acct: `${id}@example.social`,
    display_name: id.toUpperCase(),
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '',
    url: `https://example.social/@${id}`,
    avatar: '',
    avatar_static: '',
    header: '',
    header_static: '',
    followers_count: 1,
    following_count: 1,
    statuses_count: 1,
    emojis: [],
    fields: [],
  };
}

function makeStatus(id: string, authorId: string, inReplyToId: string | null, mins: number): Status {
  return {
    id,
    created_at: new Date(Date.UTC(2026, 11, 4, 10, mins)).toISOString(),
    in_reply_to_id: inReplyToId,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://example.social/${id}`,
    url: `https://example.social/${id}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    content: `<p>${id}</p>`,
    reblog: null,
    account: makeAccount(authorId),
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };
}

describe('buildDescendantTree', () => {
  it('organizes flat Mastodon descendants into nested parent-child branches with counts', () => {
    const root = makeStatus('root', 'alice', null, 0);
    const r1 = makeStatus('r1', 'bob', 'root', 1);
    const r2 = makeStatus('r2', 'carol', 'root', 2);
    const r1a = makeStatus('r1a', 'alice', 'r1', 3);
    const r1b = makeStatus('r1b', 'dave', 'r1a', 4);

    // Intentionally pass out of order to verify chronological sibling sorting & tree linking
    const tree = buildDescendantTree(root, [r1b, r2, r1a, r1]);

    expect(tree).toHaveLength(2);
    expect(tree[0].status.id).toBe('r1');
    expect(tree[0].parent?.id).toBe('root');
    expect(tree[0].descendantCount).toBe(2);
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].status.id).toBe('r1a');
    expect(tree[0].children[0].parent?.id).toBe('r1');
    expect(tree[0].children[0].children[0].status.id).toBe('r1b');
    expect(tree[0].children[0].children[0].parent?.id).toBe('r1a');

    expect(tree[1].status.id).toBe('r2');
    expect(tree[1].parent?.id).toBe('root');
    expect(tree[1].descendantCount).toBe(0);
  });

  it('detects linear self-continuations without adding unnecessary extra nesting depth', () => {
    const root = makeStatus('root', 'alice', null, 0);
    const r1 = makeStatus('r1', 'bob', 'root', 1);
    const r2 = makeStatus('r2', 'bob', 'r1', 2);

    const tree = buildDescendantTree(root, [r1, r2]);
    expect(tree[0].children[0].isSelfContinuation).toBe(true);
    expect(tree[0].children[0].depth).toBe(2);
  });

  it('skips descendants matching root.id and duplicate status IDs forming cycles', () => {
    const root = makeStatus('root', 'alice', null, 0);
    const rootCopy = makeStatus('root', 'alice', 'root', 1);
    const r1 = makeStatus('r1', 'bob', 'root', 2);
    const r1SelfCycle = makeStatus('r1', 'bob', 'r1', 3);

    const tree = buildDescendantTree(root, [rootCopy, r1, r1SelfCycle]);
    expect(tree).toHaveLength(1);
    expect(tree[0].status.id).toBe('r1');
    expect(tree[0].children).toHaveLength(0);
    expect(tree[0].descendantCount).toBe(0);
  });

  it('handles direct self-replies and multi-node reply cycles without infinite recursion', () => {
    const root = makeStatus('root', 'alice', null, 0);

    // Direct self-reply
    const selfReply = makeStatus('self-1', 'bob', 'self-1', 1);
    const selfTree = buildDescendantTree(root, [selfReply]);
    expect(selfTree).toHaveLength(1);
    expect(selfTree[0].status.id).toBe('self-1');
    expect(selfTree[0].children).toHaveLength(0);

    // Two-node cycle A -> B -> A (detached from root)
    const a = makeStatus('a', 'bob', 'b', 1);
    const b = makeStatus('b', 'carol', 'a', 2);
    const detachedCycleTree = buildDescendantTree(root, [a, b]);
    expect(detachedCycleTree).toEqual([]);

    // Multi-node cycle reachable via duplicate IDs: root -> a -> b -> a
    const aFromRoot = makeStatus('a', 'bob', 'root', 1);
    const bFromA = makeStatus('b', 'carol', 'a', 2);
    const aFromB = makeStatus('a', 'bob', 'b', 3);
    const reachableCycleTree = buildDescendantTree(root, [aFromRoot, bFromA, aFromB]);
    expect(reachableCycleTree).toHaveLength(1);
    expect(reachableCycleTree[0].status.id).toBe('a');
    expect(reachableCycleTree[0].children).toHaveLength(1);
    expect(reachableCycleTree[0].children[0].status.id).toBe('b');
    expect(reachableCycleTree[0].children[0].children).toHaveLength(0);
  });

  it('caps recursion depth on very deep linear chains (including same-author self-continuations)', () => {
    const root = makeStatus('root', 'alice', null, 0);

    // Deep alternating-author chain
    const alternatingChain: Status[] = [];
    let prevId = 'root';
    for (let i = 1; i <= 500; i += 1) {
      const id = `alt-${i}`;
      alternatingChain.push(makeStatus(id, i % 2 === 0 ? 'alice' : 'bob', prevId, i));
      prevId = id;
    }
    const altTree = buildDescendantTree(root, alternatingChain);
    expect(altTree).toHaveLength(1);
    expect(altTree[0].descendantCount).toBeLessThan(500);
    expect(altTree[0].descendantCount).toBeGreaterThan(0);

    // Deep same-author self-continuation chain (logical depth stays 2, recursion depth must still cap)
    const selfChain: Status[] = [];
    prevId = 'root';
    for (let i = 1; i <= 500; i += 1) {
      const id = `self-${i}`;
      selfChain.push(makeStatus(id, 'bob', prevId, i));
      prevId = id;
    }
    const selfTree = buildDescendantTree(root, selfChain);
    expect(selfTree).toHaveLength(1);
    expect(selfTree[0].descendantCount).toBeLessThan(500);
    expect(selfTree[0].descendantCount).toBeGreaterThan(0);
  });
});

describe('parseRemoteStatusRef & mergeRemoteContext', () => {
  it('extracts remote origin host & status ID only when host differs from home instance', () => {
    const remoteRef = parseRemoteStatusRef(
      { url: 'https://hachyderm.io/@alice/113456789', uri: 'https://hachyderm.io/users/alice/statuses/113456789' },
      'dmv.community',
    );
    expect(remoteRef).toEqual({
      host: 'hachyderm.io',
      remoteId: '113456789',
      originalUrl: 'https://hachyderm.io/@alice/113456789',
    });

    const localRef = parseRemoteStatusRef(
      { url: 'https://dmv.community/@jason/999', uri: 'https://dmv.community/users/jason/statuses/999' },
      'dmv.community',
    );
    expect(localRef).toBeNull();
  });

  it('deduplicates by URI, normalizes remote handles, and remaps parent IDs into local tree', () => {
    const root = makeStatus('local-root', 'alice', null, 0);
    root.uri = 'https://remote.social/users/alice/statuses/500';
    root.url = 'https://remote.social/@alice/500';

    const localReply = makeStatus('local-r1', 'bob', 'local-root', 1);
    localReply.uri = 'https://other.social/users/bob/statuses/701';
    localReply.url = 'https://other.social/@bob/701';

    // Remote server returns duplicate of localReply + a missing reply to root + a missing child of localReply
    const dupReply = makeStatus('rem-701', 'bob', '500', 1);
    dupReply.uri = localReply.uri;
    dupReply.url = localReply.url;

    const missingSelf = makeStatus('rem-501', 'alice', '500', 2);
    missingSelf.uri = 'https://remote.social/users/alice/statuses/501';
    missingSelf.url = 'https://remote.social/@alice/501';
    missingSelf.account.acct = 'alice'; // bare local handle on remote server

    const missingNested = makeStatus('rem-702', 'carol', 'rem-701', 3);
    missingNested.uri = 'https://remote.social/users/carol/statuses/702';
    missingNested.url = 'https://remote.social/@carol/702';

    const merged = mergeRemoteContext(
      root,
      { ancestors: [], descendants: [localReply] },
      { ancestors: [], descendants: [dupReply, missingSelf, missingNested] },
      'remote.social',
      '500',
    );

    expect(merged.addedAncestors).toBe(0);
    expect(merged.addedDescendants).toBe(2);
    expect(merged.context.descendants).toHaveLength(3);

    const addedSelf = merged.context.descendants.find((s) => s.uri === missingSelf.uri)!;
    expect(addedSelf.id).toBe('remote:remote.social:rem-501');
    expect(addedSelf.in_reply_to_id).toBe('local-root');
    expect(addedSelf.account.acct).toBe('alice@remote.social');

    const addedNested = merged.context.descendants.find((s) => s.uri === missingNested.uri)!;
    expect(addedNested.in_reply_to_id).toBe('local-r1');
  });

  it('deduplicates remote statuses with duplicate IDs and distinct URIs so buildDescendantTree cannot cycle', () => {
    const root = makeStatus('local-root', 'alice', null, 0);
    root.uri = 'https://remote.example/notes/999';
    root.url = 'https://remote.example/@alice/999';

    const marker1 = makeStatus('cycle-1', 'bob', '999', 1);
    marker1.uri = 'https://remote.example/notes/marker-1';
    marker1.url = 'https://remote.example/@bob/marker-1';
    marker1.content = '<p>marker 1</p>';

    const marker2 = makeStatus('cycle-1', 'bob', 'cycle-1', 2);
    marker2.uri = 'https://remote.example/notes/marker-2';
    marker2.url = 'https://remote.example/@bob/marker-2';
    marker2.content = '<p>marker 2</p>';

    const merged = mergeRemoteContext(
      root,
      { ancestors: [], descendants: [] },
      { ancestors: [], descendants: [marker1, marker2] },
      'remote.example',
      '999',
    );

    expect(merged.addedDescendants).toBe(1);
    expect(merged.context.descendants).toHaveLength(1);
    expect(merged.context.descendants[0].id).toBe('remote:remote.example:cycle-1');
    expect(merged.context.descendants[0].in_reply_to_id).toBe('local-root');

    const tree = buildDescendantTree(root, merged.context.descendants);
    expect(tree).toHaveLength(1);
    expect(tree[0].status.id).toBe('remote:remote.example:cycle-1');
    expect(tree[0].children).toHaveLength(0);
  });

  it('skips remote ancestors and descendants whose canonical ID matches root or an existing local status', () => {
    const root = makeStatus('local-root', 'alice', null, 0);
    root.uri = 'https://remote.example/notes/999';

    const spoofedRoot = makeStatus('999', 'eve', null, 1);
    spoofedRoot.uri = 'https://remote.example/notes/spoofed-root';
    spoofedRoot.url = 'https://remote.example/@eve/spoofed-root';

    const dupAncestor1 = makeStatus('anc-1', 'bob', null, 0);
    dupAncestor1.uri = 'https://remote.example/notes/anc-1a';
    dupAncestor1.url = 'https://remote.example/@bob/anc-1a';

    const dupAncestor2 = makeStatus('anc-1', 'bob', null, 1);
    dupAncestor2.uri = 'https://remote.example/notes/anc-1b';
    dupAncestor2.url = 'https://remote.example/@bob/anc-1b';

    const merged = mergeRemoteContext(
      root,
      { ancestors: [], descendants: [] },
      { ancestors: [dupAncestor1, dupAncestor2], descendants: [spoofedRoot] },
      'remote.example',
      '999',
    );

    expect(merged.addedAncestors).toBe(1);
    expect(merged.addedDescendants).toBe(0);
    expect(merged.context.ancestors).toHaveLength(1);
    expect(merged.context.descendants).toHaveLength(0);
  });

  it('caps oversized remote ancestors and descendants while keeping statuses closest to root and parent links intact', () => {
    const root = makeStatus('local-root', 'alice', null, 10_000);
    root.uri = 'https://remote.example/notes/root';
    root.url = 'https://remote.example/@alice/root';

    const totalAncestors = MAX_REMOTE_CONTEXT_ANCESTORS + 50;
    const remoteAncestors: Status[] = Array.from({ length: totalAncestors }, (_, i) => {
      const st = makeStatus(`anc-${i}`, 'alice', i === 0 ? null : `anc-${i - 1}`, i);
      st.uri = `https://remote.example/notes/anc-${i}`;
      st.url = `https://remote.example/@alice/anc-${i}`;
      return st;
    });

    const totalDescendants = MAX_REMOTE_CONTEXT_DESCENDANTS + 120;
    const remoteDescendants: Status[] = Array.from({ length: totalDescendants }, (_, i) => {
      const st = makeStatus(`desc-${i}`, 'alice', i === 0 ? 'remote-root' : `desc-${i - 1}`, 10_001 + i);
      st.uri = `https://remote.example/notes/desc-${i}`;
      st.url = `https://remote.example/@alice/desc-${i}`;
      return st;
    });

    const merged = mergeRemoteContext(
      root,
      { ancestors: [], descendants: [] },
      { ancestors: remoteAncestors, descendants: remoteDescendants },
      'remote.example',
      'remote-root',
    );

    expect(merged.addedAncestors).toBe(MAX_REMOTE_CONTEXT_ANCESTORS);
    expect(merged.addedDescendants).toBe(MAX_REMOTE_CONTEXT_DESCENDANTS);
    expect(merged.context.ancestors).toHaveLength(MAX_REMOTE_CONTEXT_ANCESTORS);
    expect(merged.context.descendants).toHaveLength(MAX_REMOTE_CONTEXT_DESCENDANTS);

    // Keeps the tail of ancestors (closest to root) in chronological order
    expect(merged.context.ancestors[0].id).toBe(`remote:remote.example:anc-${totalAncestors - MAX_REMOTE_CONTEXT_ANCESTORS}`);
    expect(merged.context.ancestors[MAX_REMOTE_CONTEXT_ANCESTORS - 1].id).toBe(
      `remote:remote.example:anc-${totalAncestors - 1}`,
    );

    // Keeps the head of descendants (closest to root) with intact parent remapping
    expect(merged.context.descendants[0].id).toBe('remote:remote.example:desc-0');
    expect(merged.context.descendants[0].in_reply_to_id).toBe('local-root');
    expect(merged.context.descendants[1].in_reply_to_id).toBe('remote:remote.example:desc-0');
    expect(merged.context.descendants[MAX_REMOTE_CONTEXT_DESCENDANTS - 1].id).toBe(
      `remote:remote.example:desc-${MAX_REMOTE_CONTEXT_DESCENDANTS - 1}`,
    );
  });
});

describe('RestMastodonClient.fetchRemoteContext capping', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('caps oversized remote ancestors (keeping tail) and descendants (keeping head)', async () => {
    const totalAncestors = MAX_REMOTE_CONTEXT_ANCESTORS + 40;
    const totalDescendants = MAX_REMOTE_CONTEXT_DESCENDANTS + 75;
    const rawAncestors = Array.from({ length: totalAncestors }, (_, i) =>
      makeStatus(`a-${i}`, 'alice', i === 0 ? null : `a-${i - 1}`, i),
    );
    const rawDescendants = Array.from({ length: totalDescendants }, (_, i) =>
      makeStatus(`d-${i}`, 'alice', i === 0 ? 'root' : `d-${i - 1}`, totalAncestors + i + 1),
    );

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ancestors: rawAncestors, descendants: rawDescendants }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as unknown as typeof fetch;

    const client = new RestMastodonClient('mastodon.social', null);
    const ctx = await client.fetchRemoteContext('remote.example', 'root');

    expect(ctx.ancestors).toHaveLength(MAX_REMOTE_CONTEXT_ANCESTORS);
    expect(ctx.ancestors[0].id).toBe(`a-${totalAncestors - MAX_REMOTE_CONTEXT_ANCESTORS}`);
    expect(ctx.ancestors[ctx.ancestors.length - 1].id).toBe(`a-${totalAncestors - 1}`);

    expect(ctx.descendants).toHaveLength(MAX_REMOTE_CONTEXT_DESCENDANTS);
    expect(ctx.descendants[0].id).toBe('d-0');
    expect(ctx.descendants[ctx.descendants.length - 1].id).toBe(
      `d-${MAX_REMOTE_CONTEXT_DESCENDANTS - 1}`,
    );
  });
});

describe('extractUnrolledThread', () => {
  it('unrolls contiguous self-replies in order while counting other replies separately', () => {
    const p1 = makeStatus('p1', 'alice', null, 0);
    const p2 = makeStatus('p2', 'alice', 'p1', 1);
    const p3 = makeStatus('p3', 'alice', 'p2', 2);
    const bobReply = makeStatus('b1', 'bob', 'p1', 3);
    const carolReply = makeStatus('c1', 'carol', 'p2', 4);

    // Works when focused on the middle post (p2)
    const unrolled = extractUnrolledThread(p2, [p1], [p3, bobReply, carolReply]);
    expect(unrolled.author.id).toBe('alice');
    expect(unrolled.posts.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(unrolled.otherRepliesCount).toBe(2);
    expect(unrolled.estimatedMinutes).toBeGreaterThanOrEqual(1);
  });

  it('preserves chronological pre-order traversal on branching same-author replies and handles cycles', () => {
    const p1 = makeStatus('p1', 'alice', null, 0);
    const p2a = makeStatus('p2a', 'alice', 'p1', 1);
    const p2b = makeStatus('p2b', 'alice', 'p1', 2);
    const p2a1 = makeStatus('p2a1', 'alice', 'p2a', 3);
    const p2b1 = makeStatus('p2b1', 'alice', 'p2b', 4);

    const branched = extractUnrolledThread(p1, [], [p2b1, p2b, p2a1, p2a]);
    expect(branched.posts.map((p) => p.id)).toEqual(['p1', 'p2a', 'p2a1', 'p2b', 'p2b1']);

    // Circular in_reply_to_id links should terminate cleanly without duplicates
    const c1 = makeStatus('c1', 'alice', 'c2', 0);
    const c2 = makeStatus('c2', 'alice', 'c1', 1);
    const cyclic = extractUnrolledThread(c1, [], [c2]);
    expect(cyclic.posts.map((p) => p.id)).toEqual(['c2', 'c1']);
  });

  it('handles a 15,000-node same-author chain through mergeRemoteContext and extractUnrolledThread without RangeError', () => {
    const focused = makeStatus('s-0', 'alice', null, 0);
    focused.uri = 'https://remote.example.invalid/notes/s-0';
    focused.url = 'https://remote.example.invalid/@alice/s-0';

    const remoteDescendants = Array.from({ length: 15_000 }, (_, i) => {
      const st = makeStatus(`s-${i + 1}`, 'alice', `s-${i}`, i + 1);
      st.uri = `https://remote.example.invalid/notes/s-${i + 1}`;
      st.url = `https://remote.example.invalid/@alice/s-${i + 1}`;
      return st;
    });

    const merged = mergeRemoteContext(
      focused,
      { ancestors: [], descendants: [] },
      { ancestors: [], descendants: remoteDescendants },
      'remote.example.invalid',
      's-0',
    );

    expect(merged.context.descendants).toHaveLength(MAX_REMOTE_CONTEXT_DESCENDANTS);

    const unrolledMerged = extractUnrolledThread(
      focused,
      merged.context.ancestors,
      merged.context.descendants,
    );
    expect(unrolledMerged.posts).toHaveLength(MAX_REMOTE_CONTEXT_DESCENDANTS + 1);
    expect(unrolledMerged.posts[0].id).toBe('s-0');
    expect(unrolledMerged.posts[1].id).toBe('remote:remote.example.invalid:s-1');
    expect(unrolledMerged.posts[MAX_REMOTE_CONTEXT_DESCENDANTS].id).toBe(
      `remote:remote.example.invalid:s-${MAX_REMOTE_CONTEXT_DESCENDANTS}`,
    );

    // Also verify extractUnrolledThread directly on a raw 15,000-node same-author chain
    const unrolledDirect = extractUnrolledThread(focused, [], remoteDescendants);
    expect(unrolledDirect.posts).toHaveLength(15_001);
    expect(unrolledDirect.posts[0].id).toBe('s-0');
    expect(unrolledDirect.posts[1].id).toBe('s-1');
    expect(unrolledDirect.posts[15_000].id).toBe('s-15000');
  });
});
