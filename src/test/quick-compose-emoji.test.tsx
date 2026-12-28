import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import type { CustomEmoji } from '../api/types';
import { findActiveEmoji, rankEmojiCandidates } from '../utils/emojiAutocomplete';
import { STANDARD_EMOJIS } from '../utils/standardEmojis';

async function launchDemo(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
}

describe('Emoji shortcode autocomplete helpers', () => {
  it('detects active :shortcode and closed :shortcode: tokens while ignoring URLs, times, and emoticons', () => {
    expect(findActiveEmoji('Haha :jo', 8)).toEqual({ start: 5, end: 8, query: 'jo', closed: false });
    expect(findActiveEmoji(':joy:', 5)).toEqual({ start: 0, end: 5, query: 'joy', closed: true });
    expect(findActiveEmoji('Great (:+1', 10)).toEqual({ start: 7, end: 10, query: '+1', closed: false });
    expect(findActiveEmoji(':100', 4)).toEqual({ start: 0, end: 4, query: '100', closed: false });

    // Non-triggers
    expect(findActiveEmoji(':j', 2)).toBeNull();
    expect(findActiveEmoji('https://example.com', 19)).toBeNull();
    expect(findActiveEmoji('Meet at 12:30', 13)).toBeNull();
    expect(findActiveEmoji('Happy :)', 8)).toBeNull();
    expect(findActiveEmoji('foo:bar', 7)).toBeNull();
  });

  it('ranks exact matches, keyword aliases, and server custom emojis accurately', () => {
    const custom: CustomEmoji[] = [
      {
        shortcode: 'solarium_sun',
        url: 'https://solarium.demo/emoji/sun.png',
        static_url: 'https://solarium.demo/emoji/sun.png',
        visible_in_picker: true,
        category: 'Solarium',
      },
      {
        shortcode: 'hidden_emoji',
        url: 'https://solarium.demo/emoji/hidden.png',
        static_url: 'https://solarium.demo/emoji/hidden.png',
        visible_in_picker: false,
      },
    ];

    const joyMatches = rankEmojiCandidates(custom, STANDARD_EMOJIS, 'joy', false);
    expect(joyMatches[0]).toMatchObject({ kind: 'unicode', shortcode: 'joy', emoji: '😂' });

    const closedJoy = rankEmojiCandidates(custom, STANDARD_EMOJIS, 'joy', true);
    expect(closedJoy).toHaveLength(1);
    expect(closedJoy[0]).toMatchObject({ kind: 'unicode', shortcode: 'joy', emoji: '😂' });

    const aliasMatches = rankEmojiCandidates(custom, STANDARD_EMOJIS, 'thumbsup', false);
    expect(aliasMatches[0]).toMatchObject({ kind: 'unicode', shortcode: '+1', emoji: '👍' });

    const customMatches = rankEmojiCandidates(custom, STANDARD_EMOJIS, 'solarium', false);
    expect(customMatches[0]).toMatchObject({ kind: 'custom', shortcode: 'solarium_sun' });
    expect(customMatches.some((m) => m.shortcode === 'hidden_emoji')).toBe(false);
  });
});

