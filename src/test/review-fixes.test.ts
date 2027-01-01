import { describe, expect, it } from 'vitest';
import { parseNextMaxId } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import { countMastodonCharacters, replaceCustomEmojis, safeHostname, sanitizeRichHtml } from '../utils/html';
import { pathToRoute, routeToPath } from '../utils/routing';

describe('Code review utility & API fixes', () => {
  it('replaceCustomEmojis leaves HTML tag attributes untouched when URLs contain :shortcode:', () => {
    const emojis = [
      {
        shortcode: 'art',
        url: 'https://cdn.example/art.png',
        static_url: 'https://cdn.example/art.png',
        visible_in_picker: true,
      },
    ];
    const html = '<p>Check <a href="https://example.com/:art:/gallery" title=":art:">my :art: piece</a></p>';
    const out = replaceCustomEmojis(html, emojis);
    expect(out).toContain('href="https://example.com/:art:/gallery"');
    expect(out).toContain('title=":art:"');
    expect(out).toContain('my <img src="https://cdn.example/art.png"');
  });

  it('sanitizeRichHtml blocks attribute breakout when attributes contain > and :shortcode:', () => {
    const inputHtml = '<a href="https://example.invalid" title="a>:e:">link</a>';
    const inputEmojis = [
      {
        shortcode: 'e',
        url: 'https://example.invalid/e.png data-marker=injected y',
        static_url: 'https://example.invalid/e.png',
        visible_in_picker: true,
      },
    ];
    const safeHtml = sanitizeRichHtml(inputHtml, inputEmojis);
    const container = document.createElement('div');
    container.innerHTML = safeHtml;

    const anchor = container.querySelector('a');
    expect(anchor).not.toBeNull();
    expect(anchor?.hasAttribute('data-marker')).toBe(false);
    expect(anchor?.getAttribute('title')).toBe('a>:e:');
    expect(anchor?.textContent).toBe('link');
    expect(container.querySelector('img')).toBeNull();
  });

  it('sanitizeRichHtml and replaceCustomEmojis safely encode spaces in http(s) emoji URLs without injecting attributes', () => {
    const emojis = [
      {
        shortcode: 'e',
        url: 'https://example.invalid/e.png data-marker=injected y',
        static_url: 'https://example.invalid/e.png',
        visible_in_picker: true,
      },
    ];
    const safeHtml = sanitizeRichHtml('<p>Hello :e: world</p>', emojis);
    const container = document.createElement('div');
    container.innerHTML = safeHtml;

    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe('https://example.invalid/e.png%20data-marker=injected%20y');
    expect(img?.hasAttribute('data-marker')).toBe(false);
    expect(img?.getAttribute('alt')).toBe(':e:');
    expect(img?.getAttribute('loading')).toBe('lazy');

    const directOut = replaceCustomEmojis('<a href="https://example.invalid" title="a>:e:">hi :e:</a>', emojis);
    const directContainer = document.createElement('div');
    directContainer.innerHTML = directOut;
    const directAnchor = directContainer.querySelector('a');
    expect(directAnchor?.hasAttribute('data-marker')).toBe(false);
    expect(directAnchor?.getAttribute('title')).toBe('a>:e:');
    const directImg = directContainer.querySelector('img');
    expect(directImg?.getAttribute('src')).toBe('https://example.invalid/e.png%20data-marker=injected%20y');
    expect(directImg?.hasAttribute('data-marker')).toBe(false);
  });

  it('rejects non-http(s) and malformed emoji URLs and leaves original :shortcode: text intact', () => {
    const emojis = [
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

    const html = '<p>Try :js: and :data: and :rel:</p>';
    const sanitized = sanitizeRichHtml(html, emojis);
    const replaced = replaceCustomEmojis(html, emojis);

    for (const output of [sanitized, replaced]) {
      const container = document.createElement('div');
      container.innerHTML = output;
      expect(container.querySelector('img')).toBeNull();
      expect(container.textContent).toBe('Try :js: and :data: and :rel:');
    }
  });

  it('replaces valid :shortcode: tokens in text nodes while leaving alt/title/href attributes untouched', () => {
    const emojis = [
      {
        shortcode: 'sun',
        url: 'https://cdn.example/sun.png',
        static_url: 'https://cdn.example/sun.png',
        visible_in_picker: true,
      },
      {
        shortcode: 'moon',
        url: 'http://cdn.example/moon.png',
        static_url: 'http://cdn.example/moon.png',
        visible_in_picker: true,
      },
    ];
    const html =
      '<p><a href="https://example.com/:sun:" title=":sun: &gt; :moon:">Sky :sun: &amp; :moon:</a><img src="https://cdn.example/base.png" alt=":sun:"></p>';
    const safeHtml = sanitizeRichHtml(html, emojis);
    const container = document.createElement('div');
    container.innerHTML = safeHtml;

    const anchor = container.querySelector('a');
    expect(anchor?.getAttribute('href')).toBe('https://example.com/:sun:');
    expect(anchor?.getAttribute('title')).toBe(':sun: > :moon:');

    const imgs = container.querySelectorAll('img');
    expect(imgs).toHaveLength(3);
    expect(imgs[0]?.getAttribute('src')).toBe('https://cdn.example/sun.png');
    expect(imgs[0]?.getAttribute('alt')).toBe(':sun:');
    expect(imgs[0]?.getAttribute('class')).toBe('custom-emoji');
    expect(imgs[0]?.getAttribute('loading')).toBe('lazy');
    expect(imgs[1]?.getAttribute('src')).toBe('http://cdn.example/moon.png');
    expect(imgs[1]?.getAttribute('alt')).toBe(':moon:');
    expect(imgs[2]?.getAttribute('src')).toBe('https://cdn.example/base.png');
    expect(imgs[2]?.getAttribute('alt')).toBe(':sun:');
  });

  it('sanitizeRichHtml strips rel="opener" and enforces noopener noreferrer on plain and custom-emoji links', () => {
    const plainHtml =
      '<p><a href="https://example.invalid/marker" target="_blank" rel="opener">marker-link</a></p>';
    const plainOutput = sanitizeRichHtml(plainHtml, []);
    const plainContainer = document.createElement('div');
    plainContainer.innerHTML = plainOutput;
    const plainAnchor = plainContainer.querySelector('a');
    expect(plainAnchor).not.toBeNull();
    expect(plainAnchor?.getAttribute('target')).toBe('_blank');
    const plainRelTokens = (plainAnchor?.getAttribute('rel') ?? '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    expect(plainRelTokens).not.toContain('opener');
    expect(plainRelTokens).toContain('noopener');
    expect(plainRelTokens).toContain('noreferrer');

    const emojis = [
      {
        shortcode: 'wave',
        url: 'https://example.invalid/wave.png',
        static_url: 'https://example.invalid/wave.png',
        visible_in_picker: true,
      },
    ];
    const emojiHtml =
      '<p>Hello :wave: <a href="https://example.invalid/marker" target="_blank" rel="opener">marker-link</a></p>';
    const emojiOutput = sanitizeRichHtml(emojiHtml, emojis);
    const emojiContainer = document.createElement('div');
    emojiContainer.innerHTML = emojiOutput;
    const emojiAnchor = emojiContainer.querySelector('a');
    expect(emojiAnchor).not.toBeNull();
    expect(emojiAnchor?.getAttribute('target')).toBe('_blank');
    const emojiRelTokens = (emojiAnchor?.getAttribute('rel') ?? '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    expect(emojiRelTokens).not.toContain('opener');
    expect(emojiRelTokens).toContain('noopener');
    expect(emojiRelTokens).toContain('noreferrer');
    expect(emojiContainer.querySelector('img.custom-emoji')?.getAttribute('src')).toBe(
      'https://example.invalid/wave.png',
    );
  });

  it('sanitizeRichHtml handles mixed-case REL="Opener", preserves safe Mastodon rel tokens, and drops non-_blank targets', () => {
    const html = [
      '<p>',
      '<a href="https://alice.example" TARGET="_BLANK" REL="Opener ME NoFollow UGC">profile</a>',
      '<a href="https://evil.example/a" target="customWindow" rel="OPENER">custom-target</a>',
      '<a href="https://evil.example/b" target="_top" rel="external">top-target</a>',
      '<a href="#tag-solarium" class="hashtag" rel="Opener tag">#solarium</a>',
      '<a href="#account-42" target="namedWin" rel="opener">account</a>',
      '<a href="https://mastodon.example/tags/design" class="mention hashtag" rel="tag">#design</a>',
      '</p>',
    ].join('');

    const output = sanitizeRichHtml(html, []);
    const container = document.createElement('div');
    container.innerHTML = output;
    const anchors = Array.from(container.querySelectorAll('a'));
    expect(anchors).toHaveLength(6);

    const relOf = (el: HTMLAnchorElement) =>
      (el.getAttribute('rel') ?? '').split(/\s+/).filter(Boolean);

    // 1. Mixed-case TARGET="_BLANK" and REL="Opener ME NoFollow UGC"
    expect(anchors[0]?.getAttribute('target')).toBe('_blank');
    expect(relOf(anchors[0]!)).toEqual(['me', 'nofollow', 'ugc', 'noopener', 'noreferrer']);

    // 2. Untrusted custom window name dropped, opener stripped, noopener noreferrer enforced
    expect(anchors[1]?.hasAttribute('target')).toBe(false);
    expect(relOf(anchors[1]!)).toEqual(['noopener', 'noreferrer']);

    // 3. Non-_blank _top target dropped, safe external token preserved, noopener noreferrer enforced
    expect(anchors[2]?.hasAttribute('target')).toBe(false);
    expect(relOf(anchors[2]!)).toEqual(['external', 'noopener', 'noreferrer']);

    // 4. Internal hashtag link without target: opener stripped, tag + class + href preserved
    expect(anchors[3]?.getAttribute('href')).toBe('#tag-solarium');
    expect(anchors[3]?.getAttribute('class')).toBe('hashtag');
    expect(anchors[3]?.hasAttribute('target')).toBe(false);
    expect(relOf(anchors[3]!)).toEqual(['tag']);

    // 5. Internal hash link with untrusted target: target dropped, opener stripped, noopener noreferrer enforced
    expect(anchors[4]?.getAttribute('href')).toBe('#account-42');
    expect(anchors[4]?.hasAttribute('target')).toBe(false);
    expect(relOf(anchors[4]!)).toEqual(['noopener', 'noreferrer']);

    // 6. Remote hashtag link without target: class + tag preserved, noopener noreferrer enforced
    expect(anchors[5]?.getAttribute('class')).toBe('mention hashtag');
    expect(anchors[5]?.hasAttribute('target')).toBe(false);
    expect(relOf(anchors[5]!)).toEqual(['tag', 'noopener', 'noreferrer']);
  });

  it('countMastodonCharacters counts URLs as reservedPerUrl (23) and strips remote mention domains', () => {
    const url = 'https://docs.joinmastodon.org/api/guidelines/very/long/path/that/exceeds/fifty/characters';
    expect(countMastodonCharacters(`Read ${url}`, 23)).toBe('Read '.length + 23);
    expect(countMastodonCharacters('Hi @elena@typo.social!', 23)).toBe('Hi @elena!'.length);
  });

  it('safeHostname never throws on malformed or relative URLs', () => {
    expect(safeHostname('https://puffin.snakepit.us/explore')).toBe('puffin.snakepit.us');
    expect(safeHostname('not-a-valid-url')).toBe('not-a-valid-url');
    expect(safeHostname('')).toBe('');
  });

  it('parseNextMaxId extracts rel="next" max_id from Mastodon Link headers', () => {
    const header =
      '<https://mastodon.social/api/v1/bookmarks?max_id=987654>; rel="next", <https://mastodon.social/api/v1/bookmarks?min_id=123456>; rel="prev"';
    expect(parseNextMaxId(header)).toBe('987654');
    expect(parseNextMaxId('<https://mastodon.social/api/v1/bookmarks?min_id=123>; rel="prev"')).toBeNull();
    expect(parseNextMaxId(null)).toBeNull();
  });

  it('clean path routing round-trips routes accurately', () => {
    expect(routeToPath({ view: 'home' })).toBe('/');
    expect(routeToPath({ view: 'topics' })).toBe('/topics');
    expect(routeToPath({ view: 'tag', tag: 'Mastodon5' })).toBe('/tags/Mastodon5');
    expect(routeToPath({ view: 'profile', accountId: 'elena' })).toBe('/profile/elena');
    expect(routeToPath({ view: 'list', listId: 'list-design' })).toBe('/lists/list-design');

    expect(pathToRoute('/', true)).toEqual({ view: 'home' });
    expect(pathToRoute('/', false)).toEqual({ view: 'local' });
    expect(pathToRoute('/lists', true)).toEqual({ view: 'lists' });
    expect(pathToRoute('/tags/Mastodon5', true)).toEqual({ view: 'tag', tag: 'Mastodon5' });
    expect(pathToRoute('/profile/elena', true)).toEqual({ view: 'profile', accountId: 'elena' });
    expect(pathToRoute('/settings', false)).toEqual({ view: 'settings' });
  });

  it('DemoMastodonClient supports getStatusSource, editStatus, and getTag', async () => {
    const client = new DemoMastodonClient();
    const created = await client.createStatus({ status: 'Initial draft #Design' });
    const src = await client.getStatusSource(created.id);
    expect(src.text).toContain('Initial draft');

    const edited = await client.editStatus(created.id, { status: 'Updated post text #Design' });
    expect(edited.edited_at).toBeTruthy();
    expect(edited.content).toContain('Updated post text');

    const tag = await client.getTag('Design');
    expect(tag?.following).toBe(true);
    const unfollowed = await client.followTag('Design', false);
    expect(unfollowed.following).toBe(false);
  });
});
