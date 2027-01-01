import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CheckCircle2, Globe } from 'lucide-react';
import type { Account, MediaAttachment, Poll, Status } from '../api/types';
import { AppProvider, useAppActions } from '../state/AppContext';
import { FeedbackAnnouncer } from '../App';
import { LiveStatus } from '../components/LiveStatus';
import { SemanticIcon } from '../components/SemanticIcon';
import { SemanticGroup, SemanticList } from '../components/SemanticGroup';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { ViewErrorState } from '../components/ViewErrorState';
import { ProfileTrustHeader } from '../components/ProfileTrustHeader';
import { MediaGrid } from '../components/MediaGrid';
import { MediaLightbox } from '../components/MediaLightbox';
import { PollCard } from '../components/PollCard';
import { StatusCard } from '../components/StatusCard';

function makeAccount(id: string, username: string, overrides: Partial<Account> = {}): Account {
  return {
    id,
    username,
    acct: `${username}@example.social`,
    display_name: username.charAt(0).toUpperCase() + username.slice(1),
    locked: false,
    bot: false,
    created_at: '2024-01-15T00:00:00Z',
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
    ...overrides,
  };
}

function makeStatus(id: string, account: Account, overrides: Partial<Status> = {}): Status {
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
    content: '<p>Accessible post</p>',
    reblog: null,
    account,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    ...overrides,
  };
}

function findProhibitedAriaLabels(root: HTMLElement): Element[] {
  return Array.from(root.querySelectorAll('div[aria-label], span[aria-label]')).filter(
    (el) => !el.hasAttribute('role'),
  );
}

describe('Shared accessibility primitives (LiveStatus, SemanticIcon, SemanticGroup)', () => {
  it('LiveStatus renders polite atomic status regions for visible and sr-only content', () => {
    const { rerender } = render(<LiveStatus className="custom-status">Loading…</LiveStatus>);
    const status = screen.getByRole('status');
    expect(status.tagName).toBe('DIV');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveAttribute('aria-atomic', 'true');
    expect(status).toHaveClass('custom-status');
    expect(status).not.toHaveClass('sr-only');
    expect(status).toHaveTextContent('Loading…');

    rerender(
      <LiveStatus as="span" srOnly atomic={false}>
        Done
      </LiveStatus>,
    );
    const hiddenStatus = screen.getByRole('status');
    expect(hiddenStatus.tagName).toBe('SPAN');
    expect(hiddenStatus).toHaveAttribute('aria-live', 'polite');
    expect(hiddenStatus).toHaveAttribute('aria-atomic', 'false');
    expect(hiddenStatus).toHaveClass('sr-only');
    expect(hiddenStatus).toHaveTextContent('Done');
  });

  it('SemanticIcon exposes role="img" and aria-label on meaningful Lucide SVGs', () => {
    render(<SemanticIcon icon={CheckCircle2} size={14} label="Verified link" />);
    const icon = screen.getByRole('img', { name: 'Verified link' });
    expect(icon.tagName.toLowerCase()).toBe('svg');
    expect(icon).not.toHaveAttribute('aria-hidden', 'true');
    expect(icon).toHaveAttribute('focusable', 'false');

    render(<SemanticIcon icon={Globe} size={12} label="Visibility: public" />);
    expect(screen.getByRole('img', { name: 'Visibility: public' })).toBeInTheDocument();
  });

  it('SemanticGroup and SemanticList provide valid ARIA roles for named containers', () => {
    render(
      <>
        <SemanticGroup label="Account badges" className="profile-badges">
          <span>Private</span>
        </SemanticGroup>
        <SemanticList label="Attached files">
          <li>photo.jpg</li>
        </SemanticList>
      </>,
    );

    const group = screen.getByRole('group', { name: 'Account badges' });
    expect(group.tagName).toBe('DIV');
    expect(group).toHaveClass('profile-badges');

    const list = screen.getByRole('list', { name: 'Attached files' });
    expect(list.tagName).toBe('UL');
  });
});

