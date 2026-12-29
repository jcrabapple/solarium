import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { DemoMastodonClient } from '../api/mockClient';
import { pathToRoute, routeToPath } from '../utils/routing';
import {
  countDrafts,
  getDraft,
  inlineReplyDraftId,
  QUICK_DRAFT_ID,
  resetDraftStoreForTests,
} from '../utils/drafts';

describe('Thread routing & CompactComposer controls', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    await resetDraftStoreForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('maps /thread/:statusId bidirectionally in routing utilities', () => {
    expect(routeToPath({ view: 'thread', statusId: 'st-1' })).toBe('/thread/st-1');
    expect(routeToPath({ view: 'thread', statusId: 'abc/123' })).toBe('/thread/abc%2F123');
    expect(pathToRoute('/thread/st-1', true)).toEqual({ view: 'thread', statusId: 'st-1' });
    expect(pathToRoute('/thread/st-1', false)).toEqual({ view: 'thread', statusId: 'st-1' });
    expect(pathToRoute('/thread/abc%2F123/', true)).toEqual({ view: 'thread', statusId: 'abc/123' });
  });

  it('opens thread inspector by default, has a single refresh button, and expands to center-column /thread/:statusId with back navigation', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    const feed = await screen.findByRole('region', { name: 'Home' });
    const firstCard = within(feed).getAllByRole('article')[0];

    // Clicking a timeline post opens the Thread Inspector in the right rail by default
    await user.click(within(firstCard).getByRole('button', { name: /^Open thread by/i }));
    const inspector = await screen.findByRole('region', { name: /Thread Inspector/i });

    // Only one Refresh thread button should exist (no duplicate bottom refresh button)
    await within(inspector).findByRole('button', { name: /Refresh thread/i });
    const inspectorRefreshButtons = within(inspector).getAllByRole('button', {
      name: /Refresh thread/i,
    });
    expect(inspectorRefreshButtons).toHaveLength(1);

    // Click the expand button in the inspector header
    const expandBtn = within(inspector).getByRole('button', {
      name: /Open full thread in center column/i,
    });
    await user.click(expandBtn);

    // Inspector closes and center-column Thread view opens at /thread/:statusId
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Thread Inspector/i })).not.toBeInTheDocument();
      expect(window.location.pathname).toMatch(/^\/thread\/[^/]+$/);
    });

    const mainThread = await screen.findByRole('region', { name: /^Thread$/i });
    expect(within(mainThread).getByRole('heading', { name: /^Thread$/i })).toBeInTheDocument();

    // Center-column Thread view also has exactly one Refresh thread button and Thread/Unroll switch
    expect(within(mainThread).getAllByRole('button', { name: /Refresh thread/i })).toHaveLength(1);
    expect(within(mainThread).getByRole('button', { name: /^Thread$/i })).toBeInTheDocument();
    expect(within(mainThread).getByRole('button', { name: /^Unroll/i })).toBeInTheDocument();

    // Clicking the back button returns to Home
    const backBtn = within(mainThread).getByRole('button', { name: /Back to Home/i });
    await user.click(backBtn);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/');
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });
  }, 15_000);

  it('loads /thread/:statusId directly on page load and supports browser back navigation in demo mode', async () => {
    window.localStorage.setItem(
      'solarium:sessions:v1',
      JSON.stringify([
        {
          id: 'demo:solarium.demo',
          mode: 'demo',
          instance: 'solarium.demo',
          accessToken: 'demo-token',
          account: null,
        },
      ]),
    );
    window.localStorage.setItem('solarium:active-session:v1', 'demo:solarium.demo');
    window.history.replaceState({ solariumRoute: { view: 'home' } }, '', '/home');
    window.history.pushState(
      { solariumRoute: { view: 'thread', statusId: 'st-1' } },
      '',
      '/thread/st-1',
    );

    render(<App />);

    const mainThread = await screen.findByRole('region', { name: /^Thread$/i });
    expect(within(mainThread).getByRole('heading', { name: /^Thread$/i })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/thread/st-1');

    // Simulate browser back navigation to /home
    act(() => {
      window.history.replaceState({ solariumRoute: { view: 'home' } }, '', '/home');
      window.dispatchEvent(new PopStateEvent('popstate', { state: { solariumRoute: { view: 'home' } } }));
    });

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });
  }, 15_000);

  it('supports direct /thread/:statusId load in public guest mode and falls back to Local on back', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/v1/statuses/pub-42/context')) {
        return new Response(JSON.stringify({ ancestors: [], descendants: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/statuses/pub-42')) {
        return new Response(
          JSON.stringify({
            id: 'pub-42',
            created_at: '2026-01-01T12:00:00Z',
            content: '<p>Public thread post content</p>',
            visibility: 'public',
            sensitive: false,
            spoiler_text: '',
            replies_count: 0,
            reblogs_count: 0,
            favourites_count: 0,
            media_attachments: [],
            mentions: [],
            tags: [],
            emojis: [],
            account: {
              id: 'pub-acc-1',
              username: 'publicauthor',
              acct: 'publicauthor@mastodon.social',
              display_name: 'Public Author',
              locked: false,
              bot: false,
              created_at: '2024-01-01T00:00:00Z',
              note: '',
              url: 'https://mastodon.social/@publicauthor',
              avatar: '',
              avatar_static: '',
              header: '',
              header_static: '',
              followers_count: 1,
              following_count: 1,
              statuses_count: 1,
              emojis: [],
              fields: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v2/instance')) {
        return new Response(
          JSON.stringify({
            domain: 'mastodon.social',
            title: 'Mastodon',
            version: '4.3.0',
            description: '',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    window.localStorage.setItem(
      'solarium:sessions:v1',
      JSON.stringify([
        {
          id: 'public:mastodon.social',
          mode: 'public',
          instance: 'mastodon.social',
          accessToken: null,
          account: null,
        },
      ]),
    );
    window.localStorage.setItem('solarium:active-session:v1', 'public:mastodon.social');
    window.history.replaceState(null, '', '/thread/pub-42');

    const user = userEvent.setup();
    render(<App />);

    const mainThread = await screen.findByRole('region', { name: /^Thread$/i });
    expect(await within(mainThread).findByText(/Public thread post content/i)).toBeInTheDocument();
    // Guest mode does not render inline reply composer
    expect(within(mainThread).queryByRole('region', { name: /Reply to thread/i })).not.toBeInTheDocument();

    // Back button navigates to Local timeline in public mode
    await user.click(within(mainThread).getByRole('button', { name: /Back to Local/i }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/local');
    });

    fetchMock.mockRestore();
  }, 15_000);

  it('provides visibility, CW, emoji picker, and media upload controls in Quick Compose', async () => {
    const createStatusSpy = vi.spyOn(DemoMastodonClient.prototype, 'createStatus');
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await screen.findByRole('region', { name: 'Home' });

    const quickRegion = screen.getByRole('region', { name: /Quick post composer/i });
    await user.click(within(quickRegion).getByRole('button', { name: /Toggle content warning/i }));
    const quickCwInput = within(quickRegion).getByLabelText(/^Content warning$/i);
    await user.type(quickCwInput, 'Quick CW');

    await user.selectOptions(within(quickRegion).getByLabelText(/Post visibility/i), 'private');

    const quickFileInput = quickRegion.querySelector('input[type="file"]') as HTMLInputElement;
    expect(quickFileInput).not.toBeNull();
    const quickFile = new File(['hello'], 'quick.png', { type: 'image/png' });
    fireEvent.change(quickFileInput, { target: { files: [quickFile] } });

    await waitFor(() => {
      expect(within(quickRegion).getByLabelText(/Alt description for attachment 1/i)).toBeInTheDocument();
    });
    await user.type(within(quickRegion).getByLabelText(/Alt description for attachment 1/i), 'Quick alt');

    await user.type(within(quickRegion).getByLabelText(/Write a quick post/i), 'Hello from upgraded quick compose');
    await user.click(within(quickRegion).getByRole('button', { name: /^Publish$/i }));

    await waitFor(() => {
      expect(createStatusSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'Hello from upgraded quick compose',
          spoiler_text: 'Quick CW',
          visibility: 'private',
          media_ids: expect.arrayContaining([expect.any(String)]),
        }),
      );
    });
  }, 15_000);

  it('provides visibility, CW, emoji picker, and media upload controls in inline thread reply', async () => {
    const createStatusSpy = vi.spyOn(DemoMastodonClient.prototype, 'createStatus');
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    const feed = await screen.findByRole('region', { name: 'Home' });

    const targetCard = within(feed).getAllByRole('article')[0];
    await user.click(within(targetCard).getByRole('button', { name: /^Open thread by/i }));
    const inspector = await screen.findByRole('region', { name: /Thread Inspector/i });
    await user.click(
      within(inspector).getByRole('button', { name: /Open full thread in center column/i }),
    );

    const mainThread = await screen.findByRole('region', { name: /^Thread$/i });
    const inlineReply = await within(mainThread).findByRole('region', { name: /Reply to thread/i });

    // Toggle CW and fill warning
    await user.click(within(inlineReply).getByRole('button', { name: /Toggle content warning/i }));
    await user.type(within(inlineReply).getByLabelText(/^Content warning$/i), 'Reply CW');

    // Change visibility to unlisted
    await user.selectOptions(within(inlineReply).getByLabelText(/Post visibility/i), 'unlisted');

    // Attach media and verify preview + remove button exist
    const replyFileInput = inlineReply.querySelector('input[type="file"]') as HTMLInputElement;
    expect(replyFileInput).not.toBeNull();
    const replyFile = new File(['img'], 'reply.png', { type: 'image/png' });
    fireEvent.change(replyFileInput, { target: { files: [replyFile] } });
    await waitFor(() => {
      expect(within(inlineReply).getByLabelText(/Remove attachment 1/i)).toBeInTheDocument();
    });

    // Open emoji picker and insert an emoji
    await user.click(within(inlineReply).getByRole('button', { name: /^Insert emoji$/i }));
    const emojiDialog = await screen.findByRole('dialog', { name: 'Emoji picker' });
    const firstEmojiBtn = within(emojiDialog).getAllByRole('button').find((b) => b.getAttribute('title'));
    expect(firstEmojiBtn).toBeDefined();
    await user.click(firstEmojiBtn!);

    const replyTextarea = within(inlineReply).getByPlaceholderText(/Reply to @/i) as HTMLTextAreaElement;
    await user.type(replyTextarea, 'Inline reply with controls');
    await user.click(within(inlineReply).getByRole('button', { name: /^Reply$/i }));

    await waitFor(() => {
      expect(createStatusSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          spoiler_text: 'Reply CW',
          visibility: 'unlisted',
          media_ids: expect.arrayContaining([expect.any(String)]),
        }),
      );
    });
  }, 15_000);

  it('defers clearing inline reply draft on Full editor until published or explicitly discarded', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    const feed = await screen.findByRole('region', { name: 'Home' });
    const firstCard = within(feed).getAllByRole('article')[0];

    await user.click(within(firstCard).getByRole('button', { name: /^Reply \d+$/i }));
    const inspector = await screen.findByRole('region', { name: /Thread Inspector/i });
    const inlineReply = await within(inspector).findByRole('region', { name: /Reply to thread/i });
    const replyBox = within(inlineReply).getByRole('textbox') as HTMLTextAreaElement;

    await waitFor(() => {
      expect(replyBox.value).toMatch(/^@[\w.@+-]+\s$/);
    });
    const mentionPrefix = replyBox.value;

    await user.click(within(inlineReply).getByRole('button', { name: /Toggle content warning/i }));
    await user.type(within(inlineReply).getByLabelText(/^Content warning$/i), 'Deferred CW');
    await user.selectOptions(within(inlineReply).getByLabelText(/Post visibility/i), 'unlisted');
    await user.type(replyBox, 'Draft text preserved on cancel');

    // Click Full editor -> transfers content without clearing inline reply or creating duplicate draft
    await user.click(within(inlineReply).getByRole('button', { name: /Full editor/i }));
    const modal = await screen.findByRole('dialog', { name: /Reply/i });

    await waitFor(() => {
      expect((within(modal).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement).value).toBe(
        `${mentionPrefix}Draft text preserved on cancel`,
      );
    });
    expect((within(modal).getByLabelText(/Content warning/i) as HTMLInputElement).value).toBe('Deferred CW');
    expect((within(modal).getByLabelText(/Post visibility/i) as HTMLSelectElement).value).toBe('unlisted');

    // Inline reply input is NOT cleared yet, and only 1 draft exists
    expect(replyBox.value).toBe(`${mentionPrefix}Draft text preserved on cancel`);
    await waitFor(async () => {
      expect(await countDrafts('demo:solarium.demo')).toBe(1);
    });

    // Closing Full editor without publishing preserves the inline reply draft
    await user.click(within(modal).getByRole('button', { name: /Close composer/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Reply/i })).not.toBeInTheDocument();
    });
    expect(replyBox.value).toBe(`${mentionPrefix}Draft text preserved on cancel`);
    expect(await countDrafts('demo:solarium.demo')).toBe(1);

    // Reopen Full editor and publish -> clears the source inline reply draft
    await user.click(within(inlineReply).getByRole('button', { name: /Full editor/i }));
    const modal2 = await screen.findByRole('dialog', { name: /Reply/i });
    await user.click(within(modal2).getByRole('button', { name: /^Publish$/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Reply/i })).not.toBeInTheDocument();
    });
    await waitFor(async () => {
      expect(replyBox.value).toBe('');
      expect(await countDrafts('demo:solarium.demo')).toBe(0);
    });

    // Close Thread Inspector so RightRail Quick Compose is visible again
    await user.click(within(inspector).getByRole('button', { name: /Close inspector/i }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Thread Inspector/i })).not.toBeInTheDocument();
    });

    // Also verify Quick Compose explicit discard in Full editor clears QUICK_DRAFT_ID
    const quickRegion = await screen.findByRole('region', { name: /Quick post composer/i });
    const quickBox = within(quickRegion).getByLabelText(/Write a quick post/i) as HTMLTextAreaElement;
    await user.type(quickBox, 'Discard me from full editor');
    await user.click(within(quickRegion).getByRole('button', { name: /Full editor/i }));

    const quickModal = await screen.findByRole('dialog', { name: /New Post/i });
    // Edit slightly so the close confirmation banner appears, then click Discard
    await user.type(within(quickModal).getByPlaceholderText(/What’s on your mind/i), '!');
    await user.click(within(quickModal).getByRole('button', { name: /Close composer/i }));
    await user.click(await within(quickModal).findByRole('button', { name: /^Discard$/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });
    await waitFor(async () => {
      expect(quickBox.value).toBe('');
      expect(await getDraft('demo:solarium.demo', QUICK_DRAFT_ID)).toBeNull();
      expect(await countDrafts('demo:solarium.demo')).toBe(0);
    });

    // Sanity check inlineReplyDraftId helper export
    expect(inlineReplyDraftId('st-1')).toBe('inline-reply:st-1');
  }, 20_000);
});
