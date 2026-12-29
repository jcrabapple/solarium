import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import {
  buildRemoteInteractionUrl,
  extractRemoteInstanceHost,
} from '../utils/remoteInteraction';
import type { InstanceV2, Status } from '../api/types';

function makeAccount(id: string, username: string, displayName: string, acct: string) {
  return {
    id,
    username,
    acct,
    display_name: displayName,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00.000Z',
    note: '<p>Bio</p>',
    url: `https://typo.social/@${username}`,
    avatar: 'https://typo.social/avatars/er.png',
    avatar_static: 'https://typo.social/avatars/er.png',
    header: '',
    header_static: '',
    followers_count: 100,
    following_count: 50,
    statuses_count: 42,
    emojis: [],
    fields: [],
  };
}

function makeStatus(overrides: Partial<Status> = {}): Status {
  return {
    id: 'st-1',
    created_at: new Date(Date.now() - 9 * 60_000).toISOString(),
    edited_at: null,
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://typo.social/users/elena/statuses/101',
    url: 'https://typo.social/@elena/101',
    replies_count: 3,
    reblogs_count: 19,
    favourites_count: 64,
    quotes_count: 2,
    content: '<p>Single-column timelines read dramatically better when you keep the center measure around 620–660px.</p>',
    reblog: null,
    account: makeAccount('acc-1', 'elena', 'Elena Rostova', 'elena@typo.social'),
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    quote: null,
    quote_approval: {
      automatic: ['public'],
      manual: [],
      current_user: 'automatic',
    },
    ...overrides,
  };
}

const PUBLIC_INSTANCE_INFO: InstanceV2 = {
  domain: 'mastodon.social',
  title: 'Mastodon',
  version: '4.5.0',
  source_url: 'https://github.com/mastodon/mastodon',
  description: 'Public Mastodon server',
  api_versions: { mastodon: 12 },
  configuration: {
    statuses: { max_characters: 500, max_media_attachments: 4 },
  },
};

function seedPublicSession(instance = 'mastodon.social') {
  const session = {
    id: `public:${instance}`,
    instance,
    accessToken: null,
    mode: 'public' as const,
    account: null,
    instanceInfo: { ...PUBLIC_INSTANCE_INFO, domain: instance },
  };
  localStorage.setItem('solarium:sessions:v1', JSON.stringify([session]));
  localStorage.setItem('solarium:active-session:v1', session.id);
}

