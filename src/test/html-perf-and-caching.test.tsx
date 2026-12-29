import { renderToStaticMarkup } from 'react-dom/server';
import DOMPurify from 'dompurify';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import type { CustomEmoji, Status } from '../api/types';
import * as htmlUtils from '../utils/html';
import {
  buildEmojiReplacementContext,
  formatFullDate,
  formatPostTimestamp,
  formatRelativeTime,
  sanitizeRichHtml,
} from '../utils/html';
import { AccountName } from '../components/RichText';
import { StatusCard } from '../components/StatusCard';
import { AppProvider } from '../state/AppContext';

const sampleEmojis: CustomEmoji[] = [
  {
    shortcode: 'sun',
    url: 'https://cdn.example.social/emojis/sun.png',
    static_url: 'https://cdn.example.social/emojis/sun.png',
    visible_in_picker: true,
  },
  {
    shortcode: 'sun_rise',
    url: 'http://cdn.example.social/emojis/sun_rise.png',
    static_url: 'http://cdn.example.social/emojis/sun_rise.png',
    visible_in_picker: true,
  },
];

describe('HTML sanitization, emoji caching, AccountName, and date formatter optimizations', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('caches emoji replacement contexts by array identity via WeakMap', () => {
    let validUrlReads = 0;
    const emojis: CustomEmoji[] = [
      {
        shortcode: 'star',
        get url() {
          validUrlReads += 1;
          return 'https://cdn.example.social/emojis/star.png';
        },
        static_url: 'https://cdn.example.social/emojis/star.png',
        visible_in_picker: true,
      },
    ];

    const first = buildEmojiReplacementContext(emojis);
    const readsAfterFirst = validUrlReads;
    const second = buildEmojiReplacementContext(emojis);

    expect(first).not.toBeNull();
    expect(readsAfterFirst).toBeGreaterThan(0);
    expect(second).toBe(first);
    expect(second?.pattern).toBe(first?.pattern);
    expect(second?.emojiMap).toBe(first?.emojiMap);
    expect(validUrlReads).toBe(readsAfterFirst);

    // Also caches null for arrays with only invalid URLs
    let invalidUrlReads = 0;
    const invalidEmojis: CustomEmoji[] = [
      {
        shortcode: 'bad',
        get url() {
          invalidUrlReads += 1;
          return 'javascript:alert(1)';
        },
        static_url: 'javascript:alert(1)',
        visible_in_picker: true,
      },
    ];
    expect(buildEmojiReplacementContext(invalidEmojis)).toBeNull();
    const readsAfterInvalid = invalidUrlReads;
    expect(readsAfterInvalid).toBeGreaterThan(0);
    expect(buildEmojiReplacementContext(invalidEmojis)).toBeNull();
    expect(invalidUrlReads).toBe(readsAfterInvalid);
  });

  it('sanitizeRichHtml executes only one DOMPurify.sanitize pass for posts with custom emojis', () => {
    const sanitizeSpy = vi.spyOn(DOMPurify, 'sanitize');
    const out = sanitizeRichHtml(
      '<p>Hello :sun_rise: and :sun: <script>alert(1)</script><a href="https://example.com/:sun:" title=":sun:">link</a></p>',
      sampleEmojis,
    );

    expect(sanitizeSpy).toHaveBeenCalledTimes(1);

    const container = document.createElement('div');
    container.innerHTML = out;
    expect(container.querySelector('script')).toBeNull();
    const imgs = container.querySelectorAll('img.custom-emoji');
    expect(imgs).toHaveLength(2);
    expect(imgs[0]?.getAttribute('src')).toBe('http://cdn.example.social/emojis/sun_rise.png');
    expect(imgs[0]?.getAttribute('alt')).toBe(':sun_rise:');
    expect(imgs[0]?.getAttribute('title')).toBe(':sun_rise:');
    expect(imgs[0]?.getAttribute('loading')).toBe('lazy');
    expect(imgs[1]?.getAttribute('src')).toBe('https://cdn.example.social/emojis/sun.png');
    expect(imgs[1]?.getAttribute('alt')).toBe(':sun:');

    const link = container.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://example.com/:sun:');
    expect(link?.getAttribute('title')).toBe(':sun:');
  });

  it('AccountName renders custom emojis as React nodes without calling DOMPurify and rejects unsafe URLs', () => {
    const sanitizeSpy = vi.spyOn(DOMPurify, 'sanitize');

    const mixedEmojis: CustomEmoji[] = [
      ...sampleEmojis,
      {
        shortcode: 'js',
        url: 'javascript:alert(1)',
        static_url: 'javascript:alert(1)',
        visible_in_picker: true,
      },
      {
        shortcode: 'data',
        url: 'data:image/svg+xml,<svg onload=alert(1)>',
        static_url: 'data:image/svg+xml,<svg>',
        visible_in_picker: true,
      },
      {
        shortcode: 'rel',
        url: '/relative/emoji.png',
        static_url: '/relative/emoji.png',
        visible_in_picker: true,
      },
    ];

    const { container } = render(
      <AccountName
        name="<b>Elena</b> :sun_rise: :sun: :js: :data: :rel:"
        emojis={mixedEmojis}
      />,
    );

    expect(sanitizeSpy).not.toHaveBeenCalled();

    const wrapper = container.querySelector('span.account-name-rich');
    expect(wrapper).not.toBeNull();
    // Plain text HTML is escaped natively by React (no <b> tag created)
    expect(container.querySelector('b')).toBeNull();
    expect(wrapper?.textContent).toContain('<b>Elena</b>');
    expect(wrapper?.textContent).toContain(':js: :data: :rel:');

    const imgs = container.querySelectorAll('img.custom-emoji');
    expect(imgs).toHaveLength(2);
    expect(imgs[0]?.getAttribute('src')).toBe('http://cdn.example.social/emojis/sun_rise.png');
    expect(imgs[0]?.getAttribute('alt')).toBe(':sun_rise:');
    expect(imgs[0]?.getAttribute('title')).toBe(':sun_rise:');
    expect(imgs[0]?.getAttribute('loading')).toBe('lazy');
    expect(imgs[1]?.getAttribute('src')).toBe('https://cdn.example.social/emojis/sun.png');
    expect(imgs[1]?.getAttribute('alt')).toBe(':sun:');
  });

  it('AccountName falls back to plain text when no emojis match or emojis are omitted', () => {
    const { container: c1 } = render(<AccountName name="Plain Name" />);
    expect(c1.querySelector('.account-name-rich')).toBeNull();
    expect(c1.textContent).toBe('Plain Name');

    const { container: c2 } = render(<AccountName name="No match :unknown:" emojis={sampleEmojis} />);
    expect(c2.querySelector('.account-name-rich')).toBeNull();
    expect(c2.textContent).toBe('No match :unknown:');
  });

  it('preserves exact date formatting output parity with toLocaleDateString and toLocaleString', () => {
    const oldIso = '2024-03-15T14:30:00.000Z';
    const d = new Date(oldIso);

    expect(formatRelativeTime(oldIso)).toBe(
      d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    );
    expect(formatPostTimestamp(oldIso, '12h')).toBe(
      d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }),
    );
    expect(formatPostTimestamp(oldIso, '24h')).toBe(
      d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: false,
      }),
    );
    expect(formatPostTimestamp('not-a-date', '12h')).toBe('not-a-date');
    expect(formatFullDate(oldIso)).toBe(
      d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
    );
    expect(formatFullDate('not-a-date')).toBe('Invalid Date');
    expect(formatRelativeTime('not-a-date')).toBe('Invalid Date');
  });

  it('StatusCard calls formatFullDate once per render', () => {
    const fullDateSpy = vi.spyOn(htmlUtils, 'formatFullDate');
    const status: Status = {
      id: 'st-date-once',
      created_at: '2026-06-15T14:30:00.000Z',
      in_reply_to_id: null,
      in_reply_to_account_id: null,
      sensitive: false,
      spoiler_text: '',
      visibility: 'public',
      language: 'en',
      uri: 'https://solarium.demo/statuses/st-date-once',
      url: 'https://solarium.demo/@elena/st-date-once',
      replies_count: 0,
      reblogs_count: 0,
      favourites_count: 0,
      favourited: false,
      reblogged: false,
      bookmarked: false,
      edited_at: null,
      content: '<p>Hello world</p>',
      reblog: null,
      account: {
        id: 'acc-1',
        username: 'elena',
        acct: 'elena@solarium.demo',
        display_name: 'Elena',
        locked: false,
        bot: false,
        created_at: '2025-01-01T00:00:00Z',
        note: '',
        url: 'https://solarium.demo/@elena',
        avatar: 'https://solarium.demo/avatars/elena.png',
        avatar_static: 'https://solarium.demo/avatars/elena.png',
        header: '',
        header_static: '',
        followers_count: 10,
        following_count: 10,
        statuses_count: 5,
        emojis: [],
        fields: [],
      },
      media_attachments: [],
      mentions: [],
      tags: [],
      emojis: [],
      card: null,
      poll: null,
    };

    renderToStaticMarkup(
      <AppProvider>
        <StatusCard status={status} />
      </AppProvider>,
    );

    expect(fullDateSpy).toHaveBeenCalledTimes(1);
    expect(fullDateSpy).toHaveBeenCalledWith(status.created_at);
  });
});
