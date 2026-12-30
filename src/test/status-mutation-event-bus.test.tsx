import React, { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoMastodonClient } from '../api/mockClient';
import type { Account, Status } from '../api/types';
import {
  AppProvider,
  useAppActions,
  useAppOverlays,
} from '../state/AppContext';
import { ThreadContent } from '../components/ThreadContent';
import { ExploreView } from '../components/ExploreView';
import { ProfileView } from '../components/ProfileView';
import { SearchView } from '../components/SearchView';
import { ContextualInspector } from '../components/ContextualInspector';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { resetDraftStoreForTests } from '../utils/drafts';

function seedDemoSession() {
  window.localStorage.setItem(
    'solarium:sessions:v1',
    JSON.stringify([
      {
        id: 'demo:solarium.demo',
        mode: 'demo',
        instance: 'solarium.demo',
        accessToken: 'demo-token',
        account: null,
      },
    ]),
  );
  window.localStorage.setItem('solarium:active-session:v1', 'demo:solarium.demo');
}

function makeAccount(id: string, username: string, overrides: Partial<Account> = {}): Account {
  return {
    id,
    username,
    acct: `${username}@solarium.demo`,
    display_name: username.charAt(0).toUpperCase() + username.slice(1),
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00.000Z',
    note: '',
    url: `https://solarium.demo/@${username}`,
    avatar: '',
    avatar_static: '',
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 10,
    statuses_count: 10,
    emojis: [],
    fields: [],
    ...overrides,
  };
}

function makeStatus(id: string, account: Account, text: string, overrides: Partial<Status> = {}): Status {
  return {
    id,
    created_at: '2026-04-01T12:00:00.000Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://solarium.demo/users/${account.username}/statuses/${id}`,
    url: `https://solarium.demo/@${account.username}/${id}`,
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    favourited: false,
    reblogged: false,
    muted: false,
    bookmarked: false,
    content: `<p>${text}</p>`,
    reblog: null,
    account,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    edited_at: null,
    ...overrides,
  };
}

interface ActionsHarnessProps {
  onReady: (api: ReturnType<typeof useAppActions>) => void;
}

const ActionsHarness: React.FC<ActionsHarnessProps> = ({ onReady }) => {
  const actions = useAppActions();
  useEffect(() => {
    onReady(actions);
  }, [actions, onReady]);
  return null;
};

const InspectorProbe: React.FC<{ onInspector: (val: ReturnType<typeof useAppOverlays>['inspector']) => void }> = ({
  onInspector,
}) => {
  const { inspector } = useAppOverlays();
  useEffect(() => {
    onInspector(inspector);
  }, [inspector, onInspector]);
  return null;
};

