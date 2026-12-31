import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { RestMastodonClient, createAbortError, type IMastodonClient } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
import type { Account, Tag } from '../api/types';
import {
  MentionTextarea,
  findActiveHashtag,
  rankHashtagCandidates,
  type HashtagCandidate,
} from '../components/MentionTextarea';
import * as AppContextModule from '../state/AppContext';
import { AppProvider, useApp } from '../state/AppContext';
import {
  buildHashtagDirectory,
  formatHashtagUsage,
  mergeHashtagCandidates,
  resolveHashtagInsertionName,
} from '../utils/hashtagAutocomplete';

function makeTag(
  name: string,
  opts?: { following?: boolean; uses?: string; accounts?: string; history?: Tag['history'] },
): Tag {
  return {
    name,
    url: `https://mastodon.example/tags/${name.toLowerCase()}`,
    following: opts?.following,
    history:
      opts?.history ??
      (opts?.uses || opts?.accounts
        ? [{ day: 'today', uses: opts.uses ?? '0', accounts: opts.accounts ?? '0' }]
        : undefined),
  };
}

async function launchDemo(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
}

describe('Hashtag autocomplete helpers', () => {
  it('detects active #hashtag tokens at start, after whitespace, or after opening punctuation and ignores URLs and mid-word hashes', () => {
    expect(findActiveHashtag('#', 1)).toEqual({ start: 0, end: 1, query: '' });
    expect(findActiveHashtag('#De', 3)).toEqual({ start: 0, end: 3, query: 'De' });
    expect(findActiveHashtag('Hello #FediverseDesign', 22)).toEqual({
      start: 6,
      end: 22,
      query: 'FediverseDesign',
    });
    expect(findActiveHashtag('Check (#Mastodon5', 17)).toEqual({
      start: 7,
      end: 17,
      query: 'Mastodon5',
    });
    expect(findActiveHashtag('hello,#tag', 10)).toEqual({
      start: 6,
      end: 10,
      query: 'tag',
    });
    expect(findActiveHashtag('hello.#tag', 10)).toEqual({
      start: 6,
      end: 10,
      query: 'tag',
    });
    expect(findActiveHashtag('Quote "#Indie_Web', 17)).toEqual({
      start: 7,
      end: 17,
      query: 'Indie_Web',
    });
    expect(findActiveHashtag('Tag #café_2026', 14)).toEqual({
      start: 4,
      end: 14,
      query: 'café_2026',
    });
    // Mid-text caret on an active token
    expect(findActiveHashtag('Hello #Des world', 10)).toEqual({
      start: 6,
      end: 10,
      query: 'Des',
    });

    // Non-triggers: URLs, mid-word #, trailing space
    expect(findActiveHashtag('https://example.com/page#section', 32)).toBeNull();
    expect(findActiveHashtag('https://example.com/#anchor', 27)).toBeNull();
    expect(findActiveHashtag('foo#bar', 7)).toBeNull();
    expect(findActiveHashtag('Learning C#', 11)).toBeNull();
    expect(findActiveHashtag('#Design ', 8)).toBeNull();
    expect(findActiveHashtag('#123', 4)).toBeNull();
    expect(findActiveHashtag('hello #123', 10)).toBeNull();
  });

  it('merges case-insensitively and ranks prefix > followed > trending > weekly usage, capped at 7', () => {
    const followed: Tag[] = [
      makeTag('design', { following: true, uses: '100', accounts: '40' }),
      makeTag('WebDesign', { following: true, uses: '900', accounts: '400' }),
    ];
    const trending: Tag[] = [
      makeTag('Design', { uses: '785', accounts: '412' }),
      makeTag('DesignSystems', { uses: '214', accounts: '98' }),
    ];
    const remote: Tag[] = [
      makeTag('DevTools', { uses: '164', accounts: '73' }),
      makeTag('DecentralizedWeb', { uses: '92', accounts: '41' }),
      makeTag('Deno', { uses: '50', accounts: '20' }),
      makeTag('Debian', { uses: '40', accounts: '15' }),
      makeTag('DesktopLinux', { uses: '30', accounts: '12' }),
      makeTag('DeepDive', { uses: '20', accounts: '8' }),
    ];

    const directory = buildHashtagDirectory(followed, trending);
    const merged = mergeHashtagCandidates(directory, remote);
    const ranked = rankHashtagCandidates(merged, 'De');

    // Capped at 7 results
    expect(ranked).toHaveLength(7);

    // Prefix matches come before substring match (#WebDesign),
    // ordered by followed (#Design) -> trending (#DesignSystems) -> weekly uses
    expect(ranked.map((r) => r.name)).toEqual([
      'Design',
      'DesignSystems',
      'DevTools',
      'DecentralizedWeb',
      'Deno',
      'Debian',
      'DesktopLinux',
    ]);

    // Merged #Design preserves CamelCase from trending, following flag from followed, and highest stats
    expect(ranked[0]).toMatchObject({
      name: 'Design',
      following: true,
      trending: true,
      uses: 785,
      accounts: 412,
    });

    // Substring match still appears when fewer than 7 prefix matches exist
    const subRanked = rankHashtagCandidates(merged, 'Design');
    expect(subRanked.map((r) => r.name)).toEqual(['Design', 'DesignSystems', 'WebDesign']);
  });

  it('preserves CamelCase from tag name or user input on insertion and formats weekly usage', () => {
    expect(resolveHashtagInsertionName('DesignSystems', 'de')).toBe('DesignSystems');
    expect(resolveHashtagInsertionName('fediversedesign', 'FediverseDesign')).toBe('FediverseDesign');
    expect(resolveHashtagInsertionName('mastodon5', 'Mast')).toBe('Mastodon5');
    expect(resolveHashtagInsertionName('design', 'de')).toBe('design');

    expect(formatHashtagUsage(785, 412)).toBe('785 posts · 412 people this week');
    expect(formatHashtagUsage(1, 1)).toBe('1 post · 1 person this week');
    expect(formatHashtagUsage(12, 0)).toBe('12 posts this week');
    expect(formatHashtagUsage(0, 0)).toBeNull();
  });
});

