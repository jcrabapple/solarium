import { describe, expect, it } from 'vitest';
import { parseNextMaxId } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import { countMastodonCharacters, replaceCustomEmojis, safeHostname } from '../utils/html';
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
