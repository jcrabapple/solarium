import React, { useLayoutEffect, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  Account,
  Collection,
  FilterV2,
  List,
  MutedAccount,
  Relationship,
  ScheduledStatus,
  Status,
  Tag,
} from '../api/types';
import type { IMastodonClient } from '../api/client';
import { detectCapabilities } from '../api/capabilities';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { capturePendingDialogTrigger, useDialogFocusTrap } from '../utils/useDialogFocusTrap';

const mockUseApp = vi.fn();
const mockUseAppCore = vi.fn();
const mockUseAppActions = vi.fn();
const mockUseAppOverlays = vi.fn();
const mockListDrafts = vi.fn();

vi.mock('../state/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../state/AppContext')>();
  return {
    ...actual,
    useApp: () => mockUseApp(),
    useAppCore: () => mockUseAppCore(),
    useAppSession: () => mockUseAppCore(),
    useAppDirectory: () => mockUseAppCore(),
    useAppPrefs: () => mockUseAppCore(),
    useAppNavigation: () => mockUseAppCore(),
    useAppActions: () => mockUseAppActions(),
    useAppOverlays: () => mockUseAppOverlays(),
    useAppInspector: () => mockUseAppOverlays(),
    useAppDrawers: () => mockUseAppOverlays(),
    useAppDraftCount: () => mockUseAppOverlays(),
    useAppModals: () => mockUseAppOverlays(),
  };
});

vi.mock('../utils/drafts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/drafts')>();
  return {
    ...actual,
    listDrafts: (...args: Parameters<typeof actual.listDrafts>) => mockListDrafts(...args),
  };
});

import { TopicsView } from '../components/TopicsView';
import { SettingsModerationPanel } from '../components/SettingsModerationPanel';
import { ListsView } from '../components/ListsView';
import { ProfileFollowingActions } from '../components/ProfileRelationshipExtras';
import { ScheduledPostsModal } from '../components/ScheduledPostsModal';
import { DraftsModal } from '../components/DraftsModal';
import { SettingsFiltersPanel } from '../components/SettingsFiltersPanel';
import { CollectionsView } from '../components/CollectionsView';

const BASE_PREFS = {
  theme: 'sunroom' as const,
  accent: 'terracotta' as const,
  fontScale: 'md' as const,
  groupBoosts: true,
  hideBoosts: false,
  hideReplies: false,
  onlyMedia: false,
  reduceMotion: false,
  followSystemMotion: false,
  enableKeyboardShortcuts: true,
  requireAltReminder: true,
  alwaysShowAltText: false,
  autoExpandCW: false,
  confirmBeforeBoost: false,
  defaultBoostVisibility: 'public' as const,
  translationTargetLang: 'en',
  alwaysOfferTranslate: false,
  timeFormat: 'relative' as const,
  streamingEnabled: false,
  newPostsBehavior: 'bar' as const,
  infiniteScroll: false,
  autoplayGifs: true,
  defaultNotifTab: 'all' as const,
  defaultMuteDuration: 0,
  defaultMuteNotifications: true,
  pinTrending: true,
  fediscrobbleEnabled: false,
  fediscrobbleShowOnPosts: false,
  fediscrobbleOriginalPostsOnly: true,
  fediscrobbleShowOnProfiles: false,
  fediscrobbleShowArtwork: false,
  fediscrobbleRequireVerified: true,
  fediscrobbleFollowingOnly: false,
};

function makeAccount(id: string, username: string, displayName: string): Account {
  return {
    id,
    username,
    acct: `${username}@example.social`,
    display_name: displayName,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '<p>Bio</p>',
    url: `https://example.social/@${username}`,
    avatar: 'https://example.social/avatar.png',
    avatar_static: 'https://example.social/avatar.png',
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 5,
    statuses_count: 3,
    emojis: [],
    fields: [],
  };
}

function makeStatus(id: string, account: Account, content: string, tags: Tag[] = []): Status {
  return {
    id,
    created_at: '2026-12-01T12:00:00Z',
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
    content,
    reblog: null,
    account,
    media_attachments: [],
    mentions: [],
    tags,
    emojis: [],
    card: null,
    poll: null,
  };
}

