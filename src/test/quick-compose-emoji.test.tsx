import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CustomEmoji } from '../api/types';

const MockTestContext = React.createContext<unknown>(null);

vi.mock('../state/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../state/AppContext')>();
  const useResolved = <T,>(fallback: () => T): T => {
    const mockVal = React.useContext(MockTestContext);
    return (mockVal ?? fallback()) as T;
  };
  return {
    ...actual,
    useAppCore: () => useResolved(actual.useAppCore),
    useAppSession: () => useResolved(actual.useAppSession),
    useAppDirectory: () => useResolved(actual.useAppDirectory),
    useAppPrefs: () => useResolved(actual.useAppPrefs),
    useAppNavigation: () => useResolved(actual.useAppNavigation),
    useAppActions: () => useResolved(actual.useAppActions),
    useAppInspector: () => useResolved(actual.useAppInspector),
    useAppDrawers: () => useResolved(actual.useAppDrawers),
    useAppDraftCount: () => useResolved(actual.useAppDraftCount),
    useAppModals: () => useResolved(actual.useAppModals),
  };
});

import { App } from '../App';
import { QuickEmojiPickerPopover } from '../components/QuickEmojiPickerPopover';
import { findActiveEmoji, rankEmojiCandidates } from '../utils/emojiAutocomplete';
import { STANDARD_EMOJIS } from '../utils/standardEmojis';

