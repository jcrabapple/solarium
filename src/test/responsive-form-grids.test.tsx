import React, { useEffect } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppProvider, useAppActions, useAppCore } from '../state/AppContext';
import { SettingsView } from '../components/SettingsView';
import { SettingsModerationPanel } from '../components/SettingsModerationPanel';
import { SettingsFiltersPanel } from '../components/SettingsFiltersPanel';
import { EditProfileModal } from '../components/EditProfileModal';
import { CollectionsView } from '../components/CollectionsView';
import { readFeatureCss } from './styleTestUtils';

const formUtilitiesCss = readFeatureCss('form-utilities.css');
const profileCss = readFeatureCss('notifications-profile.css');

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

const OpenEditProfile: React.FC = () => {
  const { client, currentAccount } = useAppCore();
  const { setEditProfileOpen } = useAppActions();

  useEffect(() => {
    if (client?.isAuthenticated && currentAccount) {
      setEditProfileOpen(true);
    }
  }, [client, currentAccount, setEditProfileOpen]);

  return null;
};

describe('Responsive form layout utility classes', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    seedDemoSession();
  });

  it('defines desktop and @media (max-width: 600px) rules in form-utilities.css without altering .profile-field-row', () => {
    expect(formUtilitiesCss).toMatch(/\.form-grid-2col\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*1fr 1fr;/);
    expect(formUtilitiesCss).toMatch(/\.form-grid-field-row\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*1fr 1\.4fr auto;/);
    expect(formUtilitiesCss).toMatch(/\.form-grid-tag-lang\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0, 1fr\) minmax\(150px, 190px\);/);
    expect(formUtilitiesCss).toMatch(/\.inline-action-row\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center;/);
    expect(formUtilitiesCss).toMatch(/\.inline-action-row\s*>\s*\.input\s*\{[^}]*flex:\s*1;[^}]*min-width:\s*0;/);
    expect(formUtilitiesCss).toMatch(/\.inline-action-row\s*>\s*\.btn\s*\{[^}]*white-space:\s*nowrap;[^}]*flex-shrink:\s*0;/);
    expect(formUtilitiesCss).toMatch(/\.moderation-domain-row\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*justify-content:\s*space-between;/);
    expect(formUtilitiesCss).toMatch(/\.moderation-domain-name\s*\{[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/);
    expect(formUtilitiesCss).toMatch(/\.moderation-domain-row\s*>\s*\.btn\s*\{[^}]*white-space:\s*nowrap;[^}]*flex-shrink:\s*0;/);

    // Mobile breakpoint collapses the form grids while preserving .profile-field-row stacking
    const profileMobileIdx = profileCss.lastIndexOf('.profile-field-row {');
    expect(profileMobileIdx).toBeGreaterThan(-1);
    const profileMobileSnippet = profileCss.slice(profileMobileIdx, profileMobileIdx + 200);
    expect(profileMobileSnippet).toContain('flex-direction: column;');

    const formMobileIdx = formUtilitiesCss.lastIndexOf('@media (max-width: 600px)');
    expect(formMobileIdx).toBeGreaterThan(-1);
    const formMobileSnippet = formUtilitiesCss.slice(formMobileIdx);
    expect(formMobileSnippet).toContain('.form-grid-2col,');
    expect(formMobileSnippet).toContain('.form-grid-field-row,');
    expect(formMobileSnippet).toContain('.form-grid-tag-lang {');
    expect(formMobileSnippet).toContain('grid-template-columns: 1fr;');
  });

  it('removes all hardcoded multi-column gridTemplateColumns inline styles from the five target components', () => {
    const targetFiles = [
      'src/components/SettingsView.tsx',
      'src/components/SettingsModerationPanel.tsx',
      'src/components/SettingsFiltersPanel.tsx',
      'src/components/EditProfileModal.tsx',
      'src/components/CollectionsView.tsx',
    ];
    for (const relPath of targetFiles) {
      const source = readFileSync(resolve(process.cwd(), relPath), 'utf8');
      expect(source, `${relPath} should not contain inline gridTemplateColumns`).not.toContain('gridTemplateColumns');
    }
  });

  it('renders .inline-action-row and .moderation-domain-row in SettingsModerationPanel', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <AppProvider>
        <SettingsModerationPanel />
      </AppProvider>,
    );

    const input = await screen.findByLabelText('Domain to block');
    const form = input.closest('form');
    expect(form).toHaveClass('inline-action-row');

    await user.type(input, 'spam.example');
    await user.click(screen.getByRole('button', { name: 'Block domain' }));

    await waitFor(() => {
      expect(screen.getByText('spam.example')).toBeInTheDocument();
    });

    const domainSpan = screen.getByText('spam.example');
    expect(domainSpan).toHaveClass('moderation-domain-name');
    const domainRow = domainSpan.closest('.moderation-domain-row');
    expect(domainRow).not.toBeNull();
    expect(domainRow).not.toHaveClass('profile-field-row');
    expect(container.querySelector('.profile-field-row')).toBeNull();
  });

  it('renders .form-grid-2col across SettingsView tabs and SettingsFiltersPanel', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <AppProvider>
        <SettingsView />
      </AppProvider>,
    );

    // General tab has two .form-grid-2col containers (Timestamp/Translation + Boost visibility/New posts)
    await screen.findByLabelText('Timestamp format');
    expect(container.querySelectorAll('.form-grid-2col')).toHaveLength(2);

    // Notifications tab has one .form-grid-2col container
    await user.click(screen.getByRole('tab', { name: /Notifications/i }));
    await screen.findByLabelText('Default Notifications tab');
    expect(container.querySelectorAll('.form-grid-2col')).toHaveLength(1);

    // Account/Defaults tab has one .form-grid-2col container
    await user.click(screen.getByRole('tab', { name: /Defaults/i }));
    await screen.findByLabelText('Default post privacy');
    expect(container.querySelectorAll('.form-grid-2col')).toHaveLength(1);
  });

  it('renders .form-grid-2col in SettingsFiltersPanel create form', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <AppProvider>
        <SettingsFiltersPanel />
      </AppProvider>,
    );

    const newBtn = await screen.findByRole('button', { name: /New filter/i });
    await user.click(newBtn);

    const actionSelect = await screen.findByLabelText('Action');
    expect(actionSelect.closest('.form-grid-2col')).not.toBeNull();
    expect(container.querySelectorAll('.form-grid-2col')).toHaveLength(1);
  });

  it('renders .form-grid-field-row and .form-grid-2col in EditProfileModal', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <OpenEditProfile />
        <EditProfileModal />
      </AppProvider>,
    );

    const dialog = await screen.findByRole('dialog', { name: /edit profile/i });
    if (dialog.querySelectorAll('.form-grid-field-row').length === 0) {
      await user.click(screen.getByRole('button', { name: /Add field/i }));
    }

    expect(dialog.querySelectorAll('.form-grid-field-row').length).toBeGreaterThanOrEqual(1);
    expect(dialog.querySelectorAll('.form-grid-2col')).toHaveLength(1);
  });

  it('renders .form-grid-tag-lang in CollectionsView create and edit forms', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <AppProvider>
        <CollectionsView />
      </AppProvider>,
    );

    const createBtn = await screen.findByRole('button', { name: /New Collection/i });
    await user.click(createBtn);

    const tagInput = await screen.findByLabelText(/Topic hashtag/i);
    expect(tagInput.closest('.form-grid-tag-lang')).not.toBeNull();

    // Also open an existing collection's edit form if one exists in demo data
    const editButtons = screen.queryAllByRole('button', { name: /^Edit collection /i });
    if (editButtons.length > 0) {
      await user.click(editButtons[0]);
      const editTagInput = await screen.findByLabelText('Collection hashtag');
      expect(editTagInput.closest('.form-grid-tag-lang')).not.toBeNull();
      expect(container.querySelectorAll('.form-grid-tag-lang')).toHaveLength(2);
    }
  });
});