describe('Quick Compose emoji autocomplete and picker', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('autocompletes standard Unicode emojis (e.g. :joy:) and server custom emojis in Quick Compose', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    const quickInput = screen.getByLabelText(/Write a quick post/i) as HTMLTextAreaElement;
    const mentionField = quickInput.closest('.mention-field') as HTMLElement;
    const liveStatus = within(mentionField).getByRole('status');

    // Type :joy and select via Enter -> inserts 😂
    await user.type(quickInput, 'So funny :joy');
    const listbox = await screen.findByRole('listbox', { name: 'Emoji suggestions' });
    expect(within(listbox).getByRole('option', { name: /:joy:/i })).toBeInTheDocument();
    expect(liveStatus).toHaveTextContent(/emoji suggestion/i);

    await user.keyboard('{Enter}');
    expect(quickInput.value).toBe('So funny 😂 ');
    expect(screen.queryByRole('listbox', { name: 'Emoji suggestions' })).not.toBeInTheDocument();

    // Typing a closed shortcode :fire: still offers exact match and replaces cleanly on Tab
    await user.type(quickInput, ':fire:');
    const closedListbox = await screen.findByRole('listbox', { name: 'Emoji suggestions' });
    expect(within(closedListbox).getByRole('option', { name: /:fire:/i })).toBeInTheDocument();
    await user.keyboard('{Tab}');
    expect(quickInput.value).toBe('So funny 😂 🔥 ');

    // Server custom emoji autocomplete inserts :shortcode:
    await user.type(quickInput, ':solarium_s');
    const customListbox = await screen.findByRole('listbox', { name: 'Emoji suggestions' });
    expect(within(customListbox).getByRole('option', { name: /:solarium_sun:/i })).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(quickInput.value).toBe('So funny 😂 🔥 :solarium_sun: ');

    // Escape dismisses emoji suggestions and clears live announcement
    await user.type(quickInput, ':hea');
    await screen.findByRole('listbox', { name: 'Emoji suggestions' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox', { name: 'Emoji suggestions' })).not.toBeInTheDocument();
    expect(liveStatus).toHaveTextContent('');
  });

  it('opens the Quick Compose emoji picker, filters standard and server emojis, inserts at caret, and restores focus on Escape', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    const quickSection = screen.getByRole('region', { name: /Quick post composer/i });
    const quickInput = within(quickSection).getByLabelText(/Write a quick post/i) as HTMLTextAreaElement;
    const emojiTrigger = within(quickSection).getByRole('button', { name: /^Insert emoji$/i });

    await user.type(quickInput, 'Hello ');
    await user.click(emojiTrigger);

    const pickerDialog = await screen.findByRole('dialog', { name: 'Emoji picker' });
    const searchInput = within(pickerDialog).getByRole('searchbox', { name: 'Search emojis' });
    await waitFor(() => {
      expect(searchInput).toHaveFocus();
    });

    // Escape closes picker and restores focus to trigger
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Emoji picker' })).not.toBeInTheDocument();
    expect(emojiTrigger).toHaveFocus();

    // Reopen, search for joy, insert standard Unicode emoji
    await user.click(emojiTrigger);
    const reopenedDialog = await screen.findByRole('dialog', { name: 'Emoji picker' });
    const reopenedSearch = within(reopenedDialog).getByRole('searchbox', { name: 'Search emojis' });
    await waitFor(() => {
      expect(reopenedSearch).toHaveFocus();
    });

    await user.type(reopenedSearch, 'joy');
    await user.click(within(reopenedDialog).getByRole('button', { name: 'Insert :joy:' }));
    expect(screen.queryByRole('dialog', { name: 'Emoji picker' })).not.toBeInTheDocument();
    expect(quickInput.value).toBe('Hello 😂');
    await waitFor(() => {
      expect(quickInput).toHaveFocus();
    });

    // Insert a server custom emoji from the same picker
    await user.click(emojiTrigger);
    const customDialog = await screen.findByRole('dialog', { name: 'Emoji picker' });
    const customSearch = within(customDialog).getByRole('searchbox', { name: 'Search emojis' });
    await waitFor(() => {
      expect(customSearch).toHaveFocus();
    });
    await user.type(customSearch, 'solarium_sun');
    await user.click(await within(customDialog).findByRole('button', { name: 'Insert :solarium_sun:' }));
    expect(quickInput.value).toBe('Hello 😂 :solarium_sun: ');
  });

  it('positions the full ComposerModal emoji picker with viewport-clamped fixed positioning and inserts both Unicode and custom emojis', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const composerDialog = await screen.findByRole('dialog', { name: /New Post/i });
    const textarea = within(composerDialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement;
    const emojiTrigger = within(composerDialog).getByRole('button', { name: /Insert custom emoji/i });

    // Simulate the trigger sitting near the right edge of a 1024x768 viewport (as in the 600px modal)
    const origInnerWidth = window.innerWidth;
    const origInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
    emojiTrigger.getBoundingClientRect = () =>
      ({
        left: 720,
        right: 800,
        top: 460,
        bottom: 492,
        width: 80,
        height: 32,
        x: 720,
        y: 460,
        toJSON: () => ({}),
      }) as DOMRect;

    try {
      await user.click(emojiTrigger);
      const pickerDialog = within(composerDialog).getByRole('dialog', { name: /Custom emoji picker/i });
      expect(pickerDialog.style.position).toBe('fixed');
      const leftPx = Number.parseFloat(pickerDialog.style.left);
      const widthPx = Number.parseFloat(pickerDialog.style.width);
      const maxHeightPx = Number.parseFloat(pickerDialog.style.maxHeight);
      expect(leftPx).toBeGreaterThanOrEqual(8);
      expect(leftPx + widthPx).toBeLessThanOrEqual(800);
      expect(maxHeightPx).toBeGreaterThanOrEqual(180);
      expect(maxHeightPx).toBeLessThanOrEqual(320);

      // Search and insert a standard Unicode emoji in the full composer
      const searchInput = within(pickerDialog).getByRole('searchbox', { name: /Search custom emojis/i });
      await waitFor(() => {
        expect(searchInput).toHaveFocus();
      });
      await user.type(searchInput, 'joy');
      await user.click(within(pickerDialog).getByRole('button', { name: 'Insert :joy:' }));
      expect(textarea.value).toBe('😂');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerWidth });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origInnerHeight });
    }
  });
});
