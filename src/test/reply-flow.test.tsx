import { describe, expect, it, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { AppProvider } from '../state/AppContext';
import { StatusCard } from '../components/StatusCard';
import type { Account, Status } from '../api/types';

const testAccount: Account = {
  id: 'acc-1',
  username: 'jcrabapple',
  acct: 'jcrabapple',
  display_name: 'jcrabapple',
  locked: false,
  bot: false,
  created_at: '2025-01-01T00:00:00Z',
  note: '',
  url: 'https://dmv.community/@jcrabapple',
  avatar: '',
  avatar_static: '',
  header: '',
  header_static: '',
  followers_count: 1,
  following_count: 1,
  statuses_count: 1,
  emojis: [],
  fields: [],
};

function makeReplyStatus(overrides: Partial<Status> = {}): Status {
  return {
    id: 'reply-1',
    created_at: '2026-12-12T02:02:51Z',
    in_reply_to_id: 'parent-1',
    in_reply_to_account_id: 'acc-other',
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://dmv.community/users/jcrabapple/statuses/reply-1',
    url: 'https://dmv.community/@jcrabapple/reply-1',
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    content: '<p>That was a fantastic scene.</p>',
    reblog: null,
    account: testAccount,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    ...overrides,
  };
}

describe('Timeline reply -> Thread Inspector inline reply flow', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('opens the Thread Inspector scrolled to the bottom reply box, submits in-place without reloading the timeline, and returns cleanly on close', async () => {
    const user = userEvent.setup();
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    scrollToSpy.mockClear();

    const feed = await screen.findByRole('region', { name: 'Home' });
    const firstCard = within(feed).getAllByRole('article')[0];
    const replyBtn = within(firstCard).getByRole('button', { name: /^Reply (\d+)$/i });
    const initialReplyCount = Number(replyBtn.textContent?.match(/(\d+)/)?.[1] ?? '0');

    // Click Reply on the timeline card
    await user.click(replyBtn);

    // Opens Thread Inspector (not ComposerModal)
    const threadRegion = await screen.findByRole('region', { name: /Thread Inspector/i });
    expect(screen.queryByRole('dialog', { name: /Reply to/i })).not.toBeInTheDocument();

    // Inline reply textarea at the bottom is populated and focused
    const inlineReplyRegion = await within(threadRegion).findByRole('region', { name: /Reply to thread/i });
    const textarea = within(inlineReplyRegion).getByRole('textbox') as HTMLTextAreaElement;

    // Mock scrollHeight on inspector body and right-rail to verify scroll-to-bottom
    const inspectorBody = threadRegion.querySelector('.inspector-body') as HTMLElement;
    const rightRail = threadRegion.closest('.right-rail') as HTMLElement;
    Object.defineProperty(inspectorBody, 'scrollHeight', { value: 960, configurable: true });
    Object.defineProperty(rightRail, 'scrollHeight', { value: 1200, configurable: true });

    await waitFor(() => {
      expect(textarea.value).toMatch(/^@[\w.@+-]+\s$/);
      expect(document.activeElement).toBe(textarea);
    });

    // Type and submit a reply inline
    await user.type(textarea, 'Keeping my exact scroll spot in the home timeline!');
    const submitBtn = within(inlineReplyRegion).getByRole('button', { name: /^Reply$/i });
    await user.click(submitBtn);

    // Reply appears inside the open Thread Inspector, textarea clears, inspector stays open and scrolled to bottom
    await waitFor(() => {
      expect(within(threadRegion).getByText(/Keeping my exact scroll spot in the home timeline!/i)).toBeInTheDocument();
    });
    expect(textarea.value).toBe('');
    expect(screen.getByRole('region', { name: /Thread Inspector/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(inspectorBody.scrollTop).toBe(960);
      expect(rightRail.scrollTop).toBe(1200);
    });

    // Home timeline was NOT reloaded (no "Loading posts…" flash, same card node still mounted, window not scrolled)
    expect(screen.queryByText(/Loading posts/i)).not.toBeInTheDocument();
    expect(scrollToSpy).not.toHaveBeenCalled();
    expect(within(feed).getAllByRole('article')[0]).toBe(firstCard);

    // Reply count on the timeline card updated in-place
    expect(
      within(firstCard).getByRole('button', { name: new RegExp(`^Reply ${initialReplyCount + 1}$`, 'i') }),
    ).toBeInTheDocument();

    // Closing the inspector returns straight to the untouched timeline
    await user.click(within(threadRegion).getByRole('button', { name: /Close inspector/i }));
    expect(screen.queryByRole('region', { name: /Thread Inspector/i })).not.toBeInTheDocument();
    expect(within(feed).getAllByRole('article')[0]).toBe(firstCard);
    expect(scrollToSpy).not.toHaveBeenCalled();

    scrollToSpy.mockRestore();
  });

  it('keeps the timeline untouched when replying via Full editor from the Thread Inspector', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const feed = screen.getByRole('region', { name: 'Home' });
    const firstCard = within(feed).getAllByRole('article')[0];
    await user.click(within(firstCard).getByRole('button', { name: /^Reply \d+$/i }));

    const threadRegion = await screen.findByRole('region', { name: /Thread Inspector/i });
    const inlineReplyRegion = await within(threadRegion).findByRole('region', { name: /Reply to thread/i });
    await user.click(within(inlineReplyRegion).getByRole('button', { name: /Full editor/i }));

    const dialog = await screen.findByRole('dialog', { name: /Reply to/i });
    const dialogTextarea = within(dialog).getByPlaceholderText(/What’s on your mind/i);
    await user.type(dialogTextarea, 'Reply from full editor without resetting home!');
    await user.click(within(dialog).getByRole('button', { name: /^Publish$/i }));

    await waitFor(() => {
      expect(within(threadRegion).getByText(/Reply from full editor without resetting home!/i)).toBeInTheDocument();
    });
    expect(within(feed).getAllByRole('article')[0]).toBe(firstCard);
  });

  it('resizes the mobile inspector drawer to visualViewport and keeps the inline reply scrolled above the keyboard', async () => {
    const user = userEvent.setup();
    const origInnerWidth = window.innerWidth;
    const origVisualViewport = window.visualViewport;

    const listeners = new Map<string, Set<EventListener>>();
    const mockVV = {
      height: 844,
      offsetTop: 0,
      width: 390,
      addEventListener: (type: string, fn: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: EventListener) => {
        listeners.get(type)?.delete(fn);
      },
    };
    const emitVV = (type: string) => {
      for (const fn of listeners.get(type) ?? []) fn(new Event(type));
    };

    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    Object.defineProperty(window, 'visualViewport', { value: mockVV, configurable: true });

    try {
      render(<App />);
      await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
      });

      const feed = screen.getByRole('region', { name: 'Home' });
      const firstCard = within(feed).getAllByRole('article')[0];
      await user.click(within(firstCard).getByRole('button', { name: /^Reply \d+$/i }));

      const threadRegion = await screen.findByRole('region', { name: /Thread Inspector/i });
      const inlineReplyRegion = await within(threadRegion).findByRole('region', { name: /Reply to thread/i });
      const textarea = within(inlineReplyRegion).getByRole('textbox') as HTMLTextAreaElement;
      const rightRail = threadRegion.closest('.right-rail') as HTMLElement;

      await waitFor(() => {
        expect(document.activeElement).toBe(textarea);
      });

      // Simulate mobile software keyboard opening (visualViewport shrinks to 410px)
      Object.defineProperty(rightRail, 'scrollHeight', { value: 1100, configurable: true });
      rightRail.scrollTop = 200;
      mockVV.height = 410;
      mockVV.offsetTop = 0;
      emitVV('resize');

      await waitFor(() => {
        expect(rightRail.style.height).toBe('410px');
        expect(rightRail.style.bottom).toBe('auto');
        expect(rightRail.scrollTop).toBe(1100);
      });
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: origInnerWidth, configurable: true });
      Object.defineProperty(window, 'visualViewport', { value: origVisualViewport, configurable: true });
    }
  });

  it('prefills @mentions when focusing the inline reply box after opening a thread without clicking Reply, and respects manual clearing', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Launch Interactive Mastodon 5.0 Demo/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const feed = screen.getByRole('region', { name: 'Home' });
    const firstCard = within(feed).getAllByRole('article')[0];

    // Open the thread via the post card's primary action button (not the Reply button)
    await user.click(within(firstCard).getByRole('button', { name: /^Open thread by/i }));

    const threadRegion = await screen.findByRole('region', { name: /Thread Inspector/i });
    const inlineReplyRegion = await within(threadRegion).findByRole('region', { name: /Reply to thread/i });
    const textarea = within(inlineReplyRegion).getByRole('textbox') as HTMLTextAreaElement;

    // Before focusing the reply box, it stays empty so the Reply button remains disabled
    expect(textarea.value).toBe('');

    // Focusing the reply box prefills the target @mention
    await user.click(textarea);
    await waitFor(() => {
      expect(textarea.value).toMatch(/^@[\w.@+-]+\s$/);
    });

    // If the user explicitly clears the mention, blurring and refocusing does not re-insert it
    await user.clear(textarea);
    expect(textarea.value).toBe('');
    await user.tab();
    await user.click(textarea);
    expect(textarea.value).toBe('');
  });

  it('shows a reply indicator on timeline cards even when mentions is empty', () => {
    const { rerender } = render(
      <AppProvider>
        <StatusCard status={makeReplyStatus({ mentions: [], in_reply_to_account_id: 'acc-other' })} />
      </AppProvider>,
    );
    expect(screen.getByText('Replying to a post')).toBeInTheDocument();

    // Self-reply without mentions shows the author's handle
    rerender(
      <AppProvider>
        <StatusCard status={makeReplyStatus({ id: 'reply-2', mentions: [], in_reply_to_account_id: testAccount.id })} />
      </AppProvider>,
    );
    expect(screen.getByText('Replying to @jcrabapple')).toBeInTheDocument();

    // Reply with mentions prefers the mention matching in_reply_to_account_id
    rerender(
      <AppProvider>
        <StatusCard
          status={makeReplyStatus({
            id: 'reply-3',
            in_reply_to_account_id: 'acc-trixter',
            mentions: [
              { id: 'acc-other', username: 'other', url: 'https://example.social/@other', acct: 'other@example.social' },
              { id: 'acc-trixter', username: 'trixter', url: 'https://retro.pizza/@trixter', acct: 'trixter@retro.pizza' },
            ],
          })}
        />
      </AppProvider>,
    );
    expect(screen.getByText('Replying to @trixter and 1 other')).toBeInTheDocument();
  });
});
