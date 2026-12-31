import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { CollectionsView } from '../components/CollectionsView';
import { DraftsModal } from '../components/DraftsModal';
import { GuestInteractionModal } from '../components/GuestInteractionModal';
import { ScheduledPostsModal } from '../components/ScheduledPostsModal';
import { SettingsFiltersPanel } from '../components/SettingsFiltersPanel';
import { ShortcutsModal } from '../components/ShortcutsModal';
import type { Collection, FilterV2, ScheduledStatus, Status } from '../api/types';
import {
  CONTENT_WARNING_PREFIX,
  FILTER_ACTION_OPTIONS,
  FILTER_CONTEXT_OPTIONS,
  formatContentWarning,
  formatEnumFallback,
  formatFilterAction,
  formatFilterContext,
  formatFilterContexts,
  formatScheduledTimestamp,
  formatVisibilityBadge,
} from '../utils/labels';
import { formatFullDate } from '../utils/html';
import { deleteDraftsForSession, saveDraft, type DraftRecord } from '../utils/drafts';

const mockUseAppCore = vi.fn();
const mockUseAppActions = vi.fn();
const mockUseAppOverlays = vi.fn();

vi.mock('../state/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../state/AppContext')>();
  return {
    ...actual,
    useAppCore: (...args: unknown[]) =>
      mockUseAppCore.getMockImplementation() ? mockUseAppCore(...args) : actual.useAppCore(),
    useAppSession: (...args: unknown[]) =>
      mockUseAppCore.getMockImplementation() ? mockUseAppCore(...args) : actual.useAppSession(),
    useAppDirectory: (...args: unknown[]) =>
      mockUseAppCore.getMockImplementation() ? mockUseAppCore(...args) : actual.useAppDirectory(),
    useAppPrefs: (...args: unknown[]) =>
      mockUseAppCore.getMockImplementation() ? mockUseAppCore(...args) : actual.useAppPrefs(),
    useAppNavigation: (...args: unknown[]) =>
      mockUseAppCore.getMockImplementation() ? mockUseAppCore(...args) : actual.useAppNavigation(),
    useAppActions: (...args: unknown[]) =>
      mockUseAppActions.getMockImplementation() ? mockUseAppActions(...args) : actual.useAppActions(),
    useAppOverlays: (...args: unknown[]) =>
      mockUseAppOverlays.getMockImplementation() ? mockUseAppOverlays(...args) : actual.useAppOverlays(),
    useAppInspector: (...args: unknown[]) =>
      mockUseAppOverlays.getMockImplementation() ? mockUseAppOverlays(...args) : actual.useAppInspector(),
    useAppDrawers: (...args: unknown[]) =>
      mockUseAppOverlays.getMockImplementation() ? mockUseAppOverlays(...args) : actual.useAppDrawers(),
    useAppDraftCount: (...args: unknown[]) =>
      mockUseAppOverlays.getMockImplementation() ? mockUseAppOverlays(...args) : actual.useAppDraftCount(),
    useAppModals: (...args: unknown[]) =>
      mockUseAppOverlays.getMockImplementation() ? mockUseAppOverlays(...args) : actual.useAppModals(),
  };
});

