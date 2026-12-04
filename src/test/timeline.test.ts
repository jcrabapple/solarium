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
  it('combines nearby boosts across intervening posts into a single rich Boosts Carousel', () => {
    const statuses = [
      makeStatus('boost-1', { reblog: makeStatus('orig-1') }),
      makeStatus('boost-2', { reblog: makeStatus('orig-2') }),
      makeStatus('post-1'),
      makeStatus('boost-3', { reblog: makeStatus('orig-3') }),
      makeStatus('boost-4', { reblog: makeStatus('orig-4') }),
      makeStatus('post-2'),
    ];

    const entries = buildTimelineEntries(statuses, {
      groupBoosts: true,
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
    });

    // Should merge all 4 boosts into ONE carousel anchored at the position of the first boost
    expect(entries).toHaveLength(3);
    expect(entries[0].type).toBe('boosts-carousel');
    if (entries[0].type === 'boosts-carousel') {
      expect(entries[0].items).toHaveLength(4);
    }
    expect(entries[1].type).toBe('status');
    expect(entries[2].type).toBe('status');
  });

  it('deduplicates repeated boosts of the same post inside a carousel', () => {
    const shared = makeStatus('orig-shared');
    const other = makeStatus('orig-other');
    const statuses = [
      makeStatus('b1', { reblog: shared }),
      makeStatus('b2', { reblog: shared }),
      makeStatus('b3', { reblog: other }),
    ];

    const entries = buildTimelineEntries(statuses, {
      groupBoosts: true,
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
    });

    expect(entries).toHaveLength(1);
    expect(entries[0].type).toBe('boosts-carousel');
    if (entries[0].type === 'boosts-carousel') {
      expect(entries[0].items).toHaveLength(2);
    }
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
