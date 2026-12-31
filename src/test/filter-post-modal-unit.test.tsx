import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FilterV2, Status } from '../api/types';

const mockUseApp = vi.fn();

vi.mock('../state/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../state/AppContext')>();
  return {
    ...actual,
    useApp: () => mockUseApp(),
    useAppCore: () => mockUseApp(),
    useAppSession: () => mockUseApp(),
    useAppDirectory: () => mockUseApp(),
    useAppPrefs: () => mockUseApp(),
    useAppNavigation: () => mockUseApp(),
    useAppActions: () => mockUseApp(),
    useAppOverlays: () => mockUseApp(),
    useAppInspector: () => mockUseApp(),
    useAppDrawers: () => mockUseApp(),
    useAppDraftCount: () => mockUseApp(),
    useAppModals: () => mockUseApp(),
  };
});

import { FilterPostModal } from '../components/FilterPostModal';
import { SettingsFiltersPanel } from '../components/SettingsFiltersPanel';
import { StatusCard } from '../components/StatusCard';

function makeStatus(overrides: Partial<Status> = {}): Status {
  return {
    id: 'st-101',
    created_at: new Date().toISOString(),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://example.social/users/elena/statuses/101',
    url: 'https://example.social/@elena/101',
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    content: '<p>Single-column timelines read dramatically better around 62ch.</p>',
    reblog: null,
    account: {
      id: 'elena',
      username: 'elena',
      acct: 'elena@typo.social',
      display_name: 'Elena Rostova',
      locked: false,
      bot: false,
      created_at: '2023-01-01T00:00:00Z',
      note: '',
      url: 'https://typo.social/@elena',
      avatar: '',
      avatar_static: '',
      header: '',
      header_static: '',
      followers_count: 100,
      following_count: 50,
      statuses_count: 20,
      emojis: [],
      fields: [],
    },
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    ...overrides,
  };
}

function makeBaseContext(overrides: Record<string, unknown> = {}) {
  return {
    sessions: [],
    activeSession: null,
    client: { isAuthenticated: true },
    instance: null,
    capabilities: {
      translation: false,
      quoteAuthoring: false,
      quoteRendering: false,
      collections: false,
      groupedNotifications: false,
      notificationRequests: false,
      notificationPolicy: false,
      webPush: false,
      filtersV2: true,
      editHistory: false,
      apiVersion: 1,
      mastodonVersion: '4.3.0',
    },
    capabilitiesReady: true,
    currentAccount: null,
    authError: null,
    isInitializing: false,
    prefs: {
      autoExpandCW: false,
      alwaysOfferTranslate: false,
      translationTargetLang: 'en',
      timeFormat: 'relative',
      confirmBeforeBoost: false,
      defaultBoostVisibility: 'public',
      defaultMuteNotifications: true,
      defaultMuteDuration: 0,
      alwaysShowAltText: false,
      autoplayGifs: false,
      fediscrobbleEnabled: false,
      fediscrobbleShowOnPosts: false,
      fediscrobbleOriginalPostsOnly: false,
    },
    navigate: vi.fn(),
    openInspector: vi.fn(),
    openComposer: vi.fn(),
    openReportModal: vi.fn(),
    openFilterPostModal: vi.fn(),
    closeFilterPostModal: vi.fn(),
    openGuestInteraction: vi.fn(),
    bumpTimeline: vi.fn(),
    announce: vi.fn(),
    confirm: vi.fn(),
    filterPostTarget: null,
    confirmDialog: null,
    ...overrides,
  };
}

