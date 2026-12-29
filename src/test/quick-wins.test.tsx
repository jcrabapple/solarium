import { describe, expect, it, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { pointerToMastodonFocus } from '../components/ComposerModal';
import { detectCapabilities } from '../api/capabilities';

describe('Solarium Quick-Win Features', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('detects instance translation capability from configuration.translation.enabled', () => {
    const enabled = detectCapabilities({
      domain: 'demo.social',
      title: 'Demo',
      version: '5.0.0',
      description: '',
      configuration: { translation: { enabled: true } },
    });
    const disabled = detectCapabilities({
      domain: 'demo.social',
      title: 'Demo',
      version: '5.0.0',
      description: '',
      configuration: { translation: { enabled: false } },
    });
    expect(enabled.translation).toBe(true);
    expect(disabled.translation).toBe(false);
  });

  it('maps pointer coordinates accurately to Mastodon [-1..1] focal point space', () => {
    const rect = { left: 100, top: 200, width: 200, height: 100 };
    expect(pointerToMastodonFocus(200, 250, rect)).toEqual({ x: 0, y: 0 });
    expect(pointerToMastodonFocus(100, 200, rect)).toEqual({ x: -1, y: 1 });
    expect(pointerToMastodonFocus(300, 300, rect)).toEqual({ x: 1, y: -1 });
    expect(pointerToMastodonFocus(50, 50, rect)).toEqual({ x: -1, y: 1 });
  });

  it('supports inline translation, mute conversation, delete & redraft, messages inbox, profile controls, and composer emoji picker', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // 1. Inline Post Translation on the Spanish demo post
    const translateBtn = await screen.findByRole('button', { name: /^Translate$/i });
    await user.click(translateBtn);
    await waitFor(() => {
      expect(screen.getByText(/Translated from ES via LibreTranslate/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Good morning from the north coast/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Show original/i }));
    expect(screen.queryByText(/Translated from ES via LibreTranslate/i)).not.toBeInTheDocument();

    // 2. Mute & unmute conversation from post overflow menu
    const firstArticle = screen.getAllByRole('article')[0];
    const firstMoreBtn = within(firstArticle).getByRole('button', { name: /More post actions/i });
    await user.click(firstMoreBtn);
    await user.click(screen.getByRole('menuitem', { name: /Mute conversation/i }));
    await waitFor(() => {
      expect(within(firstArticle).getByText(/Conversation muted/i)).toBeInTheDocument();
    });
    await user.click(firstMoreBtn);
    await user.click(screen.getByRole('menuitem', { name: /Unmute conversation/i }));
    await waitFor(() => {
      expect(within(firstArticle).queryByText(/Conversation muted/i)).not.toBeInTheDocument();
    });

    // 3. Composer Custom Emoji Picker + Publish + Delete & Redraft
    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const composerDialog = await screen.findByRole('dialog', { name: /New Post/i });
    const textarea = within(composerDialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement;
    await user.type(textarea, 'Drafting with custom emoji');
    await user.click(within(composerDialog).getByRole('button', { name: /Insert custom emoji/i }));
    const emojiDialog = within(composerDialog).getByRole('dialog', { name: /Custom emoji picker/i });
    await user.click(within(emojiDialog).getByRole('button', { name: /Insert :solarium_sun:/i }));
    expect(textarea.value).toContain(':solarium_sun:');
    await user.click(within(composerDialog).getByRole('button', { name: /^Publish$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Drafting with custom emoji/i)).toBeInTheDocument();
    });

    // Trigger Delete & Redraft on the newly published post (first article)
    const updatedMoreBtns = screen.getAllByRole('button', { name: /More post actions/i });
    await user.click(updatedMoreBtns[0]);
    await user.click(screen.getByRole('menuitem', { name: /Delete & redraft/i }));
    const redraftConfirm = await screen.findByRole('alertdialog', { name: /Delete and redraft post\?/i });
    await user.click(within(redraftConfirm).getByRole('button', { name: /Delete & redraft/i }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /New Post/i })).toBeInTheDocument();
    });
    const redraftDialog = screen.getByRole('dialog', { name: /New Post/i });
    const redraftTextarea = within(redraftDialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement;
    expect(redraftTextarea.value).toContain('Drafting with custom emoji');
    await user.click(within(redraftDialog).getByRole('button', { name: /Close composer/i }));

    // 4. Private Messages Inbox (/messages)
    const messagesNav = screen.getByRole('button', { name: /Messages/i });
    await user.click(messagesNav);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Messages' })).toBeInTheDocument();
    });
    expect(window.location.pathname).toBe('/messages');
    expect(await screen.findByText(/WCAG contrast notes/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Mark read/i }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Mark read/i })).not.toBeInTheDocument();
    });

    // 5. Profile relationship trio (Notify Bell, Hide Boosts, Private Note, List Picker)
    await user.click(screen.getByRole('button', { name: /View profile of Elena Rostova/i }));
    const inspector = await screen.findByRole('region', { name: /Profile Preview/i });

    const bellBtn = await within(inspector).findByRole('button', { name: /Notify when @elena posts/i });
    await user.click(bellBtn);
    await waitFor(() => {
      expect(within(inspector).getByRole('button', { name: /Stop post notifications from @elena/i })).toBeInTheDocument();
    });

    const hideBoostsBtn = within(inspector).getByRole('button', { name: /Hide boosts from @elena/i });
    await user.click(hideBoostsBtn);
    await waitFor(() => {
      expect(within(inspector).getByRole('button', { name: /Show boosts from @elena/i })).toBeInTheDocument();
    });

    // Private note
    await user.click(within(inspector).getByRole('button', { name: /Add private note/i }));
    const noteBox = within(inspector).getByPlaceholderText(/Add a private reminder about @elena/i);
    await user.type(noteBox, 'Met at typography meetup');
    await user.click(within(inspector).getByRole('button', { name: /Save note/i }));
    await waitFor(() => {
      expect(within(inspector).getByText('Met at typography meetup')).toBeInTheDocument();
    });

    // List membership popover
    await user.click(within(inspector).getByRole('button', { name: /Manage lists for @elena/i }));
    const listDialog = await within(inspector).findByRole('dialog', { name: /Lists for @elena/i });
    const fediCheckbox = within(listDialog).getByRole('checkbox', { name: /Fediverse Builders/i });
    expect(fediCheckbox).not.toBeChecked();
    await user.click(fediCheckbox);
    await waitFor(() => {
      expect(fediCheckbox).toBeChecked();
    });
  });

  it('shows ALT-text reminder gate before publishing media without alt text and supports focal point picker', async () => {
    const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-image');
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['fake-png'], 'sunset.png', { type: 'image/png' });
    await user.upload(fileInput, file);

    await waitFor(() => {
      expect(within(dialog).getByLabelText(/Alt description for attachment 1/i)).toBeInTheDocument();
    });

    // Toggle focal point picker
    await user.click(within(dialog).getByRole('button', { name: /Set focal point for attachment 1/i }));
    expect(within(dialog).queryByRole('application')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('group', { name: /Focal point controls for attachment 1/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('slider', { name: /Horizontal focal point/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('slider', { name: /Vertical focal point/i })).toBeInTheDocument();

    // Clicking Publish without ALT text triggers the ALT-text reminder gate
    await user.click(within(dialog).getByRole('button', { name: /^Publish$/i }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/1 attachment is missing ALT text/i);

    // Clicking "Publish anyway" proceeds and closes composer
    await user.click(within(dialog).getByRole('button', { name: /Publish anyway/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    createObjectURLSpy.mockRestore();
  });

  it('fetches missing remote replies and unrolls the author thread inside the right-rail Thread Inspector', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Open Elena's remote post (typo.social) in Thread Inspector
    const firstPost = screen.getAllByRole('article')[0];
    await user.click(within(firstPost).getByRole('button', { name: /^Open thread by/i }));
    const inspector = await screen.findByRole('region', { name: /Thread Inspector/i });
    expect(await within(inspector).findByText(/Replies \(2\)/i)).toBeInTheDocument();

    // Fetch missing remote replies directly from typo.social
    const fetchBtn = within(inspector).getByRole('button', { name: /Fetch remote/i });
    await user.click(fetchBtn);

    await waitFor(() => {
      expect(within(inspector).getByText(/Loaded \+3 remote replies from typo\.social/i)).toBeInTheDocument();
    });
    expect(within(inspector).getByText(/Replies \(5\)/i)).toBeInTheDocument();
    expect(within(inspector).getAllByText(/Fetched from typo\.social/i).length).toBeGreaterThanOrEqual(3);

    // Switch to Unroll reader mode and verify Elena's 3-part thread renders cleanly
    const unrollBtn = within(inspector).getByRole('button', { name: /Unroll \(3\)/i });
    await user.click(unrollBtn);
    const reader = await within(inspector).findByRole('article', { name: /Unrolled thread reader/i });
    expect(within(reader).getByText(/3 posts/i)).toBeInTheDocument();
    expect(within(reader).getByText(/Part 2: The second win/i)).toBeInTheDocument();
    expect(within(reader).getByText(/Part 3: And when a multi-post thread/i)).toBeInTheDocument();

    // Return to Thread view via footer button
    await user.click(within(reader).getByRole('button', { name: /View 3 replies in Thread/i }));
    expect(await within(inspector).findByText(/Replies \(5\)/i)).toBeInTheDocument();

    // Only a single top Refresh thread button is present in Thread Inspector (no duplicate bottom button)
    const refreshBtns = within(inspector).getAllByRole('button', { name: /Refresh thread/i });
    expect(refreshBtns).toHaveLength(1);
    await user.click(refreshBtns[0]);
    await waitFor(() => {
      expect(within(inspector).getByText(/Replies \(2\)/i)).toBeInTheDocument();
    });
  });
});