describe('MentionTextarea hashtag autocomplete integration', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('loads tag directory lazily on first # keystroke (not on startup) and supports keyboard, Escape, and ARIA announcements in Quick Compose', async () => {
    const followedSpy = vi.spyOn(DemoMastodonClient.prototype, 'getFollowedTags');
    const trendingSpy = vi.spyOn(DemoMastodonClient.prototype, 'getTrendingTags');

    const user = userEvent.setup();
    await launchDemo(user);

    // Startup must not trigger tag directory fetches
    expect(followedSpy).not.toHaveBeenCalled();
    expect(trendingSpy).not.toHaveBeenCalled();

    const quickInput = (await screen.findByPlaceholderText(
      /Share something thoughtful.*# for tags/i,
    )) as HTMLTextAreaElement;
    const mentionField = quickInput.closest('.mention-field') as HTMLElement;
    const liveStatus = within(mentionField).getByRole('status');

    // Typing '#' triggers lazy directory load once and opens listbox immediately
    await user.type(quickInput, 'Testing #');
    const listbox = await screen.findByRole('listbox', { name: 'Hashtag suggestions' });
    expect(followedSpy).toHaveBeenCalledTimes(1);
    expect(trendingSpy).toHaveBeenCalledTimes(1);

    const options = within(listbox).getAllByRole('option');
    expect(options.length).toBeGreaterThan(1);
    expect(liveStatus).toHaveTextContent(
      new RegExp(`${options.length} hashtag suggestions available\\.`, 'i'),
    );
    expect(liveStatus).toHaveTextContent(new RegExp(`1 of ${options.length}\\.`));

    // ArrowDown updates active option and polite live announcement
    const initialAnnouncement = liveStatus.textContent;
    await user.keyboard('{ArrowDown}');
    expect(liveStatus.textContent).not.toBe(initialAnnouncement);
    expect(liveStatus).toHaveTextContent(new RegExp(`2 of ${options.length}\\.`));

    // Escape dismisses popover for current '#' token and clears live region
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox', { name: 'Hashtag suggestions' })).not.toBeInTheDocument();
    expect(liveStatus).toHaveTextContent('');

    // Continuing to type on the dismissed token keeps menu closed
    await user.type(quickInput, 'customtag');
    expect(screen.queryByRole('listbox', { name: 'Hashtag suggestions' })).not.toBeInTheDocument();

    // Starting a new '#' token reopens menu without re-fetching followed/trending tags
    await user.type(quickInput, ' #De');
    const reopened = await screen.findByRole('listbox', { name: 'Hashtag suggestions' });
    expect(within(reopened).getByRole('option', { name: /#Design/i })).toBeInTheDocument();
    expect(followedSpy).toHaveBeenCalledTimes(1);
    expect(trendingSpy).toHaveBeenCalledTimes(1);

    // Enter inserts #Design with trailing space and closes menu
    await user.keyboard('{Enter}');
    expect(quickInput.value).toBe('Testing #customtag #Design ');
    expect(quickInput.selectionStart).toBe(quickInput.value.length);
    expect(screen.queryByRole('listbox', { name: 'Hashtag suggestions' })).not.toBeInTheDocument();
  });

  it('supports Tab insertion, mouse selection with focus retention, and # autocomplete in ComposerModal and ContextualInspector', async () => {
    const user = userEvent.setup();
    await launchDemo(user);

    // 1. ComposerModal
    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    const modalTextarea = within(dialog).getByPlaceholderText(
      /What’s on your mind.*# for tags/i,
    ) as HTMLTextAreaElement;

    await user.type(modalTextarea, 'Hello #Mas');
    const modalListbox = await within(dialog).findByRole('listbox', { name: 'Hashtag suggestions' });
    expect(within(modalListbox).getByRole('option', { name: /#Mastodon5/i })).toBeInTheDocument();

    await user.keyboard('{Tab}');
    expect(modalTextarea.value).toBe('Hello #Mastodon5 ');
    expect(modalTextarea.selectionStart).toBe(modalTextarea.value.length);

    // Close modal
    await user.keyboard('{Escape}');
    // Discard draft confirmation if opened, or modal closed
    const discardBtn = screen.queryByRole('button', { name: /Discard/i });
    if (discardBtn) {
      await user.click(discardBtn);
    }

    // 2. ContextualInspector inline reply
    const feed = await screen.findByRole('region', { name: 'Home' });
    const targetCard = within(feed).getAllByRole('article')[0];
    await user.click(within(targetCard).getByRole('button', { name: /^Open thread by/i }));
    const inspector = await screen.findByRole('region', { name: /Thread Inspector/i });
    const replyInput = (await within(inspector).findByPlaceholderText(
      /Reply to @.*# for tags/i,
    )) as HTMLTextAreaElement;
    await user.click(replyInput);
    await waitFor(() => expect(replyInput.value).toContain('@'));
    await user.type(replyInput, ' #Acc');
    const replyListbox = await screen.findByRole('listbox', { name: 'Hashtag suggestions' });
    const accOption = within(replyListbox).getByRole('option', { name: /#Accessibility/i });

    // Mouse down selects suggestion and preserves focus in textarea
    fireEvent.mouseDown(accOption);
    expect((replyInput as HTMLTextAreaElement).value).toContain('#Accessibility ');
    expect(replyInput).toHaveFocus();
  });

  it('aborts superseded debounced hashtag searches, does not cache aborted queries, caches completed queries, and fails silently on errors', async () => {
    vi.useFakeTimers();
    const client = new RestMastodonClient('mastodon.example', 'token-123');
    const ensureTagDirectory = vi.fn().mockResolvedValue([]);

    vi.spyOn(AppContextModule, 'useAppSession').mockReturnValue({
      client: client as IMastodonClient,
    } as unknown as ReturnType<typeof AppContextModule.useAppSession>);
    vi.spyOn(AppContextModule, 'useAppDirectory').mockReturnValue({
      mentionDirectory: [],
      customEmojis: [],
      tagDirectory: [] as HashtagCandidate[],
    } as unknown as ReturnType<typeof AppContextModule.useAppDirectory>);
    vi.spyOn(AppContextModule, 'useAppActions').mockReturnValue({
      ensureCustomEmojis: vi.fn().mockResolvedValue([]),
      ensureTagDirectory,
    } as unknown as ReturnType<typeof AppContextModule.useAppActions>);

    let started = 0;
    let aborted = 0;
    let completed = 0;
    let shouldFail = false;

    const searchSpy = vi.spyOn(client, 'search').mockImplementation(
      (_q, opts) =>
        new Promise((resolve, reject) => {
          started += 1;
          const signal = opts?.signal;
          const onAbort = () => {
            aborted += 1;
            clearTimeout(timer);
            reject(createAbortError());
          };
          if (signal?.aborted) {
            onAbort();
            return;
          }
          signal?.addEventListener('abort', onAbort, { once: true });
          const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            if (shouldFail) {
              reject(new Error('Search disabled'));
              return;
            }
            completed += 1;
            resolve({
              accounts: [],
              statuses: [],
              hashtags: [makeTag('DevTools', { uses: '164', accounts: '73' })],
            });
          }, 250);
        }),
    );

    const Harness: React.FC = () => {
      const [val, setVal] = useState('');
      return <MentionTextarea value={val} onChange={setVal} ariaLabel="hashtag-input" />;
    };

    const { unmount } = render(<Harness />);
    const ta = screen.getByLabelText('hashtag-input') as HTMLTextAreaElement;

    // 4 rapid keystrokes separated by 150ms (> 130ms debounce, < 250ms response) -> first 3 aborted, 4th completes
    for (const val of ['#d', '#de', '#dev', '#devt']) {
      fireEvent.change(ta, { target: { value: val, selectionStart: val.length } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(150);
      });
    }

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(ensureTagDirectory).toHaveBeenCalledTimes(1);
    expect(started).toBe(4);
    expect(aborted).toBe(3);
    expect(completed).toBe(1);
    expect(searchSpy).toHaveBeenLastCalledWith(
      'devt',
      expect.objectContaining({ type: 'hashtags', limit: 6, signal: expect.any(AbortSignal) }),
    );
    expect(screen.getByRole('listbox', { name: 'Hashtag suggestions' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /#DevTools/i })).toBeInTheDocument();

    // Re-typing previously aborted '#de' fetches fresh results (not cached as empty)
    fireEvent.change(ta, { target: { value: '#de', selectionStart: 3 } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(450);
    });
    expect(started).toBe(5);
    expect(completed).toBe(2);

    // Re-typing already completed '#devt' hits per-session cache without another network request
    fireEvent.change(ta, { target: { value: '#devt', selectionStart: 5 } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(450);
    });
    expect(started).toBe(5);

    // Failing search endpoint fails silently without throwing
    shouldFail = true;
    fireEvent.change(ta, { target: { value: '#xyz', selectionStart: 4 } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(450);
    });
    expect(started).toBe(6);
    expect(ta.value).toBe('#xyz');

    unmount();
  });

  it('ignores suggestion-acceptance keys during IME composition', async () => {
    const client = new RestMastodonClient('mastodon.example', 'token-123');
    const elena = {
      id: 'acc-elena',
      username: 'elena',
      acct: 'elena@example.social',
      display_name: 'Elena Rostova',
      avatar: '',
      avatar_static: '',
      emojis: [],
    } as unknown as Account;

    vi.spyOn(AppContextModule, 'useAppSession').mockReturnValue({
      client: client as IMastodonClient,
    } as unknown as ReturnType<typeof AppContextModule.useAppSession>);
    vi.spyOn(AppContextModule, 'useAppDirectory').mockReturnValue({
      mentionDirectory: [{ account: elena, following: true, followedBy: false }],
      customEmojis: [],
      tagDirectory: [] as HashtagCandidate[],
    } as unknown as ReturnType<typeof AppContextModule.useAppDirectory>);
    vi.spyOn(AppContextModule, 'useAppActions').mockReturnValue({
      ensureCustomEmojis: vi.fn().mockResolvedValue([]),
      ensureTagDirectory: vi.fn().mockResolvedValue([]),
    } as unknown as ReturnType<typeof AppContextModule.useAppActions>);

    const Harness: React.FC = () => {
      const [val, setVal] = useState('@el');
      return <MentionTextarea value={val} onChange={setVal} ariaLabel="ime-input" />;
    };

    render(<Harness />);
    const ta = screen.getByLabelText('ime-input') as HTMLTextAreaElement;
    expect(screen.getByRole('listbox', { name: 'Mention suggestions' })).toBeInTheDocument();

    const composing = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(composing, 'isComposing', { value: true });
    fireEvent(ta, composing);
    expect(ta.value).toBe('@el');

    const legacyIme = new KeyboardEvent('keydown', {
      key: 'Tab',
      code: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(legacyIme, 'keyCode', { value: 229 });
    fireEvent(ta, legacyIme);
    expect(ta.value).toBe('@el');

    // A normal Enter outside composition still accepts the suggestion.
    fireEvent.keyDown(ta, { key: 'Enter', code: 'Enter' });
    expect(ta.value).toBe('@elena@example.social ');
  });

  it('clears stale remote hashtag suggestions while the next query debounces or fails', async () => {
    vi.useFakeTimers();
    const client = new RestMastodonClient('mastodon.example', 'token-123');

    vi.spyOn(AppContextModule, 'useAppSession').mockReturnValue({
      client: client as IMastodonClient,
    } as unknown as ReturnType<typeof AppContextModule.useAppSession>);
    vi.spyOn(AppContextModule, 'useAppDirectory').mockReturnValue({
      mentionDirectory: [],
      customEmojis: [],
      tagDirectory: [] as HashtagCandidate[],
    } as unknown as ReturnType<typeof AppContextModule.useAppDirectory>);
    vi.spyOn(AppContextModule, 'useAppActions').mockReturnValue({
      ensureCustomEmojis: vi.fn().mockResolvedValue([]),
      ensureTagDirectory: vi.fn().mockResolvedValue([]),
    } as unknown as ReturnType<typeof AppContextModule.useAppActions>);

    let releaseSecond: ((value: { accounts: Account[]; statuses: []; hashtags: Tag[] }) => void) | null =
      null;
    let failSecond = false;

    vi.spyOn(client, 'search').mockImplementation((q) => {
      if (q === 'dev') {
        return Promise.resolve({
          accounts: [],
          statuses: [],
          hashtags: [makeTag('DevTools', { uses: '164', accounts: '73' })],
        });
      }
      return new Promise((resolve, reject) => {
        releaseSecond = (value) => {
          if (failSecond) reject(new Error('Search offline'));
          else resolve(value);
        };
      });
    });

    const Harness: React.FC = () => {
      const [val, setVal] = useState('');
      return <MentionTextarea value={val} onChange={setVal} ariaLabel="stale-input" />;
    };

    render(<Harness />);
    const ta = screen.getByLabelText('stale-input') as HTMLTextAreaElement;

    fireEvent.change(ta, { target: { value: '#dev', selectionStart: 4 } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(130);
      await Promise.resolve();
    });
    expect(screen.getByRole('option', { name: /#DevTools/i })).toBeInTheDocument();

    // Query changes to #devt (still prefix-matching DevTools); stale result must vanish
    // immediately rather than lingering through the debounce window.
    fireEvent.change(ta, { target: { value: '#devt', selectionStart: 5 } });
    expect(screen.queryByRole('option', { name: /#DevTools/i })).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(140);
    });
    expect(screen.queryByRole('option', { name: /#DevTools/i })).toBeNull();

    await act(async () => {
      releaseSecond?.({
        accounts: [],
        statuses: [],
        hashtags: [makeTag('DevTime', { uses: '20', accounts: '10' })],
      });
      await Promise.resolve();
    });
    expect(screen.getByRole('option', { name: /#DevTime/i })).toBeInTheDocument();

    // A failing next query clears the previous result as well.
    fireEvent.change(ta, { target: { value: '#devx', selectionStart: 5 } });
    expect(screen.queryByRole('option', { name: /#DevTime/i })).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(140);
    });
    failSecond = true;
    await act(async () => {
      releaseSecond?.({ accounts: [], statuses: [], hashtags: [] });
      await Promise.resolve();
    });
    expect(screen.queryByRole('option', { name: /#DevTime/i })).toBeNull();
  });

  it('keeps failed or empty tag directories retryable and drops the cache on removeSession', async () => {
    const followedSpy = vi.spyOn(DemoMastodonClient.prototype, 'getFollowedTags');
    const trendingSpy = vi.spyOn(DemoMastodonClient.prototype, 'getTrendingTags');
    followedSpy
      .mockRejectedValueOnce(new Error('followed offline'))
      .mockResolvedValueOnce([]);
    trendingSpy
      .mockRejectedValueOnce(new Error('trending offline'))
      .mockResolvedValueOnce([]);

    let ctx: ReturnType<typeof useApp> | null = null;
    const Probe: React.FC = () => {
      ctx = useApp();
      return null;
    };
    render(
      <AppProvider>
        <Probe />
      </AppProvider>,
    );

    await act(async () => {
      await ctx!.startDemoSession();
    });

    let result: HashtagCandidate[] = [];
    await act(async () => {
      result = await ctx!.ensureTagDirectory();
    });
    expect(result).toEqual([]);
    expect(followedSpy).toHaveBeenCalledTimes(1);
    expect(trendingSpy).toHaveBeenCalledTimes(1);

    // Composite "both succeeded empty" also must not poison the cache.
    await act(async () => {
      result = await ctx!.ensureTagDirectory();
    });
    expect(result).toEqual([]);
    expect(followedSpy).toHaveBeenCalledTimes(2);
    expect(trendingSpy).toHaveBeenCalledTimes(2);

    // Third attempt hits the real demo tags and is now cached.
    await act(async () => {
      result = await ctx!.ensureTagDirectory();
    });
    expect(result.length).toBeGreaterThan(0);
    expect(followedSpy).toHaveBeenCalledTimes(3);
    expect(trendingSpy).toHaveBeenCalledTimes(3);

    await act(async () => {
      await ctx!.ensureTagDirectory();
    });
    expect(followedSpy).toHaveBeenCalledTimes(3);
    expect(trendingSpy).toHaveBeenCalledTimes(3);

    // removeSession clears the tag directory cache and in-flight entries.
    act(() => {
      ctx!.removeSession('demo:solarium.demo');
    });
    await act(async () => {
      await ctx!.startDemoSession();
    });
    await act(async () => {
      result = await ctx!.ensureTagDirectory();
    });
    expect(result.length).toBeGreaterThan(0);
    expect(followedSpy).toHaveBeenCalledTimes(4);
    expect(trendingSpy).toHaveBeenCalledTimes(4);
  });
});
