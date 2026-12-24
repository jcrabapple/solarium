import React, { useRef, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { usePopoverDialog } from '../utils/usePopoverDialog';

function TestPopoverHarness({
  withFocusableChildren = true,
  withInitialFocus = false,
  onParentEscape,
}: {
  withFocusableChildren?: boolean;
  withInitialFocus?: boolean;
  onParentEscape?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const secondInputRef = useRef<HTMLInputElement>(null);

  const { closeAndRestoreFocus } = usePopoverDialog({
    open,
    onClose: () => setOpen(false),
    wrapperRef,
    popoverRef,
    triggerRef,
    initialFocusRef: withInitialFocus ? secondInputRef : undefined,
  });

  React.useEffect(() => {
    if (!onParentEscape) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onParentEscape();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onParentEscape]);

  return (
    <div>
      <button type="button">Before</button>
      <div ref={wrapperRef}>
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          Open popover
        </button>
        {open && (
          <div ref={popoverRef} role="dialog" aria-label="Test popover">
            {withFocusableChildren ? (
              <>
                <button type="button" onClick={closeAndRestoreFocus}>
                  Close popover
                </button>
                <input ref={secondInputRef} type="text" aria-label="Second control" />
              </>
            ) : (
              <p>Read-only notice</p>
            )}
          </div>
        )}
      </div>
      <button type="button">After</button>
    </div>
  );
}

async function launchDemo(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
  });
}

