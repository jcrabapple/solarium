import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { createAbortError } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import type { MediaAttachment, Status } from '../api/types';
import { AppProvider, useApp } from '../state/AppContext';
import { ComposerModal } from '../components/ComposerModal';
import { MEDIA_UPLOAD_CONCURRENCY } from '../state/useComposerMediaUpload';
import { resetDraftStoreForTests } from '../utils/drafts';

function makeFile(name: string, type = 'image/png', content = 'demo-bytes'): File {
  return new File([content], name, { type });
}

function makeAttachment(id: string, url: string): MediaAttachment {
  return {
    id,
    type: 'image',
    url,
    preview_url: url,
    description: null,
  };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function seedDemoSession(): string {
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
  return sessionId;
}

function makeEditableStatus(): Status {
  return {
    id: 'st-edit-1',
    created_at: '2026-01-01T00:00:00Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://solarium.demo/statuses/st-edit-1',
    url: 'https://solarium.demo/@alex/st-edit-1',
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    content: '<p>Original editable post</p>',
    reblog: null,
    account: {
      id: 'me',
      username: 'alex',
      acct: 'alex@solarium.demo',
      display_name: 'Alex',
      locked: false,
      bot: false,
      created_at: '2025-01-01T00:00:00Z',
      note: '',
      url: 'https://solarium.demo/@alex',
      avatar: '',
      avatar_static: '',
      header: '',
      header_static: '',
      followers_count: 10,
      following_count: 10,
      statuses_count: 5,
      emojis: [],
      fields: [],
    },
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };
}

function renderComposerHarness() {
  let ctxRef: ReturnType<typeof useApp> | null = null;
  const Harness: React.FC = () => {
    const app = useApp();
    ctxRef = app;
    return <ComposerModal />;
  };
  const utils = render(
    <AppProvider>
      <Harness />
    </AppProvider>,
  );
  return {
    ...utils,
    getCtx: () => ctxRef!,
  };
}

async function openComposerInDemo() {
  const user = userEvent.setup();
  const renderResult = render(<App />);
  await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
  await user.click(screen.getByRole('button', { name: /^New Post$/i }));
  const dialog = await screen.findByRole('dialog', { name: /New Post/i });
  const textarea = within(dialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement;
  const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
  return { user, dialog, textarea, fileInput, unmount: renderResult.unmount };
}

function getRenderedMediaSrcs(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLImageElement>('img[src^="https://example.test/"]')).map(
    (img) => img.getAttribute('src') ?? '',
  );
}

describe('Shared inline composer alerts and per-file upload retry queue', () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await resetDraftStoreForTests();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await resetDraftStoreForTests();
  });

  it('shows persistent inline alert on single-post publish failure, links via aria-describedby, dismisses, and clears on retry', async () => {
    let attempt = 0;
    const secondAttemptDeferred = createDeferred<Status>();
    vi.spyOn(DemoMastodonClient.prototype, 'createStatus').mockImplementation(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new Error('Rate limit exceeded. Try again in a moment.');
      }
      return secondAttemptDeferred.promise;
    });

    const { user, dialog, textarea } = await openComposerInDemo();
    await user.type(textarea, 'Sharing photos from the morning ridge walk.');
    await user.click(within(dialog).getByRole('button', { name: /^Publish$/i }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/Rate limit exceeded\. Try again in a moment\./i);
    expect(alert.id).toBeTruthy();
    expect(textarea).toHaveAttribute('aria-describedby', alert.id);
    // Typed text remains intact
    expect(textarea.value).toBe('Sharing photos from the morning ridge walk.');

    // Clicking Dismiss clears the banner and aria-describedby
    await user.click(within(alert).getByRole('button', { name: /^Dismiss$/i }));
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(textarea).not.toHaveAttribute('aria-describedby');

    // Trigger error again, then retry Publish -> banner clears as soon as retry starts
    attempt = 0;
    await user.click(within(dialog).getByRole('button', { name: /^Publish$/i }));
    const secondAlert = await within(dialog).findByRole('alert');
    expect(secondAlert).toHaveTextContent(/Rate limit exceeded/i);

    await user.click(within(dialog).getByRole('button', { name: /^Publish$/i }));
    await waitFor(() => {
      expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    });

    await act(async () => {
      secondAttemptDeferred.resolve(makeEditableStatus());
    });
  });

  it('routes edit failures and schedule validation/API failures to the inline alert banner linked to the textarea', async () => {
    seedDemoSession();
    vi.spyOn(DemoMastodonClient.prototype, 'getStatusSource').mockResolvedValue({
      id: 'st-edit-1',
      text: 'Original editable post',
      spoiler_text: '',
    });
    vi.spyOn(DemoMastodonClient.prototype, 'editStatus').mockRejectedValue(
      new Error('Server rejected edit payload'),
    );

    const user = userEvent.setup();
    const { getCtx } = renderComposerHarness();
    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });

    // 1. Edit failure
    act(() => {
      getCtx().openComposer({ editStatus: makeEditableStatus() });
    });
    const editDialog = await screen.findByRole('dialog', { name: /Edit Post/i });
    const editTextarea = within(editDialog).getByLabelText(/Post text/i);
    await user.click(within(editDialog).getByRole('button', { name: /^Save Edit$/i }));

    const editAlert = await within(editDialog).findByRole('alert');
    expect(editAlert).toHaveTextContent(/Server rejected edit payload/i);
    expect(editTextarea).toHaveAttribute('aria-describedby', editAlert.id);

    // Close and open a fresh composer for schedule failure tests
    act(() => {
      getCtx().closeComposer();
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Edit Post/i })).not.toBeInTheDocument();
    });

    vi.spyOn(DemoMastodonClient.prototype, 'scheduleStatus').mockRejectedValue(
      new Error('Scheduled queue is temporarily unavailable'),
    );

    act(() => {
      getCtx().openComposer();
    });
    const scheduleDialog = await screen.findByRole('dialog', { name: /New Post/i });
    const scheduleTextarea = within(scheduleDialog).getByLabelText(/Post text/i);
    await user.type(scheduleTextarea, 'Scheduled update');
    await user.click(within(scheduleDialog).getByRole('button', { name: /^Schedule$/i }));

    // 2. Schedule validation error (empty/invalid time)
    const submitScheduleBtn = scheduleDialog.querySelector('button[type="submit"]') as HTMLButtonElement;
    await user.click(submitScheduleBtn);
    const valAlert = await within(scheduleDialog).findByRole('alert');
    expect(valAlert).toHaveTextContent(/Scheduled time must be at least 5 minutes in the future/i);
    expect(scheduleTextarea).toHaveAttribute('aria-describedby', valAlert.id);

    // 3. Schedule API error with valid future time
    const future = new Date(Date.now() + 60 * 60_000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const localDatetime = `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T${pad(future.getHours())}:${pad(future.getMinutes())}`;
    const scheduleInput = within(scheduleDialog).getByLabelText(/Publish at:/i);
    fireEvent.change(scheduleInput, { target: { value: localDatetime } });
    await user.click(submitScheduleBtn);

    const apiAlert = await within(scheduleDialog).findByRole('alert');
    expect(apiAlert).toHaveTextContent(/Scheduled queue is temporarily unavailable/i);
    expect(scheduleTextarea).toHaveAttribute('aria-describedby', apiAlert.id);
  });

  it('keeps failed media upload inline with Retry and Remove, retries into original slot order, and revokes object URLs', async () => {
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => {
      const url = `blob:test-${createdUrls.length + 1}`;
      createdUrls.push(url);
      return url;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });

    try {
      let ridgeAttempts = 0;
      const uploadedFiles: File[] = [];
      vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation(async (file) => {
        uploadedFiles.push(file);
        if (file.name === 'ridge-panorama.jpg') {
          ridgeAttempts += 1;
          if (ridgeAttempts === 1) {
            throw new Error('Connection timed out');
          }
          return makeAttachment('m-ridge', 'https://example.test/ridge-panorama.jpg');
        }
        return makeAttachment(`m-${file.name}`, `https://example.test/${file.name}`);
      });

      const { user, dialog, fileInput } = await openComposerInDemo();
      const firstFile = makeFile('ridge-panorama.jpg', 'image/jpeg', 'ridge-bytes');
      const secondFile = makeFile('valley.jpg', 'image/jpeg', 'valley-bytes');

      fireEvent.change(fileInput, { target: { files: [firstFile, secondFile] } });

      // Second file attaches normally; first file stays as a failed upload card
      await waitFor(() => {
        expect(getRenderedMediaSrcs(dialog)).toEqual(['https://example.test/valley.jpg']);
      });

      const failedCard = within(dialog).getByRole('alert', {
        name: /Upload failed for ridge-panorama\.jpg: Connection timed out/i,
      });
      expect(failedCard).toHaveTextContent('ridge-panorama.jpg');
      expect(failedCard).toHaveTextContent(/Upload failed: Connection timed out/i);

      // Click Retry -> re-uploads the exact preserved File without reopening file picker and restores slot 0
      await user.click(within(failedCard).getByRole('button', { name: /Retry upload ridge-panorama\.jpg/i }));

      await waitFor(() => {
        expect(getRenderedMediaSrcs(dialog)).toEqual([
          'https://example.test/ridge-panorama.jpg',
          'https://example.test/valley.jpg',
        ]);
      });
      expect(uploadedFiles[0]).toBe(firstFile);
      expect(uploadedFiles[2]).toBe(firstFile);
      // Both preview object URLs were revoked upon commit
      expect(revokedUrls).toEqual(expect.arrayContaining(createdUrls));
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('removes failed upload entry without counting it against maxMediaAttachments and revokes its object URL', async () => {
    const revokedUrls: string[] = [];
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    let seq = 0;
    URL.createObjectURL = vi.fn(() => `blob:remove-test-${++seq}`);
    URL.revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });

    try {
      vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation(async (file) => {
        if (file.name.startsWith('fail-')) {
          throw new Error('502 Bad Gateway');
        }
        return makeAttachment(`m-${file.name}`, `https://example.test/${file.name}`);
      });

      const { user, dialog, fileInput } = await openComposerInDemo();
      fireEvent.change(fileInput, {
        target: {
          files: [
            makeFile('ok-1.png'),
            makeFile('ok-2.png'),
            makeFile('ok-3.png'),
            makeFile('fail-4.png'),
          ],
        },
      });

      const failedCard = await within(dialog).findByRole('alert', {
        name: /Upload failed for fail-4\.png/i,
      });
      await user.click(within(failedCard).getByRole('button', { name: /Remove failed upload fail-4\.png/i }));

      expect(within(dialog).queryByText('fail-4.png')).not.toBeInTheDocument();
      expect(revokedUrls).toContain('blob:remove-test-4');

      // User can now attach a 4th photo up to maxMediaAttachments (4)
      fireEvent.change(fileInput, { target: { files: [makeFile('ok-4.png')] } });
      await waitFor(() => {
        expect(getRenderedMediaSrcs(dialog)).toHaveLength(4);
      });
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('aborts only the cancelled upload item via per-item Cancel button while other uploads continue', async () => {
    const signals = new Map<string, AbortSignal>();
    const deferreds = new Map<string, Deferred<MediaAttachment>>();

    vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation((file, _desc, opts) => {
      if (opts?.signal) signals.set(file.name, opts.signal);
      const d = createDeferred<MediaAttachment>();
      deferreds.set(file.name, d);
      opts?.signal?.addEventListener('abort', () => d.reject(createAbortError()), { once: true });
      return d.promise;
    });

    const { user, dialog, fileInput } = await openComposerInDemo();
    fireEvent.change(fileInput, {
      target: { files: [makeFile('slow-a.png'), makeFile('slow-b.png')] },
    });

    const statusA = await within(dialog).findByRole('status', { name: /Uploading slow-a\.png/i });
    const statusB = await within(dialog).findByRole('status', { name: /Uploading slow-b\.png/i });
    expect(statusB).toBeInTheDocument();

    // Cancel only slow-a.png
    await user.click(within(statusA).getByRole('button', { name: /Cancel upload slow-a\.png/i }));

    expect(signals.get('slow-a.png')?.aborted).toBe(true);
    expect(signals.get('slow-b.png')?.aborted).toBe(false);
    expect(within(dialog).queryByRole('status', { name: /Uploading slow-a\.png/i })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('status', { name: /Uploading slow-b\.png/i })).toBeInTheDocument();

    // slow-b.png finishes normally
    await act(async () => {
      deferreds.get('slow-b.png')!.resolve(makeAttachment('m-b', 'https://example.test/slow-b.png'));
    });

    await waitFor(() => {
      expect(getRenderedMediaSrcs(dialog)).toEqual(['https://example.test/slow-b.png']);
    });
  });

  it('supports cancelling a queued item before it starts uploading when exceeding concurrency cap', async () => {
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

    const startedFiles: string[] = [];
    const deferreds = new Map<string, Deferred<MediaAttachment>>();
    vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation((file) => {
      startedFiles.push(file.name);
      const d = createDeferred<MediaAttachment>();
      deferreds.set(file.name, d);
      return d.promise;
    });

    const { user, dialog, fileInput } = await openComposerInDemo();
    const files = [1, 2, 3, 4, 5].map((n) => makeFile(`q-${n}.png`));
    fireEvent.change(fileInput, { target: { files } });

    await waitFor(() => {
      expect(startedFiles).toHaveLength(MEDIA_UPLOAD_CONCURRENCY);
    });
    const queuedCard = within(dialog).getByRole('status', { name: /Queued q-5\.png/i });
    await user.click(within(queuedCard).getByRole('button', { name: /Cancel upload q-5\.png/i }));

    expect(within(dialog).queryByRole('status', { name: /Queued q-5\.png/i })).not.toBeInTheDocument();

    // Finish first 4 -> q-5.png is never uploaded
    await act(async () => {
      for (const n of [1, 2, 3, 4]) {
        deferreds.get(`q-${n}.png`)!.resolve(makeAttachment(`m-${n}`, `https://example.test/q-${n}.png`));
      }
    });

    await waitFor(() => {
      expect(getRenderedMediaSrcs(dialog)).toHaveLength(4);
    });
    expect(startedFiles).not.toContain('q-5.png');
  });

  it('recovers from submit and media upload failures inline in CompactComposer (Quick Compose)', async () => {
    let uploadAttempts = 0;
    let submitAttempts = 0;
    const cancelDeferred = createDeferred<MediaAttachment>();
    let cancelSignal: AbortSignal | undefined;

    vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation(async (file, _desc, opts) => {
      if (file.name === 'cancel-me.png') {
        cancelSignal = opts?.signal;
        opts?.signal?.addEventListener('abort', () => cancelDeferred.reject(createAbortError()), {
          once: true,
        });
        return cancelDeferred.promise;
      }
      if (file.name === 'flaky.jpg') {
        uploadAttempts += 1;
        if (uploadAttempts === 1) {
          throw new Error('Network offline');
        }
        return makeAttachment('m-flaky', 'https://example.test/flaky.jpg');
      }
      return makeAttachment(`m-${file.name}`, `https://example.test/${file.name}`);
    });

    vi.spyOn(DemoMastodonClient.prototype, 'createStatus').mockImplementation(async () => {
      submitAttempts += 1;
      if (submitAttempts === 1) {
        throw new Error('Validation failed: status rejected');
      }
      return makeEditableStatus();
    });

    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await screen.findByRole('region', { name: 'Home' });

    const quickRegion = screen.getByRole('region', { name: /Quick post composer/i });
    const quickTextarea = within(quickRegion).getByLabelText(/Write a quick post/i);
    const quickFileInput = quickRegion.querySelector('input[type="file"]') as HTMLInputElement;

    // 1. Failed upload + retry in CompactComposer
    fireEvent.change(quickFileInput, {
      target: { files: [makeFile('flaky.jpg', 'image/jpeg'), makeFile('steady.jpg', 'image/jpeg')] },
    });

    await waitFor(() => {
      expect(getRenderedMediaSrcs(quickRegion)).toEqual(['https://example.test/steady.jpg']);
    });
    const failedRow = within(quickRegion).getByRole('alert', {
      name: /Upload failed for flaky\.jpg: Network offline/i,
    });
    await user.click(within(failedRow).getByRole('button', { name: /Retry upload flaky\.jpg/i }));

    await waitFor(() => {
      expect(getRenderedMediaSrcs(quickRegion)).toEqual([
        'https://example.test/flaky.jpg',
        'https://example.test/steady.jpg',
      ]);
    });

    // 2. Per-item Cancel in CompactComposer
    fireEvent.change(quickFileInput, { target: { files: [makeFile('cancel-me.png')] } });
    const uploadingRow = await within(quickRegion).findByRole('status', {
      name: /Uploading cancel-me\.png/i,
    });
    await user.click(within(uploadingRow).getByRole('button', { name: /Cancel upload cancel-me\.png/i }));
    expect(cancelSignal?.aborted).toBe(true);
    expect(within(quickRegion).queryByRole('status', { name: /Uploading cancel-me\.png/i })).not.toBeInTheDocument();

    // 3. Submit failure -> inline role="alert" linked via aria-describedby -> clears on retry
    await user.type(quickTextarea, 'Quick post text');
    await user.click(within(quickRegion).getByRole('button', { name: /^Publish$/i }));

    const quickAlert = await within(quickRegion).findByRole('alert');
    expect(quickAlert).toHaveTextContent(/Validation failed: status rejected/i);
    expect(quickTextarea).toHaveAttribute('aria-describedby', quickAlert.id);

    // Retry submit succeeds and clears alert
    await user.click(within(quickRegion).getByRole('button', { name: /^Publish$/i }));
    await waitFor(() => {
      expect(within(quickRegion).queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('revokes local preview object URLs for pending and failed uploads when ComposerModal unmounts', async () => {
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => {
      const url = `blob:unmount-${createdUrls.length + 1}`;
      createdUrls.push(url);
      return url;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });

    try {
      const pendingDeferred = createDeferred<MediaAttachment>();
      vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation((file) => {
        if (file.name === 'fails.png') {
          return Promise.reject(new Error('Upload error'));
        }
        return pendingDeferred.promise;
      });

      const { dialog, fileInput, unmount } = await openComposerInDemo();
      fireEvent.change(fileInput, {
        target: { files: [makeFile('fails.png'), makeFile('hangs.png')] },
      });

      await within(dialog).findByRole('alert', { name: /Upload failed for fails\.png/i });
      await within(dialog).findByRole('status', { name: /Uploading hangs\.png/i });
      expect(createdUrls).toHaveLength(2);

      unmount();
      expect(revokedUrls).toEqual(expect.arrayContaining(createdUrls));
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
