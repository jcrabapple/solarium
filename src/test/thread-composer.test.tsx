import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { AppProvider, useApp } from '../state/AppContext';
import { ComposerModal, MAX_THREAD_SEGMENTS } from '../components/ComposerModal';
import { DraftsModal } from '../components/DraftsModal';
import {
  countDrafts,
  getDraft,
  listDrafts,
  resetDraftStoreForTests,
  saveDraft,
  type DraftRecord,
} from '../utils/drafts';
import type { CreateStatusParams, Status } from '../api/types';

function makeFile(name: string, type: string, content = 'demo-bytes'): File {
  return new File([content], name, { type });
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

function renderHarness() {
  let ctxRef: ReturnType<typeof useApp> | null = null;
  const Harness: React.FC = () => {
    const app = useApp();
    ctxRef = app;
    return (
      <>
        <ComposerModal />
        <DraftsModal />
      </>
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

describe('Inline multi-post thread composer', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetDraftStoreForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetDraftStoreForTests();
  });

  it('deep-clones threadItems in DraftRecord storage without mutating saved records', async () => {
    const sessionId = 'demo:solarium.demo';
    const input: Omit<DraftRecord, 'storageKey'> = {
      id: 'composer:thread-clone',
      sessionId,
      surface: 'composer',
      text: 'Part 1',
      spoilerText: '',
      showCW: false,
      visibility: 'public',
      quotePolicy: 'public',
      language: 'en',
      sensitiveMedia: false,
      media: [],
      poll: null,
      threadItems: [
        {
          text: 'Part 1',
          spoilerText: '',
          showCW: false,
          sensitiveMedia: false,
          media: [],
          poll: null,
        },
        {
          text: 'Part 2',
          spoilerText: 'Topic',
          showCW: true,
          sensitiveMedia: false,
          media: [
            {
              id: 'm-1',
              type: 'image',
              previewUrl: 'https://example.invalid/1.png',
              description: 'Alt 1',
              focus: { x: 0.2, y: -0.3 },
            },
          ],
          poll: {
            options: ['A', 'B'],
            expiresIn: 3600,
            multiple: false,
            hideTotals: false,
          },
        },
      ],
      scheduleOpen: false,
      scheduledAt: '',
      replyTo: null,
      quoteStatus: null,
      directTo: null,
      createdAt: 1000,
      updatedAt: 2000,
    };

    await saveDraft(input);
    // Mutate input after saving
    input.threadItems![1].poll!.options.push('Mutated');
    input.threadItems![1].media[0].focus!.x = 0.99;

    const loaded = await getDraft(sessionId, 'composer:thread-clone');
    expect(loaded?.threadItems).toHaveLength(2);
    expect(loaded?.threadItems?.[1].poll?.options).toEqual(['A', 'B']);
    expect(loaded?.threadItems?.[1].media[0].focus).toEqual({ x: 0.2, y: -0.3 });
  });

  it('adds and removes thread segments inline, displays 1/N counters, inherits CW and DM mentions, enforces validation, and blocks scheduling', async () => {
    seedDemoSession();
    const user = userEvent.setup();
    const { getCtx } = renderHarness();

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });

    act(() => {
      getCtx().openComposer();
    });

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });

    // Enable CW on segment 1 and open Schedule before adding a second segment
    await user.click(within(dialog).getByRole('button', { name: /^Content warning$/i }));
    await user.type(within(dialog).getByLabelText(/Content warning/i), 'Release notes');
    await user.type(within(dialog).getByPlaceholderText(/What’s on your mind/i), 'First post in thread');
    await user.click(within(dialog).getByRole('button', { name: /^Schedule$/i }));
    expect(within(dialog).getByLabelText(/Publish at:/i)).toBeInTheDocument();

    // Add second segment -> switches to thread UI, inherits CW, disables scheduling with accessible note
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));

    expect(within(dialog).getByText('1/2')).toBeInTheDocument();
    expect(within(dialog).getByText('2/2')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Publish at:/i)).not.toBeInTheDocument();
    const scheduleBtn = within(dialog).getByRole('button', { name: /^Schedule$/i });
    expect(scheduleBtn).toBeDisabled();
    expect(within(dialog).getByRole('note')).toHaveTextContent(/Scheduling is disabled for multi-post threads/i);

    // Segment 2 inherits CW subject from segment 1
    const cw2 = within(dialog).getByLabelText(/Content warning \/ subject \(post 2\)/i) as HTMLInputElement;
    expect(cw2.value).toBe('Release notes');

    // Publish stays disabled while segment 2 is empty
    const publishBtn = within(dialog).getByRole('button', { name: /Publish thread \(2\)/i });
    expect(publishBtn).toBeDisabled();

    // Per-segment character counter exists for both segments
    const rem1 = within(dialog).getByLabelText(/Remaining characters for post 1/i);
    const rem2 = within(dialog).getByLabelText(/Remaining characters for post 2/i);
    expect(Number(rem1.textContent)).toBeLessThan(Number(rem2.textContent));

    // Filling segment 2 enables Publish
    const body2 = within(dialog).getByLabelText(/Post 2 of 2 text/i);
    await user.type(body2, 'Second post in thread');
    expect(publishBtn).toBeEnabled();

    // Exceeding character limit on segment 2 disables Publish
    fireEvent.change(body2, { target: { value: 'a'.repeat(501) } });
    expect(publishBtn).toBeDisabled();
    expect(Number(within(dialog).getByLabelText(/Remaining characters for post 2/i).textContent)).toBeLessThan(0);

    // Switch visibility to direct and add segment 3 -> inherits @mentions from preceding segment
    fireEvent.change(body2, { target: { value: '@elena@solarium.demo Private follow-up' } });
    await user.selectOptions(within(dialog).getByLabelText(/Post visibility/i), 'direct');
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));
    const body3 = within(dialog).getByLabelText(/Post 3 of 3 text/i) as HTMLTextAreaElement;
    expect(body3.value).toBe('@elena@solarium.demo ');

    // Remove segment 3 -> back to 2 segments
    await user.click(within(dialog).getByRole('button', { name: /Remove post 3 of 3/i }));
    expect(within(dialog).getByText('1/2')).toBeInTheDocument();
    expect(within(dialog).getByText('2/2')).toBeInTheDocument();
    expect(within(dialog).queryByText('3/3')).not.toBeInTheDocument();
  }, 15_000);

  it('publishes a three-post thread sequentially with in_reply_to_id chaining and clears the draft', async () => {
    const sessionId = seedDemoSession();
    const user = userEvent.setup();
    const { getCtx } = renderHarness();

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });

    const calls: CreateStatusParams[] = [];
    const createSpy = vi.spyOn(getCtx().client!, 'createStatus').mockImplementation(async (params) => {
      calls.push(params);
      const id = `thread-st-${calls.length}`;
      return makeStatus(id, params.status, params.in_reply_to_id ?? null);
    });

    const quoteTarget = makeStatus('quoted-1', 'Original quoted post');
    act(() => {
      getCtx().openComposer({ quoteStatus: quoteTarget });
    });

    const dialog = await screen.findByRole('dialog', { name: /Quote Post/i });
    await user.type(within(dialog).getByPlaceholderText(/What’s on your mind/i), 'Thread post one');
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));
    await user.type(within(dialog).getByLabelText(/Post 2 of 2 text/i), 'Thread post two');
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));
    await user.type(within(dialog).getByLabelText(/Post 3 of 3 text/i), 'Thread post three');

    await user.click(within(dialog).getByRole('button', { name: /Publish thread \(3\)/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Quote Post/i })).not.toBeInTheDocument();
    });

    expect(createSpy).toHaveBeenCalledTimes(3);
    expect(calls[0].status).toBe('Thread post one');
    expect(calls[0].in_reply_to_id).toBeUndefined();
    expect(calls[0].quoted_status_id).toBe('quoted-1');

    expect(calls[1].status).toBe('Thread post two');
    expect(calls[1].in_reply_to_id).toBe('thread-st-1');
    expect(calls[1].quoted_status_id).toBeUndefined();

    expect(calls[2].status).toBe('Thread post three');
    expect(calls[2].in_reply_to_id).toBe('thread-st-2');
    expect(calls[2].quoted_status_id).toBeUndefined();

    expect(await countDrafts(sessionId)).toBe(0);
  }, 15_000);

  it('recovers from a mid-thread failure on segment 2 of 3 without duplicating segment 1 on retry', async () => {
    const sessionId = seedDemoSession();
    const user = userEvent.setup();
    const { getCtx } = renderHarness();

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });

    const calls: CreateStatusParams[] = [];
    let failSecondAttempt = true;
    vi.spyOn(getCtx().client!, 'createStatus').mockImplementation(async (params) => {
      calls.push(params);
      if (params.status === 'Segment two' && failSecondAttempt) {
        failSecondAttempt = false;
        throw new Error('503 Service Unavailable');
      }
      const id = `pub-${calls.length}`;
      return makeStatus(id, params.status, params.in_reply_to_id ?? null);
    });

    act(() => {
      getCtx().openComposer();
    });

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.type(within(dialog).getByPlaceholderText(/What’s on your mind/i), 'Segment one');
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));
    await user.type(within(dialog).getByLabelText(/Post 2 of 2 text/i), 'Segment two');
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));
    await user.type(within(dialog).getByLabelText(/Post 3 of 3 text/i), 'Segment three');

    await user.click(within(dialog).getByRole('button', { name: /Publish thread \(3\)/i }));

    // Stops immediately after segment 2 fails; segment 1 removed, segments 2 & 3 retained
    await waitFor(() => {
      expect(within(dialog).getByText(/Published 1 of 3 posts, then failed on post 2/i)).toBeInTheDocument();
    });
    expect(calls).toHaveLength(2);
    expect((within(dialog).getByLabelText(/Post 1 of 2 text/i) as HTMLTextAreaElement).value).toBe('Segment two');
    expect((within(dialog).getByLabelText(/Post 2 of 2 text/i) as HTMLTextAreaElement).value).toBe('Segment three');

    // Remaining segments persisted in IndexedDB with replyTo pointing to segment 1's ID
    const savedDrafts = await listDrafts(sessionId);
    expect(savedDrafts).toHaveLength(1);
    expect(savedDrafts[0].replyTo?.id).toBe('pub-1');
    expect(savedDrafts[0].threadItems?.map((t) => t.text)).toEqual(['Segment two', 'Segment three']);

    // Retry publishing -> posts only segments 2 & 3 chained onto pub-1 without reposting segment 1
    await user.click(within(dialog).getByRole('button', { name: /Publish thread \(2\)/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(calls).toHaveLength(4);
    expect(calls[2].status).toBe('Segment two');
    expect(calls[2].in_reply_to_id).toBe('pub-1');
    expect(calls[3].status).toBe('Segment three');
    expect(calls[3].in_reply_to_id).toBe('pub-3');
    expect(await countDrafts(sessionId)).toBe(0);
  }, 15_000);

  it('saves a multi-post thread draft with media and poll, displays thread badge in DraftsModal, and restores all segments', async () => {
    const sessionId = seedDemoSession();
    const user = userEvent.setup();
    const { getCtx } = renderHarness();

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });

    act(() => {
      getCtx().openComposer();
    });

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.type(within(dialog).getByPlaceholderText(/What’s on your mind/i), 'Intro post');
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));

    // Focus segment 2 and paste an image -> attaches to segment 2 (not segment 1)
    const body2 = within(dialog).getByLabelText(/Post 2 of 2 text/i);
    await user.type(body2, 'Middle post with image');
    const pasteEvent = createEvent.paste(body2);
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        items: [
          {
            kind: 'file',
            type: 'image/png',
            getAsFile: () => makeFile('chart.png', 'image/png'),
          },
        ],
        files: [],
      },
    });
    fireEvent(body2, pasteEvent);

    const seg2Alt = await within(dialog).findByLabelText(/Alt description for post 2 attachment 1/i);
    await user.type(seg2Alt, 'Architecture diagram');

    // Add segment 3 with a poll
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));
    const seg3 = dialog.querySelector('[data-segment-index="2"]') as HTMLElement;
    await user.type(within(seg3).getByLabelText(/Post 3 of 3 text/i), 'Closing poll');
    await user.click(within(seg3).getByRole('button', { name: /^Poll$/i }));
    await user.type(within(seg3).getByPlaceholderText('Option 1'), 'Yes');
    await user.type(within(seg3).getByPlaceholderText('Option 2'), 'No');

    // Close composer -> triggers Save Draft prompt
    await user.click(within(dialog).getByRole('button', { name: /Close composer/i }));
    expect(within(dialog).getByText(/Save this draft before closing\?/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /Save draft/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Open DraftsModal -> shows Thread · 3 posts badge
    act(() => {
      getCtx().setDraftsModalOpen(true);
    });
    const draftsDialog = await screen.findByRole('dialog', { name: /Drafts \(1\)/i });
    expect(within(draftsDialog).getByText(/Thread · 3 posts/i)).toBeInTheDocument();
    expect(within(draftsDialog).getByText(/Intro post/i)).toBeInTheDocument();
    expect(within(draftsDialog).getByText(/1 attachment/i)).toBeInTheDocument();
    expect(within(draftsDialog).getByText(/1 poll/i)).toBeInTheDocument();

    // Restore -> all 3 segments, media, and poll restored in order
    await user.click(within(draftsDialog).getByRole('button', { name: /Restore/i }));
    const restoredDialog = await screen.findByRole('dialog', { name: /New Thread/i });
    expect((within(restoredDialog).getByLabelText(/Post 1 of 3 text/i) as HTMLTextAreaElement).value).toBe('Intro post');
    expect((within(restoredDialog).getByLabelText(/Post 2 of 3 text/i) as HTMLTextAreaElement).value).toBe('Middle post with image');
    expect(
      (within(restoredDialog).getByLabelText(/Alt description for post 2 attachment 1/i) as HTMLInputElement).value,
    ).toBe('Architecture diagram');
    expect((within(restoredDialog).getByLabelText(/Post 3 of 3 text/i) as HTMLTextAreaElement).value).toBe('Closing poll');
    expect((within(restoredDialog).getByPlaceholderText('Option 1') as HTMLInputElement).value).toBe('Yes');
    expect((within(restoredDialog).getByPlaceholderText('Option 2') as HTMLInputElement).value).toBe('No');

    // Verify stored draft record also maintains top-level segment 1 compatibility
    const stored = (await listDrafts(sessionId))[0];
    expect(stored.text).toBe('Intro post');
    expect(stored.threadItems).toHaveLength(3);
  }, 15_000);

  it('hides thread controls in edit mode, checks ALT text across all segments, and caps threads at 25 segments', async () => {
    seedDemoSession();
    const user = userEvent.setup();
    const { getCtx } = renderHarness();

    await waitFor(() => {
      expect(getCtx()?.client?.isAuthenticated).toBe(true);
    });

    // Edit mode hides thread controls
    act(() => {
      getCtx().openComposer({ editStatus: makeStatus('edit-1', 'Existing published post') });
    });
    const editDialog = await screen.findByRole('dialog', { name: /Edit Post/i });
    expect(within(editDialog).queryByRole('button', { name: /Add post to thread/i })).not.toBeInTheDocument();

    act(() => {
      getCtx().closeComposer();
    });

    // Open fresh composer -> test ALT reminder on segment 2
    act(() => {
      getCtx().openComposer();
    });
    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.type(within(dialog).getByPlaceholderText(/What’s on your mind/i), 'First');
    await user.click(within(dialog).getByRole('button', { name: /Add post to thread/i }));

    const body2 = within(dialog).getByLabelText(/Post 2 of 2 text/i);
    await user.type(body2, 'Second with uncaptioned image');

    // Drop file directly onto segment 2
    const seg2 = dialog.querySelector('[data-segment-index="1"]') as HTMLElement;
    const dropEvent = createEvent.drop(seg2);
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: {
        types: ['Files'],
        files: [makeFile('photo.png', 'image/png')],
        dropEffect: 'copy',
      },
    });
    fireEvent(seg2, dropEvent);

    await within(dialog).findByLabelText(/Alt description for post 2 attachment 1/i);

    // Attempt publish without ALT text -> triggers ALT reminder banner
    await user.click(within(dialog).getByRole('button', { name: /Publish thread \(2\)/i }));
    expect(within(dialog).getByText(/1 attachment is missing ALT text/i)).toBeInTheDocument();

    // Verify 25 segment cap
    const addBtn = within(dialog).getByRole('button', { name: /Add post to thread/i });
    for (let i = 2; i < MAX_THREAD_SEGMENTS; i += 1) {
      fireEvent.click(addBtn);
    }
    expect(within(dialog).getByText(`${MAX_THREAD_SEGMENTS} / ${MAX_THREAD_SEGMENTS} posts`)).toBeInTheDocument();
    expect(addBtn).toBeDisabled();
  }, 15_000);

  it('restores and publishes legacy single-post drafts without threadItems', async () => {
    const sessionId = seedDemoSession();
    await saveDraft({
      id: 'composer:legacy-single',
      sessionId,
      surface: 'composer',
      text: 'Legacy single post draft',
      spoilerText: '',
      showCW: false,
      visibility: 'public',
      quotePolicy: 'public',
      language: 'en',
      sensitiveMedia: false,
      media: [],
      poll: null,
      scheduleOpen: false,
      scheduledAt: '',
      replyTo: null,
      quoteStatus: null,
      directTo: null,
      createdAt: Date.now() - 1000,
      updatedAt: Date.now(),
    });

    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const composerDialog = await screen.findByRole('dialog', { name: /New Post/i });
    await user.click(await within(composerDialog).findByRole('button', { name: /Drafts \(1\)/i }));

    const draftsDialog = await screen.findByRole('dialog', { name: /Drafts \(1\)/i });
    expect(within(draftsDialog).queryByText(/Thread ·/i)).not.toBeInTheDocument();
    await user.click(within(draftsDialog).getByRole('button', { name: /Restore/i }));

    const restored = await screen.findByRole('dialog', { name: /New Post/i });
    expect((within(restored).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement).value).toBe(
      'Legacy single post draft',
    );

    await user.click(within(restored).getByRole('button', { name: /^Publish$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });
    expect(await countDrafts(sessionId)).toBe(0);
  }, 15_000);
});
