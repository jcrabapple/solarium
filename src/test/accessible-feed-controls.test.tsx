import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MessageCircle } from 'lucide-react';
import { AppProvider, useApp } from '../state/AppContext';
import { StatusActionButton } from '../components/StatusActionButton';
import { StatusCard } from '../components/StatusCard';
import { BoostsCarousel } from '../components/BoostsCarousel';
import { MediaGrid } from '../components/MediaGrid';
import { QuoteCard } from '../components/QuoteCard';
import type { Account, MediaAttachment, Quote, Status } from '../api/types';

const DemoSessionHarness: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { startDemoSession, capabilities } = useApp();
  return (
    <>
      {!capabilities.quoteAuthoring && (
        <button type="button" onClick={() => void startDemoSession()}>
          Start demo
        </button>
      )}
      {children}
    </>
  );
};

const sampleAccount: Account = {
  id: 'acc-1',
  username: 'elena',
  acct: 'elena@typo.social',
  display_name: 'Elena Vance',
  locked: false,
  bot: false,
  created_at: '2025-01-01T00:00:00Z',
  note: '',
  url: 'https://typo.social/@elena',
  avatar: 'https://example.com/avatar.png',
  avatar_static: 'https://example.com/avatar.png',
  header: '',
  header_static: '',
  followers_count: 100,
  following_count: 50,
  statuses_count: 20,
  emojis: [],
  fields: [],
};

function makeStatus(overrides: Partial<Status> = {}): Status {
  return {
    id: 'st-1',
    created_at: '2026-12-20T12:00:00Z',
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://typo.social/users/elena/statuses/st-1',
    url: 'https://typo.social/@elena/st-1',
    replies_count: 1250,
    reblogs_count: 42,
    favourites_count: 3400,
    quotes_count: 15,
    edited_at: '2026-12-20T12:05:00Z',
    content: '<p>Hello accessible world!</p>',
    reblog: null,
    account: sampleAccount,
    media_attachments: [],
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
    ...overrides,
  };
}

describe('Accessible naming in shared feed controls (WCAG 2.2 SC 2.5.3)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('StatusActionButton composes accessible names from sr-only label and visible compact count without aria-label override', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <StatusActionButton
        label="Reply"
        count={1250}
        icon={<MessageCircle size={18} aria-hidden="true" />}
        onClick={onClick}
      />,
    );

    const btn = screen.getByRole('button', { name: 'Reply 1.3k' });
    expect(btn).not.toHaveAttribute('aria-label');
    expect(btn).toHaveTextContent('1.3k');

    rerender(
      <StatusActionButton
        label="Quote"
        count={0}
        hideZeroCount
        icon={<MessageCircle size={18} aria-hidden="true" />}
        onClick={onClick}
      />,
    );
    const zeroQuoteBtn = screen.getByRole('button', { name: 'Quote' });
    expect(zeroQuoteBtn).not.toHaveAttribute('aria-label');
    expect(zeroQuoteBtn.textContent).toBe('Quote');
  });

  it('StatusCard Edited button starts with "Edited" and action buttons include exact compact counts without parentheses', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <DemoSessionHarness>
          <StatusCard status={makeStatus()} />
        </DemoSessionHarness>
      </AppProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Start demo' }));

    const editedBtn = screen.getByRole('button', { name: /^Edited\s*, view post edit history$/ });
    expect(editedBtn).not.toHaveAttribute('aria-label');

    const replyBtn = screen.getByRole('button', { name: 'Reply 1.3k' });
    const boostBtn = screen.getByRole('button', { name: 'Boost 42' });
    const favBtn = screen.getByRole('button', { name: 'Favourite 3.4k' });
    const quoteBtn = await screen.findByRole('button', { name: 'Quote 15' });

    for (const btn of [replyBtn, boostBtn, favBtn, quoteBtn]) {
      expect(btn).not.toHaveAttribute('aria-label');
    }
  });

  it('BoostsCarousel action buttons include exact compact counts without parenthesized raw counts', async () => {
    const user = userEvent.setup();
    const boosted = makeStatus({
      id: 'boost-wrapper',
      reblog: makeStatus({
        id: 'orig-1',
        replies_count: 7,
        reblogs_count: 1200,
        favourites_count: 99,
      }),
    });

    render(
      <AppProvider>
        <DemoSessionHarness>
          <BoostsCarousel items={[boosted]} />
        </DemoSessionHarness>
      </AppProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Start demo' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Quote' })).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Reply 7' })).not.toHaveAttribute('aria-label');
    expect(screen.getByRole('button', { name: 'Boost 1.2k' })).not.toHaveAttribute('aria-label');
    expect(screen.getByRole('button', { name: 'Favourite 99' })).not.toHaveAttribute('aria-label');
    expect(screen.getByRole('button', { name: 'Quote' })).not.toHaveAttribute('aria-label');
  });

  it('MediaGrid ALT badge button starts with "ALT" and has no overriding aria-label', async () => {
    const user = userEvent.setup();
    const attachments: MediaAttachment[] = [
      {
        id: 'm1',
        type: 'image',
        url: 'https://example.com/photo.jpg',
        preview_url: 'https://example.com/photo.jpg',
        description: 'Sunlit greenhouse with terracotta pots',
      },
    ];

    render(
      <AppProvider>
        <MediaGrid attachments={attachments} />
      </AppProvider>,
    );

    const altBtn = screen.getByRole('button', { name: 'ALT description for attachment 1' });
    expect(altBtn).not.toHaveAttribute('aria-label');
    expect(altBtn).toHaveAttribute('aria-expanded', 'false');

    await user.click(altBtn);
    expect(altBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Sunlit greenhouse with terracotta pots/i)).toBeInTheDocument();
  });

  it('QuoteCard renders a semantic region without outer role="button", exposes a keyboard-focusable trigger, and keeps nested RichText links independent', () => {
    const quotedStatus = makeStatus({
      id: 'quoted-1',
      content: '<p>Check out <a href="https://example.org/spec">the WCAG spec</a> for details.</p>',
    });
    const quote: Quote = {
      state: 'accepted',
      quoted_status: quotedStatus,
    };

    const { container } = render(
      <AppProvider>
        <QuoteCard quote={quote} />
      </AppProvider>,
    );

    const quoteRegion = screen.getByRole('region', { name: 'Quoted post by Elena Vance' });
    expect(quoteRegion).not.toHaveAttribute('role', 'button');
    expect(quoteRegion).not.toHaveAttribute('tabindex');

    const triggerBtn = within(quoteRegion).getByRole('button', {
      name: /Elena Vance.*@elena@typo\.social.*, open quoted post/i,
    });
    expect(triggerBtn).not.toHaveAttribute('aria-label');

    // Nested link inside RichText is NOT inside any button element
    const nestedLink = within(quoteRegion).getByRole('link', { name: 'the WCAG spec' });
    expect(nestedLink.closest('button, [role="button"]')).toBeNull();
    expect(container.querySelector('.quote-card[role="button"]')).toBeNull();
  });

  it('establishes position: relative containing blocks on .action-btn and .boosts-track so .sr-only labels do not escape horizontal overflow containers', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');

    const actionBtnRule = css.match(/(?:^|\n)\.action-btn\s*\{[^}]*\}/)?.[0] ?? '';
    expect(actionBtnRule).toMatch(/position:\s*relative\s*;/);

    const boostsTrackRule = css.match(/(?:^|\n)\.boosts-track\s*\{[^}]*\}/)?.[0] ?? '';
    expect(boostsTrackRule).toMatch(/position:\s*relative\s*;/);
  });
});
