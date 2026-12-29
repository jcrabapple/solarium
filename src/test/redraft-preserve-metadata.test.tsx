import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RestMastodonClient } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import type { Account, MediaAttachment, Status } from '../api/types';
import { AppProvider, useApp } from '../state/AppContext';
import { StatusCard } from '../components/StatusCard';
import { ComposerModal } from '../components/ComposerModal';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { clampPollDuration, derivePollExpiresIn } from '../utils/poll';
import { listDrafts } from '../utils/drafts';

function makeAccount(id: string, acct: string, displayName = acct): Account {
  return {
    id,
    username: acct.split('@')[0],
    acct,
    display_name: displayName,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00.000Z',
    note: '',
    url: `https://example.social/@${acct}`,
    avatar: 'https://example.social/avatar.png',
    avatar_static: 'https://example.social/avatar.png',
    header: 'https://example.social/header.png',
    header_static: 'https://example.social/header.png',
    followers_count: 10,
    following_count: 10,
    statuses_count: 5,
    emojis: [],
    fields: [],
  };
}

function makeMedia(
  id: string,
  overrides: Partial<MediaAttachment> = {},
): MediaAttachment {
  return {
    id,
    type: 'image',
    url: `https://cdn.example.social/${id}.jpg`,
    preview_url: `https://cdn.example.social/${id}-preview.jpg`,
    description: `Alt text for ${id}`,
    meta: { focus: { x: 0.25, y: -0.5 } },
    ...overrides,
  };
}