function makeRelationship(id: string, overrides: Partial<Relationship> = {}): Relationship {
  return {
    id,
    following: true,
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
    ...overrides,
  };
}

function setupAppMocks(
  client: Partial<IMastodonClient>,
  overrides: Record<string, unknown> = {},
) {
  const announce = vi.fn();
  const navigate = vi.fn();
  const currentAccount = {
    ...makeAccount('me', 'viewer', 'Viewer'),
    source: { privacy: 'public' as const, sensitive: false, language: 'en', note: '', fields: [] },
  };
  const shared = {
    client: {
      isAuthenticated: true,
      instance: 'example.social',
      ...client,
    } as IMastodonClient,
    activeSession: {
      id: 'oauth:example.social:me',
      instance: 'example.social',
      accessToken: 'tok',
      mode: 'oauth' as const,
    },
    capabilities: detectCapabilities({
      domain: 'example.social',
      title: 'Example',
      version: '5.0.0',
      description: '',
      api_versions: { mastodon: 12 },
    }),
    capabilitiesReady: true,
    instanceInfo: { domain: 'example.social', title: 'Example', version: '5.0.0', description: '' },
    currentAccount,
    prefs: BASE_PREFS,
    lists: [] as List[],
    collections: [] as Collection[],
    route: { view: 'topics' as const },
    timelineVersion: 0,
    navigate,
    openInspector: vi.fn(),
    closeInspector: vi.fn(),
    openComposer: vi.fn(),
    refreshLists: vi.fn().mockResolvedValue(undefined),
    refreshCollections: vi.fn().mockResolvedValue(undefined),
    bumpTimeline: vi.fn(),
    announce,
    confirm: vi.fn().mockResolvedValue(true),
    confirmDialog: null,
    scheduledModalOpen: true,
    setScheduledModalOpen: vi.fn(),
    draftsModalOpen: true,
    setDraftsModalOpen: vi.fn(),
    ...overrides,
  };

  mockUseApp.mockReturnValue(shared);
  mockUseAppCore.mockReturnValue(shared);
  mockUseAppActions.mockReturnValue(shared);
  mockUseAppOverlays.mockReturnValue(shared);

  return { announce, navigate, shared };
}

