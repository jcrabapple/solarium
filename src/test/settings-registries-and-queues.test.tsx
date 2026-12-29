import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { DemoMastodonClient } from '../api/mockClient';
import { THEME_OPTIONS } from '../constants/themes';
import { VISIBILITY_OPTIONS } from '../constants/visibility';

async function launchDemo(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
}

describe('Shared theme and visibility registries', () => {
  it('defines all six ThemeMode options including Match System', () => {
    expect(THEME_OPTIONS.map((o) => o.mode)).toEqual([
      'sunroom',
      'sunroom-light',
      'dark',
      'light',
      'high-contrast',
      'system',
    ]);
    expect(THEME_OPTIONS.map((o) => o.label)).toEqual([
      'Sunroom Dusk',
      'Sunroom Daylight',
      'Deep Ink Dark',
      'Warm Paper Light',
      'High Contrast (AAA)',
      'Match System',
    ]);
  });

  it('defines canonical labels and compact badges for all four visibility modes', () => {
    expect(VISIBILITY_OPTIONS.map((o) => o.value)).toEqual(['public', 'unlisted', 'private', 'direct']);
    expect(VISIBILITY_OPTIONS.map((o) => o.label)).toEqual([
      'Public',
      'Quiet public (Unlisted)',
      'Followers only',
      'Mentioned people only',
    ]);
    expect(VISIBILITY_OPTIONS.map((o) => o.badge)).toEqual([
      'Public',
      'Quiet public',
      'Followers only',
      'Mentioned only',
    ]);
  });
});

