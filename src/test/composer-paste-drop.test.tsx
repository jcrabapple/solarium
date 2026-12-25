import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { DemoMastodonClient } from '../api/mockClient';
import type { MediaAttachment } from '../api/types';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeAttachment(id: string, type: MediaAttachment['type'] = 'image'): MediaAttachment {
  return {
    id,
    type,
    url: `https://solarium.demo/media/${id}.png`,
    preview_url: `https://solarium.demo/media/${id}.png`,
    description: null,
  };
}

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

  afterEach(() => {
    vi.restoreAllMocks();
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

  it('preserves earlier uploads on partial batch failure, announces the failing filename, and continues remaining queued files', async () => {
    const uploadSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'uploadMedia')
      .mockImplementation(async (file: File) => {
        if (file.name === 'broken.png') {
          throw new Error('Server rejected file');
        }
        return makeAttachment(`att-${file.name}`);
      });

    const { dialog, card } = await openComposerInDemo();
    const dropEvent = createEvent.drop(card);
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: makeDragTransfer({
        types: ['Files'],
        files: [
          makeFile('first.png', 'image/png'),
          makeFile('broken.png', 'image/png'),
          makeFile('third.png', 'image/png'),
        ],
      }),
    });
    fireEvent(card, dropEvent);

    await waitFor(() => {
      expect(within(dialog).getByLabelText(/Alt description for attachment 2/i)).toBeInTheDocument();
    });
    expect(within(dialog).getByLabelText(/Alt description for attachment 1/i)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Alt description for attachment 3/i)).not.toBeInTheDocument();
    expect(uploadSpy).toHaveBeenCalledTimes(3);
    expect(
      screen.getAllByText(/Failed to upload broken\.png: Server rejected file/i).length,
    ).toBeGreaterThan(0);
  });

  it('handles concurrent pastes and drops in FIFO order, shows per-file placeholders, and enforces maxMediaAttachments', async () => {
    const deferreds = new Map<string, ReturnType<typeof createDeferred<MediaAttachment>>>();
    const uploadOrder: string[] = [];
    vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation((file: File) => {
      uploadOrder.push(file.name);
      const d = createDeferred<MediaAttachment>();
      deferreds.set(file.name, d);
      return d.promise;
    });

    const { dialog, card, textarea } = await openComposerInDemo();

    // First batch via paste (2 files -> both start uploading within concurrency pool)
    const pasteEvent = createEvent.paste(textarea);
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: makeClipboardData({
        files: [makeFile('first.png', 'image/png'), makeFile('second.png', 'image/png')],
      }),
    });
    fireEvent(textarea, pasteEvent);

    await waitFor(() => {
      expect(within(dialog).getByRole('status', { name: /Uploading first\.png/i })).toBeInTheDocument();
      expect(within(dialog).getByRole('status', { name: /Uploading second\.png/i })).toBeInTheDocument();
    });

    // Concurrent drop while first batch is still uploading (3 more files -> only 2 fit before cap of 4)
    const dropEvent = createEvent.drop(card);
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: makeDragTransfer({
        types: ['Files'],
        files: [
          makeFile('third.png', 'image/png'),
          makeFile('fourth.png', 'image/png'),
          makeFile('fifth.png', 'image/png'),
        ],
      }),
    });
    fireEvent(card, dropEvent);

    await waitFor(() => {
      expect(within(dialog).getByRole('status', { name: /Uploading third\.png/i })).toBeInTheDocument();
      expect(within(dialog).getByRole('status', { name: /Uploading fourth\.png/i })).toBeInTheDocument();
    });
    expect(within(dialog).queryByText('fifth.png')).not.toBeInTheDocument();
    expect(screen.getAllByText(/You can attach up to 4 media files per post/i).length).toBeGreaterThan(0);

    // Resolve uploads and verify incremental commits and placeholder removal
    deferreds.get('first.png')!.resolve(makeAttachment('m1'));
    await waitFor(() => {
      expect(within(dialog).getByLabelText(/Alt description for attachment 1/i)).toBeInTheDocument();
      expect(within(dialog).queryByText('first.png')).not.toBeInTheDocument();
    });

    deferreds.get('second.png')!.resolve(makeAttachment('m2'));
    await waitFor(() => {
      expect(within(dialog).getByLabelText(/Alt description for attachment 2/i)).toBeInTheDocument();
      expect(within(dialog).queryByText('second.png')).not.toBeInTheDocument();
    });

    deferreds.get('third.png')!.resolve(makeAttachment('m3'));
    await waitFor(() => {
      expect(within(dialog).getByLabelText(/Alt description for attachment 3/i)).toBeInTheDocument();
      expect(within(dialog).queryByText('third.png')).not.toBeInTheDocument();
    });

    deferreds.get('fourth.png')!.resolve(makeAttachment('m4'));
    await waitFor(() => {
      expect(within(dialog).getByLabelText(/Alt description for attachment 4/i)).toBeInTheDocument();
      expect(within(dialog).queryByText('fourth.png')).not.toBeInTheDocument();
    });

    expect(uploadOrder).toEqual(['first.png', 'second.png', 'third.png', 'fourth.png']);
  });

  it('blocks Publish, Poll toggle, Publish anyway, and Ctrl+Enter while uploads are in flight', async () => {
    const firstDeferred = createDeferred<MediaAttachment>();
    const secondDeferred = createDeferred<MediaAttachment>();
    let callCount = 0;
    vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation(() => {
      callCount += 1;
      return callCount === 1 ? firstDeferred.promise : secondDeferred.promise;
    });
    const createStatusSpy = vi.spyOn(DemoMastodonClient.prototype, 'createStatus');

    const { user, dialog, textarea } = await openComposerInDemo();
    await user.type(textarea, 'Draft with slow upload');

    const pasteFirst = createEvent.paste(textarea);
    Object.defineProperty(pasteFirst, 'clipboardData', {
      value: makeClipboardData({ files: [makeFile('slow-1.png', 'image/png')] }),
    });
    fireEvent(textarea, pasteFirst);

    await waitFor(() => {
      expect(within(dialog).getByRole('status', { name: /Uploading slow-1\.png/i })).toBeInTheDocument();
    });

    const publishBtn = within(dialog).getByRole('button', { name: /^Publish$/i });
    const pollBtn = within(dialog).getByRole('button', { name: /^Poll$/i });
    expect(publishBtn).toBeDisabled();
    expect(pollBtn).toBeDisabled();

    // Ctrl+Enter must not submit while upload is active
    fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true });
    expect(createStatusSpy).not.toHaveBeenCalled();

    // Finish first upload -> Publish becomes enabled and opens ALT gate
    firstDeferred.resolve(makeAttachment('slow-1'));
    await waitFor(() => {
      expect(within(dialog).getByLabelText(/Alt description for attachment 1/i)).toBeInTheDocument();
      expect(publishBtn).toBeEnabled();
    });

    await user.click(publishBtn);
    const publishAnywayBtn = await within(dialog).findByRole('button', { name: /Publish anyway/i });
    expect(publishAnywayBtn).toBeEnabled();

    // Start a second upload while ALT gate is open -> Publish anyway disables
    const pasteSecond = createEvent.paste(textarea);
    Object.defineProperty(pasteSecond, 'clipboardData', {
      value: makeClipboardData({ files: [makeFile('slow-2.png', 'image/png')] }),
    });
    fireEvent(textarea, pasteSecond);

    await waitFor(() => {
      expect(within(dialog).getByRole('status', { name: /Uploading slow-2\.png/i })).toBeInTheDocument();
      expect(publishAnywayBtn).toBeDisabled();
    });

    // Finish second upload -> Publish anyway re-enables and publishes both attachments
    secondDeferred.resolve(makeAttachment('slow-2'));
    await waitFor(() => {
      expect(within(dialog).getByLabelText(/Alt description for attachment 2/i)).toBeInTheDocument();
      expect(publishAnywayBtn).toBeEnabled();
    });

    await user.click(publishAnywayBtn);
    await waitFor(() => {
      expect(createStatusSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'Draft with slow upload',
          media_ids: ['slow-1', 'slow-2'],
        }),
      );
    });
  });

  it('ignores in-flight and queued upload results if the composer modal closes mid-upload', async () => {
    const origGetInstance = DemoMastodonClient.prototype.getInstance;
    vi.spyOn(DemoMastodonClient.prototype, 'getInstance').mockImplementation(async function (
      this: DemoMastodonClient,
    ) {
      const info = await origGetInstance.call(this);
      return {
        ...info,
        configuration: {
          ...info.configuration,
          statuses: {
            ...info.configuration?.statuses,
            max_media_attachments: 6,
          },
        },
      };
    });

    const deferreds: Array<ReturnType<typeof createDeferred<MediaAttachment>>> = [];
    const uploadSpy = vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation(() => {
      const d = createDeferred<MediaAttachment>();
      deferreds.push(d);
      return d.promise;
    });

    const { user, dialog, textarea } = await openComposerInDemo();
    const pasteEvent = createEvent.paste(textarea);
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: makeClipboardData({
        files: [1, 2, 3, 4, 5].map((n) => makeFile(`mid-close-${n}.png`, 'image/png')),
      }),
    });
    fireEvent(textarea, pasteEvent);

    await waitFor(() => {
      expect(within(dialog).getByRole('status', { name: /Uploading mid-close-1\.png/i })).toBeInTheDocument();
      expect(within(dialog).getByRole('status', { name: /Queued mid-close-5\.png/i })).toBeInTheDocument();
    });

    await user.click(within(dialog).getByRole('button', { name: /Close composer/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    // Resolve after close -> must not leak into reopened composer or start queued 5th upload
    deferreds.forEach((d, idx) => d.resolve(makeAttachment(`leaked-${idx + 1}`)));
    await new Promise((r) => setTimeout(r, 30));

    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const reopenedDialog = await screen.findByRole('dialog', { name: /New Post/i });
    expect(within(reopenedDialog).queryByLabelText(/Alt description for attachment 1/i)).not.toBeInTheDocument();
    expect(within(reopenedDialog).queryByText(/mid-close/i)).not.toBeInTheDocument();
    expect(uploadSpy).toHaveBeenCalledTimes(4);
  });

  it('toggles sensitiveMedia on new posts and keeps non-empty CW forcing sensitive: true', async () => {
    const createStatusSpy = vi.spyOn(DemoMastodonClient.prototype, 'createStatus');
    const { user, dialog, textarea } = await openComposerInDemo();

    // No sensitivity toggle before media is attached
    expect(within(dialog).queryByRole('button', { name: /Mark media sensitive/i })).not.toBeInTheDocument();

    const pasteEvent = createEvent.paste(textarea);
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: makeClipboardData({ files: [makeFile('spoiler-pic.png', 'image/png')] }),
    });
    fireEvent(textarea, pasteEvent);

    const altInput = await within(dialog).findByLabelText(/Alt description for attachment 1/i);
    await user.type(altInput, 'A dramatic reveal');

    const sensitiveBtn = within(dialog).getByRole('button', { name: /Mark media sensitive/i });
    expect(sensitiveBtn).toHaveAttribute('aria-pressed', 'false');
    await user.click(sensitiveBtn);
    expect(sensitiveBtn).toHaveAttribute('aria-pressed', 'true');

    await user.type(textarea, 'Marked sensitive');
    await user.click(within(dialog).getByRole('button', { name: /^Publish$/i }));

    await waitFor(() => {
      expect(createStatusSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'Marked sensitive',
          sensitive: true,
        }),
      );
    });

    // Open composer again: sensitiveMedia off, but CW with non-empty spoilerText still forces sensitive: true
    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const dialog2 = await screen.findByRole('dialog', { name: /New Post/i });
    const textarea2 = within(dialog2).getByPlaceholderText(/What’s on your mind/i);
    const pasteEvent2 = createEvent.paste(textarea2);
    Object.defineProperty(pasteEvent2, 'clipboardData', {
      value: makeClipboardData({ files: [makeFile('cw-pic.png', 'image/png')] }),
    });
    fireEvent(textarea2, pasteEvent2);

    const altInput2 = await within(dialog2).findByLabelText(/Alt description for attachment 1/i);
    await user.type(altInput2, 'Spoiler scene');
    expect(within(dialog2).getByRole('button', { name: /Mark media sensitive/i })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await user.click(within(dialog2).getByRole('button', { name: /^CW$/i }));
    await user.type(within(dialog2).getByLabelText(/Content warning/i), 'Movie ending');
    await user.type(textarea2, 'Plot discussion');
    await user.click(within(dialog2).getByRole('button', { name: /^Publish$/i }));

    await waitFor(() => {
      expect(createStatusSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          status: 'Plot discussion',
          spoiler_text: 'Movie ending',
          sensitive: true,
        }),
      );
    });
  });

  it('preserves sensitive: true when editing media-only sensitive posts and prompts on unsaved sensitivity changes', async () => {
    const editStatusSpy = vi.spyOn(DemoMastodonClient.prototype, 'editStatus');
    const { user, dialog, textarea } = await openComposerInDemo();

    // Publish a media-only sensitive post (no CW)
    const pasteEvent = createEvent.paste(textarea);
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: makeClipboardData({ files: [makeFile('sunset.png', 'image/png')] }),
    });
    fireEvent(textarea, pasteEvent);

    const altInput = await within(dialog).findByLabelText(/Alt description for attachment 1/i);
    await user.type(altInput, 'Bright sunset');
    await user.click(within(dialog).getByRole('button', { name: /Mark media sensitive/i }));
    await user.type(textarea, 'Media-only sensitive post');
    await user.click(within(dialog).getByRole('button', { name: /^Publish$/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    // Open Edit post from the newly created status card
    const statusText = await screen.findByText('Media-only sensitive post');
    const article = statusText.closest('article') as HTMLElement;
    await user.click(within(article).getByRole('button', { name: /More post actions/i }));
    await user.click(await screen.findByRole('menuitem', { name: /Edit post/i }));

    const editDialog = await screen.findByRole('dialog', { name: /Edit Post/i });
    const editSensitiveBtn = await within(editDialog).findByRole('button', {
      name: /Mark media sensitive/i,
    });
    expect(editSensitiveBtn).toHaveAttribute('aria-pressed', 'true');

    // Toggling sensitivity alone counts as an unsaved edit when closing
    await user.click(editSensitiveBtn);
    expect(editSensitiveBtn).toHaveAttribute('aria-pressed', 'false');
    await user.click(within(editDialog).getByRole('button', { name: /Close composer/i }));
    const confirmDialog = await screen.findByRole('alertdialog', { name: /Discard unsaved edits\?/i });
    await user.click(within(confirmDialog).getByRole('button', { name: /Keep editing/i }));

    // Toggle sensitivity back on and save edit -> editStatus receives sensitive: true
    await user.click(editSensitiveBtn);
    expect(editSensitiveBtn).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(editDialog).getByRole('button', { name: /Save Edit/i }));

    await waitFor(() => {
      expect(editStatusSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          status: 'Media-only sensitive post',
          spoiler_text: '',
          sensitive: true,
        }),
      );
    });
  });
});
