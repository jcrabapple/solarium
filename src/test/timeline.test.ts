import { describe, expect, it } from 'vitest';
import type { Account, Status } from '../api/types';
import {
  MAX_SINGLE_CHUNK,
  addStatusesToLoadedIndex,
  buildLoadedStatusIndex,
  buildTimelineEntries,
  buildTimelineEntriesFromPages,
  buildTimelinePageChunks,
  createMutableLoadedStatusIndex,
  filterStatusPages,
  filterVisibleQueuedStatuses,
  getStatusFilterWarning,
  isStatusInLoadedIndex,
  mapStatusPages,
  prependStatusesToPages,
  removeStatusIdFromLoadedIndex,
  snapshotLoadedStatusIndex,
} from '../utils/timeline';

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

  it('keeps Page 1 Boosts Carousel pinned in place and appends Page 2 strictly below it on load more', () => {
    // Page 1 has >75% boosts so its Boosts Carousel sits at the very bottom of Page 1
    const page1 = [
      makeStatus('p1-post-1'),
      makeStatus('p1-b1', { reblog: makeStatus('orig-1') }),
      makeStatus('p1-b2', { reblog: makeStatus('orig-2') }),
      makeStatus('p1-b3', { reblog: makeStatus('orig-3') }),
      makeStatus('p1-b4', { reblog: makeStatus('orig-4') }),
    ];

    const page2 = [
      makeStatus('p2-post-1'),
      makeStatus('p2-post-2'),
      makeStatus('p2-post-3'),
      makeStatus('p2-b1', { reblog: makeStatus('orig-1') }), // duplicate boost of orig-1 already in Page 1
      makeStatus('p2-b2', { reblog: makeStatus('orig-5') }),
      makeStatus('p2-b3', { reblog: makeStatus('orig-6') }),
    ];

    const opts = {
      groupBoosts: true,
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
    };

    const beforeLoadMore = buildTimelineEntriesFromPages([page1], opts);
    expect(beforeLoadMore).toHaveLength(2);
    expect(beforeLoadMore[0].type).toBe('status');
    expect(beforeLoadMore[1].type).toBe('boosts-carousel');

    const afterLoadMore = buildTimelineEntriesFromPages([page1, page2], opts);

    // Exact Page 1 entries (including its bottom Boosts Carousel & key!) stay completely unchanged at indices 0..1
    expect(afterLoadMore[0]).toEqual(beforeLoadMore[0]);
    expect(afterLoadMore[1]).toEqual(beforeLoadMore[1]);

    // Page 2 posts appear strictly AFTER Page 1's Boosts Carousel
    expect(afterLoadMore[2].type).toBe('status');
    if (afterLoadMore[2].type === 'status') {
      expect(afterLoadMore[2].status.id).toBe('p2-post-1');
    }

    // Duplicate boost of orig-1 from Page 2 is deduplicated against Page 1
    const page2Carousel = afterLoadMore.slice(2).find((e) => e.type === 'boosts-carousel');
    expect(page2Carousel).toBeDefined();
    if (page2Carousel?.type === 'boosts-carousel') {
      expect(page2Carousel.items.map((s) => s.reblog?.id)).toEqual(['orig-5', 'orig-6']);
    }
  });
});

