import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { DemoMastodonClient } from '../api/mockClient';
import { AppProvider, useApp } from '../state/AppContext';
import { StatusCard } from '../components/StatusCard';
import { BoostsCarousel } from '../components/BoostsCarousel';
import type { Account, Status } from '../api/types';

function makeAccount(id: string, username: string, displayName: string): Account {
  return {
    id,
    username,
    acct: `${username}@example.social`,
    display_name: displayName,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '',
    url: `https://example.social/@${username}`,
    avatar: 'https://example.social/avatar.png',
    avatar_static: 'https://example.social/avatar.png',
    header: '',
    header_static: '',
    followers_count: 10,
    following_count: 10,
    statuses_count: 10,
    emojis: [],
    fields: [],
  };
}

function makeStatus(id: string, account: Account, content: string): Status {
  return {
    id,
    created_at: new Date().toISOString(),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: `https://example.social/statuses/${id}`,
    url: `https://example.social/@${account.username}/${id}`,
    replies_count: 1,
    reblogs_count: 2,
    favourites_count: 3,
    edited_at: null,
    content,
    reblog: null,
    account,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
  };
}

const InspectorProbe: React.FC = () => {
  const { inspector, route } = useApp();
  return (
    <div data-testid="probe">
      <span data-testid="inspector-state">
        {inspector
          ? `${inspector.kind}:${
              'statusId' in inspector
                ? inspector.statusId
                : 'accountId' in inspector
                  ? inspector.accountId
                  : 'collectionId' in inspector
                    ? inspector.collectionId
                    : ''
            }`
          : 'none'}
      </span>
      <span data-testid="route-state">{route.view === 'tag' ? `tag:${route.tag}` : route.view}</span>
    </div>
  );
};