function makeStatus(id: string, account: Account, overrides: Partial<Status> = {}): Status {
  return {
    id,
    created_at: '2026-01-10T12:00:00.000Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://example.social/statuses/${id}`,
    url: `https://example.social/@${account.username}/${id}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    favourited: false,
    reblogged: false,
    bookmarked: false,
    content: '<p>Original post text</p>',
    reblog: null,
    account,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    quote: null,
    quote_approval: { automatic: ['public'], manual: [], current_user: 'automatic' },
    ...overrides,
  };
}

describe('poll duration derivation and clamping', () => {
  it('derives duration from expires_at and created_at and clamps to server limits', () => {
    // Exact 6 hours (21600s)
    expect(
      derivePollExpiresIn('2026-01-10T18:00:00.000Z', '2026-01-10T12:00:00.000Z', 300, 2629746),
    ).toBe(21600);

    // Slight rounding drift (3598s -> snaps to 3600s = 1 hour)
    expect(
      derivePollExpiresIn('2026-01-10T12:59:58.000Z', '2026-01-10T12:00:00.000Z', 300, 2629746),
    ).toBe(3600);

    // Exceeds server max (28 days requested, server max 7 days -> clamps to 604800)
    expect(
      derivePollExpiresIn('2026-02-07T12:00:00.000Z', '2026-01-10T12:00:00.000Z', 300, 604800),
    ).toBe(604800);

    // Below server min (60s requested, server min 1800s -> clamps to 1800)
    expect(
      derivePollExpiresIn('2026-01-10T12:01:00.000Z', '2026-01-10T12:00:00.000Z', 1800, 604800),
    ).toBe(1800);

    // Invalid or null expires_at falls back to 1 day (clamped)
    expect(derivePollExpiresIn(null, '2026-01-10T12:00:00.000Z', 300, 604800)).toBe(86400);
    expect(clampPollDuration(99999999, 300, 259200)).toBe(259200);
  });
});

describe('RestMastodonClient.deleteStatus', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends DELETE /api/v1/statuses/:id?delete_media=false and returns parsed Status when deleteMedia is false', async () => {
    const me = makeAccount('me', 'alex@example.social', 'Alex');
    const deletedPayload = makeStatus('st-42', me, {
      media_attachments: [makeMedia('m-1')],
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(deletedPayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const client = new RestMastodonClient('https://example.social', 'token-123');
    const result = await client.deleteStatus('st-42', { deleteMedia: false });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toBe('https://example.social/api/v1/statuses/st-42?delete_media=false');
    expect(init?.method).toBe('DELETE');
    expect(result.id).toBe('st-42');
    expect(result.media_attachments).toHaveLength(1);
    expect(result.media_attachments[0].id).toBe('m-1');
  });

  it('sends delete_media=true on standard permanent delete', async () => {
    const me = makeAccount('me', 'alex@example.social', 'Alex');
    const deletedPayload = makeStatus('st-99', me);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(deletedPayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const client = new RestMastodonClient('https://example.social', 'token-123');
    await client.deleteStatus('st-99');

    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toBe('https://example.social/api/v1/statuses/st-99?delete_media=true');
    expect(init?.method).toBe('DELETE');
  });
});

describe('DemoMastodonClient.deleteStatus', () => {
  it('preserves uploaded media for republish when deleteMedia is false and removes it on standard delete', async () => {
    const client = new DemoMastodonClient();
    const file = new File(['img-bytes'], 'ridge.png', { type: 'image/png' });
    const uploaded = await client.uploadMedia(file, 'Mist over the ridge');
    await client.updateMedia(uploaded.id, { description: 'Mist over the ridge', focus: '0.20,-0.30' });

    const created = await client.createStatus({
      status: 'First draft with photo',
      media_ids: [uploaded.id],
      sensitive: true,
      language: 'fr',
    });
    expect(created.media_attachments).toHaveLength(1);

    // Delete with deleteMedia: false -> returns deleted status & retains media for republish
    const deleted = await client.deleteStatus(created.id, { deleteMedia: false });
    expect(deleted.id).toBe(created.id);
    expect(deleted.media_attachments).toHaveLength(1);
    expect(deleted.media_attachments[0].id).toBe(uploaded.id);
    expect(deleted.media_attachments[0].description).toBe('Mist over the ridge');
    expect(deleted.media_attachments[0].meta?.focus).toEqual({ x: 0.2, y: -0.3 });

    const republished = await client.createStatus({
      status: 'Second draft with preserved photo',
      media_ids: [uploaded.id],
      sensitive: true,
      language: 'fr',
    });
    expect(republished.media_attachments).toHaveLength(1);
    expect(republished.media_attachments[0].id).toBe(uploaded.id);

    // Standard permanent delete removes media so reusing the ID yields no attachment
    await client.deleteStatus(republished.id);
    const afterPermanentDelete = await client.createStatus({
      status: 'Attempt reuse after permanent delete',
      media_ids: [uploaded.id],
    });
    expect(afterPermanentDelete.media_attachments).toHaveLength(0);
  });
});

describe('StatusCard redraft handoff and ComposerModal initialization', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function renderRedraftHarness(status: Status) {
    let appApi: ReturnType<typeof useApp> | null = null;
    const Controller: React.FC = () => {
      appApi = useApp();
      return null;
    };

    render(
      <AppProvider>
        <Controller />
        <StatusCard status={status} />
        <ComposerModal />
        <ConfirmDialog />
      </AppProvider>,
    );

    await act(async () => {
      await appApi!.startDemoSession();
    });

    return { getApp: () => appApi! };
  }

  it('preserves media thumbnails, alt text, focal points, reply context, language, sensitivity, quote, and publishes them', async () => {
    const me = makeAccount('me', 'alex@solarium.demo', 'Alex Rivera');
    const elena = makeAccount('elena', 'elena@typo.social', 'Elena Rostova');
    const parentStatus = makeStatus('parent-1', elena, {
      content: '<p>Single-column timelines read dramatically better when you keep the center measure around 620-660px.</p>',
    });
    const quotedStatus = makeStatus('quote-1', elena, {
      content: '<p>Quoted reference status</p>',
    });
    const media1 = makeMedia('m-ridge-1', {
      description: 'Warm misty mountain ridge scene at dawn',
      meta: { focus: { x: 0.35, y: -0.25 } },
    });
    const media2 = makeMedia('m-ridge-2', {
      description: 'Second warm misty mountain ridge scene looking across the valley',
      meta: { focus: { x: -0.4, y: 0.1 } },
    });
    const ownReply = makeStatus('own-reply-1', me, {
      in_reply_to_id: parentStatus.id,
      sensitive: true,
      spoiler_text: 'Photography notes',
      visibility: 'unlisted',
      language: 'fr',
      content: '<p>@elena@typo.social Totally agree — two shots with alt text preserved.</p>',
      media_attachments: [media1, media2],
      quote: { state: 'accepted', quoted_status: quotedStatus, quoted_status_id: quotedStatus.id },
      quote_approval: { automatic: ['followers'], manual: [], current_user: 'automatic' },
    });

    vi.spyOn(DemoMastodonClient.prototype, 'getStatusSource').mockResolvedValue({
      id: ownReply.id,
      text: '@elena@typo.social Totally agree — two shots with alt text preserved.',
      spoiler_text: 'Photography notes',
    });
    const deleteSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'deleteStatus')
      .mockResolvedValue(structuredClone(ownReply));
    vi.spyOn(DemoMastodonClient.prototype, 'getStatus').mockImplementation(async (id) => {
      if (id === parentStatus.id) return structuredClone(parentStatus);
      if (id === quotedStatus.id) return structuredClone(quotedStatus);
      throw new Error('Not found');
    });
    vi.spyOn(DemoMastodonClient.prototype, 'updateMedia').mockResolvedValue(media1);
    const createSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'createStatus')
      .mockResolvedValue(makeStatus('republished-1', me));

    await renderRedraftHarness(ownReply);

    // Open status menu -> Delete & redraft
    fireEvent.click(screen.getByRole('button', { name: /More post actions/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete & redraft/i }));

    // Confirmation dialog must NOT warn that attached media will be lost
    const confirmDialog = await screen.findByRole('alertdialog', { name: /Delete and redraft post\?/i });
    expect(confirmDialog.textContent).not.toMatch(/re-upload|media will be lost/i);
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Delete & redraft/i }));

    // Verify deleteStatus called with { deleteMedia: false }
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith(ownReply.id, { deleteMedia: false });
    });

    // ComposerModal opens with full restored metadata and NO missing-media warning banner
    const dialog = await screen.findByRole('dialog', { name: /Quote Post/i });
    expect(within(dialog).getByText(/Elena Rostova:/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/Quoting @elena@typo\.social/i)).toBeInTheDocument();
    expect(within(dialog).queryByText(/did not preserve/i)).not.toBeInTheDocument();

    const textarea = within(dialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement;
    expect(textarea.value).toBe('@elena@typo.social Totally agree — two shots with alt text preserved.');

    const cwInput = (await within(dialog).findByLabelText(/Content warning/i)) as HTMLInputElement;
    expect(cwInput.value).toBe('Photography notes');

    const alt1 = (await within(dialog).findByLabelText(
      /Alt description for attachment 1/i,
    )) as HTMLInputElement;
    const alt2 = (await within(dialog).findByLabelText(
      /Alt description for attachment 2/i,
    )) as HTMLInputElement;
    expect(alt1.value).toBe('Warm misty mountain ridge scene at dawn');
    expect(alt2.value).toBe('Second warm misty mountain ridge scene looking across the valley');

    const sensitiveBtn = within(dialog).getByRole('button', { name: /Mark media sensitive/i });
    expect(sensitiveBtn).toHaveAttribute('aria-pressed', 'true');

    // Publish and verify createStatus receives preserved metadata
    fireEvent.click(within(dialog).getByRole('button', { name: /^Publish$/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        status: '@elena@typo.social Totally agree — two shots with alt text preserved.',
        in_reply_to_id: parentStatus.id,
        quoted_status_id: quotedStatus.id,
        quote_approval_policy: 'followers',
        spoiler_text: 'Photography notes',
        sensitive: true,
        visibility: 'unlisted',
        language: 'fr',
        media_ids: ['m-ridge-1', 'm-ridge-2'],
      }),
    );
  });

  it('retains raw in_reply_to_id when parent status fetch fails and restores poll duration', async () => {
    const me = makeAccount('me', 'alex@solarium.demo', 'Alex Rivera');
    const pollPost = makeStatus('own-poll-1', me, {
      in_reply_to_id: 'missing-parent-77',
      created_at: '2026-01-10T12:00:00.000Z',
      language: 'de',
      content: '<p>Which duration should we pick?</p>',
      poll: {
        id: 'poll-1',
        expires_at: '2026-01-13T12:00:00.000Z', // 3 days = 259200s
        expired: false,
        multiple: true,
        votes_count: 2,
        voters_count: 2,
        options: [
          { title: 'Option A', votes_count: 1 },
          { title: 'Option B', votes_count: 1 },
        ],
        emojis: [],
      },
    });

    vi.spyOn(DemoMastodonClient.prototype, 'getStatusSource').mockResolvedValue({
      id: pollPost.id,
      text: 'Which duration should we pick?',
      spoiler_text: '',
    });
    // Malformed delete response missing poll/reply/language metadata; redraft must rely on localStatus.
    vi.spyOn(DemoMastodonClient.prototype, 'deleteStatus').mockResolvedValue({
      id: pollPost.id,
      media_attachments: [],
    } as unknown as Status);
    vi.spyOn(DemoMastodonClient.prototype, 'getStatus').mockRejectedValue(new Error('Parent deleted'));
    const createSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'createStatus')
      .mockResolvedValue(makeStatus('republished-poll-1', me));

    await renderRedraftHarness(pollPost);

    fireEvent.click(screen.getByRole('button', { name: /More post actions/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete & redraft/i }));
    const confirmDialog = await screen.findByRole('alertdialog', { name: /Delete and redraft post\?/i });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Delete & redraft/i }));

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    expect(within(dialog).getByText(/Replying in thread/i)).toBeInTheDocument();

    const durationSelect = (await within(dialog).findByLabelText(/Poll duration/i)) as HTMLSelectElement;
    expect(durationSelect.value).toBe('259200');
    const multipleCheckbox = (await within(dialog).findByLabelText(/Multiple choice/i)) as HTMLInputElement;
    expect(multipleCheckbox.checked).toBe(true);

    fireEvent.click(within(dialog).getByRole('button', { name: /^Publish$/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        in_reply_to_id: 'missing-parent-77',
        language: 'de',
        poll: expect.objectContaining({
          options: ['Option A', 'Option B'],
          expires_in: 259200,
          multiple: true,
        }),
      }),
    );
  });

  it('shows recovery banner when server omits media_attachments on delete, and falls back to expiredMediaNotice if publish rejects reused media IDs', async () => {
    const me = makeAccount('me', 'alex@solarium.demo', 'Alex Rivera');
    const media = makeMedia('m-dropped-1', { description: 'Dropped photo' });
    const postWithMedia = makeStatus('own-media-1', me, {
      content: '<p>Photo post on legacy server</p>',
      media_attachments: [media],
    });

    vi.spyOn(DemoMastodonClient.prototype, 'getStatusSource').mockResolvedValue({
      id: postWithMedia.id,
      text: 'Photo post on legacy server',
      spoiler_text: '',
    });
    // Simulate a server that ignores delete_media=false and returns empty media_attachments
    vi.spyOn(DemoMastodonClient.prototype, 'deleteStatus').mockResolvedValue(
      makeStatus(postWithMedia.id, me, { media_attachments: [] }),
    );

    const { getApp } = await renderRedraftHarness(postWithMedia);

    fireEvent.click(screen.getByRole('button', { name: /More post actions/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete & redraft/i }));
    const confirmDialog = await screen.findByRole('alertdialog', { name: /Delete and redraft post\?/i });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Delete & redraft/i }));

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    expect(
      within(dialog).getByText(/did not preserve the original media attachments/i),
    ).toBeInTheDocument();

    // Now test the second fallback: server returns media on delete, but rejects reused media ID on publish
    vi.spyOn(DemoMastodonClient.prototype, 'updateMedia').mockResolvedValue(media);
    vi.spyOn(DemoMastodonClient.prototype, 'createStatus').mockRejectedValue(
      new Error('422 Unprocessable Entity: Media attachment not found'),
    );

    await act(async () => {
      getApp().openComposer({
        initialText: 'Keep my text safe',
        initialMedia: [
          {
            id: 'm-expired-1',
            type: 'image',
            previewUrl: 'https://cdn.example.social/m-expired-1.jpg',
            description: 'Expired photo',
            focus: null,
          },
        ],
      });
    });

    const dialog2 = await screen.findByRole('dialog', { name: /New Post/i });
    fireEvent.click(within(dialog2).getByRole('button', { name: /^Publish$/i }));

    await waitFor(() => {
      expect(
        within(dialog2).getByText(/previously uploaded media attachments have expired/i),
      ).toBeInTheDocument();
    });
    expect(within(dialog2).getByRole('button', { name: /Remove expired attachments/i })).toBeInTheDocument();
    const textarea = within(dialog2).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement;
    expect(textarea.value).toBe('Keep my text safe');
  });

  it('falls back to plain delete without media preservation when the server lacks mediaRedraft support', async () => {
    const demo = new DemoMastodonClient();
    const instance = await demo.getInstance();
    vi.spyOn(DemoMastodonClient.prototype, 'getInstance').mockResolvedValue({
      ...instance,
      version: '4.3.2',
      api_versions: { mastodon: 2 },
    });

    const me = makeAccount('me', 'alex@solarium.demo', 'Alex Rivera');
    const media = makeMedia('m-legacy-1', { description: 'Legacy photo' });
    const postWithMedia = makeStatus('own-legacy-1', me, {
      content: '<p>Photo post on older server</p>',
      media_attachments: [media],
    });
    const deleteSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'deleteStatus')
      .mockResolvedValue(structuredClone(postWithMedia));

    await renderRedraftHarness(postWithMedia);

    fireEvent.click(screen.getByRole('button', { name: /More post actions/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete & redraft/i }));
    const confirmDialog = await screen.findByRole('alertdialog', { name: /Delete and redraft post\?/i });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Delete & redraft/i }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith(postWithMedia.id);
    });
    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    expect(
      within(dialog).getByText(/did not preserve the original media attachments/i),
    ).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Alt description for attachment 1/i)).not.toBeInTheDocument();
  });

  it('persists fallback initialReplyToId and initialQuoteStatusId in saved draft records', async () => {
    const me = makeAccount('me', 'alex@solarium.demo', 'Alex Rivera');
    const post = makeStatus('own-draft-1', me);
    const { getApp } = await renderRedraftHarness(post);

    act(() => {
      getApp().openComposer({
        initialText: 'Fallback draft without fetched targets',
        initialReplyToId: 'raw-parent-77',
        initialQuoteStatusId: 'raw-quote-88',
      });
    });
    await screen.findByRole('dialog', { name: /New Post/i });

    await waitFor(
      async () => {
        const drafts = await listDrafts(getApp().activeSession!.id);
        const saved = drafts.find((d) => d.text === 'Fallback draft without fetched targets');
        expect(saved?.initialReplyToId).toBe('raw-parent-77');
        expect(saved?.initialQuoteStatusId).toBe('raw-quote-88');
      },
      { timeout: 2000 },
    );
  });

  it('keeps standard permanent delete explicit with deleteMedia: true', async () => {
    const me = makeAccount('me', 'alex@solarium.demo', 'Alex Rivera');
    const ownPost = makeStatus('own-del-1', me, {
      media_attachments: [makeMedia('m-del-1')],
    });
    const deleteSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'deleteStatus')
      .mockResolvedValue(structuredClone(ownPost));

    await renderRedraftHarness(ownPost);

    fireEvent.click(screen.getByRole('button', { name: /More post actions/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Delete post$/i }));
    const confirmDialog = await screen.findByRole('alertdialog', { name: /Delete post\?/i });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /^Delete post$/i }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledTimes(1);
    });
    expect(deleteSpy).toHaveBeenCalledWith(ownPost.id, { deleteMedia: true });
  });
});
