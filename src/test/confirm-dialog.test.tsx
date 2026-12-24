import React, { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { AppProvider, useAppActions } from '../state/AppContext';

const ConfirmHarness: React.FC = () => {
  const { confirm } = useAppActions();
  const [results, setResults] = useState<string[]>([]);

  const record = (label: string, value: boolean) => {
    setResults((prev) => [...prev, `${label}:${value}`]);
  };

  return (
    <div>
      <button
        type="button"
        onClick={async () => {
          const ok = await confirm({
            title: 'Delete post?',
            description: 'This post will be permanently deleted.',
            confirmLabel: 'Delete post',
            cancelLabel: 'Cancel',
            tone: 'danger',
          });
          record('danger', ok);
        }}
      >
        Trigger danger
      </button>

      <button
        type="button"
        onClick={async () => {
          const ok = await confirm({
            title: 'Boost post?',
            description: 'Boost this post by @elena to your followers?',
            confirmLabel: 'Boost post',
            tone: 'default',
          });
          record('default', ok);
        }}
      >
        Trigger default
      </button>

      <button
        type="button"
        onClick={() => {
          void confirm({
            title: 'First prompt?',
            description: 'First description',
            confirmLabel: 'Confirm first',
            tone: 'danger',
          }).then((ok) => record('first', ok));

          void confirm({
            title: 'Second prompt?',
            description: 'Second description',
            confirmLabel: 'Confirm second',
            tone: 'default',
          }).then((ok) => record('second', ok));
        }}
      >
        Trigger overlapping
      </button>

      <div data-testid="results">{results.join(',')}</div>
      <ConfirmDialog />
    </div>
  );
};

describe('ConfirmDialog service', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('resolves true on confirm click and applies alertdialog ARIA semantics', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <ConfirmHarness />
      </AppProvider>,
    );

    const trigger = screen.getByRole('button', { name: 'Trigger default' });
    await user.click(trigger);

    const dialog = await screen.findByRole('alertdialog', { name: 'Boost post?' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-labelledby');
    expect(dialog).toHaveAttribute('aria-describedby');
    expect(dialog).toHaveAccessibleDescription('Boost this post by @elena to your followers?');

    const confirmBtn = within(dialog).getByRole('button', { name: 'Boost post' });
    expect(confirmBtn).toHaveClass('btn-primary');

    await waitFor(() => {
      expect(confirmBtn).toHaveFocus();
    });

    await user.click(confirmBtn);

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('results')).toHaveTextContent('default:true');
    expect(trigger).toHaveFocus();
  });

  it('focuses Cancel by default in danger mode, resolves false on cancel, and restores focus', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <ConfirmHarness />
      </AppProvider>,
    );

    const trigger = screen.getByRole('button', { name: 'Trigger danger' });
    await user.click(trigger);

    const dialog = await screen.findByRole('alertdialog', { name: 'Delete post?' });
    const cancelBtn = within(dialog).getByRole('button', { name: 'Cancel' });
    const confirmBtn = within(dialog).getByRole('button', { name: 'Delete post' });
    expect(confirmBtn).toHaveClass('btn-danger');

    await waitFor(() => {
      expect(cancelBtn).toHaveFocus();
    });

    await user.click(cancelBtn);

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('results')).toHaveTextContent('danger:false');
    expect(trigger).toHaveFocus();
  });

  it('resolves false on Escape key and backdrop click', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <ConfirmHarness />
      </AppProvider>,
    );

    const trigger = screen.getByRole('button', { name: 'Trigger danger' });
    await user.click(trigger);
    await screen.findByRole('alertdialog', { name: 'Delete post?' });

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('results')).toHaveTextContent('danger:false');
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    const backdrop = await screen.findByRole('alertdialog', { name: 'Delete post?' });
    await user.click(backdrop);

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('results')).toHaveTextContent('danger:false,danger:false');
  });

  it('resolves previous confirmation as canceled when a new confirmation is opened', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <ConfirmHarness />
      </AppProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Trigger overlapping' }));

    const dialog = await screen.findByRole('alertdialog', { name: 'Second prompt?' });
    await waitFor(() => {
      expect(screen.getByTestId('results')).toHaveTextContent('first:false');
    });

    await user.click(within(dialog).getByRole('button', { name: 'Confirm second' }));
    await waitFor(() => {
      expect(screen.getByTestId('results')).toHaveTextContent('first:false,second:true');
    });
  });

  it('layers over ComposerModal and cancels only the confirm dialog on Escape without closing the composer', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Publish a post first so we can open ComposerModal in Edit Post mode (which uses ConfirmDialog)
    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const newPostDialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.type(within(newPostDialog).getByPlaceholderText(/What’s on your mind/i), 'Original post to edit');
    await user.click(within(newPostDialog).getByRole('button', { name: /^Publish$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    const moreBtns = await screen.findAllByRole('button', { name: /More post actions/i });
    await user.click(moreBtns[0]);
    await user.click(screen.getByRole('menuitem', { name: /^Edit post$/i }));

    const composerDialog = await screen.findByRole('dialog', { name: /Edit Post/i });
    const textarea = within(composerDialog).getByPlaceholderText(/What’s on your mind/i);
    await user.type(textarea, ' updated');

    // Pressing Escape in Edit Post mode opens the themed confirmation dialog
    await user.keyboard('{Escape}');
    const confirmDialog = await screen.findByRole('alertdialog', { name: /Discard unsaved edits\?/i });
    const keepEditingBtn = within(confirmDialog).getByRole('button', { name: 'Keep editing' });

    await waitFor(() => {
      expect(keepEditingBtn).toHaveFocus();
    });

    // Pressing Escape now closes ONLY ConfirmDialog, keeping ComposerModal open
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('dialog', { name: /Edit Post/i })).toBeInTheDocument();
    expect(textarea).toHaveFocus();

    // Confirming discard closes both dialogs
    await user.keyboard('{Escape}');
    const confirmAgain = await screen.findByRole('alertdialog', { name: /Discard unsaved edits\?/i });
    await user.click(within(confirmAgain).getByRole('button', { name: 'Discard edits' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Edit Post/i })).not.toBeInTheDocument();
    });
  }, 15_000);

  it('uses default tone with explicit Boost post label when confirmBeforeBoost is enabled', async () => {
    localStorage.setItem(
      'solarium:prefs:v1',
      JSON.stringify({ confirmBeforeBoost: true }),
    );
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const boostButtons = await screen.findAllByRole('button', { name: /^Boost/i });
    await user.click(boostButtons[0]);

    const confirmDialog = await screen.findByRole('alertdialog', { name: 'Boost post?' });
    const boostConfirmBtn = within(confirmDialog).getByRole('button', { name: 'Boost post' });
    expect(boostConfirmBtn).toHaveClass('btn-primary');
    expect(boostConfirmBtn).not.toHaveClass('btn-danger');

    await user.click(boostConfirmBtn);
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
  });
});
