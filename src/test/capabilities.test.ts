import { describe, expect, it } from 'vitest';
import { detectCapabilities } from '../api/capabilities';

describe('Mastodon 5.0 capability negotiation', () => {
  it('enables full Mastodon 5.0 (API v12) feature set when api_versions.mastodon >= 12', () => {
    const caps = detectCapabilities({
      domain: 'solarium.demo',
      title: 'Solarium Demo',
      version: '5.0.0',
      description: '',
      api_versions: { mastodon: 12 },
      configuration: {
        statuses: { max_characters: 1000, max_media_attachments: 6 },
        collections: { max_collections: 15, max_items_per_collection: 30 },
      },
    });

    expect(caps.apiVersion).toBe(12);
    expect(caps.isMastodon5).toBe(true);
    expect(caps.quoteAuthoring).toBe(true);
    expect(caps.mediaRedraft).toBe(true);
    expect(caps.collections).toBe(true);
    expect(caps.oauthPromptCreate).toBe(true);
    expect(caps.accountState).toBe(true);
    expect('relayControls' in caps).toBe(false);
    expect(caps.maxCharacters).toBe(1000);
    expect(caps.maxCollections).toBe(15);
    expect(caps.maxItemsPerCollection).toBe(30);
  });

  it('gracefully degrades for Mastodon 4.5 (API v7) servers without Collections or v12 flags', () => {
    const caps = detectCapabilities({
      domain: 'older.social',
      title: 'Older',
      version: '4.5.1',
      description: '',
      api_versions: { mastodon: 7 },
    });

    expect(caps.isMastodon5).toBe(false);
    expect(caps.quoteDisplay).toBe(true);
    expect(caps.quoteAuthoring).toBe(true);
    expect(caps.mediaRedraft).toBe(true);
    expect(caps.groupedNotifications).toBe(true);
    expect(caps.collections).toBe(false);
    expect(caps.oauthPromptCreate).toBe(false);
  });

  it('infers API version from semver when api_versions is omitted', () => {
    const caps = detectCapabilities({
      domain: 'legacy.social',
      title: 'Legacy',
      version: '4.3.2',
      description: '',
    });
    expect(caps.apiVersion).toBe(2);
    expect(caps.groupedNotifications).toBe(true);
    expect(caps.quoteDisplay).toBe(false);
    expect(caps.mediaRedraft).toBe(false);
  });

  it('enables mediaRedraft only on Mastodon 4.4+ (not older releases or GoToSocial)', () => {
    const mastodon44 = detectCapabilities({
      domain: 'mastodon44.social',
      title: 'Mastodon 4.4',
      version: '4.4.0',
      description: '',
      api_versions: { mastodon: 4 },
    });
    expect(mastodon44.apiVersion).toBe(4);
    expect(mastodon44.mediaRedraft).toBe(true);

    const mastodon44Semver = detectCapabilities({
      domain: 'mastodon44-semver.social',
      title: 'Mastodon 4.4',
      version: '4.4.2',
      description: '',
    });
    expect(mastodon44Semver.apiVersion).toBe(4);
    expect(mastodon44Semver.mediaRedraft).toBe(true);

    const mastodon43 = detectCapabilities({
      domain: 'mastodon43.social',
      title: 'Mastodon 4.3',
      version: '4.3.9',
      description: '',
      api_versions: { mastodon: 2 },
    });
    expect(mastodon43.mediaRedraft).toBe(false);

    const gotosocial = detectCapabilities({
      domain: 'social.hildebrind.space',
      title: 'GoToSocial',
      version: '0.22.6+git-bca68fa',
      source_url: 'https://codeberg.org/superseriousbusiness/gotosocial',
      description: '',
    });
    expect(gotosocial.mediaRedraft).toBe(false);
  });
});
