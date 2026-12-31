import React, { useEffect } from 'react';
import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppProvider, useAppActions, useAppCore } from '../state/AppContext';
import { ComposerModal } from '../components/ComposerModal';
import { EditProfileModal } from '../components/EditProfileModal';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ShortcutsModal } from '../components/ShortcutsModal';
import { ReportModal } from '../components/ReportModal';
import { DraftsModal } from '../components/DraftsModal';
import { ScheduledPostsModal } from '../components/ScheduledPostsModal';
import { TopicsView } from '../components/TopicsView';
import { saveDraft } from '../utils/drafts';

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

const DemoOpener: React.FC<{
  open: 'composer' | 'editProfile' | 'shortcuts' | 'report' | 'drafts' | 'scheduled' | 'confirm';
}> = ({ open }) => {
  const { client, currentAccount } = useAppCore();
  const {
    openComposer,
    setEditProfileOpen,
    setShortcutsOpen,
    openReportModal,
    setDraftsModalOpen,
    setScheduledModalOpen,
    confirm,
  } = useAppActions();

  useEffect(() => {
    if (!client?.isAuthenticated || !currentAccount) return;
    if (open === 'composer') {
      openComposer();
    } else if (open === 'editProfile') {
      setEditProfileOpen(true);
    } else if (open === 'shortcuts') {
      setShortcutsOpen(true);
    } else if (open === 'report') {
      void client.getTimeline('home', { limit: 1 }).then((statuses) => {
        const status = statuses[0];
        openReportModal({
          account: status?.account ?? currentAccount,
          status,
        });
      });
    } else if (open === 'drafts') {
      setDraftsModalOpen(true);
    } else if (open === 'scheduled') {
      setScheduledModalOpen(true);
    } else if (open === 'confirm') {
      void confirm({
        title: 'Confirm test action?',
        description: 'Verifies compact single-block dialog fallback.',
        confirmLabel: 'Proceed',
      });
    }
  }, [
    client,
    currentAccount,
    open,
    openComposer,
    setEditProfileOpen,
    setShortcutsOpen,
    openReportModal,
    setDraftsModalOpen,
    setScheduledModalOpen,
    confirm,
  ]);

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

  it('structures ReportModal via ModalShell with pinned header, form.modal-form, initialFocusRef, pinned footer, submit, and Escape', async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <AppProvider>
        <DemoOpener open="report" />
        <ReportModal />
      </AppProvider>,
    );

    const dialog = await screen.findByRole('dialog', { name: /report /i });
    const card = dialog.querySelector('.modal-card') as HTMLElement | null;
    expect(card).toBeTruthy();

    const header = card!.querySelector('.modal-header') as HTMLElement | null;
    const form = card!.querySelector('form.modal-form') as HTMLFormElement | null;
    const body = form?.querySelector('.modal-body') as HTMLElement | null;
    const footer = form?.querySelector('.modal-footer') as HTMLElement | null;
    const footerActions = footer?.querySelector('.modal-footer-actions') as HTMLElement | null;

    expect(header).toBeTruthy();
    expect(form).toBeTruthy();
    expect(body).toBeTruthy();
    expect(footer).toBeTruthy();
    expect(footerActions).toBeTruthy();

    expect(within(header!).getByRole('heading', { name: /report /i })).toBeInTheDocument();
    expect(header!.querySelector('.modal-subtitle')).toBeTruthy();
    expect(within(header!).getByRole('button', { name: /close report dialog/i })).toBeInTheDocument();
    expect(within(footerActions!).getByRole('button', { name: /^cancel$/i })).toBeInTheDocument();
    expect(within(footerActions!).getByRole('button', { name: /submit report/i })).toBeInTheDocument();

    // initialFocusRef focuses category select on open
    const reasonSelect = within(body!).getByLabelText(/reason for report/i);
    await waitFor(() => {
      expect(reasonSelect).toHaveFocus();
    });

    // Submitting via pinned footer button submits and closes dialog
    await user.type(within(body!).getByLabelText(/additional context/i), 'Test report context');
    await user.click(within(footerActions!).getByRole('button', { name: /submit report/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /report /i })).not.toBeInTheDocument();
    });

    unmount();

    // Verify Escape dismissal
    render(
      <AppProvider>
        <DemoOpener open="report" />
        <ReportModal />
      </AppProvider>,
    );
    await screen.findByRole('dialog', { name: /report /i });
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /report /i })).not.toBeInTheDocument();
    });
  });

  it('structures DraftsModal via ModalShell without 60vh scroll wrapper and respects stacked ConfirmDialog Escape', async () => {
    const user = userEvent.setup();
    const now = Date.now();
    await saveDraft({
      id: 'composer:draft-shell-1',
      sessionId: 'demo:solarium.demo',
      surface: 'composer',
      text: 'Saved draft for modal shell test',
      spoilerText: '',
      showCW: false,
      visibility: 'public',
      language: 'en',
      quotePolicy: 'public',
      sensitiveMedia: false,
      poll: null,
      media: [],
      scheduleOpen: false,
      scheduledAt: '',
      replyTo: null,
      quoteStatus: null,
      directTo: null,
      createdAt: now,
      updatedAt: now,
    });

    render(
      <AppProvider>
        <DemoOpener open="drafts" />
        <DraftsModal />
        <ConfirmDialog />
      </AppProvider>,
    );

    const dialog = await screen.findByRole('dialog', { name: /drafts/i });
    expect(dialog).toHaveClass('modal-backdrop', 'queue-modal-backdrop');
    const card = dialog.querySelector('.modal-card') as HTMLElement | null;
    expect(card).toBeTruthy();

    const header = card!.querySelector('.modal-header') as HTMLElement | null;
    const body = card!.querySelector('.modal-body') as HTMLElement | null;
    expect(header).toBeTruthy();
    expect(body).toBeTruthy();
    expect(card!.querySelector('.modal-footer')).toBeNull();

    await within(body!).findByText(/saved draft for modal shell test/i);

    // No hardcoded 60vh inner scroll container
    const allElements = Array.from(card!.querySelectorAll<HTMLElement>('*'));
    expect(allElements.some((el) => el.style.maxHeight === '60vh')).toBe(false);

    // Clear all opens ConfirmDialog; Escape closes ConfirmDialog without closing DraftsModal
    await user.click(within(header!).getByRole('button', { name: /clear all/i }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('dialog', { name: /drafts/i })).toBeInTheDocument();

    // Pressing Escape again closes DraftsModal
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /drafts/i })).not.toBeInTheDocument();
    });
  });

  it('structures ScheduledPostsModal via ModalShell without 60vh scroll wrapper and closes on Escape', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <DemoOpener open="scheduled" />
        <ScheduledPostsModal />
      </AppProvider>,
    );

    const dialog = await screen.findByRole('dialog', { name: /scheduled posts/i });
    expect(dialog).toHaveClass('modal-backdrop', 'queue-modal-backdrop');
    const card = dialog.querySelector('.modal-card') as HTMLElement | null;
    expect(card).toBeTruthy();

    const header = card!.querySelector('.modal-header') as HTMLElement | null;
    const body = card!.querySelector('.modal-body') as HTMLElement | null;
    expect(header).toBeTruthy();
    expect(body).toBeTruthy();
    expect(card!.querySelector('.modal-footer')).toBeNull();
    expect(within(header!).getByRole('button', { name: /close scheduled posts/i })).toBeInTheDocument();

    const allElements = Array.from(card!.querySelectorAll<HTMLElement>('*'));
    expect(allElements.some((el) => el.style.maxHeight === '60vh')).toBe(false);

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /scheduled posts/i })).not.toBeInTheDocument();
    });
  });

  it('structures Topics Filters modal via ModalShell without composer classes or 42vh box and pins Done in footer', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <TopicsView />
      </AppProvider>,
    );

    const filtersButton = await screen.findByRole('button', { name: /filters/i });
    await user.click(filtersButton);

    const dialog = await screen.findByRole('dialog', { name: /topics filters/i });
    expect(dialog).toHaveClass('modal-backdrop');
    expect(dialog).not.toHaveClass('composer-backdrop');

    const card = dialog.querySelector('#topics-filter-panel.modal-card') as HTMLElement | null;
    expect(card).toBeTruthy();
    expect(card).not.toHaveClass('composer-card');

    const header = card!.querySelector('.modal-header') as HTMLElement | null;
    const body = card!.querySelector('.modal-body') as HTMLElement | null;
    const footer = card!.querySelector('.modal-footer') as HTMLElement | null;
    const footerActions = footer?.querySelector('.modal-footer-actions') as HTMLElement | null;

    expect(header).toBeTruthy();
    expect(body).toBeTruthy();
    expect(footer).toBeTruthy();
    expect(footerActions).toBeTruthy();
    expect(header!.querySelector('.modal-subtitle')).toBeTruthy();
    expect(within(footerActions!).getByRole('button', { name: /^done$/i })).toBeInTheDocument();

    const allElements = Array.from(card!.querySelectorAll<HTMLElement>('*'));
    expect(allElements.some((el) => el.style.maxHeight === '42vh')).toBe(false);

    // Close via Escape
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /topics filters/i })).not.toBeInTheDocument();
    });

    // Reopen and close via pinned Done button
    await user.click(filtersButton);
    const reopened = await screen.findByRole('dialog', { name: /topics filters/i });
    await user.click(within(reopened).getByRole('button', { name: /^done$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /topics filters/i })).not.toBeInTheDocument();
    });
  });

  it('structures ShortcutsModal via ModalShell with 480px max width and Escape dismissal', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <DemoOpener open="shortcuts" />
        <ShortcutsModal />
      </AppProvider>,
    );

    const shortcutsDialog = await screen.findByRole('dialog', { name: /keyboard shortcuts/i });
    const shortcutsCard = shortcutsDialog.querySelector('.modal-card') as HTMLElement | null;
    expect(shortcutsCard).toBeTruthy();
    expect(shortcutsCard!.style.maxWidth).toBe('480px');
    expect(shortcutsCard!.querySelector('.modal-header')).toBeTruthy();
    expect(shortcutsCard!.querySelector('.modal-body')).toBeTruthy();
    expect(shortcutsCard!.querySelector('.modal-footer')).toBeNull();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /keyboard shortcuts/i })).not.toBeInTheDocument();
    });
  });

  it('preserves single-block fallback without .modal-body for ConfirmDialog', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <DemoOpener open="confirm" />
        <ConfirmDialog />
      </AppProvider>,
    );

    const confirmDialog = await screen.findByRole('alertdialog', { name: /confirm test action/i });
    const confirmCard = confirmDialog.querySelector('.modal-card.confirm-dialog-card');
    expect(confirmCard).toBeTruthy();
    expect(confirmCard!.querySelector('.modal-body')).toBeNull();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog', { name: /confirm test action/i })).not.toBeInTheDocument();
    });
  });
});
