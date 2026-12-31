import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { LanguagePicker } from '../components/LanguagePicker';
import {
  filterLanguageOptions,
  getAllLanguageOptions,
  getLanguageDisplayName,
  loadRecentLanguages,
  normalizeLanguageCode,
  saveRecentLanguage,
} from '../utils/languages';

describe('Shared language catalog (src/utils/languages.ts)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('filters languages by ISO 639-1 code, English name, native name, and diacritic-folded text', () => {
    const options = getAllLanguageOptions();

    const byCode = filterLanguageOptions(options, 'fr');
    expect(byCode[0]?.code).toBe('fr');

    const byEnglish = filterLanguageOptions(options, 'French');
    expect(byEnglish[0]?.code).toBe('fr');

    const byNative = filterLanguageOptions(options, 'Français');
    expect(byNative[0]?.code).toBe('fr');

    const byFolded = filterLanguageOptions(options, 'francais');
    expect(byFolded[0]?.code).toBe('fr');

    const japanese = filterLanguageOptions(options, '日本語');
    expect(japanese[0]?.code).toBe('ja');
  });

  it('persists recent language selections in most-recent order without duplicates', () => {
    expect(loadRecentLanguages()).toEqual([]);

    saveRecentLanguage('es');
    saveRecentLanguage('ja');
    saveRecentLanguage('fr');
    expect(loadRecentLanguages()).toEqual(['fr', 'ja', 'es']);

    // Re-selecting an existing language moves it to the top
    saveRecentLanguage('ES');
    expect(loadRecentLanguages()).toEqual(['es', 'fr', 'ja']);

    // Unknown codes are ignored
    saveRecentLanguage('zzz');
    expect(loadRecentLanguages()).toEqual(['es', 'fr', 'ja']);
  });

  it('normalizes regional tags to lowercase ISO 639-1 codes', () => {
    expect(normalizeLanguageCode('en-US')).toBe('en');
    expect(normalizeLanguageCode('  PT_BR ')).toBe('pt');
    expect(normalizeLanguageCode('')).toBe('');
  });

  it('falls back to curated English names when Intl.DisplayNames is unavailable', () => {
    const originalDisplayNames = Intl.DisplayNames;
    Object.defineProperty(Intl, 'DisplayNames', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    try {
      expect(getLanguageDisplayName('fr')).toBe('French');
      expect(getLanguageDisplayName('ja')).toBe('Japanese');
      expect(getLanguageDisplayName('es')).toBe('Spanish');

      const options = getAllLanguageOptions();
      const french = options.find((opt) => opt.code === 'fr');
      expect(french).toEqual({
        code: 'fr',
        name: 'French',
        nativeName: 'Français',
        label: 'French — Français',
      });
    } finally {
      Object.defineProperty(Intl, 'DisplayNames', {
        value: originalDisplayNames,
        configurable: true,
        writable: true,
      });
    }
  });
});

