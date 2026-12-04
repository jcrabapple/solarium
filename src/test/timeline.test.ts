import { describe, expect, it } from 'vitest';
import type { Account, Status } from '../api/types';
import { buildTimelineEntries, getStatusFilterWarning } from '../utils/timeline';

const dummyAccount: Account = {
  id: 'u1',
  username: 'u1',
  acct: 'u1@example.social',
  display_name: 'User One',
  locked: false,
  bot: false,
  created_at: '2025-01-01T00:00:00Z',
  note: '',
  url: 'https://example.social/@u1',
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

function makeStatus(id: string, overrides: Partial<Status> = {}): Status {
  return {
    id,
    created_at: '2026-12-03T10:00:00Z',
    in_reply_to_id: null,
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
    account: dummyAccount,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    ...overrides,
  };
}

describe('buildTimelineEntries', () => {
  it('groups consecutive boosts into a Phanpy-style Boosts Carousel', () => {
    const original = makeStatus('orig');
    const statuses = [
      makeStatus('post-1'),
      makeStatus('boost-1', { reblog: original }),
      makeStatus('boost-2', { reblog: original }),
      makeStatus('post-2'),
    ];

    const entries = buildTimelineEntries(statuses, {
      groupBoosts: true,
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
    });

    expect(entries).toHaveLength(3);
    expect(entries[0].type).toBe('status');
    expect(entries[1].type).toBe('boosts-carousel');
    if (entries[1].type === 'boosts-carousel') {
      expect(entries[1].items).toHaveLength(2);
    }
    expect(entries[2].type).toBe('status');
  });

  it('drops server-hidden filtered posts and flags warn filters', () => {
    const hidden = makeStatus('hidden', {
      filtered: [
        {
          filter: { id: 'f1', title: 'Hidden', context: ['home'], expires_at: null, filter_action: 'hide' },
        },
      ],
    });
    const warned = makeStatus('warned', {
      filtered: [
        {
          filter: { id: 'f2', title: 'Spoiler Alert', context: ['home'], expires_at: null, filter_action: 'warn' },
        },
      ],
    });

    const entries = buildTimelineEntries([hidden, warned], {
      groupBoosts: false,
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
    });

    expect(entries).toHaveLength(1);
    expect(getStatusFilterWarning(warned)).toBe('Spoiler Alert');
  });
});
