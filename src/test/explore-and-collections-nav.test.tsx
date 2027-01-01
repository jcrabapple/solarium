import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { detectCapabilities } from '../api/capabilities';
import type { Account, InstanceV2 } from '../api/types';
import { saveExploreSource } from '../utils/exploreSource';

const mockUseAppCore = vi.fn();
const mockUseAppActions = vi.fn();

vi.mock('../state/AppContext', async () => {
  const actual = await vi.importActual<typeof import('../state/AppContext')>('../state/AppContext');
  return {
    ...actual,
    useAppCore: () => mockUseAppCore(),
    useAppSession: () => ({ isOnline: true, ...mockUseAppCore() }),
    useAppDirectory: () => mockUseAppCore(),
    useAppPrefs: () => mockUseAppCore(),
    useAppNavigation: () => mockUseAppCore(),
    useAppActions: () => mockUseAppActions(),
  };
});

import { ExploreView } from '../components/ExploreView';
import { CollectionsView } from '../components/CollectionsView';
import { ThreadView } from '../components/ThreadView';

const BASE_CAPABILITIES = detectCapabilities({
  version: '5.0.0',
  api_versions: { mastodon: 12 },
} as InstanceV2);

const SAMPLE_ACCOUNT: Account = {
  id: 'me-1',
  username: 'alex',
  acct: 'alex@solarium.demo',
  display_name: 'Alex Rivera',
  locked: false,
  bot: false,
  created_at: '2025-01-01T00:00:00Z',
  note: '',
  url: 'https://solarium.demo/@alex',
  avatar: 'https://solarium.demo/avatar.png',
  avatar_static: 'https://solarium.demo/avatar.png',
  header: '',
  header_static: '',
  followers_count: 10,
  following_count: 5,
  statuses_count: 2,
  emojis: [],
  fields: [],
};

function createClient(overrides: Record<string, unknown> = {}) {
  return {
    instance: 'solarium.demo',
    isAuthenticated: true,
    getTrendingStatuses: vi.fn().mockResolvedValue([]),
    getTrendingTags: vi.fn().mockResolvedValue([]),
    getTrendingLinks: vi.fn().mockResolvedValue([]),
    getCollections: vi.fn().mockResolvedValue([]),
    getStatus: vi.fn().mockResolvedValue(null),
    getStatusContext: vi.fn().mockResolvedValue({ ancestors: [], descendants: [] }),
    ...overrides,
  };
}

