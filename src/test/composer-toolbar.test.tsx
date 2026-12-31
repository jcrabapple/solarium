import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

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

const TOKENS_CSS = readFileSync(resolve(__dirname, '../styles/tokens.css'), 'utf8');
const APP_CSS = readFileSync(resolve(__dirname, '../styles/app.css'), 'utf8');

async function openDemoComposer(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  const demoBtn = await screen.findByRole('button', { name: /Try interactive demo/i });
  await user.click(demoBtn);
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
  const newPostBtn = await screen.findByRole('button', { name: /^New Post$/i });
  await user.click(newPostBtn);
  return screen.findByRole('dialog', { name: /New Post/i });
}

describe('ComposerModal single-row icon toolbar, active toggles, and unified footer selects', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('renders all six compact icon toolbar controls with accessible names, tooltips, and active toggle states', async () => {
    const user = userEvent.setup();
    const dialog = await openDemoComposer(user);

    const toolbar = dialog.querySelector('.composer-icon-toolbar') as HTMLElement | null;
    expect(toolbar).toBeTruthy();

    const mediaBtn = within(toolbar!).getByRole('button', { name: /^Media$/i });
    const pollBtn = within(toolbar!).getByRole('button', { name: /^Poll$/i });
    const cwBtn = within(toolbar!).getByRole('button', { name: /^Content warning$/i });
    const threadBtn = within(toolbar!).getByRole('button', { name: /^Add post to thread$/i });
    const scheduleBtn = within(toolbar!).getByRole('button', { name: /^Schedule$/i });
    const emojiBtn = within(toolbar!).getByRole('button', { name: /^Insert emoji$/i });

    for (const btn of [mediaBtn, pollBtn, cwBtn, threadBtn, scheduleBtn, emojiBtn]) {
      expect(btn).toHaveClass('btn-icon', 'composer-tool-btn');
      expect(btn.getAttribute('title')).toBeTruthy();
    }

    // Initially inactive
    expect(pollBtn).toHaveAttribute('aria-pressed', 'false');
    expect(cwBtn).toHaveAttribute('aria-pressed', 'false');
    expect(scheduleBtn).toHaveAttribute('aria-pressed', 'false');
    expect(emojiBtn).toHaveAttribute('aria-expanded', 'false');

    // Toggle Poll on and off
    await user.click(pollBtn);
    expect(pollBtn).toHaveAttribute('aria-pressed', 'true');
    await user.click(pollBtn);
    expect(pollBtn).toHaveAttribute('aria-pressed', 'false');

    // Toggle Content warning on and off
    await user.click(cwBtn);
    expect(cwBtn).toHaveAttribute('aria-pressed', 'true');
    await user.click(cwBtn);
    expect(cwBtn).toHaveAttribute('aria-pressed', 'false');

    // Toggle Schedule on and off
    await user.click(scheduleBtn);
    expect(scheduleBtn).toHaveAttribute('aria-pressed', 'true');
    await user.click(scheduleBtn);
    expect(scheduleBtn).toHaveAttribute('aria-pressed', 'false');

    // Toggle Emoji popover on and off
    await user.click(emojiBtn);
    expect(emojiBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('dialog', { name: 'Emoji picker' })).toBeInTheDocument();
    await user.click(emojiBtn);
    expect(emojiBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog', { name: 'Emoji picker' })).not.toBeInTheDocument();
  });

  it('keeps native select semantics for visibility and quote policy alongside compact LanguagePicker', async () => {
    const user = userEvent.setup();
    const dialog = await openDemoComposer(user);

    const visibilitySelect = within(dialog).getByLabelText('Post visibility') as HTMLSelectElement;
    const quoteSelect = within(dialog).getByLabelText('Who can quote this post') as HTMLSelectElement;
    const langTrigger = within(dialog).getByRole('button', { name: /^Post language:/i });

    expect(visibilitySelect.tagName).toBe('SELECT');
    expect(visibilitySelect).toHaveClass('select', 'composer-footer-select');
    expect(quoteSelect.tagName).toBe('SELECT');
    expect(quoteSelect).toHaveClass('select', 'composer-footer-select');
    expect(langTrigger).toHaveClass('language-picker-trigger', 'is-compact');

    await user.selectOptions(quoteSelect, 'followers');
    expect(quoteSelect.value).toBe('followers');

    await user.selectOptions(visibilitySelect, 'unlisted');
    expect(visibilitySelect.value).toBe('unlisted');
  });

  it('positions QuickEmojiPickerPopover above the trigger and clamps within boundaryRef when preferredPlacement="top"', () => {
    const origInnerWidth = window.innerWidth;
    const origInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });

    const boundaryRef = React.createRef<HTMLDivElement>();
    const wrapperRef = React.createRef<HTMLDivElement>();
    const triggerRef = React.createRef<HTMLButtonElement>();
    const mockCtx = {
      customEmojis: [],
      ensureCustomEmojis: vi.fn().mockResolvedValue([]),
    };

    const Harness: React.FC = () => {
      const [open, setOpen] = React.useState(false);

      React.useLayoutEffect(() => {
        if (boundaryRef.current) {
          vi.spyOn(boundaryRef.current, 'getBoundingClientRect').mockReturnValue({
            left: 340,
            right: 940,
            top: 160,
            bottom: 620,
            width: 600,
            height: 460,
            x: 340,
            y: 160,
            toJSON: () => ({}),
          });
        }
        if (triggerRef.current) {
          // Place trigger near the middle-left of the modal with plenty of viewport space below (280px+)
          vi.spyOn(triggerRef.current, 'getBoundingClientRect').mockReturnValue({
            left: 580,
            right: 616,
            top: 480,
            bottom: 516,
            width: 36,
            height: 36,
            x: 580,
            y: 480,
            toJSON: () => ({}),
          });
        }
        setOpen(true);
      }, []);

      return (
        <MockTestContext.Provider value={mockCtx}>
          <div ref={boundaryRef}>
            <div ref={wrapperRef}>
              <button ref={triggerRef} type="button">
                Emoji
              </button>
              {open && (
                <QuickEmojiPickerPopover
                  wrapperRef={wrapperRef}
                  triggerRef={triggerRef}
                  boundaryRef={boundaryRef}
                  align="end"
                  preferredPlacement="top"
                  onSelect={() => {}}
                  onClose={() => {}}
                />
              )}
            </div>
          </div>
        </MockTestContext.Provider>
      );
    };

    try {
      render(<Harness />);
      const popover = screen.getByRole('dialog', { name: 'Emoji picker' });
      // Opens above the trigger (bottom positioned, top: auto) despite >260px space below
      expect(popover.style.top).toBe('auto');
      expect(parseFloat(popover.style.bottom)).toBe(800 - 480 + 8);
      // Clamped inside boundaryRef horizontal bounds [340 + 12, 940 - 12]
      const left = parseFloat(popover.style.left);
      const width = parseFloat(popover.style.width);
      expect(left).toBeGreaterThanOrEqual(340 + 12);
      expect(left + width).toBeLessThanOrEqual(940 - 12);
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerWidth });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origInnerHeight });
    }
  });

  it('defines custom select chevron tokens for every theme and shared active toggle rules in CSS', () => {
    for (const theme of ['sunroom', 'sunroom-light', 'dark', 'light', 'high-contrast']) {
      const idx = TOKENS_CSS.indexOf(`:root[data-theme='${theme}']`);
      expect(idx).toBeGreaterThan(-1);
      const blockEnd = TOKENS_CSS.indexOf('}', idx);
      expect(TOKENS_CSS.slice(idx, blockEnd)).toContain('--select-chevron:');
    }

    expect(APP_CSS).toMatch(/\.select\s*\{[^}]*appearance:\s*none;/s);
    expect(APP_CSS).toMatch(/\.select\s*\{[^}]*background-image:\s*var\(--select-chevron\);/s);
    expect(APP_CSS).toContain(".btn[aria-pressed='true']:not(.btn-primary):not(.btn-danger)");
    expect(APP_CSS).toContain(".composer-tool-btn[aria-expanded='true']");
  });
});