describe('Scoped ErrorBoundary variants (panel, modal, root)', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('panel variant isolates crash, remounts on Try again, resets on resetKeys change, and navigates via SPA on Return to Home', async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    const onReturnHome = vi.fn();
    let shouldThrow = true;

    const FlakyPanel: React.FC = () => {
      if (shouldThrow) throw new Error('Simulated panel crash');
      return <div>Panel recovered cleanly</div>;
    };

    const Harness: React.FC = () => {
      const [routeKey, setRouteKey] = useState('/topics');
      const [draft, setDraft] = useState('My unsaved draft text');

      return (
        <div>
          <button type="button" onClick={() => setRouteKey('/explore')}>
            Switch route
          </button>
          <textarea
            aria-label="Quick compose"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <ErrorBoundary
            variant="panel"
            title="Topics could not load"
            description="We couldn’t display Topics right now. Your drafts and other views are unaffected."
            resetKeys={[routeKey]}
            onReset={onReset}
            onReturnHome={() => {
              onReturnHome();
              setRouteKey('/');
            }}
          >
            <FlakyPanel />
          </ErrorBoundary>
        </div>
      );
    };

    render(<Harness />);

    // Scoped error renders while Quick Compose draft stays intact and interactive
    expect(screen.getByRole('alert')).toHaveTextContent('Topics could not load');
    const compose = screen.getByLabelText('Quick compose') as HTMLTextAreaElement;
    expect(compose.value).toBe('My unsaved draft text');
    await user.type(compose, ' — still typing!');
    expect(compose.value).toBe('My unsaved draft text — still typing!');

    // Try again invokes onReset and remounts child
    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: /Try again/i }));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Panel recovered cleanly')).toBeInTheDocument();

    // Crash again and verify Return to Home uses SPA callback
    shouldThrow = true;
    await user.click(screen.getByRole('button', { name: 'Switch route' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Topics could not load');

    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: /Return to Home/i }));
    expect(onReturnHome).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Panel recovered cleanly')).toBeInTheDocument();
  });

  it('modal variant isolates modal crash, supports Close + Escape, and resets when reopened', async () => {
    const user = userEvent.setup();
    let shouldThrow = true;

    const BrokenModal: React.FC = () => {
      if (shouldThrow) throw new Error('Modal render crash');
      return <div role="dialog">Healthy modal content</div>;
    };

    const ModalHarness: React.FC = () => {
      const [open, setOpen] = useState(true);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Reopen modal
          </button>
          {open && (
            <ErrorBoundary
              variant="modal"
              title="Drafts could not load"
              resetKeys={[open]}
              onClose={() => setOpen(false)}
            >
              <BrokenModal />
            </ErrorBoundary>
          )}
        </div>
      );
    };

    render(<ModalHarness />);
    expect(screen.getByRole('alert')).toHaveTextContent('Drafts could not load');

    // Escape closes the crashed modal
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alert')).toBeNull();

    // Reopening after fix resets the boundary automatically
    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: 'Reopen modal' }));
    expect(screen.getByText('Healthy modal content')).toBeInTheDocument();
  });

  it('modal variant moves focus to Try again, traps Tab/Shift+Tab, and restores trigger focus on Escape', async () => {
    const user = userEvent.setup();

    const AlwaysBrokenModal: React.FC = () => {
      throw new Error('Modal render crash');
    };

    const FocusModalHarness: React.FC = () => {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open drafts
          </button>
          {open && (
            <ErrorBoundary
              variant="modal"
              title="Drafts could not load"
              resetKeys={[open]}
              onClose={() => setOpen(false)}
            >
              <AlwaysBrokenModal />
            </ErrorBoundary>
          )}
        </div>
      );
    };

    render(<FocusModalHarness />);

    const triggerBtn = screen.getByRole('button', { name: 'Open drafts' });
    await user.click(triggerBtn);

    const dialog = screen.getByRole('dialog');
    const closeIconBtn = within(dialog).getByRole('button', { name: 'Close dialog' });
    const tryAgainBtn = within(dialog).getByRole('button', { name: /Try again/i });
    const closeBtn = within(dialog).getByRole('button', { name: 'Close' });

    // Initial focus lands on Try again
    await waitFor(() => expect(tryAgainBtn).toHaveFocus());

    // Tab advances to Close, then wraps to Close dialog
    await user.tab();
    expect(closeBtn).toHaveFocus();
    await user.tab();
    expect(closeIconBtn).toHaveFocus();

    // Shift+Tab from first control wraps back to Close
    await user.tab({ shift: true });
    expect(closeBtn).toHaveFocus();

    // Escape dismisses the modal error fallback and restores focus to the trigger
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(triggerBtn).toHaveFocus();
  });

  it('modal variant consumes pendingChainedRootTrigger over an inert background and preserves it across Try again', async () => {
    const user = userEvent.setup();
    let shouldThrow = true;

    const RecoveredModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
      const cardRef = useRef<HTMLDivElement>(null);
      useDialogFocusTrap(true, cardRef);
      return (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Recovered modal">
          <div ref={cardRef} className="modal-card" tabIndex={-1}>
            <button type="button" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      );
    };

    const FlakyModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
      if (shouldThrow) throw new Error('Lazy modal crash');
      return <RecoveredModal onClose={onClose} />;
    };

    const InertShellHarness: React.FC = () => {
      const [open, setOpen] = useState(false);
      const shellRef = useRef<HTMLDivElement>(null);

      useLayoutEffect(() => {
        const shell = shellRef.current;
        if (!shell) return;
        if (open) {
          capturePendingDialogTrigger(document.activeElement);
          shell.inert = true;
          shell.setAttribute('inert', '');
          // Simulate browser blurring activeElement when its ancestor becomes inert
          (document.activeElement as HTMLElement | null)?.blur();
        } else {
          shell.inert = false;
          shell.removeAttribute('inert');
        }
        return () => {
          shell.inert = false;
          shell.removeAttribute('inert');
        };
      }, [open]);

      return (
        <div>
          <div ref={shellRef}>
            <button type="button" onClick={() => setOpen(true)}>
              Open composer
            </button>
          </div>
          {open && (
            <ErrorBoundary
              variant="modal"
              title="Composer could not load"
              resetKeys={[open]}
              onClose={() => setOpen(false)}
            >
              <FlakyModal onClose={() => setOpen(false)} />
            </ErrorBoundary>
          )}
        </div>
      );
    };

    render(<InertShellHarness />);

    const triggerBtn = screen.getByRole('button', { name: 'Open composer' });

    // 1. Open -> crashes -> close via Close button restores captured pending trigger
    await user.click(triggerBtn);
    const tryAgainBtn = screen.getByRole('button', { name: /Try again/i });
    await waitFor(() => expect(tryAgainBtn).toHaveFocus());

    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(triggerBtn).toHaveFocus();

    // 2. Open -> crashes -> click Try again while background remains inert -> recovered modal inherits trigger
    await user.click(triggerBtn);
    const retryBtn = screen.getByRole('button', { name: /Try again/i });
    await waitFor(() => expect(retryBtn).toHaveFocus());

    shouldThrow = false;
    await user.click(retryBtn);

    const doneBtn = await screen.findByRole('button', { name: 'Done' });
    await waitFor(() => expect(doneBtn).toHaveFocus());

    await user.click(doneBtn);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(triggerBtn).toHaveFocus();
  });
});