describe('ExploreView discovery tabs, CollectionsView auth guard, and Lists & Collections back label', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
    mockUseAppActions.mockReturnValue({
      navigate: vi.fn(),
      announce: vi.fn(),
      openInspector: vi.fn(),
      refreshCollections: vi.fn().mockResolvedValue(undefined),
      confirm: vi.fn().mockResolvedValue(true),
      subscribeReplyCreated: vi.fn(() => () => {}),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows For you for signed-in sessions and omits Collections across signed-in, guest, and remote server modes', async () => {
    // 1. Signed-in mode with capabilities.collections = true
    mockUseAppCore.mockReturnValue({
      client: createClient({ isAuthenticated: true }),
      activeSession: { id: 'oauth:solarium.demo:me-1', instance: 'solarium.demo', mode: 'oauth' },
      currentAccount: SAMPLE_ACCOUNT,
      instanceInfo: null,
      capabilities: BASE_CAPABILITIES,
    });

    const { unmount } = render(<ExploreView />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'For you',
      'Trending Posts',
      'Hashtags',
      'News',
    ]);
    expect(screen.queryByRole('tab', { name: /Collections/i })).not.toBeInTheDocument();
    unmount();

    // 2. Guest mode
    mockUseAppCore.mockReturnValue({
      client: createClient({ isAuthenticated: false }),
      activeSession: { id: 'public:solarium.demo', instance: 'solarium.demo', mode: 'public' },
      currentAccount: null,
      instanceInfo: null,
      capabilities: BASE_CAPABILITIES,
    });

    const { unmount: unmountGuest } = render(<ExploreView />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Trending Posts',
      'Hashtags',
      'News',
    ]);
    expect(screen.queryByRole('tab', { name: /For you/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Collections/i })).not.toBeInTheDocument();
    unmountGuest();

    // 3. Remote Explore server mode (signed-in still sees For you with remote-server notice)
    saveExploreSource('oauth:solarium.demo:me-1', 'mastodon.social');
    mockUseAppCore.mockReturnValue({
      client: createClient({ isAuthenticated: true }),
      activeSession: { id: 'oauth:solarium.demo:me-1', instance: 'solarium.demo', mode: 'oauth' },
      currentAccount: SAMPLE_ACCOUNT,
      instanceInfo: null,
      capabilities: BASE_CAPABILITIES,
    });

    render(<ExploreView />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'For you',
      'Trending Posts',
      'Hashtags',
      'News',
    ]);
    expect(screen.queryByRole('tab', { name: /Collections/i })).not.toBeInTheDocument();
  });

  it('cycles ArrowRight and ArrowLeft keyboard navigation across the signed-in Explore tabs', async () => {
    const user = userEvent.setup();
    mockUseAppCore.mockReturnValue({
      client: createClient({ isAuthenticated: true }),
      activeSession: { id: 'oauth:solarium.demo:me-1', instance: 'solarium.demo', mode: 'oauth' },
      currentAccount: SAMPLE_ACCOUNT,
      instanceInfo: null,
      capabilities: BASE_CAPABILITIES,
    });

    render(<ExploreView />);

    const forYouTab = screen.getByRole('tab', { name: 'For you' });
    const postsTab = screen.getByRole('tab', { name: 'Trending Posts' });
    const tagsTab = screen.getByRole('tab', { name: 'Hashtags' });
    const newsTab = screen.getByRole('tab', { name: 'News' });

    postsTab.focus();
    expect(postsTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowRight}');
    expect(tagsTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowRight}');
    expect(newsTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowRight}');
    expect(forYouTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowLeft}');
    expect(newsTab).toHaveAttribute('aria-selected', 'true');
  });

  it('shows an auth-aware empty state in CollectionsView without quota or create prompt when unauthenticated', () => {
    const client = createClient({ isAuthenticated: false });
    mockUseAppCore.mockReturnValue({
      client,
      activeSession: { id: 'public:solarium.demo', instance: 'solarium.demo', mode: 'public' },
      currentAccount: null,
      instanceInfo: null,
      capabilities: BASE_CAPABILITIES,
    });

    const { rerender } = render(<CollectionsView />);
    expect(screen.getByText(/Sign in to view and manage your personal collections/i)).toBeInTheDocument();
    expect(screen.queryByText(/Limit 0\/10/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Create one/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New Collection/i })).not.toBeInTheDocument();
    expect(client.getCollections).not.toHaveBeenCalled();

    rerender(<CollectionsView embedded flush />);
    expect(screen.getByText(/Sign in to view and manage your personal collections/i)).toBeInTheDocument();
    expect(screen.queryByText(/Limit 0\/10/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Create one/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New Collection/i })).not.toBeInTheDocument();
  });

  it('uses Lists & Collections as the ThreadView back-navigation label when returning to { view: "lists" }', async () => {
    mockUseAppCore.mockReturnValue({
      client: createClient({ isAuthenticated: true }),
      activeSession: { id: 'oauth:solarium.demo:me-1', instance: 'solarium.demo', mode: 'oauth' },
      currentAccount: SAMPLE_ACCOUNT,
      previousRoute: { view: 'lists' },
      instanceInfo: null,
      capabilities: BASE_CAPABILITIES,
      prefs: {},
    });

    render(<ThreadView statusId="st-1" />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Back to Lists & Collections/i })).toBeInTheDocument();
    });
  });
});