describe('Scoped status & moderation event bus', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    await resetDraftStoreForTests();
    seedDemoSession();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('keeps unsent inline reply text, threadViewMode, and collapsedIds intact when bumpTimeline() fires', async () => {
    const user = userEvent.setup();
    const author = makeAccount('acc-op', 'op');
    const replier = makeAccount('acc-reply', 'replier');
    const rootPost = makeStatus('st-root', author, 'Root post for stability test');
    const selfFollowUp = makeStatus('st-follow', author, 'Second post in author thread', {
      in_reply_to_id: 'st-root',
    });
    const branchParent = makeStatus('st-branch-1', replier, 'Branch parent reply', {
      in_reply_to_id: 'st-root',
    });
    const branchChild = makeStatus('st-branch-2', author, 'Nested branch child reply', {
      in_reply_to_id: 'st-branch-1',
    });

    const getStatusSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'getStatus')
      .mockResolvedValue(rootPost);
    vi.spyOn(DemoMastodonClient.prototype, 'getStatusContext').mockResolvedValue({
      ancestors: [],
      descendants: [selfFollowUp, branchParent, branchChild],
    });

    let appActions: ReturnType<typeof useAppActions> | null = null;

    render(
      <AppProvider>
        <ActionsHarness onReady={(a) => (appActions = a)} />
        <ThreadContent statusId="st-root" variant="page" onBack={vi.fn()} />
        <ConfirmDialog />
      </AppProvider>,
    );

    expect(await screen.findByText('Root post for stability test')).toBeInTheDocument();
    expect(screen.getByText('Nested branch child reply')).toBeInTheDocument();

    // Collapse the branch under branchParent
    const hideBtn = screen.getByRole('button', { name: /Hide 1 reply/i });
    await user.click(hideBtn);
    expect(screen.queryByText('Nested branch child reply')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Show 1 reply/i })).toBeInTheDocument();

    // Type an unsent inline reply draft
    const replyInput = screen.getByRole('combobox', { name: /Reply to @op/i });
    fireEvent.change(replyInput, {
      target: { value: '@op@solarium.demo Draft reply that must survive bumpTimeline' },
    });
    expect(replyInput).toHaveValue('@op@solarium.demo Draft reply that must survive bumpTimeline');

    // Switch to Unroll mode
    await user.click(screen.getByRole('button', { name: /^Unroll/i }));
    expect(screen.getByRole('button', { name: /^Unroll/i })).toHaveAttribute('aria-pressed', 'true');

    const initialFetches = getStatusSpy.mock.calls.length;

    // Trigger unrelated global timeline bumps (simulating RightRail / SettingsFiltersPanel / SettingsModerationPanel)
    act(() => {
      appActions!.bumpTimeline();
      appActions!.bumpTimeline();
    });

    // Thread must NOT reload or reset draft / unroll mode / collapsed branch
    expect(getStatusSpy.mock.calls.length).toBe(initialFetches);
    expect(screen.getByRole('button', { name: /^Unroll/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('combobox', { name: /Reply to @op/i })).toHaveValue(
      '@op@solarium.demo Draft reply that must survive bumpTimeline',
    );

    // Switch back to Tree mode and confirm collapsed branch is still collapsed
    await user.click(screen.getByRole('button', { name: /^Thread$/i }));
    expect(screen.getByRole('button', { name: /Show 1 reply/i })).toBeInTheDocument();
    expect(screen.queryByText('Nested branch child reply')).not.toBeInTheDocument();

    // Manual refresh button still fetches on demand
    await user.click(screen.getByRole('button', { name: /Refresh thread/i }));
    await waitFor(() => {
      expect(getStatusSpy.mock.calls.length).toBe(initialFetches + 1);
    });
  });

  it('exits ThreadContent cleanly when the focused post is deleted in both page and inspector variants', async () => {
    const user = userEvent.setup();
    const me = makeAccount('acc-me', 'elena');
    const focused = makeStatus('st-focused-own', me, 'My focused post to delete');

    vi.spyOn(DemoMastodonClient.prototype, 'verifyCredentials').mockResolvedValue({
      ...me,
      source: { privacy: 'public', sensitive: false, language: 'en', note: '', fields: [] },
    });
    vi.spyOn(DemoMastodonClient.prototype, 'getStatus').mockResolvedValue(focused);
    vi.spyOn(DemoMastodonClient.prototype, 'getStatusContext').mockResolvedValue({
      ancestors: [],
      descendants: [],
    });
    vi.spyOn(DemoMastodonClient.prototype, 'deleteStatus').mockResolvedValue(focused);

    // 1. Page variant -> calls onBack, no error state
    const onBack = vi.fn();
    const { unmount } = render(
      <AppProvider>
        <ThreadContent statusId="st-focused-own" variant="page" onBack={onBack} />
        <ConfirmDialog />
      </AppProvider>,
    );

    expect(await screen.findByText('My focused post to delete')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /More post actions/i }));
    await user.click(await screen.findByRole('menuitem', { name: /^Delete post$/i }));
    await user.click(await screen.findByRole('button', { name: /^Delete post$/i }));

    await waitFor(() => {
      expect(onBack).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText(/Unable to load thread/i)).not.toBeInTheDocument();
    unmount();

    // 2. Inspector variant -> closes inspector drawer, no error state
    let latestInspector: ReturnType<typeof useAppOverlays>['inspector'] = null;
    let appActions: ReturnType<typeof useAppActions> | null = null;

    render(
      <AppProvider>
        <ActionsHarness onReady={(a) => (appActions = a)} />
        <InspectorProbe onInspector={(i) => (latestInspector = i)} />
        <ContextualInspector />
        <ConfirmDialog />
      </AppProvider>,
    );

    await waitFor(() => expect(appActions).not.toBeNull());
    act(() => {
      appActions!.openInspector({ kind: 'thread', statusId: 'st-focused-own' });
    });

    expect(await screen.findByText('My focused post to delete')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /More post actions/i }));
    await user.click(await screen.findByRole('menuitem', { name: /^Delete post$/i }));
    await user.click(await screen.findByRole('button', { name: /^Delete post$/i }));

    await waitFor(() => {
      expect(latestInspector).toBeNull();
    });
    expect(screen.queryByText(/Unable to load thread/i)).not.toBeInTheDocument();
  });

  it('removes a deleted descendant in place without clearing the inline reply draft', async () => {
    const user = userEvent.setup();
    const me = makeAccount('acc-me', 'elena');
    const other = makeAccount('acc-other', 'other');
    const focused = makeStatus('st-parent', other, 'Parent post stays open');
    const myReply = makeStatus('st-my-reply', me, 'Descendant reply to delete', {
      in_reply_to_id: 'st-parent',
    });

    vi.spyOn(DemoMastodonClient.prototype, 'verifyCredentials').mockResolvedValue({
      ...me,
      source: { privacy: 'public', sensitive: false, language: 'en', note: '', fields: [] },
    });
    vi.spyOn(DemoMastodonClient.prototype, 'getStatus').mockResolvedValue(focused);
    vi.spyOn(DemoMastodonClient.prototype, 'getStatusContext').mockResolvedValue({
      ancestors: [],
      descendants: [myReply],
    });
    vi.spyOn(DemoMastodonClient.prototype, 'deleteStatus').mockResolvedValue(myReply);

    const onBack = vi.fn();
    render(
      <AppProvider>
        <ThreadContent statusId="st-parent" variant="page" onBack={onBack} />
        <ConfirmDialog />
      </AppProvider>,
    );

    expect(await screen.findByText('Descendant reply to delete')).toBeInTheDocument();

    const replyInput = screen.getByRole('combobox', { name: /Reply to @other/i });
    fireEvent.change(replyInput, {
      target: { value: '@other@solarium.demo Keep my draft intact' },
    });

    // Open menu on the descendant card (second article)
    const articles = screen.getAllByRole('article');
    await user.click(within(articles[1]).getByRole('button', { name: /More post actions/i }));
    await user.click(await screen.findByRole('menuitem', { name: /^Delete post$/i }));
    await user.click(await screen.findByRole('button', { name: /^Delete post$/i }));

    await waitFor(() => {
      expect(screen.queryByText('Descendant reply to delete')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Parent post stays open')).toBeInTheDocument();
    expect(onBack).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: /Reply to @other/i })).toHaveValue(
      '@other@solarium.demo Keep my draft intact',
    );
  });

  it('persists ancestor/descendant favourite state when toggling between tree and unroll modes', async () => {
    const user = userEvent.setup();
    const author = makeAccount('acc-author', 'author');
    const focused = makeStatus('st-main', author, 'First post in author thread');
    const descendant = makeStatus('st-part-2', author, 'Second post in author thread', {
      in_reply_to_id: 'st-main',
      favourites_count: 2,
      favourited: false,
    });

    vi.spyOn(DemoMastodonClient.prototype, 'getStatus').mockResolvedValue(focused);
    vi.spyOn(DemoMastodonClient.prototype, 'getStatusContext').mockResolvedValue({
      ancestors: [],
      descendants: [descendant],
    });
    vi.spyOn(DemoMastodonClient.prototype, 'favouriteStatus').mockResolvedValue({
      ...descendant,
      favourited: true,
      favourites_count: 3,
    });

    render(
      <AppProvider>
        <ThreadContent statusId="st-main" variant="page" onBack={vi.fn()} />
      </AppProvider>,
    );

    expect(await screen.findByText('Second post in author thread')).toBeInTheDocument();
    const articles = screen.getAllByRole('article');
    const favBtn = within(articles[1]).getByRole('button', { name: /Favorite/i });
    await user.click(favBtn);

    await waitFor(() => {
      expect(favBtn).toHaveAttribute('aria-pressed', 'true');
    });

    // Toggle to Unroll mode and back to Tree mode
    await user.click(screen.getByRole('button', { name: /^Unroll/i }));
    await user.click(screen.getByRole('button', { name: /^Thread$/i }));

    const refreshedArticles = screen.getAllByRole('article');
    const refreshedFavBtn = within(refreshedArticles[1]).getByRole('button', { name: /Favorite/i });
    expect(refreshedFavBtn).toHaveAttribute('aria-pressed', 'true');
    expect(refreshedFavBtn).toHaveTextContent('3');
  });

  it('propagates accountHidden immediately across mounted ExploreView, SearchView, ProfileView, and ContextualInspector and clears timelineCache', async () => {
    const user = userEvent.setup();
    const noisy = makeAccount('acc-noisy', 'noisy');
    const booster = makeAccount('acc-booster', 'booster');
    const friendly = makeAccount('acc-friendly', 'friendly');

    const noisyPost = makeStatus('st-noisy-1', noisy, 'Noisy direct post');
    const boostedNoisyPost = makeStatus('st-boost-1', booster, '', {
      reblog: makeStatus('st-noisy-2', noisy, 'Noisy boosted post'),
    });
    const friendlyPost = makeStatus('st-friendly-1', friendly, 'Friendly post remains');

    vi.spyOn(DemoMastodonClient.prototype, 'getTrendingStatuses').mockResolvedValue([
      noisyPost,
      boostedNoisyPost,
      friendlyPost,
    ]);
    vi.spyOn(DemoMastodonClient.prototype, 'search').mockResolvedValue({
      accounts: [],
      statuses: [noisyPost, boostedNoisyPost, friendlyPost],
      hashtags: [],
    });
    vi.spyOn(DemoMastodonClient.prototype, 'getAccount').mockResolvedValue(booster);
    vi.spyOn(DemoMastodonClient.prototype, 'getRelationships').mockResolvedValue([
      {
        id: booster.id,
        following: false,
        showing_reblogs: true,
        notifying: false,
        followed_by: false,
        blocking: false,
        blocked_by: false,
        muting: false,
        muting_notifications: false,
        requested: false,
        requested_by: false,
        domain_blocking: false,
        endorsed: false,
        note: '',
      },
    ]);
    vi.spyOn(DemoMastodonClient.prototype, 'getAccountStatuses').mockImplementation(
      async (_id, opts) => (opts?.pinned ? [] : [boostedNoisyPost, friendlyPost]),
    );
    vi.spyOn(DemoMastodonClient.prototype, 'muteAccount').mockResolvedValue({
      id: noisy.id,
      following: false,
      showing_reblogs: true,
      notifying: false,
      followed_by: false,
      blocking: false,
      blocked_by: false,
      muting: true,
      muting_notifications: true,
      requested: false,
      requested_by: false,
      domain_blocking: false,
      endorsed: false,
      note: '',
    });

    let appActions: ReturnType<typeof useAppActions> | null = null;

    render(
      <AppProvider>
        <ActionsHarness onReady={(a) => (appActions = a)} />
        <div data-testid="explore-host">
          <ExploreView />
        </div>
        <div data-testid="search-host">
          <SearchView query="noisy" tab="posts" />
        </div>
        <div data-testid="profile-host">
          <ProfileView accountId={booster.id} />
        </div>
        <div data-testid="inspector-host">
          <ContextualInspector />
        </div>
        <ConfirmDialog />
      </AppProvider>,
    );

    await waitFor(() => expect(appActions).not.toBeNull());

    // Open profile inspector side-by-side and seed timelineCache to verify clearing
    act(() => {
      appActions!.timelineCache.set('test-home-key', {
        timelineVersion: 0,
        savedAt: Date.now(),
        pages: [[noisyPost, friendlyPost]],
        nextMaxId: null,
        queuedNew: [],
        kbdSelectedId: null,
      });
      appActions!.openInspector({ kind: 'profile', accountId: booster.id });
    });

    const exploreHost = screen.getByTestId('explore-host');
    const searchHost = screen.getByTestId('search-host');
    const profileHost = screen.getByTestId('profile-host');
    const inspectorHost = screen.getByTestId('inspector-host');

    expect(await within(exploreHost).findByText('Noisy direct post')).toBeInTheDocument();
    expect(await within(exploreHost).findByText('Noisy boosted post')).toBeInTheDocument();
    expect(await within(searchHost).findByText('Noisy direct post')).toBeInTheDocument();
    expect(await within(profileHost).findByText('Noisy boosted post')).toBeInTheDocument();
    expect(await within(inspectorHost).findByText('Noisy boosted post')).toBeInTheDocument();

    // Mute @noisy from ExploreView's first StatusCard
    const exploreArticles = within(exploreHost).getAllByRole('article');
    await user.click(within(exploreArticles[0]).getByRole('button', { name: /More post actions/i }));
    await user.click(await screen.findByRole('menuitem', { name: /Mute @noisy/i }));

    // Both direct and boosted posts by @noisy disappear immediately across ALL mounted views
    await waitFor(() => {
      expect(within(exploreHost).queryByText('Noisy direct post')).not.toBeInTheDocument();
      expect(within(exploreHost).queryByText('Noisy boosted post')).not.toBeInTheDocument();
      expect(within(searchHost).queryByText('Noisy direct post')).not.toBeInTheDocument();
      expect(within(searchHost).queryByText('Noisy boosted post')).not.toBeInTheDocument();
      expect(within(profileHost).queryByText('Noisy boosted post')).not.toBeInTheDocument();
      expect(within(inspectorHost).queryByText('Noisy boosted post')).not.toBeInTheDocument();
    });

    // Friendly posts stay visible in every view
    expect(within(exploreHost).getByText('Friendly post remains')).toBeInTheDocument();
    expect(within(searchHost).getByText('Friendly post remains')).toBeInTheDocument();
    expect(within(profileHost).getByText('Friendly post remains')).toBeInTheDocument();
    expect(within(inspectorHost).getByText('Friendly post remains')).toBeInTheDocument();

    // timelineCache was cleared when accountHidden fired
    expect(appActions!.timelineCache.get('test-home-key', 0)).toBeUndefined();
  });

  it('filters muted and blocked authors (direct and boosted posts) from DemoMastodonClient timelines', async () => {
    const demo = new DemoMastodonClient();
    const initialHome = await demo.getTimeline('home');
    const boostedAuthorId = initialHome.find((s) => s.reblog)?.reblog?.account.id;
    expect(boostedAuthorId).toBeTruthy();

    await demo.muteAccount(boostedAuthorId!, true);
    const afterMute = await demo.getTimeline('home');
    expect(
      afterMute.some(
        (s) => s.account.id === boostedAuthorId || s.reblog?.account.id === boostedAuthorId,
      ),
    ).toBe(false);

    await demo.muteAccount(boostedAuthorId!, false);
    const afterUnmute = await demo.getTimeline('home');
    expect(
      afterUnmute.some(
        (s) => s.account.id === boostedAuthorId || s.reblog?.account.id === boostedAuthorId,
      ),
    ).toBe(true);

    await demo.blockAccount(boostedAuthorId!, true);
    const afterBlock = await demo.getTimeline('home');
    expect(
      afterBlock.some(
        (s) => s.account.id === boostedAuthorId || s.reblog?.account.id === boostedAuthorId,
      ),
    ).toBe(false);
  });
});