describe('Set-indexed stream queue deduplication helpers', () => {
  it('buildLoadedStatusIndex indexes status IDs and reblog target IDs in one pass', () => {
    const loaded = [
      makeStatus('post-1'),
      makeStatus('boost-1', { reblog: makeStatus('orig-1') }),
      makeStatus('post-2'),
    ];

    const index = buildLoadedStatusIndex(loaded);
    expect(index.statusIds).toEqual(new Set(['post-1', 'boost-1', 'post-2']));
    expect(index.reblogTargetIds).toEqual(new Set(['orig-1']));
  });

  it('isStatusInLoadedIndex matches direct duplicates and boost targets while preserving the asymmetric non-boost rule', () => {
    const loaded = [
      makeStatus('post-1'),
      makeStatus('boost-1', { reblog: makeStatus('orig-boosted') }),
    ];
    const index = buildLoadedStatusIndex(loaded);

    // Direct duplicate status ID
    expect(isStatusInLoadedIndex(makeStatus('post-1'), index)).toBe(true);
    expect(isStatusInLoadedIndex(makeStatus('boost-1'), index)).toBe(true);

    // Incoming boost whose target is an already-loaded original post
    expect(isStatusInLoadedIndex(makeStatus('boost-2', { reblog: makeStatus('post-1') }), index)).toBe(true);

    // Incoming boost whose target is already the target of a loaded boost
    expect(isStatusInLoadedIndex(makeStatus('boost-3', { reblog: makeStatus('orig-boosted') }), index)).toBe(true);

    // Asymmetric rule: incoming non-boost post whose ID is only in reblogTargetIds is NOT matched
    expect(isStatusInLoadedIndex(makeStatus('orig-boosted'), index)).toBe(false);

    // Brand new original post and brand new boost
    expect(isStatusInLoadedIndex(makeStatus('post-new'), index)).toBe(false);
    expect(isStatusInLoadedIndex(makeStatus('boost-new', { reblog: makeStatus('orig-new') }), index)).toBe(false);
  });

  it('filterVisibleQueuedStatuses preserves newest-first order and applies deduplication and filter flags', () => {
    const loaded = [
      makeStatus('loaded-post'),
      makeStatus('loaded-boost', { reblog: makeStatus('loaded-boost-target') }),
    ];
    const loadedIndex = buildLoadedStatusIndex(loaded);

    const queued = [
      makeStatus('q-newest-media', {
        media_attachments: [
          {
            id: 'm1',
            type: 'image',
            url: 'https://example.social/m1.png',
            preview_url: 'https://example.social/m1.png',
            description: 'Test image',
          },
        ],
      }),
      makeStatus('q-reply', { in_reply_to_id: 'parent-1' }),
      makeStatus('q-boost-new', { reblog: makeStatus('orig-fresh') }),
      makeStatus('q-boost-dup-target', { reblog: makeStatus('loaded-boost-target') }),
      makeStatus('loaded-post'),
      makeStatus('q-hidden-filter', {
        filtered: [
          {
            filter: { id: 'f1', title: 'Hidden', context: ['home'], expires_at: null, filter_action: 'hide' },
          },
        ],
      }),
      makeStatus('q-oldest'),
    ];

    const defaultVisible = filterVisibleQueuedStatuses(queued, loadedIndex, {
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: false,
    });
    expect(defaultVisible.map((s) => s.id)).toEqual(['q-newest-media', 'q-reply', 'q-boost-new', 'q-oldest']);

    const noBoosts = filterVisibleQueuedStatuses(queued, loadedIndex, {
      hideBoosts: true,
      hideReplies: false,
      onlyMedia: false,
    });
    expect(noBoosts.map((s) => s.id)).toEqual(['q-newest-media', 'q-reply', 'q-oldest']);

    const noReplies = filterVisibleQueuedStatuses(queued, loadedIndex, {
      hideBoosts: false,
      hideReplies: true,
      onlyMedia: false,
    });
    expect(noReplies.map((s) => s.id)).toEqual(['q-newest-media', 'q-boost-new', 'q-oldest']);

    const onlyMedia = filterVisibleQueuedStatuses(queued, loadedIndex, {
      hideBoosts: false,
      hideReplies: false,
      onlyMedia: true,
    });
    expect(onlyMedia.map((s) => s.id)).toEqual(['q-newest-media']);
  });
});

