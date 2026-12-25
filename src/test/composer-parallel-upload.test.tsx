import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { createAbortError, RestMastodonClient } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import type { MediaAttachment } from '../api/types';
import { MEDIA_UPLOAD_CONCURRENCY } from '../components/ComposerModal';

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

function makeDragTransfer(files: File[]) {
  return {
    types: ['Files'],
    files,
    dropEffect: 'none',
  };
}

async function openComposerInDemo() {
  const user = userEvent.setup();
  const renderResult = render(<App />);
  await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
  await user.click(screen.getByRole('button', { name: /^New Post$/i }));
  const dialog = await screen.findByRole('dialog', { name: /New Post/i });
  const card = dialog.querySelector('.composer-card') as HTMLDivElement;
  const textarea = within(dialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement;
  const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
  return { user, dialog, card, textarea, fileInput, unmount: renderResult.unmount };
}

function getRenderedMediaSrcs(dialog: HTMLElement): string[] {
  return Array.from(dialog.querySelectorAll<HTMLImageElement>('form img[src^="https://example.test/"]')).map(
    (img) => img.getAttribute('src') ?? '',
  );
}

describe('Composer bounded parallel media upload pool', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('uploads four files in parallel in roughly the duration of the slowest file', async () => {
    let inFlight = 0;
    let peakConcurrency = 0;
    const perFileDelayMs = 120;

    vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation(async (file, _desc, opts) => {
      inFlight += 1;
      peakConcurrency = Math.max(peakConcurrency, inFlight);
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(resolve, perFileDelayMs);
          opts?.signal?.addEventListener(
            'abort',
            () => {
              window.clearTimeout(timer);
              reject(createAbortError());
            },
            { once: true },
          );
        });
        return makeAttachment(`id-${file.name}`, `https://example.test/${file.name}`);
      } finally {
        inFlight -= 1;
      }
    });

    const { dialog, fileInput } = await openComposerInDemo();
    const fourFiles = [1, 2, 3, 4].map((n) => makeFile(`photo-${n}.png`));

    const startedAt = performance.now();
    fireEvent.change(fileInput, { target: { files: fourFiles } });

    await waitFor(() => {
      expect(getRenderedMediaSrcs(dialog)).toEqual([
        'https://example.test/photo-1.png',
        'https://example.test/photo-2.png',
        'https://example.test/photo-3.png',
        'https://example.test/photo-4.png',
      ]);
    });
    const elapsedMs = performance.now() - startedAt;

    expect(peakConcurrency).toBe(MEDIA_UPLOAD_CONCURRENCY);
    // Sequential execution would take >= 4 * 120ms = 480ms; parallel should finish well under 360ms.
    expect(elapsedMs).toBeLessThan(perFileDelayMs * 3);
  });

  it('caps concurrent uploads at MEDIA_UPLOAD_CONCURRENCY when maxMediaAttachments is higher', async () => {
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

    let inFlight = 0;
    let peakConcurrency = 0;
    const deferreds = new Map<string, Deferred<MediaAttachment>>();

    vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation((file) => {
      inFlight += 1;
      peakConcurrency = Math.max(peakConcurrency, inFlight);
      const deferred = createDeferred<MediaAttachment>();
      deferreds.set(file.name, deferred);
      return deferred.promise.finally(() => {
        inFlight -= 1;
      });
    });

    const { dialog, card } = await openComposerInDemo();
    const sixFiles = [1, 2, 3, 4, 5, 6].map((n) => makeFile(`batch-${n}.png`));

    const dropEvent = createEvent.drop(card);
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: makeDragTransfer(sixFiles),
    });
    fireEvent(card, dropEvent);

    await waitFor(() => {
      expect(deferreds.size).toBe(MEDIA_UPLOAD_CONCURRENCY);
    });
    expect(peakConcurrency).toBe(MEDIA_UPLOAD_CONCURRENCY);
    expect(deferreds.has('batch-5.png')).toBe(false);

    // Resolve first two so workers pick up batch-5 and batch-6
    await act(async () => {
      deferreds.get('batch-1.png')!.resolve(makeAttachment('id-1', 'https://example.test/batch-1.png'));
      deferreds.get('batch-2.png')!.resolve(makeAttachment('id-2', 'https://example.test/batch-2.png'));
    });

    await waitFor(() => {
      expect(deferreds.size).toBe(6);
    });
    expect(peakConcurrency).toBe(MEDIA_UPLOAD_CONCURRENCY);

    await act(async () => {
      for (const n of [3, 4, 5, 6]) {
        deferreds
          .get(`batch-${n}.png`)!
          .resolve(makeAttachment(`id-${n}`, `https://example.test/batch-${n}.png`));
      }
    });

    await waitFor(() => {
      expect(getRenderedMediaSrcs(dialog)).toHaveLength(6);
    });
  });

  it('commits completed uploads progressively while preserving original selection order', async () => {
    const deferreds = new Map<string, Deferred<MediaAttachment>>();

    vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation((file) => {
      const deferred = createDeferred<MediaAttachment>();
      deferreds.set(file.name, deferred);
      return deferred.promise;
    });

    const { dialog, fileInput } = await openComposerInDemo();
    const files = [makeFile('first.png'), makeFile('second.png'), makeFile('third.png')];
    fireEvent.change(fileInput, { target: { files } });

    await waitFor(() => {
      expect(deferreds.size).toBe(3);
    });

    // Resolve file 2 first -> renders immediately while files 1 and 3 are still uploading
    await act(async () => {
      deferreds.get('second.png')!.resolve(makeAttachment('m-2', 'https://example.test/second.png'));
    });
    await waitFor(() => {
      expect(getRenderedMediaSrcs(dialog)).toEqual(['https://example.test/second.png']);
    });

    // Resolve file 3 next -> appends after file 2
    await act(async () => {
      deferreds.get('third.png')!.resolve(makeAttachment('m-3', 'https://example.test/third.png'));
    });
    await waitFor(() => {
      expect(getRenderedMediaSrcs(dialog)).toEqual([
        'https://example.test/second.png',
        'https://example.test/third.png',
      ]);
    });

    // Resolve file 1 last -> inserts ahead of file 2 to restore [first, second, third]
    await act(async () => {
      deferreds.get('first.png')!.resolve(makeAttachment('m-1', 'https://example.test/first.png'));
    });
    await waitFor(() => {
      expect(getRenderedMediaSrcs(dialog)).toEqual([
        'https://example.test/first.png',
        'https://example.test/second.png',
        'https://example.test/third.png',
      ]);
    });
  });

  it('keeps succeeded attachments when one file in a batch fails and announces the failure', async () => {
    vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation(async (file) => {
      if (file.name === 'bad.png') {
        throw new Error('File exceeds maximum size');
      }
      return makeAttachment(`id-${file.name}`, `https://example.test/${file.name}`);
    });

    const { dialog, fileInput } = await openComposerInDemo();
    const files = [
      makeFile('ok-1.png'),
      makeFile('bad.png'),
      makeFile('ok-2.png'),
      makeFile('ok-3.png'),
    ];
    fireEvent.change(fileInput, { target: { files } });

    await waitFor(() => {
      expect(getRenderedMediaSrcs(dialog)).toEqual([
        'https://example.test/ok-1.png',
        'https://example.test/ok-2.png',
        'https://example.test/ok-3.png',
      ]);
    });

    await waitFor(() => {
      expect(
        screen.getAllByText(/Failed to upload bad\.png: File exceeds maximum size/i).length,
      ).toBeGreaterThan(0);
    });
  });

  it('disables post publishing while uploads are in-flight and re-enables once finished', async () => {
    const deferred = createDeferred<MediaAttachment>();
    const createStatusSpy = vi.spyOn(DemoMastodonClient.prototype, 'createStatus');
    vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation(() => deferred.promise);

    const { user, dialog, textarea, fileInput } = await openComposerInDemo();
    await user.type(textarea, 'Post with pending attachment');

    const publishBtn = within(dialog).getByRole('button', { name: /^Publish$/i });
    expect(publishBtn).not.toBeDisabled();

    fireEvent.change(fileInput, { target: { files: [makeFile('slow.png')] } });

    await waitFor(() => {
      expect(publishBtn).toBeDisabled();
    });

    // Submitting form directly while uploading must be ignored
    const form = dialog.querySelector('form') as HTMLFormElement;
    fireEvent.submit(form);
    expect(createStatusSpy).not.toHaveBeenCalled();

    await act(async () => {
      deferred.resolve(makeAttachment('m-slow', 'https://example.test/slow.png'));
    });

    await waitFor(() => {
      expect(publishBtn).not.toBeDisabled();
    });
  });

  it('aborts active uploads when composer closes and ignores late settlements without announcing errors', async () => {
    const signals: AbortSignal[] = [];
    const deferreds: Array<Deferred<MediaAttachment>> = [];

    vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation((_file, _desc, opts) => {
      if (opts?.signal) signals.push(opts.signal);
      const deferred = createDeferred<MediaAttachment>();
      deferreds.push(deferred);
      return deferred.promise;
    });

    const { user, dialog, fileInput } = await openComposerInDemo();
    fireEvent.change(fileInput, {
      target: { files: [makeFile('late-ok.png'), makeFile('late-err.png')] },
    });

    await waitFor(() => {
      expect(signals).toHaveLength(2);
    });
    expect(signals.every((s) => !s.aborted)).toBe(true);

    await user.click(within(dialog).getByRole('button', { name: /Close composer/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    expect(signals.every((s) => s.aborted)).toBe(true);

    // Settle late responses after close -> no error announcement and no stale media on reopen
    await act(async () => {
      deferreds[0].resolve(makeAttachment('stale-1', 'https://example.test/late-ok.png'));
      deferreds[1].reject(new Error('Late network failure'));
      await Promise.resolve();
    });

    expect(screen.queryByText(/Late network failure/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const reopenedDialog = await screen.findByRole('dialog', { name: /New Post/i });
    expect(getRenderedMediaSrcs(reopenedDialog)).toEqual([]);
  });

  it('aborts active uploads when ComposerModal unmounts mid-upload', async () => {
    let capturedSignal: AbortSignal | undefined;
    const deferred = createDeferred<MediaAttachment>();

    vi.spyOn(DemoMastodonClient.prototype, 'uploadMedia').mockImplementation((_file, _desc, opts) => {
      capturedSignal = opts?.signal;
      return deferred.promise;
    });

    const { fileInput, unmount } = await openComposerInDemo();
    fireEvent.change(fileInput, { target: { files: [makeFile('unmount.png')] } });

    await waitFor(() => {
      expect(capturedSignal).toBeDefined();
    });
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });
});

describe('RestMastodonClient.uploadMedia abort support', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('forwards AbortSignal to /api/v2/media fetch and rejects on abort', async () => {
    const controller = new AbortController();
    let seenSignal: AbortSignal | null | undefined;

    vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
      seenSignal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(createAbortError()),
          { once: true },
        );
      });
    });

    const client = new RestMastodonClient('mastodon.example', 'token-123');
    const uploadPromise = client.uploadMedia(makeFile('video.mp4', 'video/mp4'), undefined, {
      signal: controller.signal,
    });

    expect(seenSignal).toBe(controller.signal);
    controller.abort();

    await expect(uploadPromise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('clears pending transcode polling timers immediately when aborted after HTTP 202', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'media-202',
          type: 'video',
          url: null,
          preview_url: null,
          description: null,
        }),
        { status: 202, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const client = new RestMastodonClient('mastodon.example', 'token-123');
    const uploadPromise = client.uploadMedia(makeFile('clip.mp4', 'video/mp4'), undefined, {
      signal: controller.signal,
    });

    // Flush microtasks so the 202 response is processed and the polling timer is scheduled
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);

    controller.abort();
    await expect(uploadPromise).rejects.toMatchObject({ name: 'AbortError' });
    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    // No poll request was sent after abort
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
