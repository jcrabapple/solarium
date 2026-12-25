import { describe, expect, it, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { App } from '../App';
import { FileUploadButton } from '../components/FileUploadButton';
import { FocalPointPicker, type FocalPoint } from '../components/FocalPointPicker';

function ControlledFocalPointPicker({ initial = null }: { initial?: FocalPoint | null }) {
  const [focus, setFocus] = useState<FocalPoint | null>(initial);
  return (
    <FocalPointPicker
      previewUrl="https://example.test/photo.jpg"
      focus={focus}
      label="Focal point controls for attachment 1"
      onChange={setFocus}
    />
  );
}

describe('FileUploadButton', () => {
  it('triggers the hidden file input from a native button and resets value for re-selection', async () => {
    const user = userEvent.setup();
    const onFilesSelected = vi.fn();
    const { container } = render(
      <FileUploadButton
        accept="image/*"
        multiple
        ariaLabel="Upload profile photo"
        onFilesSelected={onFilesSelected}
      >
        Choose image
      </FileUploadButton>,
    );

    const button = screen.getByRole('button', { name: 'Upload profile photo' });
    expect(button.tagName).toBe('BUTTON');
    expect(button).toHaveAttribute('type', 'button');

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toBeInTheDocument();
    expect(input).toHaveAttribute('accept', 'image/*');
    expect(input).toHaveAttribute('multiple');
    expect(input).toHaveAttribute('hidden');
    expect(input).toHaveAttribute('tabindex', '-1');

    const clickSpy = vi.spyOn(input, 'click');
    button.focus();
    await user.keyboard('{Enter}');
    expect(clickSpy).toHaveBeenCalledTimes(1);

    await user.keyboard(' ');
    expect(clickSpy).toHaveBeenCalledTimes(2);

    const file = new File(['abc'], 'avatar.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onFilesSelected).toHaveBeenCalledTimes(1);
    expect(onFilesSelected).toHaveBeenCalledWith([file]);
    expect(input.value).toBe('');

    // Re-selecting the same file invokes onFilesSelected again
    fireEvent.change(input, { target: { files: [file] } });
    expect(onFilesSelected).toHaveBeenCalledTimes(2);
  });

  it('respects the disabled prop on both button and file input', async () => {
    const user = userEvent.setup();
    const onFilesSelected = vi.fn();
    const { container } = render(
      <FileUploadButton disabled ariaLabel="Disabled upload" onFilesSelected={onFilesSelected}>
        Upload
      </FileUploadButton>,
    );

    const button = screen.getByRole('button', { name: 'Disabled upload' });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(button).toBeDisabled();
    expect(input).toBeDisabled();

    const clickSpy = vi.spyOn(input, 'click');
    await user.click(button);
    expect(clickSpy).not.toHaveBeenCalled();
  });
});

describe('FocalPointPicker', () => {
  it('renders accessible dual range sliders without role="application" and syncs with pointer and Reset center', async () => {
    const user = userEvent.setup();
    const { container } = render(<ControlledFocalPointPicker />);

    expect(screen.queryByRole('application')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Focal point controls for attachment 1' })).toBeInTheDocument();

    const horizontal = screen.getByRole('slider', { name: 'Horizontal focal point' }) as HTMLInputElement;
    const vertical = screen.getByRole('slider', { name: 'Vertical focal point' }) as HTMLInputElement;

    expect(horizontal).toHaveAttribute('min', '-1');
    expect(horizontal).toHaveAttribute('max', '1');
    expect(horizontal).toHaveAttribute('step', '0.05');
    expect(horizontal.value).toBe('0');
    expect(horizontal).toHaveAttribute('aria-valuetext', '50% from left');

    expect(vertical).toHaveAttribute('min', '-1');
    expect(vertical).toHaveAttribute('max', '1');
    expect(vertical).toHaveAttribute('step', '0.05');
    expect(vertical.value).toBe('0');
    expect(vertical).toHaveAttribute('aria-valuetext', '50% from top');

    // Adjust sliders
    fireEvent.change(horizontal, { target: { value: '0.5' } });
    expect(horizontal.value).toBe('0.5');
    expect(horizontal).toHaveAttribute('aria-valuetext', '75% from left');
    expect(screen.getByText('(0.50, 0.00)')).toBeInTheDocument();

    fireEvent.change(vertical, { target: { value: '-0.5' } });
    expect(vertical.value).toBe('-0.5');
    expect(vertical).toHaveAttribute('aria-valuetext', '75% from top');
    expect(screen.getByText('(0.50, -0.50)')).toBeInTheDocument();

    const dot = container.querySelector('.focal-picker-dot') as HTMLSpanElement;
    expect(dot.style.left).toBe('75%');
    expect(dot.style.top).toBe('75%');

    // Pointer interaction updates both sliders and dot
    const stage = container.querySelector('.focal-picker-stage') as HTMLDivElement;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const pointerDown = new MouseEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      clientX: 50,
      clientY: 25,
    });
    fireEvent(stage, pointerDown);
    expect(horizontal.value).toBe('-0.5');
    expect(vertical.value).toBe('0.5');
    expect(horizontal).toHaveAttribute('aria-valuetext', '25% from left');
    expect(vertical).toHaveAttribute('aria-valuetext', '25% from top');
    expect(screen.getByText('(-0.50, 0.50)')).toBeInTheDocument();
    expect(dot.style.left).toBe('25%');
    expect(dot.style.top).toBe('25%');

    // Reset center restores (0.00, 0.00) and 50%
    await user.click(screen.getByRole('button', { name: /Reset center/i }));
    expect(horizontal.value).toBe('0');
    expect(vertical.value).toBe('0');
    expect(horizontal).toHaveAttribute('aria-valuetext', '50% from left');
    expect(vertical).toHaveAttribute('aria-valuetext', '50% from top');
    expect(screen.getByText('(0.00, 0.00)')).toBeInTheDocument();
    expect(dot.style.left).toBe('50%');
    expect(dot.style.top).toBe('50%');
  });
});

describe('Accessible file uploads and focal point controls in Solarium modals & views', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('exposes focusable Avatar and Header banner upload buttons with distinct accessible names in EditProfileModal', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Navigate to Settings -> Account & Defaults -> Edit Profile
    await user.click(screen.getByRole('button', { name: /^Settings$/i }));
    await user.click(await screen.findByRole('tab', { name: /Account & Defaults/i }));
    await user.click(await screen.findByRole('button', { name: /Edit profile/i }));

    const dialog = await screen.findByRole('dialog', { name: /Edit Profile/i });
    const displayNameInput = within(dialog).getByLabelText(/Display name/i);
    await waitFor(() => {
      expect(displayNameInput).toHaveFocus();
    });

    const avatarBtn = within(dialog).getByRole('button', { name: /Choose avatar image/i });
    const headerBtn = within(dialog).getByRole('button', { name: /Choose header banner image/i });

    expect(avatarBtn.tagName).toBe('BUTTON');
    expect(headerBtn.tagName).toBe('BUTTON');

    // Verify both upload buttons are keyboard focusable and activate their hidden file inputs
    const fileInputs = Array.from(dialog.querySelectorAll('input[type="file"]')) as HTMLInputElement[];
    expect(fileInputs).toHaveLength(2);

    const avatarClickSpy = vi.spyOn(fileInputs[0], 'click');
    await user.tab(); // Bio
    await user.tab(); // Choose avatar image
    expect(avatarBtn).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(avatarClickSpy).toHaveBeenCalledTimes(1);

    const avatarFile = new File(['avatar-bytes'], 'my-avatar.png', { type: 'image/png' });
    fireEvent.change(fileInputs[0], { target: { files: [avatarFile] } });
    expect(within(dialog).getByRole('button', { name: /Choose avatar image \(my-avatar\.png\)/i })).toHaveTextContent(
      'my-avatar.png',
    );

    const headerClickSpy = vi.spyOn(fileInputs[1], 'click');
    await user.tab(); // Remove avatar
    await user.tab(); // Avatar ALT description
    await user.tab(); // Choose header banner image
    expect(headerBtn).toHaveFocus();
    await user.keyboard(' ');
    expect(headerClickSpy).toHaveBeenCalledTimes(1);

    const headerFile = new File(['header-bytes'], 'banner.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInputs[1], { target: { files: [headerFile] } });
    expect(
      within(dialog).getByRole('button', { name: /Choose header banner image \(banner\.jpg\)/i }),
    ).toHaveTextContent('banner.jpg');
  });

  it('keeps SettingsView JSON import working through FileUploadButton', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^Settings$/i }));
    const importBtn = await screen.findByRole('button', { name: /Import JSON/i });
    expect(importBtn.tagName).toBe('BUTTON');

    const jsonInput = document.querySelector('input[type="file"][accept="application/json,.json"]') as HTMLInputElement;
    expect(jsonInput).toBeInTheDocument();

    const clickSpy = vi.spyOn(jsonInput, 'click');
    await user.click(importBtn);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    const prefsFile = new File([JSON.stringify({ theme: 'dark' })], 'prefs.json', {
      type: 'application/json',
    });
    Object.defineProperty(prefsFile, 'text', {
      value: async () => JSON.stringify({ theme: 'dark' }),
    });
    fireEvent.change(jsonInput, { target: { files: [prefsFile] } });

    await waitFor(() => {
      expect(screen.getByText(/Imported preferences/i)).toBeInTheDocument();
    });
  });

  it('keeps Escape closing ComposerModal while focused on focal-point sliders', async () => {
    const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-focal');
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['fake-img'], 'mountain.png', { type: 'image/png' });
    await user.upload(fileInput, file);

    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: /Set focal point for attachment 1/i })).toBeInTheDocument();
    });

    await user.click(within(dialog).getByRole('button', { name: /Set focal point for attachment 1/i }));
    const horizontalSlider = within(dialog).getByRole('slider', { name: /Horizontal focal point/i });
    horizontalSlider.focus();
    expect(horizontalSlider).toHaveFocus();

    // Adjust slider then press Escape (composer has unsaved media so discard confirmation opens)
    fireEvent.change(horizontalSlider, { target: { value: '0.25' } });
    expect(within(dialog).getByText('(0.25, 0.00)')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    // Unsaved composer with media opens the close confirmation banner ("Save this draft before closing?")
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Save this draft before closing\?/i);

    createObjectURLSpy.mockRestore();
  });
});