describe('Stretched primary action button across interactive cards (WCAG 2.2 SC 4.1.2 / 2.1.1 / 2.4.7)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1440 });
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('renders StatusCard with a non-focusable article and a stretched primary button that opens via Enter and Space without nesting sibling controls', async () => {
    const user = userEvent.setup();
    const author = makeAccount('a1', 'elena', 'Elena Rostova');
    const status = makeStatus(
      'st-1',
      author,
      '<p>Exploring <a href="#tag-a11y" class="hashtag">#a11y</a> patterns in Solarium.</p>',
    );

    render(
      <AppProvider>
        <StatusCard status={status} topicTags={['Design']} />
        <InspectorProbe />
      </AppProvider>,
    );

    const article = screen.getByRole('article');
    expect(article).not.toHaveAttribute('tabindex');
    expect(article).not.toHaveAttribute('role');

    const trigger = within(article).getByRole('button', {
      name: /Open thread by Elena Rostova \(@elena@example\.social\)/i,
    });
    expect(trigger).toHaveClass('stretched-card-trigger');

    const topicPill = within(article).getByRole('button', { name: 'Design' });
    const authorBtn = within(article).getByRole('button', { name: 'Elena Rostova' });
    const moreBtn = within(article).getByRole('button', { name: 'More post actions' });
    const hashtagLink = within(article).getByRole('link', { name: '#a11y' });

    // None of the sibling controls are nested inside the primary trigger button
    expect(trigger.contains(topicPill)).toBe(false);
    expect(trigger.contains(authorBtn)).toBe(false);
    expect(trigger.contains(moreBtn)).toBe(false);
    expect(trigger.contains(hashtagLink)).toBe(false);

    // Sibling controls are elevated above the stretched overlay
    expect(topicPill).toHaveClass('stretched-card-interactive');
    expect(authorBtn).toHaveClass('stretched-card-interactive');
    expect(moreBtn).toHaveClass('stretched-card-interactive');

    // Clicking a sibling topic pill navigates without opening the thread inspector
    await user.click(topicPill);
    expect(screen.getByTestId('route-state')).toHaveTextContent('tag:Design');
    expect(screen.getByTestId('inspector-state')).toHaveTextContent('none');

    // Keyboard Enter on the stretched trigger opens the thread
    trigger.focus();
    expect(document.activeElement).toBe(trigger);
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('inspector-state')).toHaveTextContent('thread:st-1');

    // Clicking author profile button switches inspector to profile instead of thread
    await user.click(authorBtn);
    expect(screen.getByTestId('inspector-state')).toHaveTextContent('profile:a1');

    // Keyboard Space on the stretched trigger opens the thread again
    trigger.focus();
    await user.keyboard(' ');
    expect(screen.getByTestId('inspector-state')).toHaveTextContent('thread:st-1');
  });

  it('renders BoostsCarousel slides with a non-focusable article and a stretched primary button', async () => {
    const user = userEvent.setup();
    const booster = makeAccount('b1', 'samira', 'Samira Osei');
    const author = makeAccount('a2', 'devon', 'Devon Brooks');
    const orig = makeStatus('orig-99', author, '<p>Boosted content</p>');
    const boost: Status = { ...makeStatus('boost-99', booster, ''), reblog: orig };

    render(
      <AppProvider>
        <BoostsCarousel items={[boost]} topicTagsById={new Map([['orig-99', ['UX']]])} />
        <InspectorProbe />
      </AppProvider>,
    );

    const article = screen.getByRole('article');
    expect(article).not.toHaveAttribute('tabindex');
    expect(article).not.toHaveAttribute('role');

    const trigger = within(article).getByRole('button', {
      name: /Open boosted post by Devon Brooks \(@devon@example\.social\)/i,
    });
    expect(trigger).toHaveClass('stretched-card-trigger');

    const topicPill = within(article).getByRole('button', { name: 'UX' });
    expect(trigger.contains(topicPill)).toBe(false);
    expect(topicPill).toHaveClass('stretched-card-interactive');

    // Clicking topic pill does not open the thread
    await user.click(topicPill);
    expect(screen.getByTestId('route-state')).toHaveTextContent('tag:UX');
    expect(screen.getByTestId('inspector-state')).toHaveTextContent('none');

    // Keyboard Enter on trigger opens the boosted post thread
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('inspector-state')).toHaveTextContent('thread:orig-99');
  });

  it('renders NotificationsView rows without role="button" and keeps Accept/Reject as sibling buttons outside the primary trigger', async () => {
    const user = userEvent.setup();
    const origGetGrouped = DemoMastodonClient.prototype.getGroupedNotifications;
    const groupedSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'getGroupedNotifications')
      .mockImplementation(async function (this: DemoMastodonClient, opts) {
        const res = await origGetGrouped.call(this, opts);
        const { items: reqs } = await this.getFollowRequests();
        const requester = reqs[0];
        if (!requester || res.notification_groups.some((g) => g.type === 'follow_request')) {
          return res;
        }
        return {
          ...res,
          accounts: [requester, ...res.accounts.filter((a) => a.id !== requester.id)],
          notification_groups: [
            {
              group_key: 'follow_request:test-req',
              notifications_count: 1,
              type: 'follow_request',
              most_recent_notification_id: 'n-follow-req-1',
              page_min_id: 'n-follow-req-1',
              page_max_id: 'n-follow-req-1',
              latest_page_notification_at: new Date().toISOString(),
              sample_account_ids: [requester.id],
              status_id: null,
            },
            ...res.notification_groups,
          ],
        };
      });

    try {
      render(<App />);
      await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
      });

      await user.click(screen.getAllByRole('button', { name: /Notifications/i })[0]);
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
      });

      await waitFor(() => {
        expect(document.querySelectorAll('.notif-row').length).toBeGreaterThan(0);
      });

      const rows = Array.from(document.querySelectorAll('.notif-row')) as HTMLElement[];
      for (const row of rows) {
        expect(row).not.toHaveAttribute('role', 'button');
        expect(row).not.toHaveAttribute('tabindex');
      }

      // Find the follow request row with Accept and Reject buttons
      const acceptBtn = await screen.findByRole('button', { name: /^Accept$/i });
      const rejectBtn = screen.getByRole('button', { name: /^Reject$/i });
      const followReqRow = acceptBtn.closest('.notif-row') as HTMLElement;
      expect(followReqRow).toBeInTheDocument();
      expect(followReqRow.closest('[role="button"]')).toBeNull();

      const rowTrigger = within(followReqRow).getByRole('button', { name: /view profile/i });
      expect(rowTrigger).toHaveClass('stretched-card-trigger');
      expect(rowTrigger.contains(acceptBtn)).toBe(false);
      expect(rowTrigger.contains(rejectBtn)).toBe(false);

      // Activating the stretched trigger opens the actor profile in the inspector
      rowTrigger.focus();
      await user.keyboard('{Enter}');
      expect(await screen.findByRole('region', { name: /Profile/i })).toBeInTheDocument();

      // Close inspector and verify clicking Accept does NOT reopen the profile inspector
      await user.click(screen.getByRole('button', { name: /Close inspector/i }));
      await waitFor(() => {
        expect(screen.queryByRole('region', { name: /Profile/i })).not.toBeInTheDocument();
      });
      await user.click(acceptBtn);
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: /^Accept$/i })).not.toBeInTheDocument();
      });
      expect(screen.queryByRole('region', { name: /Profile/i })).not.toBeInTheDocument();
    } finally {
      groupedSpy.mockRestore();
    }
  });

  it('renders MessagesView conversation rows with non-focusable articles and stretched primary buttons', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    await user.click(screen.getAllByRole('button', { name: /Messages/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Messages' })).toBeInTheDocument();
    });

    const list = await screen.findByRole('list', { name: 'Private conversations' });
    const articles = within(list).getAllByRole('article');
    expect(articles.length).toBeGreaterThan(0);

    for (const article of articles) {
      expect(article).not.toHaveAttribute('tabindex');
      expect(article).not.toHaveAttribute('role');
      const trigger = within(article).getByRole('button', { name: /^Open (unread )?conversation with/i });
      expect(trigger).toHaveClass('stretched-card-trigger');
      const avatarBtns = within(article).getAllByRole('button', { name: /^View profile of/i });
      for (const btn of avatarBtns) {
        expect(trigger.contains(btn)).toBe(false);
        expect(btn).toHaveClass('stretched-card-interactive');
      }
    }

    // Pressing Enter on the first conversation trigger opens the Thread Inspector
    const firstTrigger = within(articles[0]).getByRole('button', { name: /^Open (unread )?conversation with/i });
    firstTrigger.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('region', { name: /Thread Inspector/i })).toBeInTheDocument();
  });

  it('preserves j, k, Enter, and o keyboard shortcuts in TimelineView', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
      expect(screen.getAllByRole('article').length).toBeGreaterThan(1);
    });

    fireEvent.keyDown(window, { key: 'j' });
    await waitFor(() => {
      expect(document.querySelector('.status-card.is-selected')).toBeInTheDocument();
    });

    fireEvent.keyDown(window, { key: 'o' });
    expect(await screen.findByRole('region', { name: /Thread Inspector/i })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Thread Inspector/i })).not.toBeInTheDocument();
    });

    fireEvent.keyDown(window, { key: 'j' });
    fireEvent.keyDown(window, { key: 'k' });
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(await screen.findByRole('region', { name: /Thread Inspector/i })).toBeInTheDocument();
  });

  it('enforces 24px minimum target size on .stretched-card-interactive and compact card buttons in app.css (WCAG 2.2 SC 2.5.8)', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf-8');

    const selectors = [
      '.stretched-card-interactive',
      '.status-author-btn',
      '.thread-parent-chip',
      '.topic-reason-pill',
      '.translate-trigger-btn',
    ];

    for (const selector of selectors) {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rule = css.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{[^}]*\\}`))?.[0] ?? '';
      expect(rule, `Expected CSS rule for ${selector}`).not.toBe('');
      expect(rule, `Expected min-width: 24px on ${selector}`).toMatch(/min-width:\s*24px\s*;/);
      expect(rule, `Expected min-height: 24px on ${selector}`).toMatch(/min-height:\s*24px\s*;/);
    }

    const authorBtnRule = css.match(/(?:^|\n)\.status-author-btn\s*\{[^}]*\}/)?.[0] ?? '';
    expect(authorBtnRule).toMatch(/display:\s*inline-flex\s*;/);
    expect(authorBtnRule).toMatch(/align-items:\s*center\s*;/);
  });

  it('applies stretched-card-interactive and compact button classes on StatusCard topic, parent, author, and translate controls', () => {
    const author = makeAccount('a3', 'kenji', 'Kenji Sato');
    const status: Status = {
      ...makeStatus('st-ja-1', author, '<p>おはようございます！</p>'),
      language: 'ja',
    };
    const onJump = vi.fn();

    render(
      <AppProvider>
        <StatusCard
          status={status}
          topicTags={['Fediverse']}
          replyingTo={{ label: 'Elena Rostova', isOp: true, onJump }}
        />
      </AppProvider>,
    );

    const article = screen.getByRole('article');
    const topicPill = within(article).getByRole('button', { name: 'Fediverse' });
    const parentChip = within(article).getByRole('button', { name: /Replying to Elena Rostova/i });
    const authorBtn = within(article).getByRole('button', { name: 'Kenji Sato' });

    expect(topicPill).toHaveClass('topic-reason-pill', 'stretched-card-interactive');
    expect(parentChip).toHaveClass('thread-parent-chip', 'stretched-card-interactive');
    expect(authorBtn).toHaveClass('status-author-btn', 'stretched-card-interactive');
  });
});
