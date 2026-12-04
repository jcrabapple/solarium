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
  it('never puts a Boosts Carousel at the top and combines boosts across a batch into one carousel', () => {
    const statuses = [
      makeStatus('boost-1', { reblog: makeStatus('orig-1') }),
      makeStatus('boost-2', { reblog: makeStatus('orig-2') }),
      makeStatus('post-1'),
      makeStatus('boost-3', { reblog: makeStatus('orig-3') }),
      makeStatus('boost-4', { reblog: makeStatus('orig-4') }),
      makeStatus('post-2'),
      makeStatus('post-3'),
      makeStatus('post-4'),
      makeStatus('post-5'),
      makeStatus('post-6'),
    ];

    const entries = buildTimelineEntries(statuses, {
      groupBoosts: true,
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
    });

    // All 4 boosts merged into ONE carousel placed at least 3 original posts down
    const carousels = entries.filter((e) => e.type === 'boosts-carousel');
    expect(carousels).toHaveLength(1);
    if (carousels[0].type === 'boosts-carousel') {
      expect(carousels[0].items).toHaveLength(4);
    }
    const carouselIdx = entries.findIndex((e) => e.type === 'boosts-carousel');
    expect(carouselIdx).toBeGreaterThanOrEqual(3);
    expect(entries[0].type).toBe('status');
    expect(entries[1].type).toBe('status');
    expect(entries[2].type).toBe('status');
  });

  it('places the Boosts Carousel at the end of a batch when boosts exceed 75% (Phanpy rule)', () => {
    const statuses = [
      makeStatus('b1', { reblog: makeStatus('o1') }),
      makeStatus('b2', { reblog: makeStatus('o2') }),
      makeStatus('post-1'),
      makeStatus('b3', { reblog: makeStatus('o3') }),
      makeStatus('b4', { reblog: makeStatus('o4') }),
      makeStatus('b5', { reblog: makeStatus('o5') }),
    ];

    const entries = buildTimelineEntries(statuses, {
      groupBoosts: true,
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
    });

    expect(entries).toHaveLength(2);
    expect(entries[0].type).toBe('status');
    expect(entries[1].type).toBe('boosts-carousel');
  });

  it('leaves sparse non-consecutive boosts (<= 25%) inline without creating tiny carousels', () => {
    const statuses = [
      makeStatus('post-1'),
      makeStatus('b1', { reblog: makeStatus('o1') }),
      makeStatus('post-2'),
      makeStatus('post-3'),
      makeStatus('post-4'),
      makeStatus('b2', { reblog: makeStatus('o2') }),
      makeStatus('post-5'),
      makeStatus('post-6'),
      makeStatus('post-7'),
      makeStatus('post-8'),
    ];

    const entries = buildTimelineEntries(statuses, {
      groupBoosts: true,
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
    });

    expect(entries.some((e) => e.type === 'boosts-carousel')).toBe(false);
    expect(entries).toHaveLength(10);
  });

  it('deduplicates repeated boosts and sorts warned boosts to the end of the carousel', () => {
    const shared = makeStatus('orig-shared');
    const warned = makeStatus('orig-warned', {
      filtered: [
        {
          filter: { id: 'f1', title: 'Spoiler', context: ['home'], expires_at: null, filter_action: 'warn' },
        },
      ],
    });
    const clean = makeStatus('orig-clean');
    const statuses = [
      makeStatus('b1', { reblog: warned }),
      makeStatus('b2', { reblog: shared }),
      makeStatus('b3', { reblog: shared }),
      makeStatus('b4', { reblog: clean }),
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
      expect(entries[0].items).toHaveLength(3);
      expect(entries[0].items[2].reblog?.id).toBe('orig-warned');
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