describe('Settings auto-save, registries, and focused sections', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('auto-saves Account & Defaults changes, coalesces rapid edits, and persists across tab switches', async () => {
    const user = userEvent.setup();
    const updateSpy = vi.spyOn(DemoMastodonClient.prototype, 'updateCredentials');

    await launchDemo(user);
    await user.click(screen.getByRole('button', { name: /^Settings$/i }));
    await screen.findByRole('heading', { name: /Settings & Accessibility/i });

    await user.click(screen.getByRole('tab', { name: /Account & Defaults/i }));

    // No explicit submit button; inline status indicator is shown instead
    expect(screen.queryByRole('button', { name: /Save server preferences/i })).not.toBeInTheDocument();
    expect(screen.getByText(/All changes saved/i)).toBeInTheDocument();

    // Verify canonical visibility labels in Default post privacy select
    const privacySelect = screen.getByLabelText(/Default post privacy/i) as HTMLSelectElement;
    expect(Array.from(privacySelect.options).map((o) => o.textContent)).toEqual(
      VISIBILITY_OPTIONS.map((o) => o.label),
    );

    // Rapid edits: change privacy + toggle sensitive + switch tab immediately
    const sensitiveSwitch = screen.getByRole('switch', { name: /Always mark media as sensitive/i });
    expect(sensitiveSwitch).toHaveAttribute('aria-checked', 'false');

    await user.selectOptions(privacySelect, 'unlisted');
    await user.click(sensitiveSwitch);
    expect(sensitiveSwitch).toHaveAttribute('aria-checked', 'true');

    // Switch immediately to Notifications tab (flushes debounced save immediately)
    await user.click(screen.getByRole('tab', { name: /Notifications/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        source: expect.objectContaining({
          privacy: 'unlisted',
          sensitive: true,
        }),
      }),
    );

    // Return to Account & Defaults — edits persisted cleanly
    await user.click(screen.getByRole('tab', { name: /Account & Defaults/i }));
    expect((screen.getByLabelText(/Default post privacy/i) as HTMLSelectElement).value).toBe('unlisted');
    expect(screen.getByRole('switch', { name: /Always mark media as sensitive/i })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByText(/All changes saved/i)).toBeInTheDocument();
  });

  it('reverts Account & Defaults control and shows retryable error when updateCredentials fails', async () => {
    const user = userEvent.setup();
    const originalImpl = DemoMastodonClient.prototype.updateCredentials;
    let shouldFail = true;
    const updateSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'updateCredentials')
      .mockImplementation(async function (this: DemoMastodonClient, patch) {
        if (shouldFail) {
          throw new Error('Server rejected preference update');
        }
        return originalImpl.call(this, patch);
      });

    await launchDemo(user);
    await user.click(screen.getByRole('button', { name: /^Settings$/i }));
    await screen.findByRole('heading', { name: /Settings & Accessibility/i });
    await user.click(screen.getByRole('tab', { name: /Account & Defaults/i }));

    const lockedSwitch = screen.getByRole('switch', { name: /Require follow approvals/i });
    expect(lockedSwitch).toHaveAttribute('aria-checked', 'false');

    await user.click(lockedSwitch);
    expect(lockedSwitch).toHaveAttribute('aria-checked', 'true');

    // Wait for debounced save to reject and revert the switch
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Server rejected preference update/i);
    });
    expect(lockedSwitch).toHaveAttribute('aria-checked', 'false');
    expect(updateSpy).toHaveBeenCalledTimes(1);

    // Retry succeeds when server recovers
    shouldFail = false;
    await user.click(screen.getByRole('button', { name: /^Retry$/i }));
    await waitFor(() => {
      expect(screen.getByText(/All changes saved/i)).toBeInTheDocument();
    });
    expect(lockedSwitch).toHaveAttribute('aria-checked', 'true');
  });

  it('organizes Preferences into Accessibility & Reading, Timeline Behavior with Lens shortcut, and collapsible FediScrobble', async () => {
    const user = userEvent.setup();
    await launchDemo(user);
    await user.click(screen.getByRole('button', { name: /^Settings$/i }));
    await screen.findByRole('heading', { name: /Settings & Accessibility/i });

    // Separated sections exist
    expect(screen.getByRole('heading', { name: /Accessibility & Reading/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Timeline Behavior/i })).toBeInTheDocument();

    // FediScrobble is collapsed by default when disabled
    const fediToggle = screen.getByRole('button', { name: /FediScrobble Listening Pills/i });
    expect(fediToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('switch', { name: /Enable FediScrobble listening pills/i })).not.toBeInTheDocument();

    await user.click(fediToggle);
    expect(fediToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('switch', { name: /Enable FediScrobble listening pills/i })).toBeInTheDocument();

    // Timeline Lens shortcut expands LeftRail's Timeline Lens section
    const lensTrigger = screen.getByRole('button', { name: /Timeline Lens/i, expanded: false });
    await user.click(screen.getByRole('button', { name: /Open Timeline Lens/i }));
    await waitFor(() => {
      expect(lensTrigger).toHaveAttribute('aria-expanded', 'true');
    });
  });

  it('provides a six-theme popover in RightRail matching SettingsView labels and closes on Escape', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    const themeTrigger = screen.getByRole('button', { name: /Sunroom Dusk/i });
    expect(themeTrigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(themeTrigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(themeTrigger);
    const menu = screen.getByRole('menu', { name: /Theme selector/i });
    const items = within(menu).getAllByRole('menuitemradio');
    expect(items).toHaveLength(6);
    expect(items.map((el) => el.textContent?.trim())).toEqual(THEME_OPTIONS.map((o) => o.label));

    // Escape closes menu and returns focus to trigger
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu', { name: /Theme selector/i })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(themeTrigger);

    // Selecting Match System updates active theme
    await user.click(themeTrigger);
    await user.click(screen.getByRole('menuitemradio', { name: /Match System/i }));
    expect(screen.queryByRole('menu', { name: /Theme selector/i })).not.toBeInTheDocument();
    expect(themeTrigger).toHaveTextContent('Match System');
  });

  it('supports interactive Quick Compose visibility selection, Scheduled shortcut, and full-editor visibility transfer', async () => {
    const user = userEvent.setup();
    const createStatusSpy = vi.spyOn(DemoMastodonClient.prototype, 'createStatus');

    await launchDemo(user);

    const quickCompose = screen.getByRole('region', { name: /Quick post composer/i });

    // Both Scheduled and Drafts shortcuts are present in Quick Compose
    expect(within(quickCompose).getByRole('button', { name: /Scheduled/i })).toBeInTheDocument();
    expect(within(quickCompose).getByRole('button', { name: /Drafts/i })).toBeInTheDocument();

    // Select Quiet public (Unlisted) in Quick Compose visibility popover
    const visTrigger = within(quickCompose).getByRole('button', { name: /Quick compose visibility/i });
    await user.click(visTrigger);
    const visMenu = screen.getByRole('menu', { name: /Quick compose visibility/i });
    expect(within(visMenu).getAllByRole('menuitemradio').map((el) => el.textContent?.trim())).toEqual(
      VISIBILITY_OPTIONS.map((o) => o.label),
    );
    await user.click(within(visMenu).getByRole('menuitemradio', { name: /Quiet public \(Unlisted\)/i }));
    expect(visTrigger).toHaveTextContent('Quiet public');

    // Publish uses selected visibility
    const quickInput = within(quickCompose).getByLabelText(/Write a quick post/i);
    await user.type(quickInput, 'Quiet update from right rail');
    await user.click(within(quickCompose).getByRole('button', { name: /Publish/i }));

    await waitFor(() => {
      expect(createStatusSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'Quiet update from right rail',
          visibility: 'unlisted',
        }),
      );
      expect(quickInput).toHaveValue('');
    });

    // Transfer to Full editor carries over selected visibility
    await user.click(visTrigger);
    await user.click(screen.getByRole('menuitemradio', { name: /Followers only/i }));
    await user.type(quickInput, 'Carry to full editor');
    await user.click(within(quickCompose).getByRole('button', { name: /Full editor/i }));

    const composerDialog = await screen.findByRole('dialog', { name: /New Post/i });
    const composerVisSelect = within(composerDialog).getByLabelText(/Post visibility/i) as HTMLSelectElement;
    expect(composerVisSelect.value).toBe('private');
    expect(Array.from(composerVisSelect.options).map((o) => o.textContent)).toEqual(
      VISIBILITY_OPTIONS.map((o) => o.label),
    );
  });

  it('preserves active ComposerModal session when opening and closing Drafts or Scheduled modals', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    // Open composer and type text
    await user.click(screen.getAllByRole('button', { name: /New Post/i })[0]);
    const composerDialog = await screen.findByRole('dialog', { name: /New Post/i });
    const textarea = within(composerDialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement;
    await user.type(textarea, 'Keep this composer session alive');

    // Open Scheduled modal from ComposerModal
    await user.click(within(composerDialog).getByRole('button', { name: /Scheduled/i }));
    const scheduledDialog = await screen.findByRole('dialog', { name: /Scheduled Posts/i });
    expect(scheduledDialog).toBeInTheDocument();

    // Press Escape — closes Scheduled modal, ComposerModal stays open with text intact
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Scheduled Posts/i })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('dialog', { name: /New Post/i })).toBeInTheDocument();
    expect(textarea.value).toBe('Keep this composer session alive');

    // Open Drafts modal from ComposerModal and close via Close button
    await user.click(within(composerDialog).getByRole('button', { name: /Drafts/i }));
    const draftsDialog = await screen.findByRole('dialog', { name: /Drafts/i });
    expect(draftsDialog).toBeInTheDocument();

    await user.click(within(draftsDialog).getByRole('button', { name: /Close drafts/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Drafts/i })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('dialog', { name: /New Post/i })).toBeInTheDocument();
    expect(textarea.value).toBe('Keep this composer session alive');
  });
});
