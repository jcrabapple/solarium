import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CredentialAccount } from '../api/types';
import { EditProfileModal } from '../components/EditProfileModal';

interface MockState {
  client: {
    isAuthenticated: boolean;
    updateCredentials: ReturnType<typeof vi.fn>;
    deleteProfileAvatar: ReturnType<typeof vi.fn>;
    deleteProfileHeader: ReturnType<typeof vi.fn>;
  };
  capabilities: {
    maxProfileFields: number;
  };
  currentAccount: CredentialAccount | null;
  editProfileOpen: boolean;
  confirmDialog: unknown;
  syncCurrentAccount: ReturnType<typeof vi.fn>;
  setEditProfileOpen: ReturnType<typeof vi.fn>;
  bumpTimeline: ReturnType<typeof vi.fn>;
  announce: ReturnType<typeof vi.fn>;
  confirm: ReturnType<typeof vi.fn>;
}

const mockState: MockState = {
  client: {
    isAuthenticated: true,
    updateCredentials: vi.fn(),
    deleteProfileAvatar: vi.fn(),
    deleteProfileHeader: vi.fn(),
  },
  capabilities: {
    maxProfileFields: 4,
  },
  currentAccount: null,
  editProfileOpen: true,
  confirmDialog: null,
  syncCurrentAccount: vi.fn(),
  setEditProfileOpen: vi.fn(),
  bumpTimeline: vi.fn(),
  announce: vi.fn(),
  confirm: vi.fn(),
};

vi.mock('../state/AppContext', () => ({
  useAppCore: () => ({
    client: mockState.client,
    capabilities: mockState.capabilities,
    currentAccount: mockState.currentAccount,
  }),
  useAppSession: () => ({
    client: mockState.client,
    capabilities: mockState.capabilities,
    currentAccount: mockState.currentAccount,
  }),
  useAppActions: () => ({
    syncCurrentAccount: mockState.syncCurrentAccount,
    setEditProfileOpen: mockState.setEditProfileOpen,
    bumpTimeline: mockState.bumpTimeline,
    announce: mockState.announce,
    confirm: mockState.confirm,
  }),
  useAppOverlays: () => ({
    editProfileOpen: mockState.editProfileOpen,
    confirmDialog: mockState.confirmDialog,
  }),
  useAppModals: () => ({
    editProfileOpen: mockState.editProfileOpen,
    confirmDialog: mockState.confirmDialog,
  }),
}));

function makeCredentialAccount(overrides: Partial<CredentialAccount> = {}): CredentialAccount {
  return {
    id: 'me-1',
    username: 'alex',
    acct: 'alex@example.org',
    display_name: 'Alex Rivera',
    locked: false,
    bot: false,
    discoverable: true,
    indexable: true,
    created_at: '2025-01-01T00:00:00.000Z',
    note: '<p>Design engineer &amp; open-web tinkerer.</p>',
    url: 'https://example.org/@alex',
    avatar: 'https://example.org/media/avatar-current.png',
    avatar_static: 'https://example.org/media/avatar-current.png',
    header: 'https://example.org/media/header-current.jpg',
    header_static: 'https://example.org/media/header-current.jpg',
    followers_count: 120,
    following_count: 85,
    statuses_count: 42,
    emojis: [],
    fields: [
      { name: 'Website', value: 'https://example.org', verified_at: null },
      { name: 'Focus', value: 'Accessibility, Open Web', verified_at: null },
    ],
    source: {
      note: 'Design engineer & open-web tinkerer.',
      fields: [
        { name: 'Website', value: 'https://example.org' },
        { name: 'Focus', value: 'Accessibility, Open Web' },
      ],
      privacy: 'public',
      sensitive: false,
      language: 'en',
      discoverable: true,
      indexable: true,
      hide_collections: false,
      attribution_domains: ['example.org'],
    },
    ...overrides,
  };
}