describe('Inline retry states across secondary views and modals', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('TopicsView renders ViewErrorState with Retry and hides empty-state copy when getFollowedTags rejects', async () => {
    const user = userEvent.setup();
    const acc = makeAccount('acc-1', 'elena', 'Elena Rostova');
    const tag: Tag = { name: 'photography', url: 'https://example.social/tags/photography' };
    const status = makeStatus('st-1', acc, '<p>Golden hour #photography</p>', [tag]);

    const getFollowedTags = vi
      .fn()
      .mockRejectedValueOnce(new Error('Followed tags service unavailable'))
      .mockResolvedValueOnce([tag]);
    const getTopicsTimeline = vi.fn().mockResolvedValue([status]);

    setupAppMocks({ getFollowedTags, getTopicsTimeline });

    render(<TopicsView />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Topics could not load');
    expect(alert).toHaveTextContent('Followed tags service unavailable');
    expect(screen.queryByText(/You aren’t following any hashtags yet\./i)).toBeNull();

    await user.click(screen.getByRole('button', { name: /Retry/i }));

    expect(await screen.findByText(/Golden hour/i)).toBeInTheDocument();
    expect(getFollowedTags).toHaveBeenCalledTimes(2);
  });

  it('SettingsModerationPanel isolates failures per section with Promise.allSettled and preserves items on pagination error', async () => {
    const user = userEvent.setup();
    const mutedAcc: MutedAccount = { ...makeAccount('m-1', 'quiet', 'Quiet User') };
    const mutedAcc2: MutedAccount = { ...makeAccount('m-2', 'quiet2', 'Second Muted') };
    const blockedAcc = makeAccount('b-1', 'spam', 'Spam Bot');

    const getMutes = vi
      .fn()
      .mockResolvedValueOnce({ items: [mutedAcc], nextMaxId: 'cursor-1' })
      .mockRejectedValueOnce(new Error('Pagination timeout'))
      .mockResolvedValueOnce({ items: [mutedAcc2], nextMaxId: null });

    const getBlocks = vi
      .fn()
      .mockRejectedValueOnce(new Error('Blocks endpoint unavailable'))
      .mockResolvedValueOnce({ items: [blockedAcc], nextMaxId: null });

    const getDomainBlocks = vi.fn().mockResolvedValue({ items: ['bad.example'], nextMaxId: null });

    setupAppMocks({ getMutes, getBlocks, getDomainBlocks });

    render(<SettingsModerationPanel />);

    // Healthy Muted Accounts & Blocked Domains render; failed Blocked Accounts renders inline Retry without empty-state copy
    expect(await screen.findByText('Quiet User')).toBeInTheDocument();
    expect(screen.getByText('bad.example')).toBeInTheDocument();

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Blocks endpoint unavailable');
    expect(screen.queryByText('No blocked accounts.')).toBeNull();

    // Retry Blocked Accounts recovers cleanly
    await user.click(within(alert).getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Spam Bot')).toBeInTheDocument();

    // Pagination failure in Muted Accounts keeps existing Quiet User visible and shows inline Retry
    await user.click(screen.getByRole('button', { name: /Load more muted accounts/i }));
    const moreAlert = await screen.findByRole('alert');
    expect(moreAlert).toHaveTextContent('Pagination timeout');
    expect(screen.getByText('Quiet User')).toBeInTheDocument();

    // Retrying pagination appends Second Muted
    await user.click(within(moreAlert).getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Second Muted')).toBeInTheDocument();
  });

  it('ListsView renders inline Retry for getListAccounts failure and debounces + guards stale/error searchAccounts', async () => {
    const user = userEvent.setup();
    const list: List = { id: 'list-1', title: 'Designers', replies_policy: 'list', exclusive: false };
    const member = makeAccount('u-1', 'samira', 'Samira Osei');
    const searchMatch = makeAccount('u-2', 'nora', 'Nora Chen');

    const getListAccounts = vi
      .fn()
      .mockRejectedValueOnce(new Error('Could not load members'))
      .mockResolvedValueOnce([member]);

    let resolveFirstSearch: ((val: Account[]) => void) | null = null;
    const searchAccounts = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Account[]>((resolve) => {
            resolveFirstSearch = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error('Search failed'))
      .mockResolvedValueOnce([searchMatch]);

    setupAppMocks(
      { getListAccounts, searchAccounts, getCollections: vi.fn().mockResolvedValue([]) },
      { lists: [list] },
    );

    render(<ListsView />);

    await user.click(screen.getByRole('button', { name: /Manage members of Designers/i }));

    // Initial getListAccounts error shows ViewErrorState instead of empty state
    const membersAlert = await screen.findByRole('alert');
    expect(membersAlert).toHaveTextContent('Could not load members');
    expect(screen.queryByText(/No accounts in this list yet/i)).toBeNull();

    // Retry recovers members list
    await user.click(within(membersAlert).getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Samira Osei')).toBeInTheDocument();

    // Search input: trigger first slow request, then second failing request; stale first response must not overwrite error
    const searchInput = screen.getByLabelText(/Add account to Designers/i);
    fireEvent.change(searchInput, { target: { value: 'old' } });
    await waitFor(() => expect(searchAccounts).toHaveBeenCalledTimes(1));

    fireEvent.change(searchInput, { target: { value: 'nora' } });
    const searchAlert = await screen.findByRole('alert');
    expect(searchAlert).toHaveTextContent('Search failed');

    // Resolving stale first search must not clear error or inject stale result
    await act(async () => {
      resolveFirstSearch?.([makeAccount('stale-1', 'stale', 'Stale User')]);
    });
    expect(screen.queryByText('Stale User')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('Search failed');

    // Retry search succeeds
    await user.click(within(searchAlert).getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Nora Chen')).toBeInTheDocument();
  });

  it('ProfileFollowingActions renders inline Retry instead of empty checkboxes when getAccountLists rejects', async () => {
    const user = userEvent.setup();
    const account = makeAccount('acc-5', 'elena', 'Elena Rostova');
    const list: List = { id: 'list-9', title: 'Close Friends', replies_policy: 'list', exclusive: false };
    const getAccountLists = vi
      .fn()
      .mockRejectedValueOnce(new Error('Lists membership lookup failed'))
      .mockResolvedValueOnce([list]);

    setupAppMocks({ getAccountLists }, { lists: [list] });

    render(
      <ProfileFollowingActions
        account={account}
        rel={makeRelationship(account.id)}
        onRelChange={vi.fn()}
        showLabels
      />,
    );

    await user.click(screen.getByRole('button', { name: /Manage lists for @elena/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Lists membership lookup failed');
    expect(screen.queryByRole('checkbox', { name: /Close Friends/i })).toBeNull();

    await user.click(within(alert).getByRole('button', { name: /Retry/i }));
    const checkbox = await screen.findByRole('checkbox', { name: /Close Friends/i });
    expect(checkbox).toBeChecked();
  });

  it('ScheduledPostsModal renders inline Retry instead of empty state when getScheduledStatuses rejects', async () => {
    const user = userEvent.setup();
    const scheduled: ScheduledStatus = {
      id: 'sched-1',
      scheduled_at: '2027-01-01T12:00:00Z',
      params: { text: 'Scheduled launch post', visibility: 'public' },
      media_attachments: [],
    };
    const getScheduledStatuses = vi
      .fn()
      .mockRejectedValueOnce(new Error('Scheduled posts unavailable'))
      .mockResolvedValueOnce({ items: [scheduled], nextMaxId: null });

    setupAppMocks({ getScheduledStatuses }, { scheduledModalOpen: true });

    render(<ScheduledPostsModal />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Scheduled posts unavailable');
    expect(screen.queryByText(/No scheduled posts queued/i)).toBeNull();

    await user.click(within(alert).getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Scheduled launch post')).toBeInTheDocument();
  });

  it('DraftsModal renders inline Retry instead of empty state when listDrafts rejects', async () => {
    const user = userEvent.setup();
    mockListDrafts
      .mockRejectedValueOnce(new Error('IndexedDB unavailable'))
      .mockResolvedValueOnce([
        {
          id: 'draft-1',
          sessionId: 'oauth:example.social:me',
          surface: 'composer',
          text: 'Recovered local draft',
          spoilerText: '',
          showCW: false,
          visibility: 'public',
          language: 'en',
          sensitive: false,
          quotePolicy: 'public',
          media: [],
          poll: null,
          scheduleOpen: false,
          scheduledAt: '',
          updatedAt: Date.now(),
        },
      ]);

    setupAppMocks({}, { draftsModalOpen: true });

    render(<DraftsModal />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('IndexedDB unavailable');
    expect(screen.queryByText(/No saved drafts for this account/i)).toBeNull();

    await user.click(within(alert).getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Recovered local draft')).toBeInTheDocument();
  });

  it('SettingsFiltersPanel renders inline Retry instead of empty state when getFilters rejects', async () => {
    const user = userEvent.setup();
    const filter: FilterV2 = {
      id: 'flt-1',
      title: 'Spoilers',
      context: ['home'],
      filter_action: 'warn',
      expires_at: null,
      keywords: [{ id: 'kw-1', keyword: 'finale', whole_word: true }],
      statuses: [],
    };
    const getFilters = vi
      .fn()
      .mockRejectedValueOnce(new Error('Filters endpoint failed'))
      .mockResolvedValueOnce([filter]);

    setupAppMocks({ getFilters });

    render(<SettingsFiltersPanel />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Filters endpoint failed');
    expect(screen.queryByText(/No content filters configured yet/i)).toBeNull();

    await user.click(within(alert).getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Spoilers')).toBeInTheDocument();
  });

  it('CollectionsView renders inline Retry instead of empty state when getCollections rejects', async () => {
    const user = userEvent.setup();
    const col: Collection = {
      id: 'col-1',
      name: 'Design Systems',
      description: 'Curated UI engineers',
      created_at: '2026-01-01T00:00:00Z',
      item_count: 4,
    };
    const getCollections = vi
      .fn()
      .mockRejectedValueOnce(new Error('Collections API failed'))
      .mockResolvedValueOnce([col]);

    setupAppMocks({ getCollections });

    render(<CollectionsView />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Collections API failed');
    expect(screen.queryByText(/No collections yet/i)).toBeNull();

    await user.click(within(alert).getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Design Systems')).toBeInTheDocument();
  });
});
