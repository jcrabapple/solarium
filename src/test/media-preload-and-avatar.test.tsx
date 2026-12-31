import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type {
  Account,
  GroupedNotificationsResults,
  MediaAttachment,
  Status,
} from '../api/types';
import { DemoMastodonClient } from '../api/mockClient';
import { AppProvider, useApp, useAppActions } from '../state/AppContext';
import { Avatar } from '../components/Avatar';
import { MediaGrid } from '../components/MediaGrid';
import { MediaLightbox } from '../components/MediaLightbox';
import { TimelineView } from '../components/TimelineView';
import { NotificationsView } from '../components/NotificationsView';

interface ObserverRecord {
  observer: IntersectionObserver;
  callback: IntersectionObserverCallback;
  options?: IntersectionObserverInit;
  elements: Set<Element>;
  disconnected: boolean;
}

function installMockIntersectionObserver() {
  const OriginalIO = globalThis.IntersectionObserver;
  const records: ObserverRecord[] = [];

  class MockIntersectionObserver implements IntersectionObserver {
    readonly root: Element | Document | null = null;
    readonly rootMargin: string;
    readonly thresholds: ReadonlyArray<number> = [0];
    private readonly record: ObserverRecord;

    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      this.rootMargin = options?.rootMargin ?? '0px';
      this.record = {
        observer: this,
        callback,
        options,
        elements: new Set<Element>(),
        disconnected: false,
      };
      records.push(this.record);
    }

    observe(target: Element): void {
      this.record.elements.add(target);
    }

    unobserve(target: Element): void {
      this.record.elements.delete(target);
    }

    disconnect(): void {
      this.record.disconnected = true;
      this.record.elements.clear();
    }

    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }

  globalThis.IntersectionObserver =
    MockIntersectionObserver as unknown as typeof IntersectionObserver;

  return {
    records,
    trigger(target: Element, isIntersecting: boolean) {
      for (const rec of records) {
        if (!rec.disconnected && rec.elements.has(target)) {
          rec.callback(
            [{ target, isIntersecting } as IntersectionObserverEntry],
            rec.observer,
          );
        }
      }
    },
    restore() {
      globalThis.IntersectionObserver = OriginalIO;
    },
  };
}

function makeAccount(idx: number): Account {
  return {
    id: `acc-${idx}`,
    username: `user${idx}`,
    acct: `user${idx}@solarium.demo`,
    display_name: `User ${idx}`,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '',
    url: `https://solarium.demo/@user${idx}`,
    avatar: `https://solarium.demo/avatars/${idx}.png`,
    avatar_static: `https://solarium.demo/avatars/${idx}.png`,
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 10,
    statuses_count: 5,
    emojis: [],
    fields: [],
  };
}

