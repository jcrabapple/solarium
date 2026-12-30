import { describe, expect, it, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { AppProvider, useApp } from '../state/AppContext';
import { QuoteCard } from '../components/QuoteCard';
import { BoostsCarousel } from '../components/BoostsCarousel';
import type { Account, Quote, Status } from '../api/types';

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
      <span data-testid="inspector-state">{inspector ? `${inspector.kind}:${'statusId' in inspector ? inspector.statusId : ''}` : 'none'}</span>
      <span data-testid="route-state">{route.view === 'tag' ? `tag:${route.tag}` : route.view}</span>
    </div>
  );
};

describe('Semantic HTML & ARIA fixes across core components', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('renders TimelineView and TopicsView with semantic section regions instead of role="feed"', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    const homeRegion = await screen.findByRole('region', { name: 'Home' });
    expect(homeRegion.tagName).toBe('SECTION');
    expect(document.querySelector('[role="feed"]')).toBeNull();

    await user.click(screen.getByRole('button', { name: /Library/i }));
    await user.click(screen.getAllByRole('button', { name: /^Topics$/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Topics' })).toBeInTheDocument();
    });

    const topicsRegion = await screen.findByRole('region', { name: 'Topics timeline' });
    expect(topicsRegion.tagName).toBe('SECTION');
    expect(document.querySelector('[role="feed"]')).toBeNull();
  });

  it('renders BoostsCarousel using native ul/li wrappers with un-overridden article cards', () => {
    const booster = makeAccount('b1', 'samira', 'Samira Osei');
    const author = makeAccount('a1', 'elena', 'Elena Rostova');
    const orig = makeStatus('orig-1', author, '<p>Hello from a boosted post</p>');
    const boost: Status = {
      ...makeStatus('boost-1', booster, ''),
      reblog: orig,
    };

    render(
      <AppProvider>
        <BoostsCarousel items={[boost]} />
      </AppProvider>,
    );

    const list = screen.getByRole('list');
    expect(list.tagName).toBe('UL');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(items[0].tagName).toBe('LI');

    const article = within(items[0]).getByRole('article');
    expect(article.tagName).toBe('ARTICLE');
    expect(article.getAttribute('role')).toBeNull();
  });

  it('renders QuoteCard without nested interactive elements and supports keyboard tabbing to both trigger and inline links', async () => {
    const user = userEvent.setup();
    const author = makeAccount('q1', 'devon', 'Devon Brooks');
    const quotedStatus = makeStatus(
      'quoted-42',
      author,
      '<p>Checking out <a href="#tag-accessibility" class="hashtag">#accessibility</a> improvements.</p>',
    );
    const quote: Quote = {
      state: 'accepted',
      quoted_status: quotedStatus,
    };

    const { container } = render(
      <AppProvider>
        <QuoteCard quote={quote} />
        <InspectorProbe />
      </AppProvider>,
    );

    const card = container.querySelector('.quote-card') as HTMLElement;
    expect(card).toBeInTheDocument();
    expect(card.tagName).toBe('SECTION');
    expect(card.getAttribute('role')).toBeNull();
    expect(card.getAttribute('tabindex')).toBeNull();

    const openBtn = screen.getByRole('button', { name: /Devon Brooks.*@devon@example\.social.*, open quoted post/i });
    expect(openBtn).not.toHaveAttribute('aria-label');
    const hashtagLink = screen.getByRole('link', { name: '#accessibility' });

    // Inline link is NOT nested inside the quote-open button
    expect(openBtn.contains(hashtagLink)).toBe(false);

    // Keyboard tab stops reach both the button and the inline link independently
    await user.tab();
    expect(document.activeElement).toBe(openBtn);
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('inspector-state')).toHaveTextContent('thread:quoted-42');

    await user.tab();
    expect(document.activeElement).toBe(hashtagLink);
    await user.click(hashtagLink);
    expect(screen.getByTestId('route-state')).toHaveTextContent('tag:accessibility');
  });

  it('renders MessagesView with native ul/li rows and accessible .sr-only Unread indicator', async () => {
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
    expect(list.tagName).toBe('UL');
    const listItems = within(list).getAllByRole('listitem');
    expect(listItems.length).toBeGreaterThan(0);

    for (const li of listItems) {
      expect(li.tagName).toBe('LI');
      const article = within(li).getByRole('article');
      expect(article.getAttribute('role')).toBeNull();
    }

    const unreadDots = list.querySelectorAll('.conversation-unread-dot');
    expect(unreadDots.length).toBeGreaterThan(0);
    for (const dot of unreadDots) {
      expect(dot).toHaveAttribute('aria-hidden', 'true');
      expect(dot).not.toHaveAttribute('aria-label');
    }
    expect(within(list).getAllByText('Unread').length).toBe(unreadDots.length);
  });

  it('implements APG combobox semantics, Shift+Tab passthrough, and blur/outside-click dismissal in MentionTextarea', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^New Post$/i }));
    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    const textarea = within(dialog).getByRole('combobox', { name: /Post text/i }) as HTMLTextAreaElement;

    expect(textarea.tagName).toBe('TEXTAREA');
    expect(textarea).toHaveAttribute('role', 'combobox');
    expect(textarea).toHaveAttribute('aria-expanded', 'false');
    expect(textarea).toHaveAttribute('aria-haspopup', 'listbox');
    expect(textarea).toHaveAttribute('aria-autocomplete', 'list');
    expect(textarea).not.toHaveAttribute('aria-controls');
    expect(textarea).not.toHaveAttribute('aria-activedescendant');

    const mentionField = textarea.closest('.mention-field') as HTMLElement;
    const liveStatus = within(mentionField).getByRole('status');
    expect(liveStatus).toHaveAttribute('aria-live', 'polite');
    expect(liveStatus).toHaveTextContent('');

    // Spy on scrollIntoView to verify active option scrolling on ArrowDown
    const origScrollIntoView = Element.prototype.scrollIntoView;
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    try {
      // Type '@' to open suggestions from demo directory
      await user.type(textarea, 'Hello @');

      const listbox = await within(dialog).findByRole('listbox', { name: 'Mention suggestions' });
      const options = within(listbox).getAllByRole('option');
      expect(options.length).toBeGreaterThan(1);
      expect(listbox).toHaveAttribute('tabindex', '0');
      expect(textarea).toHaveAttribute('aria-expanded', 'true');
      expect(textarea).toHaveAttribute('aria-controls', listbox.id);
      expect(textarea).toHaveAttribute('aria-activedescendant', options[0].id);
      expect(options[0]).toHaveAttribute('aria-selected', 'true');

      // Live region announces suggestion count only (no individual option text)
      const countAnnouncement = `${options.length} mention suggestions available.`;
      expect(liveStatus).toHaveTextContent(countAnnouncement);
      expect(liveStatus.textContent).not.toMatch(/1 of/);

      // ArrowDown moves selection, updates aria-activedescendant, scrolls active option into view, and does not repeat option text in live region
      scrollIntoViewMock.mockClear();
      await user.keyboard('{ArrowDown}');
      expect(textarea).toHaveAttribute('aria-activedescendant', options[1].id);
      expect(options[0]).toHaveAttribute('aria-selected', 'false');
      expect(options[1]).toHaveAttribute('aria-selected', 'true');
      expect(scrollIntoViewMock).toHaveBeenCalledWith({ block: 'nearest' });
      expect(liveStatus).toHaveTextContent(countAnnouncement);

      // Escape while focused on ul.mention-popover closes the menu and returns focus to textarea
      listbox.focus();
      expect(document.activeElement).toBe(listbox);
      await user.keyboard('{Escape}');
      expect(within(dialog).queryByRole('listbox', { name: 'Mention suggestions' })).not.toBeInTheDocument();
      expect(document.activeElement).toBe(textarea);
      expect(textarea).toHaveAttribute('aria-expanded', 'false');
      expect(textarea).not.toHaveAttribute('aria-controls');
      expect(textarea).not.toHaveAttribute('aria-activedescendant');
      expect(liveStatus).toHaveTextContent('');

      // Shift+Tab while open moves focus backward without inserting a suggestion and dismisses the popover
      await user.type(textarea, ' @el');
      await within(dialog).findByRole('listbox', { name: 'Mention suggestions' });
      const valueBeforeShiftTab = textarea.value;
      await user.tab({ shift: true });
      expect(document.activeElement).not.toBe(textarea);
      expect(textarea.value).toBe(valueBeforeShiftTab);
      expect(within(dialog).queryByRole('listbox', { name: 'Mention suggestions' })).not.toBeInTheDocument();
      expect(textarea).toHaveAttribute('aria-expanded', 'false');

      // Blur outside .mention-field dismisses the popover
      await user.click(textarea);
      await user.type(textarea, ' @el');
      await within(dialog).findByRole('listbox', { name: 'Mention suggestions' });
      const closeBtn = within(dialog).getByRole('button', { name: /Close/i });
      closeBtn.focus();
      await waitFor(() => {
        expect(within(dialog).queryByRole('listbox', { name: 'Mention suggestions' })).not.toBeInTheDocument();
      });

      // Outside pointerdown / click dismisses the popover
      await user.click(textarea);
      await user.type(textarea, ' @el');
      await within(dialog).findByRole('listbox', { name: 'Mention suggestions' });
      const dialogHeading = within(dialog).getByRole('heading', { name: /New Post/i });
      await user.click(dialogHeading);
      await waitFor(() => {
        expect(within(dialog).queryByRole('listbox', { name: 'Mention suggestions' })).not.toBeInTheDocument();
      });

      // Start a new @mention token and select with Enter
      await user.click(textarea);
      await user.type(textarea, ' @el');
      await within(dialog).findByRole('listbox', { name: 'Mention suggestions' });
      await user.keyboard('{Enter}');
      expect(textarea.value).toContain('@elena@typo.social ');
      expect(within(dialog).queryByRole('listbox', { name: 'Mention suggestions' })).not.toBeInTheDocument();
      expect(textarea).toHaveAttribute('aria-expanded', 'false');

      // Arrow keys while closed preserve aria-expanded="false"
      await user.keyboard('{ArrowUp}{ArrowDown}');
      expect(textarea).toHaveAttribute('aria-expanded', 'false');
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView;
    }
  });
});