describe('Plain-language label formatters (src/utils/labels.ts)', () => {
  it('exports canonical filter action and context options', () => {
    expect(FILTER_ACTION_OPTIONS).toEqual([
      { value: 'warn', label: 'Hide with warning' },
      { value: 'blur', label: 'Blur media only' },
      { value: 'hide', label: 'Hide completely' },
    ]);

    expect(FILTER_CONTEXT_OPTIONS).toEqual([
      { value: 'home', label: 'Home & Lists' },
      { value: 'notifications', label: 'Notifications' },
      { value: 'public', label: 'Public timelines' },
      { value: 'thread', label: 'Conversations' },
      { value: 'account', label: 'Profiles' },
    ]);
  });

  it('formats known filter actions and falls back cleanly for unknown or empty values', () => {
    expect(formatFilterAction('warn')).toBe('Hide with warning');
    expect(formatFilterAction('blur')).toBe('Blur media only');
    expect(formatFilterAction('hide')).toBe('Hide completely');
    expect(formatFilterAction('  HIDE  ')).toBe('Hide completely');
    expect(formatFilterAction('mute_replies')).toBe('Mute replies');
    expect(formatFilterAction('soft-collapse')).toBe('Soft collapse');
    expect(formatFilterAction('')).toBe('Hide with warning');
    expect(formatFilterAction(null)).toBe('Hide with warning');
    expect(formatFilterAction(undefined)).toBe('Hide with warning');
  });

  it('formats known filter contexts and falls back cleanly for unknown or empty lists', () => {
    expect(formatFilterContext('home')).toBe('Home & Lists');
    expect(formatFilterContext('notifications')).toBe('Notifications');
    expect(formatFilterContext('public')).toBe('Public timelines');
    expect(formatFilterContext('thread')).toBe('Conversations');
    expect(formatFilterContext('account')).toBe('Profiles');
    expect(formatFilterContext('direct_messages')).toBe('Direct messages');
    expect(formatFilterContext('')).toBe('');

    expect(formatFilterContexts(['home', 'public'])).toBe('Home & Lists, Public timelines');
    expect(formatFilterContexts(['thread', 'future_feed'])).toBe('Conversations, Future feed');
    expect(formatFilterContexts([])).toBe('None');
    expect(formatFilterContexts(null)).toBe('None');
  });

  it('formats visibility badges using src/constants/visibility.ts and falls back safely', () => {
    expect(formatVisibilityBadge('public')).toBe('Public');
    expect(formatVisibilityBadge('unlisted')).toBe('Quiet public');
    expect(formatVisibilityBadge('private')).toBe('Followers only');
    expect(formatVisibilityBadge('direct')).toBe('Mentioned only');
    expect(formatVisibilityBadge('  UNLISTED ')).toBe('Quiet public');
    expect(formatVisibilityBadge('local_only')).toBe('Local only');
    expect(formatVisibilityBadge('')).toBe('Public');
    expect(formatVisibilityBadge(undefined)).toBe('Public');
  });

  it('formats scheduled timestamps via formatFullDate and falls back gracefully on invalid strings', () => {
    const iso = '2026-06-15T14:30:00.000Z';
    expect(formatScheduledTimestamp(iso)).toBe(formatFullDate(iso));

    const localInput = '2026-06-15T14:30';
    expect(formatScheduledTimestamp(localInput)).toBe(formatFullDate(localInput));

    expect(formatScheduledTimestamp('not-a-valid-date')).toBe('not-a-valid-date');
    expect(formatScheduledTimestamp('  2026-99-99  ')).toBe('2026-99-99');
    expect(formatScheduledTimestamp('')).toBe('');
    expect(formatScheduledTimestamp(null)).toBe('');
  });

  it('formats content warning prefixes consistently', () => {
    expect(CONTENT_WARNING_PREFIX).toBe('Content warning:');
    expect(formatContentWarning('Spoilers ahead')).toBe('Content warning: Spoilers ahead');
    expect(formatContentWarning('  Plot twist  ')).toBe('Content warning: Plot twist');
    expect(formatContentWarning('   ')).toBe('');
    expect(formatContentWarning(null)).toBe('');
  });

  it('normalizes unknown enum strings into readable capitalized labels', () => {
    expect(formatEnumFallback('future_enum-value')).toBe('Future enum value');
    expect(formatEnumFallback('   ')).toBe('');
    expect(formatEnumFallback(undefined)).toBe('');
  });
});