describe('FeedbackAnnouncer single polite live region', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('announces toasts once via a single LiveStatus host with decorative .toast both with and without lightbox', () => {
    const media: MediaAttachment[] = [
      {
        id: 'm1',
        type: 'image',
        url: 'https://cdn.example.invalid/pic.jpg',
        preview_url: null,
        description: 'Sample photo',
      },
    ];

    const Harness: React.FC = () => {
      const { announce, openLightbox, closeLightbox } = useAppActions();
      return (
        <>
          <button type="button" onClick={() => announce('Saved bookmark')}>
            Trigger toast
          </button>
          <button type="button" onClick={() => openLightbox(media, 0)}>
            Open lightbox
          </button>
          <button type="button" onClick={closeLightbox}>
            Close lightbox
          </button>
          <FeedbackAnnouncer />
        </>
      );
    };

    const { container } = render(
      <AppProvider>
        <Harness />
      </AppProvider>,
    );

    // Mounted before any message is announced
    const statusRegions = screen.getAllByRole('status');
    expect(statusRegions).toHaveLength(1);
    expect(statusRegions[0]).toHaveAttribute('aria-live', 'polite');
    expect(statusRegions[0]).toHaveAttribute('aria-atomic', 'true');
    expect(statusRegions[0]).toHaveTextContent('');

    fireEvent.click(screen.getByRole('button', { name: 'Trigger toast' }));

    // Decorative toast appears immediately without role="status"
    const toast = container.querySelector('.toast');
    expect(toast).not.toBeNull();
    expect(toast).toHaveAttribute('aria-hidden', 'true');
    expect(toast).not.toHaveAttribute('role');
    expect(toast).toHaveTextContent('Saved bookmark');

    // Still only ONE status live region in the DOM
    expect(screen.getAllByRole('status')).toHaveLength(1);

    // After 20ms liveMessage timer, the single LiveStatus announces the message
    act(() => {
      vi.advanceTimersByTime(25);
    });
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent('Saved bookmark');

    // While lightbox is open, decorative .toast is hidden but single LiveStatus still announces
    fireEvent.click(screen.getByRole('button', { name: 'Open lightbox' }));
    expect(container.querySelector('.toast')).toBeNull();
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent('Saved bookmark');
  });
});

describe('ErrorBoundary and ViewErrorState landmark preservation', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  const Boom: React.FC = () => {
    throw new Error('Synthetic crash');
  };

  it('preserves section and aside landmarks in ErrorBoundary panel variant while announcing via inner role="alert"', () => {
    const { container: sectionContainer } = render(
      <ErrorBoundary variant="panel" containerAs="section" title="Feed crashed">
        <Boom />
      </ErrorBoundary>,
    );

    const section = sectionContainer.querySelector('section.error-boundary-panel');
    expect(section).not.toBeNull();
    expect(section).not.toHaveAttribute('role');
    const sectionAlert = within(section as HTMLElement).getByRole('alert');
    expect(sectionAlert).toHaveClass('error-boundary-card');
    expect(sectionAlert).toHaveTextContent('Feed crashed');

    const { container: asideContainer } = render(
      <ErrorBoundary variant="panel" containerAs="aside" title="Sidebar crashed">
        <Boom />
      </ErrorBoundary>,
    );

    const aside = asideContainer.querySelector('aside.error-boundary-panel');
    expect(aside).not.toBeNull();
    expect(aside).not.toHaveAttribute('role');
    expect(screen.getByRole('complementary')).toBe(aside);
    const asideAlert = within(aside as HTMLElement).getByRole('alert');
    expect(asideAlert).toHaveClass('error-boundary-card');
    expect(asideAlert).toHaveTextContent('Sidebar crashed');
  });

  it('preserves main landmark in ErrorBoundary root variant and section landmark in ViewErrorState centered layout', () => {
    const { container: rootContainer } = render(
      <ErrorBoundary variant="root" title="App crashed">
        <Boom />
      </ErrorBoundary>,
    );

    const main = rootContainer.querySelector('main.auth-page');
    expect(main).not.toBeNull();
    expect(main).not.toHaveAttribute('role');
    expect(screen.getByRole('main')).toBe(main);
    const rootAlert = within(main as HTMLElement).getByRole('alert');
    expect(rootAlert).toHaveClass('error-boundary-card');
    expect(rootAlert).toHaveTextContent('App crashed');

    const { container: centeredContainer } = render(
      <ViewErrorState layout="centered" title="View unavailable" message="Please retry" />,
    );

    const centeredSection = centeredContainer.querySelector('section.error-boundary-panel');
    expect(centeredSection).not.toBeNull();
    expect(centeredSection).not.toHaveAttribute('role');
    const centeredAlert = within(centeredSection as HTMLElement).getByRole('alert');
    expect(centeredAlert).toHaveClass('error-boundary-card');
    expect(centeredAlert).toHaveTextContent('View unavailable');
  });
});