async function launchDemo(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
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

    const quickInput = (await screen.findByLabelText(
      /Write a quick post/i,
      {},
      { timeout: 4000 },
    )) as HTMLTextAreaElement;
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
    const quickInput = (await within(quickSection).findByLabelText(/Write a quick post/i)) as HTMLTextAreaElement;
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
    const emojiTrigger = within(composerDialog).getByRole('button', { name: /^Insert emoji$/i });
    expect(emojiTrigger).not.toHaveAttribute('aria-controls');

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
      const pickerDialog = within(composerDialog).getByRole('dialog', { name: /^Emoji picker$/i });
      expect(pickerDialog.id).toBeTruthy();
      expect(emojiTrigger).toHaveAttribute('aria-controls', pickerDialog.id);
      expect(pickerDialog.style.position).toBe('fixed');
      const leftPx = Number.parseFloat(pickerDialog.style.left);
      const widthPx = Number.parseFloat(pickerDialog.style.width);
      const maxHeightPx = Number.parseFloat(pickerDialog.style.maxHeight);
      expect(leftPx).toBeGreaterThanOrEqual(8);
      expect(leftPx + widthPx).toBeLessThanOrEqual(800);
      expect(maxHeightPx).toBeGreaterThanOrEqual(180);
      expect(maxHeightPx).toBeLessThanOrEqual(320);

      // Search and insert a standard Unicode emoji in the full composer
      const searchInput = within(pickerDialog).getByRole('searchbox', { name: /^Search emojis$/i });
      await waitFor(() => {
        expect(searchInput).toHaveFocus();
      });
      await user.type(searchInput, 'joy');
      await user.click(within(pickerDialog).getByRole('button', { name: 'Insert :joy:' }));
      expect(textarea.value).toBe('😂');
      expect(emojiTrigger).not.toHaveAttribute('aria-controls');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerWidth });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origInnerHeight });
    }
  });

  it('supports roving tabindex, 2D arrow-key and Home/End grid navigation, live status announcements, semantic category groups, decorative alt="", and aria-controls', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    const quickSection = screen.getByRole('region', { name: /Quick post composer/i });
    const emojiTrigger = within(quickSection).getByRole('button', { name: /^Insert emoji$/i });
    expect(emojiTrigger).not.toHaveAttribute('aria-controls');

    await user.click(emojiTrigger);
    const pickerDialog = await screen.findByRole('dialog', { name: 'Emoji picker' });
    expect(pickerDialog.id).toBeTruthy();
    expect(emojiTrigger).toHaveAttribute('aria-controls', pickerDialog.id);

    const searchInput = within(pickerDialog).getByRole('searchbox', { name: 'Search emojis' });
    await waitFor(() => {
      expect(searchInput).toHaveFocus();
    });

    // Semantic category groups with h3 headings linked by aria-labelledby
    const groups = within(pickerDialog).getAllByRole('group');
    expect(groups.length).toBeGreaterThan(1);
    for (const group of groups) {
      const labelledBy = group.getAttribute('aria-labelledby');
      expect(labelledBy).toBeTruthy();
      const heading = within(group).getByRole('heading', { level: 3 });
      expect(heading.id).toBe(labelledBy);
    }

    // Custom emoji images are decorative (alt="") because parent button carries aria-label
    const customImgs = pickerDialog.querySelectorAll<HTMLImageElement>('.emoji-picker-btn img');
    expect(customImgs.length).toBeGreaterThan(0);
    for (const img of customImgs) {
      expect(img).toHaveAttribute('alt', '');
    }

    // Roving tabindex: exactly one emoji button has tabIndex=0, all others have tabIndex=-1
    const allButtons = within(pickerDialog).getAllByRole('button');
    expect(allButtons.length).toBeGreaterThan(10);
    expect(allButtons.filter((b) => b.tabIndex === 0)).toHaveLength(1);
    expect(allButtons[0].tabIndex).toBe(0);
    expect(allButtons[1].tabIndex).toBe(-1);

    // ArrowDown from search input moves focus to active emoji button
    await user.keyboard('{ArrowDown}');
    expect(allButtons[0]).toHaveFocus();

    // ArrowRight / ArrowLeft move horizontally and update roving tabIndex
    await user.keyboard('{ArrowRight}');
    expect(allButtons[1]).toHaveFocus();
    expect(allButtons[1].tabIndex).toBe(0);
    expect(allButtons[0].tabIndex).toBe(-1);

    await user.keyboard('{ArrowLeft}');
    expect(allButtons[0]).toHaveFocus();
    expect(allButtons[0].tabIndex).toBe(0);

    // ArrowDown / ArrowUp move vertically across rows
    await user.keyboard('{ArrowDown}');
    const afterDown = document.activeElement as HTMLButtonElement;
    expect(afterDown).not.toBe(allButtons[0]);
    expect(allButtons).toContain(afterDown);
    expect(afterDown.tabIndex).toBe(0);

    await user.keyboard('{ArrowUp}');
    expect(allButtons[0]).toHaveFocus();

    // End / Home jump to last and first emoji buttons (virtual list scrolls to render the target)
    await user.keyboard('{End}');
    const buttonsAfterEnd = within(pickerDialog).getAllByRole('button');
    const lastButton = buttonsAfterEnd[buttonsAfterEnd.length - 1];
    await waitFor(() => {
      expect(lastButton).toHaveFocus();
    });
    expect(lastButton.tabIndex).toBe(0);

    await user.keyboard('{Home}');
    const buttonsAfterHome = within(pickerDialog).getAllByRole('button');
    await waitFor(() => {
      expect(buttonsAfterHome[0]).toHaveFocus();
    });
    expect(buttonsAfterHome[0].tabIndex).toBe(0);

    // Live status region announces debounced match count, empty state, and clears when query resets
    const liveStatus = within(pickerDialog).getByRole('status');
    expect(liveStatus).toHaveAttribute('aria-live', 'polite');
    expect(liveStatus).toHaveAttribute('aria-atomic', 'true');
    expect(liveStatus).toHaveTextContent('');

    await user.click(searchInput);
    await user.type(searchInput, 'solarium_sun');
    await waitFor(() => {
      expect(liveStatus).toHaveTextContent('1 matching emoji.');
    });

    // Empty state announces "No matching emojis." via live region while visible empty div is aria-hidden
    await user.clear(searchInput);
    await user.type(searchInput, 'zzzz_no_such_emoji_xyz');
    await waitFor(() => {
      expect(liveStatus).toHaveTextContent('No matching emojis.');
    });
    const visibleEmpty = within(pickerDialog).getByText('No matching emojis.', { selector: 'div:not(.sr-only)' });
    expect(visibleEmpty).toHaveAttribute('aria-hidden', 'true');

    // Clearing query resets activeIndex to 0 and clears live status
    await user.clear(searchInput);
    await waitFor(() => {
      expect(liveStatus).toHaveTextContent('');
    });
    const resetButtons = within(pickerDialog).getAllByRole('button');
    expect(resetButtons[0].tabIndex).toBe(0);

    // Closing removes aria-controls
    await user.keyboard('{Escape}');
    expect(emojiTrigger).not.toHaveAttribute('aria-controls');
  });
});

