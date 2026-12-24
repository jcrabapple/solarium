import { describe, expect, it, beforeEach } from 'vitest';
import { createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';

function makeFile(name: string, type: string, content = 'demo-bytes'): File {
  return new File([content], name, { type });
}

function makeClipboardData({
  items = [],
  files = [],
}: {
  items?: Array<{ kind: 'file' | 'string'; type: string; file?: File | null }>;
  files?: File[];
}) {
  return {
    items: items.map((item) => ({
      kind: item.kind,
      type: item.type,
      getAsFile: () => (item.kind === 'file' ? (item.file ?? null) : null),
    })),
    files,
  };
}

function makeDragTransfer({
  types = ['Files'],
  files = [],
}: {
  types?: string[];
  files?: File[];
}) {
  return {
    types,
    files,
    dropEffect: 'none',
  };
}

async function openComposerInDemo() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
  await user.click(screen.getByRole('button', { name: /^New Post$/i }));
  const dialog = await screen.findByRole('dialog', { name: /New Post/i });
  const card = dialog.querySelector('.composer-card') as HTMLDivElement;
  const textarea = within(dialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement;
  return { user, dialog, card, textarea };
}

describe('Composer clipboard paste and drag-and-drop media uploads', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('uploads an image pasted from clipboardData.items and prevents default paste', async () => {
    const { dialog, textarea } = await openComposerInDemo();
    const screenshot = makeFile('screenshot.png', 'image/png');

    const pasteEvent = createEvent.paste(textarea);
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: makeClipboardData({
        items: [{ kind: 'file', type: 'image/png', file: screenshot }],
      }),
    });
    fireEvent(textarea, pasteEvent);

    expect(pasteEvent.defaultPrevented).toBe(true);
    expect(
      await within(dialog).findByLabelText(/Alt description for attachment 1/i),
    ).toBeInTheDocument();
  });

  it('falls back to clipboardData.files when clipboardData.items is empty', async () => {
    const { dialog, textarea } = await openComposerInDemo();
    const photo = makeFile('photo.webp', 'image/webp');

    const pasteEvent = createEvent.paste(textarea);
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: makeClipboardData({ files: [photo] }),
    });
    fireEvent(textarea, pasteEvent);

    expect(pasteEvent.defaultPrevented).toBe(true);
    expect(
      await within(dialog).findByLabelText(/Alt description for attachment 1/i),
    ).toBeInTheDocument();
  });

  it('passes through plain text and URL pastes without calling preventDefault or uploading', async () => {
    const { dialog, textarea } = await openComposerInDemo();

    const pasteEvent = createEvent.paste(textarea);
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: makeClipboardData({
        items: [{ kind: 'string', type: 'text/plain' }],
      }),
    });
    fireEvent(textarea, pasteEvent);

    expect(pasteEvent.defaultPrevented).toBe(false);
    expect(within(dialog).queryByLabelText(/Alt description for attachment 1/i)).not.toBeInTheDocument();
  });

  it('shows drop overlay on file drag, avoids nested dragleave flicker, ignores text drags, and uploads dropped media', async () => {
    const { dialog, card, textarea } = await openComposerInDemo();

    // Dragging text inside textarea must not activate drop overlay or prevent drop
    const textDragEnter = createEvent.dragEnter(textarea);
    Object.defineProperty(textDragEnter, 'dataTransfer', {
      value: makeDragTransfer({ types: ['text/plain'] }),
    });
    fireEvent(textarea, textDragEnter);
    expect(card).not.toHaveClass('is-drag-active');
    expect(card.querySelector('.composer-drop-overlay')).toBeNull();

    const textDrop = createEvent.drop(textarea);
    Object.defineProperty(textDrop, 'dataTransfer', {
      value: makeDragTransfer({ types: ['text/plain'] }),
    });
    fireEvent(textarea, textDrop);
    expect(textDrop.defaultPrevented).toBe(false);

    // Dragging files onto card activates overlay
    const enterCard = createEvent.dragEnter(card);
    Object.defineProperty(enterCard, 'dataTransfer', {
      value: makeDragTransfer({ types: ['Files'] }),
    });
    fireEvent(card, enterCard);
    expect(card).toHaveClass('is-drag-active');
    expect(card.querySelector('.composer-drop-overlay')).toBeInTheDocument();

    // Entering and leaving a nested child must not flicker off the overlay
    const enterChild = createEvent.dragEnter(textarea);
    Object.defineProperty(enterChild, 'dataTransfer', {
      value: makeDragTransfer({ types: ['Files'] }),
    });
    fireEvent(textarea, enterChild);

    const leaveChild = createEvent.dragLeave(textarea);
    Object.defineProperty(leaveChild, 'dataTransfer', {
      value: makeDragTransfer({ types: ['Files'] }),
    });
    fireEvent(textarea, leaveChild);
    expect(card).toHaveClass('is-drag-active');
    expect(card.querySelector('.composer-drop-overlay')).toBeInTheDocument();

    // Leaving the outer card hides the overlay
    const leaveCard = createEvent.dragLeave(card);
    Object.defineProperty(leaveCard, 'dataTransfer', {
      value: makeDragTransfer({ types: ['Files'] }),
    });
    fireEvent(card, leaveCard);
    expect(card).not.toHaveClass('is-drag-active');
    expect(card.querySelector('.composer-drop-overlay')).toBeNull();

    // Re-enter and drop a media file
    const reEnter = createEvent.dragEnter(card);
    Object.defineProperty(reEnter, 'dataTransfer', {
      value: makeDragTransfer({ types: ['Files'] }),
    });
    fireEvent(card, reEnter);
    expect(card).toHaveClass('is-drag-active');

    const droppedVideo = makeFile('clip.mp4', 'video/mp4');
    const dropEvent = createEvent.drop(card);
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: makeDragTransfer({ types: ['Files'], files: [droppedVideo] }),
    });
    fireEvent(card, dropEvent);

    expect(dropEvent.defaultPrevented).toBe(true);
    expect(card).not.toHaveClass('is-drag-active');
    expect(
      await within(dialog).findByLabelText(/Alt description for attachment 1/i),
    ).toBeInTheDocument();
  });

  it('filters unsupported files and announces when only unsupported files are dropped', async () => {
    const { dialog, card } = await openComposerInDemo();

    const pdfDrop = createEvent.drop(card);
    Object.defineProperty(pdfDrop, 'dataTransfer', {
      value: makeDragTransfer({
        types: ['Files'],
        files: [makeFile('notes.pdf', 'application/pdf'), makeFile('readme.txt', 'text/plain')],
      }),
    });
    fireEvent(card, pdfDrop);

    expect(pdfDrop.defaultPrevented).toBe(true);
    expect(within(dialog).queryByLabelText(/Alt description for attachment 1/i)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText(/Only image, video, and audio files can be attached/i).length).toBeGreaterThan(0);
    });

    // Mixed supported + unsupported drops only upload the supported media
    const mixedDrop = createEvent.drop(card);
    Object.defineProperty(mixedDrop, 'dataTransfer', {
      value: makeDragTransfer({
        types: ['Files'],
        files: [makeFile('doc.txt', 'text/plain'), makeFile('track.mp3', 'audio/mpeg')],
      }),
    });
    fireEvent(card, mixedDrop);

    expect(
      await within(dialog).findByLabelText(/Alt description for attachment 1/i),
    ).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Alt description for attachment 2/i)).not.toBeInTheDocument();
  });

  it('blocks media uploads when a poll is active and announces a clear notice', async () => {
    const { user, dialog, textarea } = await openComposerInDemo();

    await user.click(within(dialog).getByRole('button', { name: /^Poll$/i }));
    expect(within(dialog).getByText(/Poll options/i)).toBeInTheDocument();

    const pasteEvent = createEvent.paste(textarea);
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: makeClipboardData({
        items: [{ kind: 'file', type: 'image/png', file: makeFile('poll-pic.png', 'image/png') }],
      }),
    });
    fireEvent(textarea, pasteEvent);

    expect(within(dialog).queryByLabelText(/Alt description for attachment 1/i)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText(/Remove the poll before attaching media/i).length).toBeGreaterThan(0);
    });
  });

  it('caps uploaded attachments at maxMediaAttachments and announces when the limit is reached', async () => {
    const { dialog, card } = await openComposerInDemo();

    // Demo server capabilities.maxMediaAttachments is 4; drop 5 images
    const fiveImages = [1, 2, 3, 4, 5].map((n) => makeFile(`img-${n}.png`, 'image/png'));
    const dropEvent = createEvent.drop(card);
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: makeDragTransfer({ types: ['Files'], files: fiveImages }),
    });
    fireEvent(card, dropEvent);

    await waitFor(() => {
      expect(within(dialog).getByLabelText(/Alt description for attachment 4/i)).toBeInTheDocument();
    });
    expect(within(dialog).queryByLabelText(/Alt description for attachment 5/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/You can attach up to 4 media files per post/i).length).toBeGreaterThan(0);

    // Pasting another image when already at the limit does not add a 5th attachment
    const extraPaste = createEvent.paste(card);
    Object.defineProperty(extraPaste, 'clipboardData', {
      value: makeClipboardData({
        files: [makeFile('extra.png', 'image/png')],
      }),
    });
    fireEvent(card, extraPaste);

    await waitFor(() => {
      expect(within(dialog).queryByLabelText(/Alt description for attachment 5/i)).not.toBeInTheDocument();
    });
  });

  it('resets active drag state when the composer closes and reopens', async () => {
    const { user, dialog, card } = await openComposerInDemo();

    const enterCard = createEvent.dragEnter(card);
    Object.defineProperty(enterCard, 'dataTransfer', {
      value: makeDragTransfer({ types: ['Files'] }),
    });
    fireEvent(card, enterCard);
    expect(card).toHaveClass('is-drag-active');

    await user.click(within(dialog).getByRole('button', { name: /Close composer/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const reopenedDialog = await screen.findByRole('dialog', { name: /New Post/i });
    const reopenedCard = reopenedDialog.querySelector('.composer-card') as HTMLDivElement;
    expect(reopenedCard).not.toHaveClass('is-drag-active');
    expect(reopenedCard.querySelector('.composer-drop-overlay')).toBeNull();
  });
});
