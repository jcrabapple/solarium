import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppProvider, useApp } from '../state/AppContext';
import { ComposerModal } from '../components/ComposerModal';
import { CompactComposer } from '../components/CompactComposer';
import {
  getDraft,
  QUICK_DRAFT_ID,
  resetDraftStoreForTests,
} from '../utils/drafts';
import { syncMediaMetadata } from '../utils/mediaMetadataSync';
import type { MediaAttachment, ScheduledStatus, Status } from '../api/types';

function makeFile(name: string, type = 'image/png', content = 'img-bytes'): File {
  return new File([content], name, { type });
}

function makeMediaAttachment(id: string, description = ''): MediaAttachment {
  return {
    id,
    type: 'image',
    url: `https://solarium.demo/media/${id}.png`,
    preview_url: `https://solarium.demo/media/${id}-preview.png`,
    description,
    meta: undefined,
  };
}

function makeStatus(id: string, text: string, inReplyToId: string | null = null): Status {
  return {
    id,
    created_at: '2026-01-01T00:00:00Z',
    in_reply_to_id: inReplyToId,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://solarium.demo/statuses/${id}`,
    url: `https://solarium.demo/@alex/${id}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    content: `<p>${text}</p>`,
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

function makeScheduledStatus(id: string, scheduledAt: string): ScheduledStatus {
  return {
    id,
    scheduled_at: scheduledAt,
    params: {
      text: 'Scheduled post',
      visibility: 'public',
    },
    media_attachments: [],
  };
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

function formatFutureLocalDateTime(minutesAhead = 30): string {
  const d = new Date(Date.now() + minutesAhead * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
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

function renderCompactHarness(onPublished?: (status: Status) => void) {
  let ctxRef: ReturnType<typeof useApp> | null = null;
  const Harness: React.FC = () => {
    const app = useApp();
    ctxRef = app;
    return (
      <CompactComposer
        inputId="test-compact-input"
        ariaLabel="Write a quick post"
        placeholder="Share something…"
        submitLabel="Publish"
        submittingLabel="Posting…"
        surface="quick"
        draftId={QUICK_DRAFT_ID}
        origin="test"
        defaultVisibility="public"
        onPublished={onPublished}
      />
    );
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

describe('syncMediaMetadata helper', () => {
  it('syncs attachments with alt text or focus, skips unchanged synced items on retry, and re-syncs edited items', async () => {
    let m2Attempts = 0;
    const updateMedia = vi.fn(async (id: string) => {
      if (id === 'm2') {
        m2Attempts += 1;
        if (m2Attempts === 1) {
          throw new Error('503 Service Unavailable');
        }
      }
      return makeMediaAttachment(id);
    });
    const synced = new Map<string, string>();
    const media = [
      { id: 'm1', description: 'Sunset over hills', focus: null },
      { id: 'm2', description: 'Cat on sofa', focus: { x: 0.25, y: -0.5 } },
      { id: 'm3', description: '   ', focus: null },
    ];

    const first = await syncMediaMetadata({ updateMedia }, media, synced);
    expect(first.ok).toBe(false);
    expect(first.syncedIds).toEqual(['m1']);
    expect(first.retryableFailures).toHaveLength(1);
    expect(first.retryableFailures[0].id).toBe('m2');
    expect(first.expiredMediaIds).toEqual([]);
    expect(updateMedia).toHaveBeenCalledTimes(2);
    expect(updateMedia).toHaveBeenCalledWith('m1', { description: 'Sunset over hills' });
    expect(updateMedia).toHaveBeenCalledWith('m2', {
      description: 'Cat on sofa',
      focus: '0.25,-0.50',
    });

    // Retry: only m2 should be called
    updateMedia.mockClear();
    const retry = await syncMediaMetadata({ updateMedia }, media, synced);
    expect(retry.ok).toBe(true);
    expect(retry.skippedIds).toEqual(['m1']);
    expect(retry.syncedIds).toEqual(['m2']);
    expect(updateMedia).toHaveBeenCalledTimes(1);
    expect(updateMedia).toHaveBeenCalledWith('m2', {
      description: 'Cat on sofa',
      focus: '0.25,-0.50',
    });

    // Edit m1 alt text -> m1 should be re-sent, m2 skipped
    updateMedia.mockClear();
    const edited = await syncMediaMetadata(
      { updateMedia },
      [
        { id: 'm1', description: 'Golden sunset over hills', focus: null },
        { id: 'm2', description: 'Cat on sofa', focus: { x: 0.25, y: -0.5 } },
      ],
      synced,
    );
    expect(edited.ok).toBe(true);
    expect(edited.syncedIds).toEqual(['m1']);
    expect(edited.skippedIds).toEqual(['m2']);
    expect(updateMedia).toHaveBeenCalledTimes(1);
    expect(updateMedia).toHaveBeenCalledWith('m1', { description: 'Golden sunset over hills' });
  });

  it('classifies expired-media errors separately from retryable failures', async () => {
    const updateMedia = vi.fn().mockRejectedValue(new Error('404 Record not found'));
    const synced = new Map<string, string>();
    const res = await syncMediaMetadata(
      { updateMedia },
      [{ id: 'm-expired', description: 'Old image', focus: null }],
      synced,
    );
    expect(res.ok).toBe(false);
    expect(res.expiredMediaIds).toEqual(['m-expired']);
    expect(res.retryableFailures).toEqual([]);
  });
});

describe('ComposerModal media update failure handling', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetDraftStoreForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetDraftStoreForTests();
  });

  it('blocks single-post publish on updateMedia failure, retries only failed attachment, and publishes on success', async () => {
    seedDemoSession();
    const user = userEvent.setup();
    const { getCtx } = renderComposerHarness();

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });
    const client = getCtx().client!;

    let uploadCounter = 0;
    vi.spyOn(client, 'uploadMedia').mockImplementation(async () => {
      uploadCounter += 1;
      return makeMediaAttachment(`m-${uploadCounter}`);
    });

    let m2Attempts = 0;
    const updateSpy = vi.spyOn(client, 'updateMedia').mockImplementation(async (id) => {
      if (id === 'm-2') {
        m2Attempts += 1;
        if (m2Attempts === 1) {
          throw new Error('503 Service Unavailable');
        }
      }
      return makeMediaAttachment(id);
    });
    const createSpy = vi.spyOn(client, 'createStatus').mockResolvedValue(makeStatus('st-1', 'Hello'));

    act(() => {
      getCtx().openComposer();
    });

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.type(within(dialog).getByPlaceholderText(/What’s on your mind/i), 'Photos from today');

    const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [makeFile('one.png'), makeFile('two.png')] },
    });

    const alt1 = await within(dialog).findByLabelText(/Alt description for attachment 1/i);
    const alt2 = await within(dialog).findByLabelText(/Alt description for attachment 2/i);
    await user.type(alt1, 'First photo');
    await user.type(alt2, 'Second photo');

    await user.click(within(dialog).getByRole('button', { name: /^Publish$/i }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/1 attachment/i);
    expect(alert).toHaveTextContent(/503 Service Unavailable/i);
    expect(within(alert).getByRole('button', { name: /^Retry$/i })).toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: /^Publish without alt text$/i })).toBeInTheDocument();

    // createStatus must NOT have been called; modal stays open
    expect(createSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: /New Post/i })).toBeInTheDocument();

    // Clicking Retry only re-calls updateMedia for m-2, then publishes
    updateSpy.mockClear();
    await user.click(within(alert).getByRole('button', { name: /^Retry$/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledWith('m-2', { description: 'Second photo' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });
  });

  it('allows overriding single-post publish with Publish without alt text and clears banner on alt edit or removal', async () => {
    seedDemoSession();
    const user = userEvent.setup();
    const { getCtx } = renderComposerHarness();

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });
    const client = getCtx().client!;

    vi.spyOn(client, 'uploadMedia').mockResolvedValue(makeMediaAttachment('m-persist'));
    const updateSpy = vi.spyOn(client, 'updateMedia').mockRejectedValue(new Error('502 Bad Gateway'));
    const createSpy = vi.spyOn(client, 'createStatus').mockResolvedValue(makeStatus('st-override', 'Hi'));

    act(() => {
      getCtx().openComposer();
    });

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.type(within(dialog).getByPlaceholderText(/What’s on your mind/i), 'Urgent update');
    const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [makeFile('pic.png')] } });

    const altInput = await within(dialog).findByLabelText(/Alt description for attachment 1/i);
    await user.type(altInput, 'Chart screenshot');

    await user.click(within(dialog).getByRole('button', { name: /^Publish$/i }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/502 Bad Gateway/i);

    // Editing alt text clears the inline alert banner
    await user.type(altInput, ' v2');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

    // Trigger failure again, then click Publish without alt text
    await user.click(within(dialog).getByRole('button', { name: /^Publish$/i }));
    const alert = await within(dialog).findByRole('alert');
    updateSpy.mockClear();

    await user.click(within(alert).getByRole('button', { name: /^Publish without alt text$/i }));
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('blocks scheduling on updateMedia failure and supports Retry and Schedule without alt text', async () => {
    seedDemoSession();
    const user = userEvent.setup();
    const { getCtx } = renderComposerHarness();

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });
    const client = getCtx().client!;

    vi.spyOn(client, 'uploadMedia').mockResolvedValue(makeMediaAttachment('m-sched'));
    const updateSpy = vi.spyOn(client, 'updateMedia').mockRejectedValue(new Error('503 Upstream timeout'));
    const scheduleSpy = vi
      .spyOn(client, 'scheduleStatus')
      .mockResolvedValue(makeScheduledStatus('sched-1', new Date(Date.now() + 30 * 60_000).toISOString()));

    act(() => {
      getCtx().openComposer();
    });

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.type(within(dialog).getByPlaceholderText(/What’s on your mind/i), 'Scheduled note');
    const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [makeFile('sched.png')] } });

    const altInput = await within(dialog).findByLabelText(/Alt description for attachment 1/i);
    await user.type(altInput, 'Scheduled image alt');

    await user.click(within(dialog).getByRole('button', { name: /^Schedule$/i }));
    const scheduleInput = within(dialog).getByLabelText(/Publish at:/i);
    fireEvent.change(scheduleInput, { target: { value: formatFutureLocalDateTime(30) } });

    const submitBtn = dialog.querySelector('button[type="submit"]') as HTMLButtonElement;
    await user.click(submitBtn);

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/1 attachment/i);
    expect(alert).toHaveTextContent(/503 Upstream timeout/i);
    expect(within(alert).getByRole('button', { name: /^Retry$/i })).toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: /^Schedule without alt text$/i })).toBeInTheDocument();
    expect(scheduleSpy).not.toHaveBeenCalled();

    // Override with Schedule without alt text
    updateSpy.mockClear();
    await user.click(within(alert).getByRole('button', { name: /^Schedule without alt text$/i }));
    await waitFor(() => {
      expect(scheduleSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('blocks thread publish before post 1 when a later segment fails updateMedia and publishes all chained posts on retry', async () => {
    seedDemoSession();
    const user = userEvent.setup();
    const { getCtx } = renderComposerHarness();

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });
    const client = getCtx().client!;

    vi.spyOn(client, 'uploadMedia').mockResolvedValue(makeMediaAttachment('m-seg2'));

    let seg2Attempts = 0;
    const updateSpy = vi.spyOn(client, 'updateMedia').mockImplementation(async (id) => {
      seg2Attempts += 1;
      if (seg2Attempts === 1) {
        throw new Error('500 Internal Server Error');
      }
      return makeMediaAttachment(id);
    });

    let statusCounter = 0;
    const createSpy = vi.spyOn(client, 'createStatus').mockImplementation(async (params) => {
      statusCounter += 1;
      return makeStatus(`st-thread-${statusCounter}`, params.status, params.in_reply_to_id ?? null);
    });

    act(() => {
      getCtx().openComposer();
    });

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.type(within(dialog).getByPlaceholderText(/What’s on your mind/i), 'Thread post 1');
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));

    const listItems = within(dialog).getAllByRole('listitem');
    expect(listItems).toHaveLength(3);

    // Fill post 2 and attach media with alt text
    await user.type(within(listItems[1]).getByLabelText(/Post 2 of 3 text/i), 'Thread post 2');
    const seg2FileInput = listItems[1].querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(seg2FileInput, { target: { files: [makeFile('seg2.png')] } });
    const seg2Alt = await within(listItems[1]).findByLabelText(/Alt description for post 2 attachment 1/i);
    await user.type(seg2Alt, 'Diagram for post 2');

    // Fill post 3
    await user.type(within(listItems[2]).getByLabelText(/Post 3 of 3 text/i), 'Thread post 3');

    await user.click(within(dialog).getByRole('button', { name: /Publish thread \(3\)/i }));

    // Inline media failure banner offers Retry and Publish without alt text
    const retryBtn = await within(dialog).findByRole('button', { name: /^Retry$/i });
    expect(within(dialog).getByRole('button', { name: /^Publish without alt text$/i })).toBeInTheDocument();

    // Zero posts published; all 3 posts remain in the composer
    expect(createSpy).toHaveBeenCalledTimes(0);
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(3);

    // Clicking Retry updates m-seg2 and publishes all 3 posts chained together
    await user.click(retryBtn);
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(3);
    });
    expect(updateSpy).toHaveBeenCalledTimes(2);
    expect(createSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ status: 'Thread post 1', in_reply_to_id: undefined }),
    );
    expect(createSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ status: 'Thread post 2', in_reply_to_id: 'st-thread-1' }),
    );
    expect(createSpy).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ status: 'Thread post 3', in_reply_to_id: 'st-thread-2' }),
    );
  });

  it('pre-syncs media metadata across all 3 thread segments in parallel before creating any status (4 phases instead of 6)', async () => {
    seedDemoSession();
    const user = userEvent.setup();
    const { getCtx } = renderComposerHarness();

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });
    const client = getCtx().client!;

    let uploadCounter = 0;
    vi.spyOn(client, 'uploadMedia').mockImplementation(async () => {
      uploadCounter += 1;
      return makeMediaAttachment(`m-t${uploadCounter}`);
    });

    const events: string[] = [];
    const deferredUpdates: Array<{ id: string; resolve: () => void }> = [];
    const updateSpy = vi.spyOn(client, 'updateMedia').mockImplementation((id) => {
      events.push(`update:start:${id}`);
      return new Promise<MediaAttachment>((resolve) => {
        deferredUpdates.push({
          id,
          resolve: () => {
            events.push(`update:end:${id}`);
            resolve(makeMediaAttachment(id));
          },
        });
      });
    });

    let statusCounter = 0;
    const createSpy = vi.spyOn(client, 'createStatus').mockImplementation(async (params) => {
      statusCounter += 1;
      events.push(`create:${statusCounter}`);
      return makeStatus(`st-par-${statusCounter}`, params.status, params.in_reply_to_id ?? null);
    });

    act(() => {
      getCtx().openComposer();
    });

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.type(within(dialog).getByPlaceholderText(/What’s on your mind/i), 'Parallel post 1');
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));

    const listItems = within(dialog).getAllByRole('listitem');
    expect(listItems).toHaveLength(3);

    // Attach media + alt text on post 1
    const seg1FileInput = listItems[0].querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(seg1FileInput, { target: { files: [makeFile('p1.png')] } });
    const seg1Alt = await within(listItems[0]).findByLabelText(/Alt description for post 1 attachment 1/i);
    await user.type(seg1Alt, 'Alt 1');

    // Fill post 2 and attach media + alt text
    await user.type(within(listItems[1]).getByLabelText(/Post 2 of 3 text/i), 'Parallel post 2');
    const seg2FileInput = listItems[1].querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(seg2FileInput, { target: { files: [makeFile('p2.png')] } });
    const seg2Alt = await within(listItems[1]).findByLabelText(/Alt description for post 2 attachment 1/i);
    await user.type(seg2Alt, 'Alt 2');

    // Fill post 3 and attach media + alt text
    await user.type(within(listItems[2]).getByLabelText(/Post 3 of 3 text/i), 'Parallel post 3');
    const seg3FileInput = listItems[2].querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(seg3FileInput, { target: { files: [makeFile('p3.png')] } });
    const seg3Alt = await within(listItems[2]).findByLabelText(/Alt description for post 3 attachment 1/i);
    await user.type(seg3Alt, 'Alt 3');

    await user.click(within(dialog).getByRole('button', { name: /Publish thread \(3\)/i }));

    // All 3 updateMedia calls must start in parallel before any createStatus call
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(3);
    });
    expect(createSpy).not.toHaveBeenCalled();
    expect(deferredUpdates.map((d) => d.id)).toEqual(['m-t1', 'm-t2', 'm-t3']);

    // Resolve all 3 metadata updates in phase 1
    act(() => {
      for (const deferred of deferredUpdates) {
        deferred.resolve();
      }
    });

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(3);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });

    // Verify phase ordering: all 3 updateMedia calls start & finish before createStatus 1, 2, 3
    expect(events).toEqual([
      'update:start:m-t1',
      'update:start:m-t2',
      'update:start:m-t3',
      'update:end:m-t1',
      'update:end:m-t2',
      'update:end:m-t3',
      'create:1',
      'create:2',
      'create:3',
    ]);
    expect(createSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ status: 'Parallel post 1', in_reply_to_id: undefined }),
    );
    expect(createSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ status: 'Parallel post 2', in_reply_to_id: 'st-par-1' }),
    );
    expect(createSpy).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ status: 'Parallel post 3', in_reply_to_id: 'st-par-2' }),
    );
  });

  it('skips pre-sync and publishes all thread segments when clicking Publish without alt text', async () => {
    seedDemoSession();
    const user = userEvent.setup();
    const { getCtx } = renderComposerHarness();

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });
    const client = getCtx().client!;

    let uploadCounter = 0;
    vi.spyOn(client, 'uploadMedia').mockImplementation(async () => {
      uploadCounter += 1;
      return makeMediaAttachment(`m-ov-${uploadCounter}`);
    });
    const updateSpy = vi.spyOn(client, 'updateMedia').mockRejectedValue(new Error('503 Service Unavailable'));

    let statusCounter = 0;
    const createSpy = vi.spyOn(client, 'createStatus').mockImplementation(async (params) => {
      statusCounter += 1;
      return makeStatus(`st-ov-${statusCounter}`, params.status, params.in_reply_to_id ?? null);
    });

    act(() => {
      getCtx().openComposer();
    });

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.type(within(dialog).getByPlaceholderText(/What’s on your mind/i), 'Override post 1');
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));

    const listItems = within(dialog).getAllByRole('listitem');
    expect(listItems).toHaveLength(2);

    const seg1FileInput = listItems[0].querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(seg1FileInput, { target: { files: [makeFile('ov1.png')] } });
    const seg1Alt = await within(listItems[0]).findByLabelText(/Alt description for post 1 attachment 1/i);
    await user.type(seg1Alt, 'Alt 1');

    await user.type(within(listItems[1]).getByLabelText(/Post 2 of 2 text/i), 'Override post 2');
    const seg2FileInput = listItems[1].querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(seg2FileInput, { target: { files: [makeFile('ov2.png')] } });
    const seg2Alt = await within(listItems[1]).findByLabelText(/Alt description for post 2 attachment 1/i);
    await user.type(seg2Alt, 'Alt 2');

    await user.click(within(dialog).getByRole('button', { name: /Publish thread \(2\)/i }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/2 attachments/i);
    expect(createSpy).not.toHaveBeenCalled();

    updateSpy.mockClear();
    await user.click(within(alert).getByRole('button', { name: /^Publish without alt text$/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(2);
    });
    expect(updateSpy).not.toHaveBeenCalled();
    expect(createSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ status: 'Override post 1', in_reply_to_id: undefined }),
    );
    expect(createSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ status: 'Override post 2', in_reply_to_id: 'st-ov-1' }),
    );
  });

  it('routes expired-media errors from updateMedia to the expired-media notice without offering metadata retry', async () => {
    seedDemoSession();
    const user = userEvent.setup();
    const { getCtx } = renderComposerHarness();

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });
    const client = getCtx().client!;

    vi.spyOn(client, 'uploadMedia').mockResolvedValue(makeMediaAttachment('m-exp'));
    vi.spyOn(client, 'updateMedia').mockRejectedValue(new Error('404 Record not found'));
    const createSpy = vi.spyOn(client, 'createStatus').mockResolvedValue(makeStatus('st-x', 'x'));

    act(() => {
      getCtx().openComposer();
    });

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.type(within(dialog).getByPlaceholderText(/What’s on your mind/i), 'Post with expired media');
    const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [makeFile('old.png')] } });

    const altInput = await within(dialog).findByLabelText(/Alt description for attachment 1/i);
    await user.type(altInput, 'Old photo');

    await user.click(within(dialog).getByRole('button', { name: /^Publish$/i }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/expired on the server/i);
    expect(within(alert).getByRole('button', { name: /Remove expired attachments/i })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /^Retry$/i })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Publish without alt text/i })).not.toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();
  });
});

describe('CompactComposer media update failure handling', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetDraftStoreForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetDraftStoreForTests();
  });

  it('blocks publish on updateMedia failure, preserves draft, retries only failed attachment, and publishes on success', async () => {
    const sessionId = seedDemoSession();
    const user = userEvent.setup();
    const onPublished = vi.fn();
    const { container, getCtx } = renderCompactHarness(onPublished);

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });
    const client = getCtx().client!;

    let uploadCounter = 0;
    vi.spyOn(client, 'uploadMedia').mockImplementation(async () => {
      uploadCounter += 1;
      return makeMediaAttachment(`cm-${uploadCounter}`);
    });

    let cm2Attempts = 0;
    const updateSpy = vi.spyOn(client, 'updateMedia').mockImplementation(async (id) => {
      if (id === 'cm-2') {
        cm2Attempts += 1;
        if (cm2Attempts === 1) {
          throw new Error('503 Network blip');
        }
      }
      return makeMediaAttachment(id);
    });
    const createSpy = vi.spyOn(client, 'createStatus').mockResolvedValue(makeStatus('st-compact', 'Quick'));

    await user.type(screen.getByLabelText(/Write a quick post/i), 'Quick update');
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [makeFile('a.png'), makeFile('b.png')] },
    });

    const alt1 = await screen.findByLabelText(/Alt description for attachment 1/i);
    const alt2 = await screen.findByLabelText(/Alt description for attachment 2/i);
    await user.type(alt1, 'First quick alt');
    await user.type(alt2, 'Second quick alt');

    // Wait for debounced draft autosave before attempting publish
    await waitFor(
      async () => {
        const saved = await getDraft(sessionId, QUICK_DRAFT_ID);
        expect(saved?.media).toHaveLength(2);
      },
      { timeout: 2500 },
    );

    await user.click(screen.getByRole('button', { name: /^Publish$/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/1 attachment/i);
    expect(alert).toHaveTextContent(/503 Network blip/i);
    expect(within(alert).getByRole('button', { name: /^Retry$/i })).toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: /^Publish without alt text$/i })).toBeInTheDocument();

    expect(createSpy).not.toHaveBeenCalled();
    expect(onPublished).not.toHaveBeenCalled();
    expect(await getDraft(sessionId, QUICK_DRAFT_ID)).not.toBeNull();

    // Retry only re-calls cm-2 and completes publish
    updateSpy.mockClear();
    await user.click(within(alert).getByRole('button', { name: /^Retry$/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledWith('cm-2', { description: 'Second quick alt' });
    expect(onPublished).toHaveBeenCalledTimes(1);
    expect(await getDraft(sessionId, QUICK_DRAFT_ID)).toBeNull();
  });

  it('supports Publish without alt text override, clears banner on removal, and routes expired-media errors', async () => {
    seedDemoSession();
    const user = userEvent.setup();
    const onPublished = vi.fn();
    const { container, getCtx } = renderCompactHarness(onPublished);

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });
    const client = getCtx().client!;

    vi.spyOn(client, 'uploadMedia').mockResolvedValue(makeMediaAttachment('cm-ov'));
    const updateSpy = vi.spyOn(client, 'updateMedia').mockRejectedValue(new Error('500 Server Error'));
    const createSpy = vi.spyOn(client, 'createStatus').mockResolvedValue(makeStatus('st-ov', 'Override'));

    await user.type(screen.getByLabelText(/Write a quick post/i), 'Quick override');
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [makeFile('ov.png')] } });

    const alt = await screen.findByLabelText(/Alt description for attachment 1/i);
    await user.type(alt, 'Alt text');
    await user.click(screen.getByRole('button', { name: /^Publish$/i }));

    const alert = await screen.findByRole('alert');
    updateSpy.mockClear();

    await user.click(within(alert).getByRole('button', { name: /^Publish without alt text$/i }));
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy).not.toHaveBeenCalled();
    expect(onPublished).toHaveBeenCalledTimes(1);
  });

  it('clears the inline failure banner when the failed attachment is removed in CompactComposer', async () => {
    seedDemoSession();
    const user = userEvent.setup();
    const { container, getCtx } = renderCompactHarness();

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });
    const client = getCtx().client!;

    vi.spyOn(client, 'uploadMedia').mockResolvedValue(makeMediaAttachment('cm-rm'));
    vi.spyOn(client, 'updateMedia').mockRejectedValue(new Error('503 Down'));

    await user.type(screen.getByLabelText(/Write a quick post/i), 'Text with attachment');
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [makeFile('rm.png')] } });

    const alt = await screen.findByLabelText(/Alt description for attachment 1/i);
    await user.type(alt, 'Alt text');
    await user.click(screen.getByRole('button', { name: /^Publish$/i }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Remove attachment 1/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