describe('QuickEmojiPickerPopover virtualization and deferred search', () => {
  function makeLargeCustomEmojiCatalog(count: number): CustomEmoji[] {
    const categories = ['Animals', 'Reactions', 'Space', 'Tech', 'Food'];
    const list: CustomEmoji[] = Array.from({ length: count }, (_, idx) => ({
      shortcode: `custom_emoji_${idx}`,
      url: `https://example.test/emoji/${idx}.png`,
      static_url: `https://example.test/emoji/${idx}.png`,
      visible_in_picker: true,
      category: categories[Math.floor(idx / 400) % categories.length],
    }));
    list.push({
      shortcode: 'hidden_secret_emoji',
      url: 'https://example.test/emoji/hidden.png',
      static_url: 'https://example.test/emoji/hidden.png',
      visible_in_picker: false,
      category: 'Hidden',
    });
    return list;
  }

  it('bounds rendered DOM buttons on a 2,000-entry custom catalog, updates rows on scroll, filters via search, and handles zero results', async () => {
    const user = userEvent.setup();
    const customEmojis = makeLargeCustomEmojiCatalog(2000);
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const wrapperRef = React.createRef<HTMLDivElement>();
    const triggerRef = React.createRef<HTMLButtonElement>();

    const mockCtx = {
      customEmojis,
      ensureCustomEmojis: vi.fn().mockResolvedValue(customEmojis),
    };

    render(
      <MockTestContext.Provider value={mockCtx}>
        <div ref={wrapperRef}>
          <button ref={triggerRef} type="button">
            Open emoji picker
          </button>
          <QuickEmojiPickerPopover
            wrapperRef={wrapperRef}
            triggerRef={triggerRef}
            onSelect={onSelect}
            onClose={onClose}
          />
        </div>
      </MockTestContext.Provider>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Emoji picker' });
    const scrollContainer = dialog.querySelector('.emoji-picker-scroll') as HTMLDivElement;
    expect(scrollContainer).toBeTruthy();

    // Initial render should fall back to 260px viewport height in jsdom and bound rendered buttons
    const initialButtons = dialog.querySelectorAll('button.emoji-picker-btn');
    expect(initialButtons.length).toBeGreaterThan(0);
    expect(initialButtons.length).toBeLessThan(150);
    expect(within(dialog).getByRole('button', { name: 'Insert :custom_emoji_0:' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Insert :custom_emoji_1500:' })).not.toBeInTheDocument();

    // Bottom spacer should be present and aria-hidden
    const initialSpacers = scrollContainer.querySelectorAll('[aria-hidden="true"]');
    expect(initialSpacers.length).toBeGreaterThanOrEqual(1);

    // Scroll down into the middle of the 2,000-entry catalog and verify visible slice updates
    Object.defineProperty(scrollContainer, 'clientHeight', { configurable: true, value: 260 });
    Object.defineProperty(scrollContainer, 'scrollTop', { configurable: true, writable: true, value: 4000 });
    fireEvent.scroll(scrollContainer);

    await waitFor(() => {
      expect(within(dialog).queryByRole('button', { name: 'Insert :custom_emoji_0:' })).not.toBeInTheDocument();
    });
    const scrolledButtons = dialog.querySelectorAll('button.emoji-picker-btn');
    expect(scrolledButtons.length).toBeGreaterThan(0);
    expect(scrolledButtons.length).toBeLessThan(150);
    const scrolledLabels = Array.from(scrolledButtons).map((btn) => btn.getAttribute('aria-label') ?? '');
    expect(scrolledLabels.some((label) => /custom_emoji_[6789]\d\d/.test(label))).toBe(true);

    // Search for a deep custom emoji: should reset scrollTop to 0 and render the match immediately
    const searchInput = within(dialog).getByRole('searchbox', { name: 'Search emojis' });
    await user.type(searchInput, 'custom_emoji_1999');

    const matchButton = await within(dialog).findByRole('button', { name: 'Insert :custom_emoji_1999:' });
    expect(scrollContainer.scrollTop).toBe(0);
    await user.click(matchButton);
    expect(onSelect).toHaveBeenCalledWith(':custom_emoji_1999:', true);

    // Hidden custom emojis (visible_in_picker === false) must never appear in search results
    await user.clear(searchInput);
    await user.type(searchInput, 'hidden_secret_emoji');
    await waitFor(() => {
      expect(within(dialog).getByText('No matching emojis.', { selector: 'div:not(.sr-only)' })).toBeInTheDocument();
    });
    expect(within(dialog).queryByRole('button', { name: 'Insert :hidden_secret_emoji:' })).not.toBeInTheDocument();

    // Standard emoji keyword search still works after custom filtering
    await user.clear(searchInput);
    await user.type(searchInput, 'thumbsup');
    const thumbsUpButton = await within(dialog).findByRole('button', { name: 'Insert :+1:' });
    await user.click(thumbsUpButton);
    expect(onSelect).toHaveBeenCalledWith('👍', false);

    // Zero-result query displays empty state with no emoji buttons
    await user.clear(searchInput);
    await user.type(searchInput, 'zzzz_no_such_emoji_xyz');
    await waitFor(() => {
      expect(within(dialog).getByText('No matching emojis.', { selector: 'div:not(.sr-only)' })).toBeInTheDocument();
    });
    expect(dialog.querySelectorAll('button.emoji-picker-btn')).toHaveLength(0);
  });

  it('recomputes column count when viewport narrows below 328px', async () => {
    const customEmojis = makeLargeCustomEmojiCatalog(40);
    const wrapperRef = React.createRef<HTMLDivElement>();
    const triggerRef = React.createRef<HTMLButtonElement>();
    const mockCtx = {
      customEmojis,
      ensureCustomEmojis: vi.fn().mockResolvedValue(customEmojis),
    };

    const origInnerWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 240 });

    try {
      render(
        <MockTestContext.Provider value={mockCtx}>
          <div ref={wrapperRef}>
            <button ref={triggerRef} type="button">
              Open emoji picker
            </button>
            <QuickEmojiPickerPopover
              wrapperRef={wrapperRef}
              triggerRef={triggerRef}
              onSelect={() => {}}
              onClose={() => {}}
            />
          </div>
        </MockTestContext.Provider>,
      );

      const dialog = screen.getByRole('dialog', { name: 'Emoji picker' });
      const firstEmojiRow = dialog.querySelector('.emoji-picker-virtual-row') as HTMLDivElement;
      expect(firstEmojiRow).toBeTruthy();
      // At 240px viewport, popover width is 224px -> content width 200px -> 5 columns (fewer than 7 at 328px)
      const buttonsInFirstRow = firstEmojiRow.querySelectorAll('button.emoji-picker-btn');
      expect(buttonsInFirstRow.length).toBe(5);
      expect(firstEmojiRow.style.gridTemplateColumns).toBe('repeat(5, minmax(0, 1fr))');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerWidth });
    }
  });
});