function makeStatus(idx: number, extra: Partial<Status> = {}): Status {
  return {
    id: `st-${idx}`,
    created_at: new Date(Date.UTC(2026, 0, 1, 12, 0, 0) - idx * 60_000).toISOString(),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://solarium.demo/statuses/${idx}`,
    url: `https://solarium.demo/@user${idx}/${idx}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    quotes_count: 0,
    favourited: false,
    reblogged: false,
    muted: false,
    bookmarked: false,
    content: `<p>Post number ${idx}</p>`,
    edited_at: null,
    reblog: null,
    account: makeAccount(idx),
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    quote: null,
    ...extra,
  };
}

const PrefsToggleHarness: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { updatePrefs } = useAppActions();
  return (
    <>
      <button type="button" onClick={() => updatePrefs({ autoplayGifs: false })}>
        Disable GIF autoplay
      </button>
      <button type="button" onClick={() => updatePrefs({ autoplayGifs: true })}>
        Enable GIF autoplay
      </button>
      {children}
    </>
  );
};

describe('MediaGrid preload controls and viewport-gated GIF playback', () => {
  let playSpy: ReturnType<typeof vi.spyOn>;
  let pauseSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    localStorage.clear();
    playSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockImplementation(() => Promise.resolve());
    pauseSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => {});
  });

  afterEach(() => {
    playSpy.mockRestore();
    pauseSpy.mockRestore();
    localStorage.clear();
  });

  it('sets preload="none" on video and audio elements and preserves video poster', () => {
    const attachments: MediaAttachment[] = [
      {
        id: 'vid-1',
        type: 'video',
        url: 'https://cdn.example.invalid/clip.mp4',
        preview_url: 'https://cdn.example.invalid/clip-poster.jpg',
        description: 'Sample video clip',
      },
      {
        id: 'aud-1',
        type: 'audio',
        url: 'https://cdn.example.invalid/sound.mp3',
        preview_url: null,
        description: 'Sample audio clip',
      },
    ];

    const { container } = render(
      <AppProvider>
        <MediaGrid attachments={attachments} />
      </AppProvider>,
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    expect(video).not.toBeNull();
    expect(video).toHaveAttribute('preload', 'none');
    expect(video).toHaveAttribute('poster', 'https://cdn.example.invalid/clip-poster.jpg');
    expect(video).not.toHaveAttribute('autoplay');

    const audio = container.querySelector('audio') as HTMLAudioElement;
    expect(audio).not.toBeNull();
    expect(audio).toHaveAttribute('preload', 'none');
    expect(playSpy).not.toHaveBeenCalled();
  });

  it('gates gifv playback on viewport visibility, catches rejected play(), pauses on exit, and cleans up observer', async () => {
    const io = installMockIntersectionObserver();
    try {
      const attachments: MediaAttachment[] = [
        {
          id: 'gif-1',
          type: 'gifv',
          url: 'https://cdn.example.invalid/loop1.mp4',
          preview_url: 'https://cdn.example.invalid/loop1.jpg',
          description: 'Animated loop one',
        },
        {
          id: 'gif-2',
          type: 'gifv',
          url: 'https://cdn.example.invalid/loop2.mp4',
          preview_url: 'https://cdn.example.invalid/loop2.jpg',
          description: 'Animated loop two',
        },
      ];

      const { container, unmount } = render(
        <AppProvider>
          <MediaGrid attachments={attachments} />
        </AppProvider>,
      );

      const videos = Array.from(container.querySelectorAll('video')) as HTMLVideoElement[];
      expect(videos).toHaveLength(2);
      for (const v of videos) {
        expect(v).toHaveAttribute('preload', 'none');
        expect(v).not.toHaveAttribute('autoplay');
        expect(v.loop).toBe(true);
        expect(v.muted).toBe(true);
      }

      // Off-screen initially: play() must not be called
      expect(playSpy).not.toHaveBeenCalled();

      // Shared observer pools both gifv elements under one IntersectionObserver instance
      expect(io.records).toHaveLength(1);
      expect(io.records[0].elements.size).toBe(2);

      // Entering viewport starts playback
      act(() => {
        io.trigger(videos[0], true);
      });
      expect(playSpy).toHaveBeenCalledTimes(1);

      // Rejected autoplay promise is caught safely without throwing
      playSpy.mockImplementationOnce(() =>
        Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError')),
      );
      act(() => {
        io.trigger(videos[1], true);
      });
      expect(playSpy).toHaveBeenCalledTimes(2);
      await Promise.resolve();

      // Leaving viewport pauses playback
      act(() => {
        io.trigger(videos[0], false);
      });
      expect(pauseSpy).toHaveBeenCalledTimes(1);

      // Unmounting all gifv elements unsubscribes and disconnects the shared observer
      unmount();
      expect(io.records[0].elements.size).toBe(0);
      expect(io.records[0].disconnected).toBe(true);
    } finally {
      io.restore();
    }
  });

  it('never calls play() when prefs.autoplayGifs is false and pauses if toggled off', () => {
    const io = installMockIntersectionObserver();
    try {
      localStorage.setItem('solarium:prefs:v1', JSON.stringify({ autoplayGifs: false }));

      const attachments: MediaAttachment[] = [
        {
          id: 'gif-disabled',
          type: 'gifv',
          url: 'https://cdn.example.invalid/disabled.mp4',
          preview_url: 'https://cdn.example.invalid/disabled.jpg',
          description: 'GIF with autoplay disabled',
        },
      ];

      const { container } = render(
        <AppProvider>
          <PrefsToggleHarness>
            <MediaGrid attachments={attachments} />
          </PrefsToggleHarness>
        </AppProvider>,
      );

      const video = container.querySelector('video') as HTMLVideoElement;
      expect(video).toHaveAttribute('preload', 'none');
      expect(video).not.toHaveAttribute('autoplay');
      expect(io.records).toHaveLength(0);
      expect(playSpy).not.toHaveBeenCalled();

      // Enable autoplayGifs -> observes and plays on intersect
      fireEvent.click(screen.getByRole('button', { name: 'Enable GIF autoplay' }));
      expect(io.records).toHaveLength(1);
      act(() => {
        io.trigger(video, true);
      });
      expect(playSpy).toHaveBeenCalledTimes(1);

      // Disable autoplayGifs -> pauses and disconnects observer
      fireEvent.click(screen.getByRole('button', { name: 'Disable GIF autoplay' }));
      expect(pauseSpy).toHaveBeenCalledTimes(1);
      expect(io.records[0].disconnected).toBe(true);
    } finally {
      io.restore();
    }
  });

  it('falls back cleanly when IntersectionObserver is unavailable and preserves autoplayGifs behavior', () => {
    const OriginalIO = globalThis.IntersectionObserver;
    // @ts-expect-error simulating environment without IntersectionObserver
    globalThis.IntersectionObserver = undefined;

    try {
      const attachments: MediaAttachment[] = [
        {
          id: 'gif-fallback',
          type: 'gifv',
          url: 'https://cdn.example.invalid/fallback.mp4',
          preview_url: 'https://cdn.example.invalid/fallback.jpg',
          description: 'Fallback GIF',
        },
      ];

      const { container } = render(
        <AppProvider>
          <PrefsToggleHarness>
            <MediaGrid attachments={attachments} />
          </PrefsToggleHarness>
        </AppProvider>,
      );

      const video = container.querySelector('video') as HTMLVideoElement;
      expect(video).toHaveAttribute('preload', 'none');
      expect(video.autoplay).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: 'Disable GIF autoplay' }));
      expect(video.autoplay).toBe(false);
    } finally {
      globalThis.IntersectionObserver = OriginalIO;
    }
  });

  it('keeps expand button working to open MediaLightbox', () => {
    const attachments: MediaAttachment[] = [
      {
        id: 'gif-lb',
        type: 'gifv',
        url: 'https://cdn.example.invalid/lightbox.mp4',
        preview_url: 'https://cdn.example.invalid/lightbox.jpg',
        description: 'Expandable GIF',
      },
    ];

    render(
      <AppProvider>
        <MediaGrid attachments={attachments} />
        <MediaLightbox />
      </AppProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Expand GIF 1: Expandable GIF/i }));
    expect(screen.getByRole('dialog', { name: /Media viewer/i })).toBeInTheDocument();
  });
});

describe('Avatar component and feed/list lazy-loading coverage', () => {
  it('defaults to loading="lazy", decoding="async", and alt="" while allowing overrides', () => {
    const ref = React.createRef<HTMLImageElement>();
    const { rerender } = render(
      <Avatar
        ref={ref}
        src="https://cdn.example.invalid/a.png"
        className="avatar avatar-sm"
        data-testid="avatar-img"
      />,
    );

    const img = screen.getByTestId('avatar-img') as HTMLImageElement;
    expect(ref.current).toBe(img);
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('decoding', 'async');
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveClass('avatar', 'avatar-sm');

    rerender(
      <Avatar
        src="https://cdn.example.invalid/hero.png"
        loading="eager"
        decoding="sync"
        alt="Profile portrait"
        width={96}
        height={96}
        data-testid="avatar-img"
      />,
    );
    expect(img).toHaveAttribute('loading', 'eager');
    expect(img).toHaveAttribute('decoding', 'sync');
    expect(img).toHaveAttribute('alt', 'Profile portrait');
    expect(img).toHaveAttribute('width', '96');
    expect(img).toHaveAttribute('height', '96');
  });

  it('defers all 30-item timeline avatars and off-screen media preloads on initial render', async () => {
    const io = installMockIntersectionObserver();
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockImplementation(() => Promise.resolve());
    const pauseSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => {});

    try {
      const statuses: Status[] = Array.from({ length: 30 }, (_, i) => {
        if (i === 5) {
          return makeStatus(i, {
            media_attachments: [
              {
                id: 'tl-gif-1',
                type: 'gifv',
                url: 'https://cdn.example.invalid/tl-gif.mp4',
                preview_url: 'https://cdn.example.invalid/tl-gif.jpg',
                description: 'Timeline GIF',
              },
            ],
          });
        }
        if (i === 10) {
          return makeStatus(i, {
            media_attachments: [
              {
                id: 'tl-vid-1',
                type: 'video',
                url: 'https://cdn.example.invalid/tl-vid.mp4',
                preview_url: 'https://cdn.example.invalid/tl-vid.jpg',
                description: 'Timeline video',
              },
            ],
          });
        }
        if (i === 15) {
          return makeStatus(i, {
            media_attachments: [
              {
                id: 'tl-aud-1',
                type: 'audio',
                url: 'https://cdn.example.invalid/tl-aud.mp3',
                preview_url: null,
                description: 'Timeline audio',
              },
            ],
          });
        }
        return makeStatus(i);
      });

      const getTimelineSpy = vi
        .spyOn(DemoMastodonClient.prototype, 'getTimelinePage')
        .mockResolvedValue({ items: statuses, nextMaxId: null });

      let appApi: ReturnType<typeof useApp> | null = null;
      const AppController: React.FC = () => {
        appApi = useApp();
        return null;
      };

      try {
        const { container } = render(
          <AppProvider>
            <AppController />
            <TimelineView kind="home" title="Home" />
          </AppProvider>,
        );

        await act(async () => {
          await appApi!.startDemoSession();
        });

        await waitFor(() => {
          expect(container.querySelectorAll('img.avatar').length).toBeGreaterThanOrEqual(30);
        });

        const avatars = Array.from(container.querySelectorAll('img.avatar'));
        const eagerAvatars = avatars.filter((img) => img.getAttribute('loading') !== 'lazy');
        const syncDecodingAvatars = avatars.filter((img) => img.getAttribute('decoding') !== 'async');
        expect(eagerAvatars).toHaveLength(0);
        expect(syncDecodingAvatars).toHaveLength(0);

        const videos = Array.from(container.querySelectorAll('video'));
        expect(videos).toHaveLength(2);
        for (const video of videos) {
          expect(video).toHaveAttribute('preload', 'none');
          expect(video).not.toHaveAttribute('autoplay');
        }

        const audios = Array.from(container.querySelectorAll('audio'));
        expect(audios).toHaveLength(1);
        expect(audios[0]).toHaveAttribute('preload', 'none');

        // Zero off-screen GIFs autoplayed before viewport intersection
        expect(playSpy).not.toHaveBeenCalled();
      } finally {
        getTimelineSpy.mockRestore();
      }
    } finally {
      playSpy.mockRestore();
      pauseSpy.mockRestore();
      io.restore();
    }
  });

  it('defers all avatars across a 30-group NotificationsView page', async () => {
    const accounts: Account[] = Array.from({ length: 120 }, (_, i) => makeAccount(i));
    const groups: GroupedNotificationsResults['notification_groups'] = Array.from(
      { length: 30 },
      (_, i) => ({
        group_key: `grp-${i}`,
        notifications_count: 4,
        type: 'favourite',
        most_recent_notification_id: String(1000 - i),
        page_min_id: String(1000 - i),
        page_max_id: String(1000 - i),
        latest_page_notification_at: new Date(Date.UTC(2026, 0, 1, 12, 0, 0) - i * 60_000).toISOString(),
        sample_account_ids: [
          `acc-${i * 4}`,
          `acc-${i * 4 + 1}`,
          `acc-${i * 4 + 2}`,
          `acc-${i * 4 + 3}`,
        ],
        status_id: 'st-0',
      }),
    );

    const getNotifsSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'getGroupedNotifications')
      .mockResolvedValue({
        accounts,
        statuses: [makeStatus(0)],
        notification_groups: groups,
      });

    let appApi: ReturnType<typeof useApp> | null = null;
    const AppController: React.FC = () => {
      appApi = useApp();
      return null;
    };

    try {
      const { container } = render(
        <AppProvider>
          <AppController />
          <NotificationsView />
        </AppProvider>,
      );

      await act(async () => {
        await appApi!.startDemoSession();
      });

      await waitFor(() => {
        expect(container.querySelectorAll('img.avatar').length).toBe(120);
      });

      const avatars = Array.from(container.querySelectorAll('img.avatar'));
      expect(avatars.every((img) => img.getAttribute('loading') === 'lazy')).toBe(true);
      expect(avatars.every((img) => img.getAttribute('decoding') === 'async')).toBe(true);
    } finally {
      getNotifsSpy.mockRestore();
    }
  });

  it('migrates all 13 repeated feed and list avatar call sites away from raw <img> tags', () => {
    const migratedFiles = [
      'src/components/StatusCard.tsx',
      'src/components/NotificationsView.tsx',
      'src/components/BoostsCarousel.tsx',
      'src/components/QuoteCard.tsx',
      'src/components/MessagesView.tsx',
      'src/components/ListsView.tsx',
      'src/components/ContextualInspector.tsx',
      'src/components/SettingsModerationPanel.tsx',
    ];

    let totalAvatarUsages = 0;
    for (const relPath of migratedFiles) {
      const source = readFileSync(resolve(process.cwd(), relPath), 'utf-8');
      expect(source).toContain("from './Avatar'");
      // No raw <img ... className="...avatar..." /> should remain in these files
      expect(source).not.toMatch(/<img\b[^>]*className=\{?["'`][^"'`]*\bavatar\b/);
      const matches = source.match(/<Avatar\b/g) ?? [];
      totalAvatarUsages += matches.length;
    }

    expect(totalAvatarUsages).toBe(13);
  });
});