describe('LanguagePicker component', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('filters by fr, French, or Français and selects via Enter or click with focus restoration', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <LanguagePicker
        value="en"
        onChange={onChange}
        compact
        ariaLabel="Post language"
        dialogLabel="Select post language"
      />,
    );

    const trigger = screen.getByRole('button', { name: /Post language: English/i });
    expect(trigger).toHaveTextContent('English');

    // Open picker and search by ISO code "fr", select with Enter
    await user.click(trigger);
    const searchInput = await screen.findByPlaceholderText(/Search languages or codes/i);
    await user.type(searchInput, 'fr');
    await user.keyboard('{Enter}');

    expect(onChange).toHaveBeenLastCalledWith('fr');
    expect(screen.queryByRole('dialog', { name: /Select post language/i })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // Recent section should now include French on next open
    await user.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: /Select post language/i });
    expect(within(dialog).getByText(/^Recent$/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('option', { name: /French — Français/i })).toBeInTheDocument();

    // Search by native name "Français" and click
    const searchInput2 = within(dialog).getByPlaceholderText(/Search languages or codes/i);
    await user.type(searchInput2, 'Français');
    await user.click(within(dialog).getByRole('option', { name: /French — Français/i }));

    expect(onChange).toHaveBeenLastCalledWith('fr');
    expect(trigger).toHaveFocus();
  });

  it('supports arrow-key navigation, Escape to close with focus restoration, and Auto option', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <div>
        <label htmlFor="test-lang-picker">Translation target language</label>
        <LanguagePicker
          id="test-lang-picker"
          value="es"
          onChange={onChange}
          allowAuto
          autoLabel="Auto (account or browser)"
          dialogLabel="Select translation target language"
        />
      </div>,
    );

    const trigger = screen.getByLabelText('Translation target language');
    expect(trigger).toHaveTextContent('Spanish');

    // Open and press Escape -> closes and restores focus
    await user.click(trigger);
    await screen.findByRole('dialog', { name: /Select translation target language/i });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /Select translation target language/i })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // Open and select Auto (account or browser)
    await user.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: /Select translation target language/i });
    const searchInput = within(dialog).getByPlaceholderText(/Search languages or codes/i);
    await user.type(searchInput, 'auto');
    await user.keyboard('{ArrowDown}{ArrowUp}{Enter}');

    expect(onChange).toHaveBeenLastCalledWith('');
    expect(trigger).toHaveFocus();
  });

  it('removes listbox options from Tab order and exits the popover cleanly on Tab', async () => {
    const user = userEvent.setup();

    render(
      <div>
        <LanguagePicker
          value="en"
          onChange={vi.fn()}
          allowAuto
          ariaLabel="Post language"
          dialogLabel="Select post language"
        />
        <button type="button">Next control</button>
      </div>,
    );

    const trigger = screen.getByRole('button', { name: /Post language: English/i });
    const nextControl = screen.getByRole('button', { name: 'Next control' });

    await user.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: /Select post language/i });
    const searchInput = within(dialog).getByRole('combobox', { name: /Search languages or codes/i });

    await waitFor(() => {
      expect(searchInput).toHaveFocus();
    });

    const listbox = within(dialog).getByRole('listbox', { name: /Select post language/i });
    expect(listbox).toHaveAttribute('tabindex', '-1');

    const options = dialog.querySelectorAll<HTMLButtonElement>('[role="option"]');
    expect(options.length).toBeGreaterThan(10);
    for (const option of options) {
      expect(option).toHaveAttribute('tabindex', '-1');
    }

    await user.tab();
    expect(nextControl).toHaveFocus();
    expect(screen.queryByRole('dialog', { name: /Select post language/i })).not.toBeInTheDocument();
  });

  it('exposes valid ARIA group roles, labelledby headings, conditional aria-controls, and clean empty state', async () => {
    const user = userEvent.setup();
    saveRecentLanguage('fr');

    render(
      <LanguagePicker
        value="en"
        onChange={vi.fn()}
        allowAuto
        ariaLabel="Post language"
        dialogLabel="Select post language"
      />,
    );

    const trigger = screen.getByRole('button', { name: /Post language: English/i });
    expect(trigger).not.toHaveAttribute('aria-controls');

    await user.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: /Select post language/i });
    expect(dialog.id).toBeTruthy();
    expect(trigger).toHaveAttribute('aria-controls', dialog.id);

    const listbox = within(dialog).getByRole('listbox', { name: /Select post language/i });
    const groups = Array.from(listbox.children);
    expect(groups.length).toBe(3);
    for (const group of groups) {
      expect(group).toHaveAttribute('role', 'group');
    }

    expect(groups[0]).toHaveAttribute('aria-label', 'Automatic language');

    const recentHeadingId = groups[1].getAttribute('aria-labelledby');
    expect(recentHeadingId).toBeTruthy();
    const recentHeading = document.getElementById(recentHeadingId!);
    expect(recentHeading).toHaveTextContent('Recent');
    expect(recentHeading).toHaveAttribute('role', 'presentation');

    const allHeadingId = groups[2].getAttribute('aria-labelledby');
    expect(allHeadingId).toBeTruthy();
    const allHeading = document.getElementById(allHeadingId!);
    expect(allHeading).toHaveTextContent('All languages');
    expect(allHeading).toHaveAttribute('role', 'presentation');

    // Filtered list group uses explicit aria-label when section heading is hidden
    const searchInput = within(dialog).getByRole('combobox', { name: /Search languages or codes/i });
    await user.type(searchInput, 'fr');
    const filteredGroups = Array.from(listbox.children);
    expect(filteredGroups.length).toBe(1);
    expect(filteredGroups[0]).toHaveAttribute('role', 'group');
    expect(filteredGroups[0]).toHaveAttribute('aria-label', 'Matching languages');
    expect(filteredGroups[0]).not.toHaveAttribute('aria-labelledby');

    // Empty state is rendered outside role="listbox" so listbox has no invalid children
    await user.clear(searchInput);
    await user.type(searchInput, 'zzzzzz');
    const emptyState = dialog.querySelector('.language-picker-empty');
    expect(emptyState).toHaveTextContent('No matching languages.');
    expect(listbox.contains(emptyState)).toBe(false);
    expect(listbox).toHaveAttribute('hidden');

    // Closing removes aria-controls
    await user.keyboard('{Escape}');
    expect(trigger).not.toHaveAttribute('aria-controls');
  });

  it('scrolls active option into view on Arrow/Home/End keys but not on pointer hover', async () => {
    const user = userEvent.setup();
    const scrollIntoViewMock = vi.fn();
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;

    try {
      render(
        <LanguagePicker
          value="en"
          onChange={vi.fn()}
          allowAuto
          ariaLabel="Post language"
          dialogLabel="Select post language"
        />,
      );

      const trigger = screen.getByRole('button', { name: /Post language: English/i });
      await user.click(trigger);
      const dialog = await screen.findByRole('dialog', { name: /Select post language/i });
      const searchInput = within(dialog).getByRole('combobox', { name: /Search languages or codes/i });
      await waitFor(() => {
        expect(searchInput).toHaveFocus();
      });

      scrollIntoViewMock.mockClear();

      // Pointer hover should NOT trigger scrollIntoView
      const options = dialog.querySelectorAll<HTMLButtonElement>('[role="option"]');
      await user.hover(options[3]);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();

      // ArrowDown triggers scrollIntoView({ block: 'nearest' })
      await user.keyboard('{ArrowDown}');
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
      expect(scrollIntoViewMock).toHaveBeenLastCalledWith({ block: 'nearest' });

      // ArrowUp triggers scrollIntoView({ block: 'nearest' })
      await user.keyboard('{ArrowUp}');
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(2);
      expect(scrollIntoViewMock).toHaveBeenLastCalledWith({ block: 'nearest' });

      // End triggers scrollIntoView({ block: 'nearest' })
      await user.keyboard('{End}');
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(3);
      expect(scrollIntoViewMock).toHaveBeenLastCalledWith({ block: 'nearest' });

      // Home triggers scrollIntoView({ block: 'nearest' })
      await user.keyboard('{Home}');
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(4);
      expect(scrollIntoViewMock).toHaveBeenLastCalledWith({ block: 'nearest' });
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it('announces filtered match counts (debounced) and empty states via a polite live status region', async () => {
    const user = userEvent.setup();

    render(
      <LanguagePicker
        value="en"
        onChange={vi.fn()}
        allowAuto
        ariaLabel="Post language"
        dialogLabel="Select post language"
      />,
    );

    const trigger = screen.getByRole('button', { name: /Post language: English/i });
    await user.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: /Select post language/i });
    const statusRegion = within(dialog).getByRole('status');
    expect(statusRegion).toHaveAttribute('aria-live', 'polite');
    expect(statusRegion).toHaveAttribute('aria-atomic', 'true');
    expect(statusRegion).toHaveTextContent('');

    const searchInput = within(dialog).getByRole('combobox', { name: /Search languages or codes/i });

    // Plural debounced match count
    await user.type(searchInput, 'an');
    await waitFor(
      () => {
        expect(statusRegion.textContent).toMatch(/^\d+ matching languages\.$/);
      },
      { timeout: 1500 },
    );

    // Singular debounced match count
    await user.clear(searchInput);
    await user.type(searchInput, '日本語');
    await waitFor(
      () => {
        expect(statusRegion).toHaveTextContent('1 matching language.');
      },
      { timeout: 1500 },
    );

    // Immediate zero-match announcement
    await user.clear(searchInput);
    await user.type(searchInput, 'zzzzzz');
    expect(statusRegion).toHaveTextContent('No matching languages.');

    // Cleared query clears live status
    await user.clear(searchInput);
    expect(statusRegion).toHaveTextContent('');
  });
});

