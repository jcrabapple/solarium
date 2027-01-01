import { Profiler } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createAbortError, isAbortError, type RequestOptions } from '../api/client';
import { DemoMastodonClient } from '../api/mockClient';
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

  it('bounds concurrent status preview fetches to 4 and batches setStatusPreviews into <= 5 waves for 20 posts', async () => {
    const statuses = Array.from({ length: 20 }, (_, i) => ({
      id: `fs-${i + 1}`,
      status_id: `st-${i + 1}`,
    }));
    const mockFilter: FilterV2 = {
      id: 'flt-20',
      title: 'Large filter',
      context: ['home'],
      expires_at: null,
      filter_action: 'warn',
      keywords: [],
      statuses,
    };

    type Deferred = {
      id: string;
      resolve: (st: Status) => void;
      reject: (err: unknown) => void;
    };

    let activeInFlight = 0;
    let peakInFlight = 0;
    const pending: Deferred[] = [];

    const mockClient = {
      isAuthenticated: true,
      getFilters: vi.fn().mockResolvedValue([mockFilter]),
      getStatus: vi.fn((id: string, _opts?: RequestOptions) => {
        activeInFlight += 1;
        peakInFlight = Math.max(peakInFlight, activeInFlight);
        return new Promise<Status>((resolve, reject) => {
          pending.push({
            id,
            resolve: (st) => {
              activeInFlight -= 1;
              resolve(st);
            },
            reject: (err) => {
              activeInFlight -= 1;
              reject(err);
            },
          });
        });
      }),
    };

    mockUseApp.mockReturnValue(makeBaseContext({ client: mockClient }));

    let trackingCommits = false;
    let previewUpdateCommits = 0;
    const onRender = (_id: string, phase: 'mount' | 'update' | 'nested-update') => {
      if (trackingCommits && phase === 'update') {
        previewUpdateCommits += 1;
      }
    };

    const user = userEvent.setup();
    render(
      <Profiler id="settings-filters-panel" onRender={onRender}>
        <SettingsFiltersPanel />
      </Profiler>,
    );

    const toggle = await screen.findByRole('button', { name: /Filtered posts \(20\)/i });
    await user.click(toggle);

    // First wave of 4 should be dispatched immediately, capped at 4.
    expect(mockClient.getStatus).toHaveBeenCalledTimes(4);
    expect(peakInFlight).toBe(4);
    expect(pending).toHaveLength(4);

    // Start counting commits triggered by status preview batches (excluding the expand click itself).
    trackingCommits = true;

    // Resolve 5 waves of 4 statuses each.
    for (let wave = 0; wave < 5; wave += 1) {
      const waveBatch = pending.splice(0, 4);
      expect(waveBatch).toHaveLength(4);
      await act(async () => {
        for (const item of waveBatch) {
          item.resolve(
            makeStatus({
              id: item.id,
              content: `<p>Preview body for ${item.id}</p>`,
            }),
          );
        }
        await Promise.resolve();
        await Promise.resolve();
      });
    }

    expect(mockClient.getStatus).toHaveBeenCalledTimes(20);
    expect(peakInFlight).toBe(4);
    expect(previewUpdateCommits).toBeGreaterThan(0);
    expect(previewUpdateCommits).toBeLessThanOrEqual(5);
    expect(screen.getByText(/Preview body for st-1\b/)).toBeInTheDocument();
    expect(screen.getByText(/Preview body for st-20\b/)).toBeInTheDocument();
  });

  it('deduplicates in-flight and settled status preview fetches across rapid collapse/re-expand and shared filter IDs', async () => {
    const sharedStatuses = Array.from({ length: 20 }, (_, i) => ({
      id: `fs-a-${i + 1}`,
      status_id: `shared-${i + 1}`,
    }));
    const filterA: FilterV2 = {
      id: 'flt-a',
      title: 'Filter A',
      context: ['home'],
      expires_at: null,
      filter_action: 'warn',
      keywords: [],
      statuses: sharedStatuses,
    };
    const filterB: FilterV2 = {
      id: 'flt-b',
      title: 'Filter B',
      context: ['public'],
      expires_at: null,
      filter_action: 'hide',
      keywords: [],
      statuses: sharedStatuses.map((s, i) => ({ id: `fs-b-${i + 1}`, status_id: s.status_id })),
    };

    const resolvers: Array<() => void> = [];
    const seenIds: string[] = [];

    const mockClient = {
      isAuthenticated: true,
      getFilters: vi.fn().mockResolvedValue([filterA, filterB]),
      getStatus: vi.fn((id: string) => {
        seenIds.push(id);
        return new Promise<Status>((resolve) => {
          resolvers.push(() =>
            resolve(makeStatus({ id, content: `<p>Shared preview ${id}</p>` })),
          );
        });
      }),
    };

    mockUseApp.mockReturnValue(makeBaseContext({ client: mockClient }));

    const user = userEvent.setup();
    render(<SettingsFiltersPanel />);

    const toggles = await screen.findAllByRole('button', { name: /Filtered posts \(20\)/i });
    expect(toggles).toHaveLength(2);

    // Expand Filter A, then rapidly collapse and re-expand while requests are pending.
    await user.click(toggles[0]);
    expect(mockClient.getStatus).toHaveBeenCalledTimes(4);

    await user.click(toggles[0]); // collapse
    await user.click(toggles[0]); // re-expand
    // Also expand Filter B which shares the exact same 20 status IDs.
    await user.click(toggles[1]);

    // Still only the initial 4 in-flight requests, zero duplicates queued.
    expect(mockClient.getStatus).toHaveBeenCalledTimes(4);

    // Drain all waves to completion.
    while (resolvers.length > 0) {
      const batch = resolvers.splice(0, resolvers.length);
      await act(async () => {
        for (const fn of batch) fn();
        await Promise.resolve();
        await Promise.resolve();
      });
    }

    expect(mockClient.getStatus).toHaveBeenCalledTimes(20);
    expect(new Set(seenIds).size).toBe(20);

    // Re-expanding after settlement should also dispatch 0 duplicate requests.
    await user.click(toggles[0]); // collapse
    await user.click(toggles[0]); // re-expand
    expect(mockClient.getStatus).toHaveBeenCalledTimes(20);
  });

  it('aborts in-flight preview fetches, drops queued IDs, and skips state updates on unmount', async () => {
    const statuses = Array.from({ length: 20 }, (_, i) => ({
      id: `fs-u-${i + 1}`,
      status_id: `unmount-${i + 1}`,
    }));
    const mockFilter: FilterV2 = {
      id: 'flt-unmount',
      title: 'Unmount filter',
      context: ['home'],
      expires_at: null,
      filter_action: 'warn',
      keywords: [],
      statuses,
    };

    const signals: Array<AbortSignal | undefined> = [];
    const deferreds: Array<{
      id: string;
      resolve: (st: Status) => void;
      reject: (err: unknown) => void;
    }> = [];

    const mockClient = {
      isAuthenticated: true,
      getFilters: vi.fn().mockResolvedValue([mockFilter]),
      getStatus: vi.fn((id: string, opts?: RequestOptions) => {
        signals.push(opts?.signal);
        return new Promise<Status>((resolve, reject) => {
          deferreds.push({ id, resolve, reject });
        });
      }),
    };

    mockUseApp.mockReturnValue(makeBaseContext({ client: mockClient }));

    let commitsAfterUnmount = 0;
    let unmounted = false;
    const onRender = () => {
      if (unmounted) commitsAfterUnmount += 1;
    };

    const user = userEvent.setup();
    const { unmount } = render(
      <Profiler id="settings-filters-unmount" onRender={onRender}>
        <SettingsFiltersPanel />
      </Profiler>,
    );

    const toggle = await screen.findByRole('button', { name: /Filtered posts \(20\)/i });
    await user.click(toggle);

    expect(mockClient.getStatus).toHaveBeenCalledTimes(4);
    expect(signals).toHaveLength(4);
    expect(signals.every((s) => s && !s.aborted)).toBe(true);

    unmounted = true;
    unmount();

    // Active AbortSignals must be aborted on unmount.
    expect(signals.every((s) => s?.aborted)).toBe(true);

    // Resolving/rejecting in-flight promises after unmount must not dispatch queued calls or update state.
    await act(async () => {
      deferreds[0].resolve(makeStatus({ id: deferreds[0].id }));
      deferreds[1].reject(createAbortError());
      deferreds[2].reject(new Error('Network error'));
      deferreds[3].resolve(makeStatus({ id: deferreds[3].id }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockClient.getStatus).toHaveBeenCalledTimes(4);
    expect(commitsAfterUnmount).toBe(0);
  });

  it('allows retry after an AbortError without caching unavailable, while caching non-abort failures', async () => {
    const mockFilter: FilterV2 = {
      id: 'flt-retry',
      title: 'Retry filter',
      context: ['home'],
      expires_at: null,
      filter_action: 'warn',
      keywords: [],
      statuses: [
        { id: 'fs-r1', status_id: 'abort-once' },
        { id: 'fs-r2', status_id: 'missing-404' },
      ],
    };

    let abortOnceAttempts = 0;
    const mockClient = {
      isAuthenticated: true,
      getFilters: vi.fn().mockResolvedValue([mockFilter]),
      getStatus: vi.fn(async (id: string) => {
        if (id === 'abort-once') {
          abortOnceAttempts += 1;
          if (abortOnceAttempts === 1) {
            throw createAbortError();
          }
          return makeStatus({ id, content: '<p>Recovered after abort</p>' });
        }
        throw new Error('404 Not Found');
      }),
    };

    mockUseApp.mockReturnValue(makeBaseContext({ client: mockClient }));

    const user = userEvent.setup();
    render(<SettingsFiltersPanel />);

    const toggle = await screen.findByRole('button', { name: /Filtered posts \(2\)/i });
    await user.click(toggle);

    await waitFor(() => {
      expect(mockClient.getStatus).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByText('Post #abort-once')).toBeInTheDocument();
    expect(screen.getByText('Post #missing-404')).toBeInTheDocument();

    // Collapse and re-expand: aborted status retries and succeeds, 404 status does not retry.
    await user.click(toggle);
    await user.click(toggle);

    expect(await screen.findByText(/Recovered after abort/)).toBeInTheDocument();
    expect(mockClient.getStatus).toHaveBeenCalledTimes(3);
    expect(screen.getByText('Post #missing-404')).toBeInTheDocument();
  });

  it('rejects DemoMastodonClient.getStatus with AbortError when signal is already aborted', async () => {
    const client = new DemoMastodonClient();
    const controller = new AbortController();
    controller.abort();

    let caught: unknown;
    try {
      await client.getStatus('st-1', { signal: controller.signal });
    } catch (err) {
      caught = err;
    }

    expect(isAbortError(caught)).toBe(true);
  });
});