describe('usePopoverDialog hook', () => {
  it('focuses initialFocusRef when provided, stops Escape propagation, and restores focus to trigger', async () => {
    const user = userEvent.setup();
    const onParentEscape = vi.fn();
    render(<TestPopoverHarness withInitialFocus onParentEscape={onParentEscape} />);

    const trigger = screen.getByRole('button', { name: 'Open popover' });
    await user.click(trigger);

    const secondControl = screen.getByRole('textbox', { name: 'Second control' });
    await waitFor(() => {
      expect(secondControl).toHaveFocus();
    });

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Test popover' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(onParentEscape).not.toHaveBeenCalled();
  });

  it('falls back to focusing the popover container with tabIndex=-1 when no focusable child exists', async () => {
    const user = userEvent.setup();
    render(<TestPopoverHarness withFocusableChildren={false} />);

    const trigger = screen.getByRole('button', { name: 'Open popover' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Test popover' });
    await waitFor(() => {
      expect(dialog).toHaveFocus();
    });
    expect(dialog).toHaveAttribute('tabindex', '-1');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Test popover' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('does not trap Tab and closes without stealing focus when tabbing past the popover', async () => {
    const user = userEvent.setup();
    render(<TestPopoverHarness />);

    const trigger = screen.getByRole('button', { name: 'Open popover' });
    const afterBtn = screen.getByRole('button', { name: 'After' });
    await user.click(trigger);

    const closeBtn = screen.getByRole('button', { name: 'Close popover' });
    const secondControl = screen.getByRole('textbox', { name: 'Second control' });
    await waitFor(() => {
      expect(closeBtn).toHaveFocus();
    });

    await user.tab();
    expect(secondControl).toHaveFocus();
    expect(screen.getByRole('dialog', { name: 'Test popover' })).toBeInTheDocument();

    await user.tab();
    expect(afterBtn).toHaveFocus();
    expect(screen.queryByRole('dialog', { name: 'Test popover' })).not.toBeInTheDocument();
  });

  it('restores focus on close-button dismissal and does not steal focus on outside click', async () => {
    const user = userEvent.setup();
    render(<TestPopoverHarness />);

    const trigger = screen.getByRole('button', { name: 'Open popover' });
    const afterBtn = screen.getByRole('button', { name: 'After' });

    await user.click(trigger);
    const closeBtn = screen.getByRole('button', { name: 'Close popover' });
    await waitFor(() => {
      expect(closeBtn).toHaveFocus();
    });

    await user.click(closeBtn);
    expect(screen.queryByRole('dialog', { name: 'Test popover' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Close popover' })).toHaveFocus();
    });

    await user.click(afterBtn);
    expect(screen.queryByRole('dialog', { name: 'Test popover' })).not.toBeInTheDocument();
    expect(afterBtn).toHaveFocus();
    expect(trigger).not.toHaveFocus();
  });
});

describe('Popover dialog keyboard focus management in ComposerModal and ProfileRelationshipExtras', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('manages emoji-picker-popover open focus, Escape restoration, emoji insertion handoff, and outside-click non-stealing', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const composerDialog = await screen.findByRole('dialog', { name: /New Post/i });
    const textarea = within(composerDialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement;
    const emojiTrigger = within(composerDialog).getByRole('button', { name: /Insert custom emoji/i });

    // Opening emoji-picker-popover moves focus to emojiSearchRef
    await user.click(emojiTrigger);
    const emojiDialog = within(composerDialog).getByRole('dialog', { name: /Custom emoji picker/i });
    const searchInput = within(emojiDialog).getByRole('searchbox', { name: /Search custom emojis/i });
    await waitFor(() => {
      expect(searchInput).toHaveFocus();
    });

    // Pressing Escape closes only emoji-picker-popover, keeps ComposerModal open, and restores focus to Emoji trigger
    await user.keyboard('{Escape}');
    expect(within(composerDialog).queryByRole('dialog', { name: /Custom emoji picker/i })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: /New Post/i })).toBeInTheDocument();
    expect(emojiTrigger).toHaveFocus();

    // Selecting an emoji closes the picker and moves focus + caret to textareaRef
    await user.type(textarea, 'Hello');
    await user.click(emojiTrigger);
    const reopenedEmojiDialog = within(composerDialog).getByRole('dialog', { name: /Custom emoji picker/i });
    await waitFor(() => {
      expect(within(reopenedEmojiDialog).getByRole('searchbox', { name: /Search custom emojis/i })).toHaveFocus();
    });
    await user.click(within(reopenedEmojiDialog).getByRole('button', { name: /Insert :solarium_sun:/i }));
    expect(within(composerDialog).queryByRole('dialog', { name: /Custom emoji picker/i })).not.toBeInTheDocument();
    expect(textarea.value).toBe('Hello :solarium_sun: ');
    await waitFor(() => {
      expect(textarea).toHaveFocus();
      expect(textarea.selectionStart).toBe(textarea.value.length);
      expect(textarea.selectionEnd).toBe(textarea.value.length);
    });

    // Clicking an outside interactive control closes emoji-picker-popover without stealing focus back to Emoji trigger
    await user.click(emojiTrigger);
    await waitFor(() => {
      expect(within(composerDialog).getByRole('searchbox', { name: /Search custom emojis/i })).toHaveFocus();
    });
    const cwBtn = within(composerDialog).getByRole('button', { name: /^CW$/i });
    await user.click(cwBtn);
    expect(within(composerDialog).queryByRole('dialog', { name: /Custom emoji picker/i })).not.toBeInTheDocument();
    expect(emojiTrigger).not.toHaveFocus();
    expect(cwBtn).toHaveFocus();
  });

  it('manages list-picker-popover open focus, Escape/close-button restoration, and outside-click non-stealing', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    // Navigate to a followed profile in the contextual inspector
    const profileBtn = screen.getAllByRole('button', { name: /View profile of/i })[0];
    await user.click(profileBtn);
    const inspector = await screen.findByRole('region', { name: /Profile Preview/i });

    const listsTrigger = await within(inspector).findByRole('button', { name: /Manage lists for @/i });

    // Opening list-picker-popover moves focus to the first interactive element inside the popover
    await user.click(listsTrigger);
    const listDialog = await within(inspector).findByRole('dialog', { name: /Lists for @/i });
    const closeBtn = within(listDialog).getByRole('button', { name: /Close list picker/i });
    await waitFor(() => {
      expect(closeBtn).toHaveFocus();
    });

    // Pressing Escape closes list-picker-popover, keeps inspector open, and restores focus to Lists trigger
    await user.keyboard('{Escape}');
    expect(within(inspector).queryByRole('dialog', { name: /Lists for @/i })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: /Profile Preview/i })).toBeInTheDocument();
    expect(listsTrigger).toHaveFocus();

    // Activating the Close button closes list-picker-popover and restores focus to Lists trigger
    await user.click(listsTrigger);
    const reopenedListDialog = await within(inspector).findByRole('dialog', { name: /Lists for @/i });
    const reopenedCloseBtn = within(reopenedListDialog).getByRole('button', { name: /Close list picker/i });
    await waitFor(() => {
      expect(reopenedCloseBtn).toHaveFocus();
    });
    await user.click(reopenedCloseBtn);
    expect(within(inspector).queryByRole('dialog', { name: /Lists for @/i })).not.toBeInTheDocument();
    expect(listsTrigger).toHaveFocus();

    // Clicking an outside interactive control closes list-picker-popover without stealing focus back to Lists trigger
    await user.click(listsTrigger);
    await waitFor(() => {
      expect(within(inspector).getByRole('button', { name: /Close list picker/i })).toHaveFocus();
    });
    const notifyBtn = within(inspector).getByRole('button', { name: /Notify when @|Stop post notifications from @/i });
    await user.click(notifyBtn);
    expect(within(inspector).queryByRole('dialog', { name: /Lists for @/i })).not.toBeInTheDocument();
    expect(listsTrigger).not.toHaveFocus();
    expect(notifyBtn).toHaveFocus();
  });
});