describe('Plain-language copy pass across Auth, Composer, Settings, and Push', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('uses plain outcome-focused copy on AuthScreen without version numbers or insider terms', async () => {
    render(<App />);

    expect(await screen.findByRole('button', { name: /^Try interactive demo$/i })).toBeInTheDocument();
    expect(screen.getByText('Focused Timeline & Live Threads')).toBeInTheDocument();
    expect(screen.getByText('Calm Boosts Strip')).toBeInTheDocument();
    expect(screen.getByText('Comfortable & Keyboard-Ready')).toBeInTheDocument();

    expect(screen.queryByText(/Mastodon 5\.0/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Mastodon instance/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Phanpy/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Elk/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/WCAG/i)).not.toBeInTheDocument();
  });

  it('replaces raw language inputs and jargon in Composer and Settings', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /^Try interactive demo$/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Open Composer and verify Content warning button + searchable LanguagePicker
    await user.click(screen.getAllByRole('button', { name: /New Post/i })[0]);
    const composer = await screen.findByRole('dialog', { name: /New Post/i });
    expect(within(composer).getByRole('button', { name: /^Content warning$/i })).toBeInTheDocument();
    expect(within(composer).queryByRole('button', { name: /^CW$/i })).not.toBeInTheDocument();
    expect(within(composer).queryByLabelText(/Post language code/i)).not.toBeInTheDocument();

    const langTrigger = within(composer).getByRole('button', { name: /Post language: English/i });
    await user.click(langTrigger);
    const langDialog = await screen.findByRole('dialog', { name: /Select post language/i });
    await user.type(within(langDialog).getByPlaceholderText(/Search languages or codes/i), 'es');
    await user.keyboard('{Enter}');
    expect(within(composer).getByRole('button', { name: /Post language: Spanish/i })).toBeInTheDocument();

    await user.keyboard('{Escape}');

    // Navigate to Settings and check plain-language labels + LanguagePickers
    await user.click(screen.getAllByRole('button', { name: /Settings/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });

    const fediToggle = screen.getByRole('button', { name: /Music listening status/i });
    expect(fediToggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(fediToggle);
    await user.click(screen.getByRole('switch', { name: /Show music listening status/i }));
    expect(screen.getByText('Only trust verified profile links')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Export settings/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Import settings/i })).toBeInTheDocument();

    expect(screen.queryByText(/FediScrobble Listening Pills/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/rel="me"/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Export JSON/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Import JSON/i)).not.toBeInTheDocument();

    // Translation target language uses LanguagePicker with Auto option
    const translatePicker = screen.getByLabelText('Translation target language');
    expect(translatePicker).toHaveTextContent('Auto (account or browser)');

    // Account & Defaults tab default post language uses LanguagePicker
    await user.click(screen.getByRole('tab', { name: /Account & Defaults/i }));
    const defaultLangPicker = screen.getByLabelText('Default post language');
    expect(defaultLangPicker).toHaveTextContent('English');
  });
});