describe('EditProfileModal media staging, inline previews, and dirty-state guard', () => {
  let createObjectURLSpy: ReturnType<typeof vi.fn>;
  let revokeObjectURLSpy: ReturnType<typeof vi.fn>;
  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    let urlSeq = 0;
    createObjectURLSpy = vi.fn(() => `blob:preview-${++urlSeq}`);
    revokeObjectURLSpy = vi.fn();
    URL.createObjectURL = createObjectURLSpy;
    URL.revokeObjectURL = revokeObjectURLSpy;

    const account = makeCredentialAccount();
    mockState.currentAccount = account;
    mockState.editProfileOpen = true;
    mockState.confirmDialog = null;
    mockState.client.isAuthenticated = true;
    mockState.client.updateCredentials = vi.fn(async (patch) => ({
      ...account,
      display_name: patch.display_name ?? account.display_name,
      note: `<p>${patch.note ?? ''}</p>`,
      source: {
        ...account.source,
        note: patch.note ?? account.source?.note,
      },
    }));
    mockState.client.deleteProfileAvatar = vi.fn(async () => ({
      ...account,
      avatar: 'https://example.org/avatars/original/missing.png',
      avatar_static: 'https://example.org/avatars/original/missing.png',
    }));
    mockState.client.deleteProfileHeader = vi.fn(async () => ({
      ...account,
      header: '',
      header_static: '',
    }));
    mockState.syncCurrentAccount = vi.fn();
    mockState.setEditProfileOpen = vi.fn();
    mockState.bumpTimeline = vi.fn();
    mockState.announce = vi.fn();
    mockState.confirm = vi.fn().mockResolvedValue(true);
  });

  afterEach(() => {
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
    vi.clearAllMocks();
  });

  it('disables Save profile while clean and closes immediately without confirmation across all dismissal paths', async () => {
    const user = userEvent.setup();
    render(<EditProfileModal />);

    const dialog = screen.getByRole('dialog', { name: /Edit Profile/i });
    const saveBtn = within(dialog).getByRole('button', { name: /Save profile/i });
    expect(saveBtn).toBeDisabled();
    expect(within(dialog).queryByText('Unsaved changes')).not.toBeInTheDocument();

    // Cancel button
    await user.click(within(dialog).getByRole('button', { name: /^Cancel$/i }));
    expect(mockState.confirm).not.toHaveBeenCalled();
    expect(mockState.setEditProfileOpen).toHaveBeenCalledWith(false);

    mockState.setEditProfileOpen.mockClear();

    // Header close button
    await user.click(within(dialog).getByRole('button', { name: /Close edit profile/i }));
    expect(mockState.confirm).not.toHaveBeenCalled();
    expect(mockState.setEditProfileOpen).toHaveBeenCalledWith(false);

    mockState.setEditProfileOpen.mockClear();

    // Backdrop click
    fireEvent.click(dialog);
    expect(mockState.confirm).not.toHaveBeenCalled();
    expect(mockState.setEditProfileOpen).toHaveBeenCalledWith(false);

    mockState.setEditProfileOpen.mockClear();

    // Escape key
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(mockState.confirm).not.toHaveBeenCalled();
    expect(mockState.setEditProfileOpen).toHaveBeenCalledWith(false);
  });

  it('stages avatar and header removals without wiping text edits and lets Undo restore current previews with zero network requests', async () => {
    const user = userEvent.setup();
    render(<EditProfileModal />);

    const dialog = screen.getByRole('dialog', { name: /Edit Profile/i });
    expect(within(dialog).getByAltText('Current avatar preview')).toHaveAttribute(
      'src',
      'https://example.org/media/avatar-current.png',
    );
    expect(within(dialog).getByAltText('Current header banner preview')).toHaveAttribute(
      'src',
      'https://example.org/media/header-current.jpg',
    );

    // Edit display name, bio, and metadata field
    const nameInput = within(dialog).getByLabelText(/Display name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Alex Rivera (Edited)');

    const bioInput = within(dialog).getByLabelText(/^Bio$/i);
    await user.clear(bioInput);
    await user.type(bioInput, 'Updated bio text');

    const field1Value = within(dialog).getByLabelText(/Field 1 value/i);
    await user.clear(field1Value);
    await user.type(field1Value, 'https://solarium.example');

    // Stage avatar and header removals
    await user.click(within(dialog).getByRole('button', { name: /Remove avatar/i }));
    await user.click(within(dialog).getByRole('button', { name: /Remove header/i }));

    // Zero server calls were made on Remove
    expect(mockState.client.deleteProfileAvatar).not.toHaveBeenCalled();
    expect(mockState.client.deleteProfileHeader).not.toHaveBeenCalled();
    expect(mockState.syncCurrentAccount).not.toHaveBeenCalled();

    // Text and metadata edits remain completely intact
    expect(nameInput).toHaveValue('Alex Rivera (Edited)');
    expect(bioInput).toHaveValue('Updated bio text');
    expect(field1Value).toHaveValue('https://solarium.example');

    // Both cards show pending-removal placeholders and Undo buttons
    expect(within(dialog).getAllByText('Will remove on save')).toHaveLength(2);
    expect(within(dialog).queryByAltText('Current avatar preview')).not.toBeInTheDocument();
    expect(within(dialog).queryByAltText('Current header banner preview')).not.toBeInTheDocument();

    // Undo restores both current previews without network calls
    await user.click(within(dialog).getByRole('button', { name: /Undo avatar removal/i }));
    await user.click(within(dialog).getByRole('button', { name: /Undo header removal/i }));

    expect(within(dialog).queryByText('Will remove on save')).not.toBeInTheDocument();
    expect(within(dialog).getByAltText('Current avatar preview')).toHaveAttribute(
      'src',
      'https://example.org/media/avatar-current.png',
    );
    expect(within(dialog).getByAltText('Current header banner preview')).toHaveAttribute(
      'src',
      'https://example.org/media/header-current.jpg',
    );
    expect(mockState.client.deleteProfileAvatar).not.toHaveBeenCalled();
    expect(mockState.client.deleteProfileHeader).not.toHaveBeenCalled();
  });

  it('ignores mid-session currentAccount updates while open and re-hydrates when reopened', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<EditProfileModal />);

    const nameInput = screen.getByLabelText(/Display name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'In-progress draft name');

    // Simulate background currentAccount update while modal stays open
    mockState.currentAccount = makeCredentialAccount({
      display_name: 'Background Server Name',
      source: {
        ...makeCredentialAccount().source,
        note: 'Background bio',
      },
    });
    rerender(<EditProfileModal />);

    // In-progress edit is preserved
    expect(screen.getByLabelText(/Display name/i)).toHaveValue('In-progress draft name');

    // Close and reopen -> re-hydrates from latest currentAccount
    mockState.editProfileOpen = false;
    rerender(<EditProfileModal />);
    mockState.editProfileOpen = true;
    rerender(<EditProfileModal />);

    expect(screen.getByLabelText(/Display name/i)).toHaveValue('Background Server Name');
    expect(screen.getByRole('button', { name: /Save profile/i })).toBeDisabled();
  });

  it('prompts before discarding dirty edits on Escape, backdrop click, close button, and Cancel', async () => {
    const user = userEvent.setup();
    mockState.confirm.mockResolvedValueOnce(false); // Keep editing on Escape
    render(<EditProfileModal />);

    const dialog = screen.getByRole('dialog', { name: /Edit Profile/i });
    await user.click(within(dialog).getByRole('button', { name: /Remove avatar/i }));

    expect(within(dialog).getByText('Unsaved changes')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Save profile/i })).toBeEnabled();

    // 1. Escape -> Keep editing
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(mockState.confirm).toHaveBeenCalledTimes(1));
    expect(mockState.setEditProfileOpen).not.toHaveBeenCalled();
    expect(within(dialog).getByText('Will remove on save')).toBeInTheDocument();

    // 2. Backdrop click -> Keep editing
    mockState.confirm.mockResolvedValueOnce(false);
    fireEvent.click(dialog);
    await waitFor(() => expect(mockState.confirm).toHaveBeenCalledTimes(2));
    expect(mockState.setEditProfileOpen).not.toHaveBeenCalled();

    // 3. Header close button -> Keep editing
    mockState.confirm.mockResolvedValueOnce(false);
    await user.click(within(dialog).getByRole('button', { name: /Close edit profile/i }));
    await waitFor(() => expect(mockState.confirm).toHaveBeenCalledTimes(3));
    expect(mockState.setEditProfileOpen).not.toHaveBeenCalled();

    // 4. Cancel button -> Discard changes closes without altering server media
    mockState.confirm.mockResolvedValueOnce(true);
    await user.click(within(dialog).getByRole('button', { name: /^Cancel$/i }));
    await waitFor(() => expect(mockState.confirm).toHaveBeenCalledTimes(4));
    expect(mockState.setEditProfileOpen).toHaveBeenCalledWith(false);
    expect(mockState.client.deleteProfileAvatar).not.toHaveBeenCalled();
    expect(mockState.client.updateCredentials).not.toHaveBeenCalled();
  });

  it('displays immediate thumbnail previews for chosen local files and revokes object URLs on replacement or unmount', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<EditProfileModal />);

    const dialog = screen.getByRole('dialog', { name: /Edit Profile/i });
    const fileInputs = Array.from(dialog.querySelectorAll('input[type="file"]')) as HTMLInputElement[];
    expect(fileInputs).toHaveLength(2);

    const avatarFile1 = new File(['a1'], 'avatar-one.png', { type: 'image/png' });
    fireEvent.change(fileInputs[0], { target: { files: [avatarFile1] } });

    expect(createObjectURLSpy).toHaveBeenCalledWith(avatarFile1);
    expect(within(dialog).getByAltText('Selected avatar preview')).toHaveAttribute('src', 'blob:preview-1');

    // Replace avatar file -> revokes previous object URL
    const avatarFile2 = new File(['a2'], 'avatar-two.png', { type: 'image/png' });
    fireEvent.change(fileInputs[0], { target: { files: [avatarFile2] } });

    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:preview-1');
    expect(within(dialog).getByAltText('Selected avatar preview')).toHaveAttribute('src', 'blob:preview-2');

    // Choose header file
    const headerFile = new File(['h1'], 'dusk-banner.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInputs[1], { target: { files: [headerFile] } });

    expect(within(dialog).getByAltText('Selected header banner preview')).toHaveAttribute('src', 'blob:preview-3');
    expect(within(dialog).getByTitle('dusk-banner.jpg')).toBeInTheDocument();

    // Stage removal of avatar revokes current avatar preview URL
    await user.click(within(dialog).getByRole('button', { name: /Remove avatar/i }));
    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:preview-2');

    // Unmount revokes remaining header preview URL
    unmount();
    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:preview-3');
  });

  it('executes updateCredentials and staged media deletions together on Save profile', async () => {
    const user = userEvent.setup();
    const updatedAfterText = makeCredentialAccount({ display_name: 'Alex Saved' });
    const updatedAfterAvatarDelete = makeCredentialAccount({
      display_name: 'Alex Saved',
      avatar: 'https://example.org/avatars/original/missing.png',
      avatar_static: 'https://example.org/avatars/original/missing.png',
    });
    mockState.client.updateCredentials.mockResolvedValueOnce(updatedAfterText);
    mockState.client.deleteProfileAvatar.mockResolvedValueOnce(updatedAfterAvatarDelete);

    render(<EditProfileModal />);
    const dialog = screen.getByRole('dialog', { name: /Edit Profile/i });

    const nameInput = within(dialog).getByLabelText(/Display name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Alex Saved');
    await user.click(within(dialog).getByRole('button', { name: /Remove avatar/i }));

    await user.click(within(dialog).getByRole('button', { name: /Save profile/i }));

    await waitFor(() => {
      expect(mockState.client.updateCredentials).toHaveBeenCalledTimes(1);
      expect(mockState.client.deleteProfileAvatar).toHaveBeenCalledTimes(1);
      expect(mockState.syncCurrentAccount).toHaveBeenCalledWith(updatedAfterAvatarDelete);
      expect(mockState.bumpTimeline).toHaveBeenCalledTimes(1);
      expect(mockState.setEditProfileOpen).toHaveBeenCalledWith(false);
      expect(mockState.announce).toHaveBeenCalledWith('Profile updated');
    });
  });

  it('keeps the modal open, announces the specific error, and updates the text baseline on partial failure', async () => {
    const user = userEvent.setup();
    const updatedAfterText = makeCredentialAccount({ display_name: 'Alex Saved' });
    mockState.client.updateCredentials.mockResolvedValueOnce(updatedAfterText);
    mockState.client.deleteProfileAvatar.mockRejectedValueOnce(new Error('Avatar deletion rejected by server'));

    render(<EditProfileModal />);
    const dialog = screen.getByRole('dialog', { name: /Edit Profile/i });

    const nameInput = within(dialog).getByLabelText(/Display name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Alex Saved');
    await user.click(within(dialog).getByRole('button', { name: /Remove avatar/i }));

    await user.click(within(dialog).getByRole('button', { name: /Save profile/i }));

    await waitFor(() => {
      expect(mockState.announce).toHaveBeenCalledWith('Avatar deletion rejected by server');
    });

    // Modal stays open, text update was synced, avatar removal remains staged
    expect(mockState.setEditProfileOpen).not.toHaveBeenCalled();
    expect(mockState.syncCurrentAccount).toHaveBeenCalledWith(updatedAfterText);
    expect(within(dialog).getByText('Will remove on save')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Save profile/i })).toBeEnabled();

    // Undoing the failed avatar removal returns the form to clean because the text baseline was updated
    await user.click(within(dialog).getByRole('button', { name: /Undo avatar removal/i }));
    expect(within(dialog).getByRole('button', { name: /Save profile/i })).toBeDisabled();
    expect(within(dialog).queryByText('Unsaved changes')).not.toBeInTheDocument();

    // Closing now succeeds without a discard confirmation prompt
    await user.click(within(dialog).getByRole('button', { name: /^Cancel$/i }));
    expect(mockState.confirm).not.toHaveBeenCalled();
    expect(mockState.setEditProfileOpen).toHaveBeenCalledWith(false);
  });
});