describe('Incremental page caching, chunk splitting, and mutable LoadedStatusIndex', () => {
  const defaultOpts = {
    groupBoosts: true,
    hideBoosts: false,
    hideReplies: false,
    onlyMedia: false,
  };

  it('preserves BoostsCarousel items array references on page append and single-page updates', () => {
    const makeBoostPage = (pageNum: number): Status[] => [
      makeStatus(`p${pageNum}-post-1`),
      makeStatus(`p${pageNum}-post-2`),
      makeStatus(`p${pageNum}-post-3`),
      makeStatus(`p${pageNum}-b1`, { reblog: makeStatus(`p${pageNum}-orig-1`) }),
      makeStatus(`p${pageNum}-b2`, { reblog: makeStatus(`p${pageNum}-orig-2`) }),
      makeStatus(`p${pageNum}-b3`, { reblog: makeStatus(`p${pageNum}-orig-3`) }),
    ];

    const page1 = makeBoostPage(1);
    const page2 = makeBoostPage(2);
    const page3 = makeBoostPage(3);

    const beforeChunks = buildTimelinePageChunks([page1, page2], defaultOpts);
    const beforeCarousel1 = beforeChunks[0].entries.find((e) => e.type === 'boosts-carousel');
    const beforeCarousel2 = beforeChunks[1].entries.find((e) => e.type === 'boosts-carousel');
    expect(beforeCarousel1?.type).toBe('boosts-carousel');
    expect(beforeCarousel2?.type).toBe('boosts-carousel');

    // Appending page 3 keeps exact same entries & items references for pages 1 and 2
    const afterAppend = buildTimelinePageChunks([page1, page2, page3], defaultOpts);
    expect(afterAppend[0].entries).toBe(beforeChunks[0].entries);
    expect(afterAppend[1].entries).toBe(beforeChunks[1].entries);
    const afterCarousel1 = afterAppend[0].entries.find((e) => e.type === 'boosts-carousel');
    const afterCarousel2 = afterAppend[1].entries.find((e) => e.type === 'boosts-carousel');
    if (beforeCarousel1?.type === 'boosts-carousel' && afterCarousel1?.type === 'boosts-carousel') {
      expect(afterCarousel1.items).toBe(beforeCarousel1.items);
    }
    if (beforeCarousel2?.type === 'boosts-carousel' && afterCarousel2?.type === 'boosts-carousel') {
      expect(afterCarousel2.items).toBe(beforeCarousel2.items);
    }

    // Updating a single status in page 2 preserves page 1 and page 3 references
    const updatedPages = mapStatusPages([page1, page2, page3], (s) =>
      s.id === 'p2-post-1' ? { ...s, favourites_count: 1 } : s,
    );
    expect(updatedPages[0]).toBe(page1);
    expect(updatedPages[1]).not.toBe(page2);
    expect(updatedPages[2]).toBe(page3);

    const afterSingleUpdate = buildTimelinePageChunks(updatedPages, defaultOpts);
    expect(afterSingleUpdate[0].entries).toBe(afterAppend[0].entries);
    expect(afterSingleUpdate[2].entries).toBe(afterAppend[2].entries);
  });

  it('invalidates downstream page cache when an earlier page deletes a duplicate boost target', () => {
    const sharedOrig = makeStatus('shared-orig');
    const page1 = [
      makeStatus('p1-b1', { reblog: sharedOrig }),
      makeStatus('p1-b2', { reblog: makeStatus('p1-orig-2') }),
      makeStatus('p1-b3', { reblog: makeStatus('p1-orig-3') }),
    ];
    const page2 = [
      makeStatus('p2-b1', { reblog: sharedOrig }),
      makeStatus('p2-b2', { reblog: makeStatus('p2-orig-2') }),
      makeStatus('p2-b3', { reblog: makeStatus('p2-orig-3') }),
    ];

    const initial = buildTimelineEntriesFromPages([page1, page2], defaultOpts);
    const initialCarousels = initial.filter((e) => e.type === 'boosts-carousel');
    expect(initialCarousels).toHaveLength(2);
    if (initialCarousels[1].type === 'boosts-carousel') {
      expect(initialCarousels[1].items.map((s) => s.reblog?.id)).toEqual(['p2-orig-2', 'p2-orig-3']);
    }

    // Delete p1-b1 from page 1 -> shared-orig should now appear in page 2's carousel
    const { pages: afterDelete } = filterStatusPages([page1, page2], (s) => s.id !== 'p1-b1');
    expect(afterDelete[1]).toBe(page2); // page 2 array ref unchanged
    const rebuilt = buildTimelineEntriesFromPages(afterDelete, defaultOpts);
    const rebuiltCarousels = rebuilt.filter((e) => e.type === 'boosts-carousel');
    expect(rebuiltCarousels).toHaveLength(2);
    if (rebuiltCarousels[1].type === 'boosts-carousel') {
      expect(rebuiltCarousels[1].items.map((s) => s.reblog?.id)).toEqual([
        'shared-orig',
        'p2-orig-2',
        'p2-orig-3',
      ]);
    }
  });

  it('splits pages[0] when prepended statuses exceed MAX_SINGLE_CHUNK (35)', () => {
    let pages: Status[][] = [Array.from({ length: 30 }, (_, i) => makeStatus(`init-${i}`))];
    for (let i = 0; i < 10; i += 1) {
      pages = prependStatusesToPages(pages, [makeStatus(`stream-${i}`)], MAX_SINGLE_CHUNK);
    }
    expect(pages.length).toBe(2);
    expect(pages[0].length).toBe(5);
    expect(pages[1].length).toBe(MAX_SINGLE_CHUNK);
    expect(pages.every((p) => p.length <= MAX_SINGLE_CHUNK)).toBe(true);
  });

  it('maintains MutableLoadedStatusIndex incrementally across add and delete including boost wrappers', () => {
    const orig = makeStatus('orig-1');
    const boost = makeStatus('boost-1', { reblog: orig });
    const post = makeStatus('post-2');
    const index = createMutableLoadedStatusIndex([post]);

    expect(addStatusesToLoadedIndex(index, [boost])).toBe(true);
    expect(isStatusInLoadedIndex(makeStatus('boost-dup', { reblog: orig }), index)).toBe(true);

    // Deleting the target ID removes both the target and its wrapper boost
    expect(removeStatusIdFromLoadedIndex(index, 'orig-1')).toBe(true);
    expect(index.statusIds.has('boost-1')).toBe(false);
    expect(index.reblogTargetIds.has('orig-1')).toBe(false);
    expect(isStatusInLoadedIndex(makeStatus('boost-dup', { reblog: orig }), index)).toBe(false);
    expect(index.statusIds.has('post-2')).toBe(true);
  });

  it('snapshots LoadedStatusIndex sets as independent copies', () => {
    const index = createMutableLoadedStatusIndex([makeStatus('post-1')]);
    const snapshot = snapshotLoadedStatusIndex(index);

    expect(snapshot.statusIds).not.toBe(index.statusIds);
    expect(snapshot.reblogTargetIds).not.toBe(index.reblogTargetIds);
    expect(Array.from(snapshot.statusIds)).toEqual(['post-1']);

    index.statusIds.add('post-2');
    index.reblogTargetIds.add('reblog-2');
    expect(snapshot.statusIds.has('post-2')).toBe(false);
    expect(snapshot.reblogTargetIds.has('reblog-2')).toBe(false);
  });
});