function mockPublicTimelineFetch(statuses: Status[]) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (url.includes('/api/v2/instance')) {
      return new Response(JSON.stringify(PUBLIC_INSTANCE_INFO), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/v1/timelines/public')) {
      return new Response(JSON.stringify(statuses), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/v1/apps')) {
      return new Response(
        JSON.stringify({ client_id: 'test-cid', client_secret: 'test-csec' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

describe('remoteInteraction URL validation helpers', () => {
  it('extracts valid instance hosts from handles, @handles, bare domains, and https URLs', () => {
    expect(extractRemoteInstanceHost('alice@mastodon.social')).toBe('mastodon.social');
    expect(extractRemoteInstanceHost('@alice@hachyderm.io')).toBe('hachyderm.io');
    expect(extractRemoteInstanceHost('  fosstodon.org  ')).toBe('fosstodon.org');
    expect(extractRemoteInstanceHost('https://infosec.exchange/')).toBe('infosec.exchange');
    expect(extractRemoteInstanceHost('user.name_1-2@sub.example.social')).toBe('sub.example.social');
  });

  it('rejects malformed handles, open-redirect tricks, non-HTTP schemes, and invalid domains', () => {
    const invalidInputs = [
      '',
      '   ',
      'alice@',
      '@mastodon.social',
      'a@b@mastodon.social',
      'https://evil.com@mastodon.social/',
      'alice@localhost',
      'alice@127.0.0.1',
      'alice@mastodon.social:8443',
      'alice@mastodon.social/path',
      'alice@mastodon.social?next=evil.com',
      'alice@mastodon.social#frag',
      'javascript:alert(1)',
      'ftp://mastodon.social',
      'bad host.social',
      'evil\\mastodon.social',
    ];

    for (const input of invalidInputs) {
      expect(extractRemoteInstanceHost(input), `expected "${input}" to be rejected`).toBeNull();
    }
  });

  it('builds a strict authorize_interaction URL and rejects unsafe post URLs', () => {
    const res = buildRemoteInteractionUrl(
      '@you@hachyderm.io',
      'https://typo.social/@elena/101',
    );
    expect(res).toEqual({
      host: 'hachyderm.io',
      url: 'https://hachyderm.io/authorize_interaction?uri=https%3A%2F%2Ftypo.social%2F%40elena%2F101',
    });

    expect(buildRemoteInteractionUrl('hachyderm.io', 'javascript:alert(1)')).toBeNull();
    expect(buildRemoteInteractionUrl('not a host', 'https://typo.social/@elena/101')).toBeNull();
  });
});

describe('Guest remote interaction & sign-in modal', () => {
  const originalFetch = globalThis.fetch;
  const originalLocation = window.location;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
    vi.restoreAllMocks();
  });

  it('opens the modal for Reply, Boost, Favorite, Quote, and Bookmark on StatusCard in public guest mode and fixes Quote tooltips', async () => {
    const user = userEvent.setup();
    const quotableStatus = makeStatus({ id: 'st-quotable' });
    const deniedQuoteStatus = makeStatus({
      id: 'st-no-quote',
      account: makeAccount('acc-2', 'kai', 'Kai Takahashi', 'kai@fedi.builders'),
      content: '<p>Quotes disabled by author.</p>',
      quote_approval: {
        automatic: [],
        manual: [],
        current_user: 'denied',
      },
    });
    const directStatus = makeStatus({
      id: 'st-direct',
      visibility: 'direct',
      account: makeAccount('acc-3', 'mira', 'Mira Lindqvist', 'mira@fieldnotes.press'),
      content: '<p>Direct post.</p>',
    });

    seedPublicSession('mastodon.social');
    mockPublicTimelineFetch([quotableStatus, deniedQuoteStatus, directStatus]);

    render(<App />);

    const articles = await screen.findAllByRole('article');
    expect(articles.length).toBeGreaterThanOrEqual(3);

    const quotableCard = articles[0];
    const deniedQuoteCard = articles[1];
    const directCard = articles[2];

    // Quotable post in guest mode must NOT show the author-disabled quote tooltip
    const quotableQuoteBtn = within(quotableCard).getByRole('button', { name: /Quote/i });
    expect(quotableQuoteBtn).toBeEnabled();
    expect(quotableQuoteBtn).toHaveAttribute('title', 'Sign in or interact to quote this post');

    // Author-denied post keeps Quote disabled with author-disabled tooltip
    const deniedQuoteBtn = within(deniedQuoteCard).getByRole('button', { name: /Quote/i });
    expect(deniedQuoteBtn).toBeDisabled();
    expect(deniedQuoteBtn).toHaveAttribute('title', 'Author disabled quotes on this post');

    // Direct post still keeps Boost disabled for guests
    const directBoostBtn = within(directCard).getByRole('button', { name: /Boost/i });
    expect(directBoostBtn).toBeDisabled();

    // Test Reply, Boost, Favorite, Quote, Bookmark buttons open matching modal titles + preview
    const actions: Array<{ btnRegex: RegExp; expectedHeading: RegExp }> = [
      { btnRegex: /Reply/i, expectedHeading: /Reply to Elena Rostova/i },
      { btnRegex: /Boost/i, expectedHeading: /Boost Elena Rostova’s post/i },
      { btnRegex: /Favorite/i, expectedHeading: /Favorite Elena Rostova’s post/i },
      { btnRegex: /Quote/i, expectedHeading: /Quote Elena Rostova’s post/i },
      { btnRegex: /Bookmark post/i, expectedHeading: /Bookmark Elena Rostova’s post/i },
    ];

    for (const { btnRegex, expectedHeading } of actions) {
      const triggerBtn = within(quotableCard).getByRole('button', { name: btnRegex });
      expect(triggerBtn).toBeEnabled();
      await user.click(triggerBtn);

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByRole('heading', { name: expectedHeading })).toBeInTheDocument();
      expect(within(dialog).getByText(/Single-column timelines read dramatically better/i)).toBeInTheDocument();
      expect(within(dialog).getByLabelText(/^Server$/i)).toHaveValue('mastodon.social');
      expect(within(dialog).getByLabelText(/Your Fediverse handle or server/i)).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: /Copy post link/i })).toBeInTheDocument();

      // Press Escape to close and restore focus to trigger button
      await user.keyboard('{Escape}');
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(document.activeElement).toBe(triggerBtn);
    }
  });

  it('keeps Quote enabled for guests when Mastodon reports current_user denied but the public policy allows quotes', async () => {
    const user = userEvent.setup();
    const publicPolicyStatus = makeStatus({
      id: 'st-public-policy',
      content: '<p>Public quote policy despite guest current_user denied.</p>',
      quote_approval: {
        automatic: ['public'],
        manual: [],
        current_user: 'denied',
      },
    });

    seedPublicSession('mastodon.social');
    mockPublicTimelineFetch([publicPolicyStatus]);

    render(<App />);

    const articles = await screen.findAllByRole('article');
    expect(articles.length).toBeGreaterThanOrEqual(1);

    const quoteBtn = within(articles[0]).getByRole('button', { name: /Quote/i });
    expect(quoteBtn).toBeEnabled();
    expect(quoteBtn).toHaveAttribute('title', 'Sign in or interact to quote this post');

    await user.click(quoteBtn);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: /Quote Elena Rostova’s post/i })).toBeInTheDocument();
    expect(within(dialog).getByText(/Public quote policy despite guest current_user denied/i)).toBeInTheDocument();
  });

  it('opens the modal from BoostsCarousel slides in public guest mode and fixes Quote tooltip there too', async () => {
    const user = userEvent.setup();
    const boostOrig1 = makeStatus({
      id: 'orig-1',
      account: makeAccount('acc-10', 'elena', 'Elena Rostova', 'elena@typo.social'),
      content: '<p>Boosted quotable post 1</p>',
    });
    const boostOrig2 = makeStatus({
      id: 'orig-2',
      account: makeAccount('acc-11', 'kai', 'Kai Takahashi', 'kai@fedi.builders'),
      content: '<p>Boosted denied quote post 2</p>',
      quote_approval: { automatic: [], manual: [], current_user: 'denied' },
    });
    const boostOrig3 = makeStatus({
      id: 'orig-3',
      account: makeAccount('acc-12', 'mira', 'Mira Lindqvist', 'mira@fieldnotes.press'),
      content: '<p>Boosted quotable post 3</p>',
    });

    const booster = makeAccount('acc-booster', 'alex', 'Alex Rivera', 'alex@mastodon.social');
    const boosts = [boostOrig1, boostOrig2, boostOrig3].map((orig, idx) =>
      makeStatus({
        id: `reblog-${idx + 1}`,
        account: booster,
        content: '',
        reblog: orig,
      }),
    );

    seedPublicSession('mastodon.social');
    mockPublicTimelineFetch(boosts);

    render(<App />);

    const carousel = await screen.findByRole('region', { name: /Grouped boosts carousel/i });
    const slides = within(carousel).getAllByRole('article');
    expect(slides).toHaveLength(3);

    const firstSlideQuote = within(slides[0]).getByRole('button', { name: /Quote/i });
    expect(firstSlideQuote).toBeEnabled();
    expect(firstSlideQuote).toHaveAttribute('title', 'Sign in or interact to quote this post');

    const secondSlideQuote = within(slides[1]).getByRole('button', { name: /Quote/i });
    expect(secondSlideQuote).toBeDisabled();
    expect(secondSlideQuote).toHaveAttribute('title', 'Author disabled quotes on this post');

    await user.click(within(slides[0]).getByRole('button', { name: /Reply/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: /Reply to Elena Rostova/i })).toBeInTheDocument();

    // Backdrop click closes modal
    await user.click(dialog);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('opens compose-mode modal from LeftRail New Post button and `n` keyboard shortcut without remote controls', async () => {
    const user = userEvent.setup();
    seedPublicSession('mastodon.social');
    mockPublicTimelineFetch([makeStatus()]);

    render(<App />);

    await screen.findAllByRole('article');

    const newPostBtn = screen.getByRole('button', { name: /New Post/i });
    expect(newPostBtn).toBeEnabled();
    await user.click(newPostBtn);

    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: /Create a new post/i })).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/^Server$/i)).toHaveValue('mastodon.social');
    expect(within(dialog).queryByLabelText(/Your Fediverse handle or server/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Copy post link/i })).not.toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(newPostBtn);

    // Move focus away from button and trigger `n` keyboard shortcut
    newPostBtn.blur();
    await user.keyboard('n');

    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: /Create a new post/i })).toBeInTheDocument();
  });

  it('supports OAuth Sign in & Create Account, remote authorize_interaction redirect, and Copy post link', async () => {
    const user = userEvent.setup();
    seedPublicSession('mastodon.social');
    mockPublicTimelineFetch([makeStatus()]);

    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const writeTextSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextSpy },
    });

    const assignSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        ...originalLocation,
        origin: 'https://solarium.example',
        pathname: '/local',
        search: '',
        assign: assignSpy,
      },
    });

    render(<App />);

    const articles = await screen.findAllByRole('article');
    await user.click(within(articles[0]).getByRole('button', { name: /Reply/i }));

    const dialog = await screen.findByRole('dialog');

    // Invalid remote handle shows inline alert and does not call window.open
    const remoteInput = within(dialog).getByLabelText(/Your Fediverse handle or server/i);
    await user.type(remoteInput, 'javascript:alert(1)');
    await user.click(within(dialog).getByRole('button', { name: /^Continue$/i }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/valid Fediverse handle/i);
    expect(openSpy).not.toHaveBeenCalled();

    // Valid remote handle opens authorize_interaction endpoint in a new tab
    await user.clear(remoteInput);
    await user.type(remoteInput, 'you@hachyderm.io');
    await user.click(within(dialog).getByRole('button', { name: /^Continue$/i }));

    expect(openSpy).toHaveBeenCalledWith(
      'https://hachyderm.io/authorize_interaction?uri=https%3A%2F%2Ftypo.social%2F%40elena%2F101',
      '_blank',
      'noopener,noreferrer',
    );

    // Copy post link copies canonical URL and announces confirmation
    await user.click(within(dialog).getByRole('button', { name: /Copy post link/i }));
    await waitFor(() => {
      expect(writeTextSpy).toHaveBeenCalledWith('https://typo.social/@elena/101');
    });
    expect(within(dialog).getByRole('button', { name: /Post link copied/i })).toBeInTheDocument();
    expect(await screen.findByText('Copied post link')).toBeInTheDocument();

    // Sign in starts OAuth flow for pre-filled server
    await user.click(within(dialog).getByRole('button', { name: /^Sign in$/i }));
    await waitFor(() => {
      expect(assignSpy).toHaveBeenCalledWith(
        expect.stringContaining('https://mastodon.social/oauth/authorize?'),
      );
    });
    expect(assignSpy.mock.calls[0][0]).not.toContain('prompt=create');

    // Create Account starts OAuth flow with prompt=create
    assignSpy.mockClear();
    await user.click(within(dialog).getByRole('button', { name: /Create Account/i }));
    await waitFor(() => {
      expect(assignSpy).toHaveBeenCalledWith(
        expect.stringContaining('https://mastodon.social/oauth/authorize?'),
      );
    });
    expect(assignSpy.mock.calls[0][0]).toContain('prompt=create');
  });
});
