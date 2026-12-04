import { describe, expect, it } from 'vitest';
import type { Account, Status } from '../api/types';
import { buildDescendantTree } from '../utils/thread';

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