describe('ProfileTrustHeader, StatusCard, PollCard, and MediaGrid ARIA semantics', () => {
  it('ProfileTrustHeader has zero prohibited aria-labels and exposes role="img" on verified icons', () => {
    const account = makeAccount('elena', 'elena', {
      locked: true,
      bot: true,
      group: true,
      suspended: true,
      roles: [{ id: 'r1', name: 'Moderator', color: '#4fd1a5' }],
      fields: [
        {
          name: 'Website',
          value: '<a href="https://example.org">example.org</a>',
          verified_at: '2026-01-01T00:00:00Z',
        },
      ],
    });
    const mutual = makeAccount('kai', 'kai', { display_name: 'Kai Takahashi' });

    const { container } = render(
      <AppProvider>
        <ProfileTrustHeader
          account={account}
          rel={null}
          isMe={false}
          isAuthenticated={false}
          relationshipBusy={false}
          familiarFollowers={[mutual]}
          onToggleFollow={vi.fn()}
          onToggleMute={vi.fn()}
          onToggleBlock={vi.fn()}
          onRelChange={vi.fn()}
          onOpenAccount={vi.fn()}
        />
      </AppProvider>,
    );

    expect(findProhibitedAriaLabels(container)).toHaveLength(0);
    expect(screen.getByRole('group', { name: 'Account badges' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Verified' })).toBeInTheDocument();
  });

  it('StatusCard and PollCard have zero prohibited aria-labels and expose role="img" on meaningful icons', () => {
    const author = makeAccount('a1', 'sam', { display_name: 'Sam' });
    const poll: Poll = {
      id: 'poll-1',
      expires_at: null,
      expired: true,
      multiple: false,
      votes_count: 10,
      voters_count: 10,
      voted: true,
      own_votes: [0],
      options: [
        { title: 'Option A', votes_count: 7 },
        { title: 'Option B', votes_count: 3 },
      ],
      emojis: [],
    };
    const status = makeStatus('st-1', author, { visibility: 'unlisted' });

    const { container } = render(
      <AppProvider>
        <StatusCard status={status} />
        <PollCard poll={poll} onUpdated={vi.fn()} />
      </AppProvider>,
    );

    expect(findProhibitedAriaLabels(container)).toHaveLength(0);
    expect(screen.getByRole('img', { name: 'Visibility: unlisted' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Poll results' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Your vote' })).toBeInTheDocument();
  });

  it('MediaGrid exposes accessible aria-label on audio attachments with description and fallback', () => {
    const attachments: MediaAttachment[] = [
      {
        id: 'aud-1',
        type: 'audio',
        url: 'https://cdn.example.invalid/dawn.mp3',
        preview_url: null,
        description: 'Dawn chorus in the woods',
      },
      {
        id: 'aud-2',
        type: 'audio',
        url: 'https://cdn.example.invalid/untitled.mp3',
        preview_url: null,
        description: null,
      },
    ];

    const { container } = render(
      <AppProvider>
        <MediaGrid attachments={attachments} />
      </AppProvider>,
    );

    const audios = container.querySelectorAll('audio');
    expect(audios).toHaveLength(2);
    expect(audios[0]).toHaveAttribute('aria-label', 'Dawn chorus in the woods');
    expect(audios[1]).toHaveAttribute('aria-label', 'Audio attachment');
  });
});

describe('MediaLightbox debounced polite slide announcements', () => {
  it('announces settled slide position and alt caption without moving focus and debounces rapid navigation', async () => {
    const user = userEvent.setup();
    const media: MediaAttachment[] = [
      {
        id: 'img-1',
        type: 'image',
        url: 'https://cdn.example.invalid/1.jpg',
        preview_url: null,
        description: 'First slide description',
      },
      {
        id: 'img-2',
        type: 'image',
        url: 'https://cdn.example.invalid/2.jpg',
        preview_url: null,
        description: 'Second slide description',
      },
      {
        id: 'img-3',
        type: 'image',
        url: 'https://cdn.example.invalid/3.jpg',
        preview_url: null,
        description: null,
      },
    ];

    const Harness: React.FC = () => {
      const { openLightbox } = useAppActions();
      return (
        <>
          <button type="button" onClick={() => openLightbox(media, 0)}>
            Open viewer
          </button>
          <MediaLightbox />
        </>
      );
    };

    render(
      <AppProvider>
        <Harness />
      </AppProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Open viewer' }));
    const dialog = screen.getByRole('dialog', { name: 'Media viewer' });
    const liveRegion = dialog.querySelector('.sr-only[role="status"][aria-live="polite"][aria-atomic="true"]');
    expect(liveRegion).not.toBeNull();
    expect(liveRegion).toHaveTextContent('');

    // Focus the Next media button and navigate rapidly twice
    const nextBtn = screen.getByRole('button', { name: 'Next media' });
    nextBtn.focus();
    expect(document.activeElement).toBe(nextBtn);

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });

    // Slide counter updated to 3 / 3 immediately, focus stayed on Next media button
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    expect(document.activeElement).toBe(nextBtn);

    // Debounced announcement settles on slide 3 (no alt description)
    await waitFor(() => {
      expect(liveRegion).toHaveTextContent('Item 3 of 3');
    });

    // Navigate back to slide 2 -> announces slide position and alt description
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    await waitFor(() => {
      expect(liveRegion).toHaveTextContent('Item 2 of 3. Second slide description');
    });
    expect(document.activeElement).toBe(nextBtn);
  });
});