describe('Plain-language surfaces and LanguagePicker adoption', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockUseAppCore.mockReset();
    mockUseAppActions.mockReset();
    mockUseAppOverlays.mockReset();
  });

  afterEach(async () => {
    await deleteDraftsForSession('session-plain-drafts');
    vi.restoreAllMocks();
  });

  it('renders plain filter action and context labels in SettingsFiltersPanel matching form controls', async () => {
    const user = userEvent.setup();
    const filters: FilterV2[] = [
      {
        id: 'flt-1',
        title: 'TV Spoilers',
        context: ['home', 'public'],
        expires_at: null,
        filter_action: 'warn',
        keywords: [{ id: 'kw-1', keyword: 'finale', whole_word: true }],
        statuses: [],
      },
      {
        id: 'flt-2',
        title: 'Loud Images',
        context: ['notifications', 'thread', 'account'],
        expires_at: null,
        filter_action: 'blur',
        keywords: [],
        statuses: [],
      },
    ];

    const coreValue = {
      client: {
        isAuthenticated: true,
        getFilters: vi.fn().mockResolvedValue(filters),
      },
    };
    const actionsValue = {
      bumpTimeline: vi.fn(),
      announce: vi.fn(),
      confirm: vi.fn().mockResolvedValue(true),
    };
    mockUseAppCore.mockReturnValue(coreValue);
    mockUseAppActions.mockReturnValue(actionsValue);

    render(<SettingsFiltersPanel />);

    expect(await screen.findByText('TV Spoilers')).toBeInTheDocument();
    expect(screen.getByText('Hide with warning')).toBeInTheDocument();
    expect(screen.getByText(/Contexts: Home & Lists, Public timelines/)).toBeInTheDocument();
    expect(screen.getByText('Blur media only')).toBeInTheDocument();
    expect(screen.getByText(/Contexts: Notifications, Conversations, Profiles/)).toBeInTheDocument();
    expect(screen.queryByText(/Action:\s*warn/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Contexts:\s*home, public/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /New Filter/i }));
    const actionSelect = screen.getByLabelText(/^Action$/i) as HTMLSelectElement;
    expect(Array.from(actionSelect.options).map((o) => o.text)).toEqual([
      'Hide with warning',
      'Blur media only',
      'Hide completely',
    ]);
  });

  it('renders plain visibility badges, Content warning prefix, and formatted scheduled dates in DraftsModal', async () => {
    const sessionId = 'session-plain-drafts';
    const scheduledIso = '2026-07-20T15:45';
    const draft: DraftRecord = {
      storageKey: `${sessionId}::draft-1`,
      id: 'draft-1',
      sessionId,
      surface: 'composer',
      text: 'Scheduled update for followers',
      spoilerText: 'Season 3',
      showCW: true,
      visibility: 'private',
      quotePolicy: 'public',
      language: 'en',
      sensitiveMedia: false,
      poll: null,
      media: [],
      scheduleOpen: true,
      scheduledAt: scheduledIso,
      replyTo: null,
      quoteStatus: null,
      directTo: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await saveDraft(draft);

    const coreValue = {
      activeSession: { id: sessionId },
      client: { isAuthenticated: true },
    };
    const actionsValue = {
      setDraftsModalOpen: vi.fn(),
      openComposer: vi.fn(),
      announce: vi.fn(),
      confirm: vi.fn().mockResolvedValue(true),
    };
    const overlaysValue = {
      draftsModalOpen: true,
    };
    mockUseAppCore.mockReturnValue(coreValue);
    mockUseAppActions.mockReturnValue(actionsValue);
    mockUseAppOverlays.mockReturnValue(overlaysValue);

    render(<DraftsModal />);

    const dialog = await screen.findByRole('dialog', { name: /Drafts \(1\)/i });
    expect(within(dialog).getByText('Followers only')).toBeInTheDocument();
    expect(within(dialog).queryByText(/^private$/)).not.toBeInTheDocument();
    expect(within(dialog).getByText('Content warning: Season 3')).toBeInTheDocument();
    expect(within(dialog).queryByText(/^CW:/)).not.toBeInTheDocument();
    expect(
      within(dialog).getByText(`Scheduled: ${formatFullDate(scheduledIso)}`),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(`Scheduled: ${scheduledIso}`)).not.toBeInTheDocument();
  });

  it('renders plain visibility badges and Content warning prefix in ScheduledPostsModal', async () => {
    const scheduled: ScheduledStatus = {
      id: 'sched-1',
      scheduled_at: '2026-08-10T18:00:00.000Z',
      params: {
        text: 'Queued post body',
        spoiler_text: 'Release notes',
        visibility: 'unlisted',
      },
      media_attachments: [],
    };

    const coreValue = {
      client: {
        isAuthenticated: true,
        instance: 'mastodon.social',
        getScheduledStatuses: vi.fn().mockResolvedValue({ items: [scheduled], nextMaxId: null }),
      },
    };
    const actionsValue = {
      setScheduledModalOpen: vi.fn(),
      announce: vi.fn(),
      confirm: vi.fn().mockResolvedValue(true),
    };
    const overlaysValue = {
      scheduledModalOpen: true,
    };
    mockUseAppCore.mockReturnValue(coreValue);
    mockUseAppActions.mockReturnValue(actionsValue);
    mockUseAppOverlays.mockReturnValue(overlaysValue);

    render(<ScheduledPostsModal />);

    const dialog = await screen.findByRole('dialog', { name: /Scheduled Posts \(1\)/i });
    expect(within(dialog).getByText('Quiet public')).toBeInTheDocument();
    expect(within(dialog).queryByText(/^unlisted$/)).not.toBeInTheDocument();
    expect(within(dialog).getByText('Content warning: Release notes')).toBeInTheDocument();
    expect(within(dialog).queryByText(/^CW:/)).not.toBeInTheDocument();
  });

  it('renders Content warning prefix instead of CW: in GuestInteractionModal', () => {
    const status = {
      id: 'st-cw',
      created_at: '2026-01-01T00:00:00.000Z',
      edited_at: null,
      in_reply_to_id: null,
      in_reply_to_account_id: null,
      sensitive: true,
      spoiler_text: 'Book club spoilers',
      visibility: 'public',
      language: 'en',
      uri: 'https://example.social/users/alex/statuses/1',
      url: 'https://example.social/@alex/1',
      replies_count: 0,
      reblogs_count: 0,
      favourites_count: 0,
      quotes_count: 0,
      content: '<p>Hidden details</p>',
      reblog: null,
      account: {
        id: 'acc-1',
        username: 'alex',
        acct: 'alex@example.social',
        display_name: 'Alex',
        locked: false,
        bot: false,
        created_at: '2025-01-01T00:00:00.000Z',
        note: '',
        url: 'https://example.social/@alex',
        avatar: 'https://example.social/avatar.png',
        avatar_static: 'https://example.social/avatar.png',
        header: '',
        header_static: '',
        followers_count: 1,
        following_count: 1,
        statuses_count: 1,
        emojis: [],
        fields: [],
      },
      media_attachments: [],
      mentions: [],
      tags: [],
      emojis: [],
      card: null,
      poll: null,
      quote: null,
    } as Status;

    const coreValue = {
      activeSession: null,
      authError: null,
    };
    const actionsValue = {
      closeGuestInteraction: vi.fn(),
      startOAuthFlow: vi.fn(),
      announce: vi.fn(),
      clearAuthError: vi.fn(),
    };
    const overlaysValue = {
      guestInteraction: { action: 'reply', status },
      confirmDialog: null,
    };
    mockUseAppCore.mockReturnValue(coreValue);
    mockUseAppActions.mockReturnValue(actionsValue);
    mockUseAppOverlays.mockReturnValue(overlaysValue);

    render(<GuestInteractionModal />);

    expect(screen.getByText('Content warning: Book club spoilers')).toBeInTheDocument();
    expect(screen.queryByText(/^CW:/)).not.toBeInTheDocument();
  });

  it('uses LanguagePicker in CollectionsView create and edit forms and persists normalized codes', async () => {
    const user = userEvent.setup();
    const existingCollection: Collection = {
      id: 'col-1',
      name: 'Designers',
      description: 'Independent designers',
      language: 'EN-US',
      discoverable: true,
      item_count: 3,
      created_at: '2026-01-01T00:00:00.000Z',
      tag: { name: 'design', url: 'https://example.social/tags/design' },
    };
    const createCollection = vi.fn().mockImplementation(async (payload) => ({
      id: 'col-2',
      name: payload.name,
      description: payload.description ?? '',
      language: payload.language,
      discoverable: payload.discoverable ?? true,
      item_count: 0,
    }));
    const updateCollection = vi.fn().mockImplementation(async (id, payload) => ({
      ...existingCollection,
      id,
      ...payload,
    }));

    const coreValue = {
      client: {
        isAuthenticated: true,
        getCollections: vi.fn().mockResolvedValue([existingCollection]),
        createCollection,
        updateCollection,
      },
      currentAccount: { id: 'me-1' },
      capabilities: {
        collections: true,
        maxCollections: 10,
        maxItemsPerCollection: 50,
      },
    };
    const actionsValue = {
      openInspector: vi.fn(),
      refreshCollections: vi.fn().mockResolvedValue(undefined),
      announce: vi.fn(),
      confirm: vi.fn().mockResolvedValue(true),
    };
    mockUseAppCore.mockReturnValue(coreValue);
    mockUseAppActions.mockReturnValue(actionsValue);

    render(<CollectionsView />);

    expect(await screen.findByText('Designers')).toBeInTheDocument();

    // Create collection form uses LanguagePicker
    await user.click(screen.getByRole('button', { name: /New Collection/i }));
    await user.type(screen.getByLabelText(/Collection name/i), 'French Poets');
    const createLangTrigger = screen.getByLabelText(/^Language$/i);
    expect(createLangTrigger.tagName).toBe('BUTTON');
    expect(createLangTrigger).toHaveTextContent('Any language');

    await user.click(createLangTrigger);
    const createLangDialog = await screen.findByRole('dialog', { name: /Select collection language/i });
    await user.type(within(createLangDialog).getByPlaceholderText(/Search languages or codes/i), 'French');
    await user.keyboard('{Enter}');
    expect(createLangTrigger).toHaveTextContent('French');

    await user.click(screen.getByRole('button', { name: /^Create Collection$/i }));
    await waitFor(() => {
      expect(createCollection).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'French Poets',
          language: 'fr',
        }),
      );
    });

    // Edit collection form uses LanguagePicker and normalizes initial EN-US -> English -> Japanese (ja)
    await user.click(screen.getByRole('button', { name: /Edit collection Designers/i }));
    const editLangTrigger = screen.getByRole('button', { name: /Collection language: English/i });
    await user.click(editLangTrigger);
    const editLangDialog = await screen.findByRole('dialog', { name: /Select collection language/i });
    await user.type(within(editLangDialog).getByPlaceholderText(/Search languages or codes/i), 'ja');
    await user.keyboard('{Enter}');

    await user.click(screen.getByRole('button', { name: /Save changes/i }));
    await waitFor(() => {
      expect(updateCollection).toHaveBeenCalledWith(
        'col-1',
        expect.objectContaining({
          language: 'ja',
        }),
      );
    });
  });

  it('removes Mastodon version strings from ShortcutsModal and StatusCard quote tooltip', async () => {
    const coreValue = {
      prefs: { enableKeyboardShortcuts: true },
    };
    const actionsValue = {
      setShortcutsOpen: vi.fn(),
      updatePrefs: vi.fn(),
    };
    const overlaysValue = {
      shortcutsOpen: true,
    };
    mockUseAppCore.mockReturnValue(coreValue);
    mockUseAppActions.mockReturnValue(actionsValue);
    mockUseAppOverlays.mockReturnValue(overlaysValue);

    const { unmount } = render(<ShortcutsModal />);
    expect(screen.getByText('Quote the focused post')).toBeInTheDocument();
    expect(screen.queryByText(/Mastodon 4\.5\+\/5\.0/i)).not.toBeInTheDocument();
    unmount();

    // Verify StatusCard quote tooltip in live demo app without version numbers
    mockUseAppCore.mockReset();
    mockUseAppActions.mockReset();
    mockUseAppOverlays.mockReset();

    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /^Try interactive demo$/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const quoteButtons = await screen.findAllByRole('button', { name: /Quote/i });
    expect(quoteButtons.length).toBeGreaterThan(0);
    for (const btn of quoteButtons) {
      expect(btn.getAttribute('title') ?? '').not.toMatch(/Mastodon 4\.5\+\/5\.0/i);
    }
    expect(
      quoteButtons.some((btn) => btn.getAttribute('title') === 'Quote this post'),
    ).toBe(true);
  });
});