describe('FilterPostModal, StatusCard, and SettingsFiltersPanel unit edge cases', () => {
  it('hides Filter this post menu item for unauthenticated guest sessions and resolves remote posts for authenticated sessions', async () => {
    const openFilterPostModal = vi.fn();
    const onResolveRemote = vi.fn(async (st: Status) => ({ ...st, id: 'local-resolved-42' }));
    const remoteStatus = makeStatus({ id: 'remote-99' });

    mockUseApp.mockReturnValue(
      makeBaseContext({
        client: { isAuthenticated: false },
        openFilterPostModal,
      }),
    );

    const user = userEvent.setup();
    const { rerender } = render(<StatusCard status={remoteStatus} />);
    await user.click(screen.getByRole('button', { name: /More post actions/i }));
    expect(screen.queryByRole('menuitem', { name: /Filter this post/i })).not.toBeInTheDocument();

    mockUseApp.mockReturnValue(
      makeBaseContext({
        client: { isAuthenticated: true },
        openFilterPostModal,
      }),
    );

    rerender(
      <StatusCard
        status={remoteStatus}
        remoteOrigin="typo.social"
        onResolveRemote={onResolveRemote}
      />,
    );

    await user.click(screen.getByRole('menuitem', { name: /Filter this post/i }));

    await waitFor(() => {
      expect(onResolveRemote).toHaveBeenCalledWith(remoteStatus);
      expect(openFilterPostModal).toHaveBeenCalledWith(
        expect.objectContaining({
          status: expect.objectContaining({ id: 'local-resolved-42' }),
        }),
      );
    });
  });

  it('keeps FilterPostModal open and announces error when addFilterStatus fails', async () => {
    const announce = vi.fn();
    const closeFilterPostModal = vi.fn();
    const bumpTimeline = vi.fn();
    const targetStatus = makeStatus();

    const mockFilter: FilterV2 = {
      id: 'flt-err',
      title: 'Spoilers',
      context: ['home'],
      expires_at: null,
      filter_action: 'warn',
      keywords: [],
      statuses: [],
    };

    const mockClient = {
      isAuthenticated: true,
      getFilters: vi.fn().mockResolvedValue([mockFilter]),
      addFilterStatus: vi.fn().mockRejectedValue(new Error('Server rejected filter status')),
      createFilter: vi.fn(),
    };

    mockUseApp.mockReturnValue(
      makeBaseContext({
        client: mockClient,
        announce,
        closeFilterPostModal,
        bumpTimeline,
        filterPostTarget: { status: targetStatus },
      }),
    );

    const user = userEvent.setup();
    render(<FilterPostModal />);

    await screen.findByRole('radio', { name: /Spoilers/i });
    await user.click(screen.getByRole('button', { name: /Apply filter/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Server rejected filter status');
    expect(announce).toHaveBeenCalledWith('Server rejected filter status');
    expect(closeFilterPostModal).not.toHaveBeenCalled();
    expect(bumpTimeline).not.toHaveBeenCalled();
  });

  it('announces error in SettingsFiltersPanel when deleteFilterStatus fails without removing the entry', async () => {
    const announce = vi.fn();
    const bumpTimeline = vi.fn();
    const mockFilter: FilterV2 = {
      id: 'flt-1',
      title: 'Spoilers',
      context: ['home'],
      expires_at: null,
      filter_action: 'warn',
      keywords: [],
      statuses: [{ id: 'fs-9', status_id: '101' }],
    };

    const mockClient = {
      isAuthenticated: true,
      getFilters: vi.fn().mockResolvedValue([mockFilter]),
      getStatus: vi.fn().mockRejectedValue(new Error('Not found')),
      deleteFilterStatus: vi.fn().mockRejectedValue(new Error('Could not delete filter status')),
    };

    mockUseApp.mockReturnValue(
      makeBaseContext({
        client: mockClient,
        announce,
        bumpTimeline,
      }),
    );

    const user = userEvent.setup();
    render(<SettingsFiltersPanel />);

    const toggle = await screen.findByRole('button', { name: /Filtered posts \(1\)/i });
    await user.click(toggle);
    expect(await screen.findByText('Post #101')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Remove filtered post 101 from Spoilers/i }));

    await waitFor(() => {
      expect(announce).toHaveBeenCalledWith('Could not delete filter status');
    });
    expect(bumpTimeline).not.toHaveBeenCalled();
    expect(screen.getByText('Post #101')).toBeInTheDocument();
  });
});
