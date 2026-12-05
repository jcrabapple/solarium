import { describe, expect, it } from 'vitest';
import type { Account, Status } from '../api/types';
import {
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
});
