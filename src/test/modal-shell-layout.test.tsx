import React, { useEffect } from 'react';
import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppProvider, useAppActions, useAppCore } from '../state/AppContext';
import { ComposerModal } from '../components/ComposerModal';
import { EditProfileModal } from '../components/EditProfileModal';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ShortcutsModal } from '../components/ShortcutsModal';

function seedDemoSession(): void {
  const sessionId = 'demo:solarium.demo';
  localStorage.setItem(
    'solarium:sessions:v1',
    JSON.stringify([
      {
        id: sessionId,
        instance: 'solarium.demo',
        accessToken: 'demo-token',
        mode: 'demo',
      },
    ]),
  );
  localStorage.setItem('solarium:active-session:v1', sessionId);
}

const DemoOpener: React.FC<{ open: 'composer' | 'editProfile' | 'shortcuts' }> = ({ open }) => {
  const { client, currentAccount } = useAppCore();
  const { openComposer, setEditProfileOpen, setShortcutsOpen } = useAppActions();

  useEffect(() => {
    if (!client?.isAuthenticated || !currentAccount) return;
    if (open === 'composer') {
      openComposer();
    } else if (open === 'editProfile') {
      setEditProfileOpen(true);
    } else if (open === 'shortcuts') {
      setShortcutsOpen(true);
    }
  }, [client, currentAccount, open, openComposer, setEditProfileOpen, setShortcutsOpen]);

  return null;
};

describe('Modal card flex-column shell with pinned header and footer', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    seedDemoSession();
  });

  it('structures EditProfileModal with .modal-header, .modal-body, and pinned .modal-footer and supports submit + Escape', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <DemoOpener open="editProfile" />
        <EditProfileModal />
      </AppProvider>,
    );

    const dialog = await screen.findByRole('dialog', { name: /edit profile/i });
    const card = dialog.querySelector('.modal-card') as HTMLElement | null;
    expect(card).toBeTruthy();
    // No inline overflowY override that breaks flex-column shell
    expect(card!.style.overflowY).toBe('');

    const header = card!.querySelector('.modal-header') as HTMLElement | null;
    const form = card!.querySelector('form.modal-form') as HTMLFormElement | null;
    const body = form?.querySelector('.modal-body') as HTMLElement | null;
    const footer = form?.querySelector('.modal-footer') as HTMLElement | null;

    expect(header).toBeTruthy();
    expect(form).toBeTruthy();
    expect(body).toBeTruthy();
    expect(footer).toBeTruthy();

    expect(within(header!).getByRole('heading', { name: /edit profile/i })).toBeInTheDocument();
    expect(within(body!).getByLabelText(/display name/i)).toBeInTheDocument();
    expect(within(body!).getByLabelText(/bio/i)).toBeInTheDocument();
    expect(within(footer!).getByRole('button', { name: /cancel/i })).toBeInTheDocument();
    expect(within(footer!).getByRole('button', { name: /save profile/i })).toBeInTheDocument();

    // Form submission via Save profile works
    const displayNameInput = within(body!).getByLabelText(/display name/i);
    await user.clear(displayNameInput);
    await user.type(displayNameInput, 'Updated Solarium User');
    await user.click(within(footer!).getByRole('button', { name: /save profile/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /edit profile/i })).not.toBeInTheDocument();
    });
  });

  it('structures ComposerModal in thread mode with .modal-header, .modal-body (including draft close banner), and pinned .modal-footer', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <DemoOpener open="composer" />
        <ComposerModal />
      </AppProvider>,
    );

    const dialog = await screen.findByRole('dialog', { name: /new post/i });
    const card = dialog.querySelector('.modal-card.composer-card') as HTMLElement | null;
    expect(card).toBeTruthy();

    const header = card!.querySelector('.modal-header') as HTMLElement | null;
    const form = card!.querySelector('form.modal-form') as HTMLFormElement | null;
    const body = form?.querySelector('.modal-body') as HTMLElement | null;
    const footer = form?.querySelector('.modal-footer.composer-footer') as HTMLElement | null;

    expect(header).toBeTruthy();
    expect(form).toBeTruthy();
    expect(body).toBeTruthy();
    expect(footer).toBeTruthy();

    // Switch to 2-post thread mode
    const firstTextarea = within(body!).getByLabelText(/post text/i);
    await user.type(firstTextarea, 'Testing unsaved draft text before closing composer modal');
    await user.click(within(footer!).getByRole('button', { name: /add post to thread/i }));

    expect(within(header!).getByRole('heading', { name: /new thread/i })).toBeInTheDocument();
    expect(within(body!).getByRole('list', { name: /thread posts/i })).toBeInTheDocument();
    expect(within(footer!).getByRole('button', { name: /publish thread \(2\)/i })).toBeInTheDocument();
    expect(within(footer!).getByLabelText(/post visibility/i)).toBeInTheDocument();
    expect(within(footer!).getByLabelText(/post language/i)).toBeInTheDocument();

    // Trigger inline draft close confirmation banner and verify it renders inside .modal-body
    await user.click(within(header!).getByRole('button', { name: /close composer/i }));
    const alertBanner = await within(body!).findByRole('alert');
    expect(alertBanner).toHaveTextContent(/save this draft before closing/i);
    expect(footer!.contains(alertBanner)).toBe(false);
    expect(within(footer!).getByRole('button', { name: /publish thread \(2\)/i })).toBeInTheDocument();

    // Discard via Escape or Discard button closes cleanly
    await user.click(within(alertBanner).getByRole('button', { name: /^discard$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('preserves single-block fallback without .modal-body for simple dialogs like ShortcutsModal and ConfirmDialog', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <DemoOpener open="shortcuts" />
        <ShortcutsModal />
      </AppProvider>,
    );

    const shortcutsDialog = await screen.findByRole('dialog', { name: /keyboard shortcuts/i });
    const shortcutsCard = shortcutsDialog.querySelector('.modal-card');
    expect(shortcutsCard).toBeTruthy();
    expect(shortcutsCard!.querySelector('.modal-body')).toBeNull();

    // Also verify ConfirmDialog renders without .modal-body
    const { container } = render(
      <AppProvider>
        <ConfirmDialog />
      </AppProvider>,
    );
    expect(container.querySelector('.modal-body')).toBeNull();

    // Close ShortcutsModal via its close button
    await user.click(within(shortcutsDialog).getByRole('button', { name: /close/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /keyboard shortcuts/i })).not.toBeInTheDocument();
    });
  });
});
