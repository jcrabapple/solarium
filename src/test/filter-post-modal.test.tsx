import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { DemoMastodonClient } from '../api/mockClient';

describe('Filter this post end-to-end flow in Demo mode', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('filters a post with an existing warn filter in two clicks after opening the overflow menu, then removes it in Settings -> Filters', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
      expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
    });

    // Open overflow menu on first post (Elena Rostova)
    const firstCard = screen.getAllByRole('article')[0];
    await user.click(within(firstCard).getByRole('button', { name: /More post actions/i }));

    // Click 1: Filter this post
    const filterMenuItem = screen.getByRole('menuitem', { name: /Filter this post/i });
    await user.click(filterMenuItem);

    // Modal opens with post preview and pre-selected existing filter ("Spoiler / Movie Buzz")
    const dialog = await screen.findByRole('dialog', { name: /Filter this post/i });
    expect(within(dialog).getByTestId('filter-post-preview')).toHaveTextContent(/Elena Rostova/i);
    const radio = await within(dialog).findByRole('radio', { name: /Spoiler \/ Movie Buzz/i });
    expect(radio).toBeChecked();

    // Click 2: Apply filter
    await user.click(within(dialog).getByRole('button', { name: /Apply filter/i }));

    // Modal closes and post collapses immediately with filter warning
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Filter this post/i })).not.toBeInTheDocument();
    });
    expect(await screen.findByText(/Filtered: Spoiler \/ Movie Buzz/i)).toBeInTheDocument();

    // Navigate to Settings -> Filters and verify filtered post count & expandable Remove button
    await user.click(screen.getAllByRole('button', { name: /^Settings$/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Settings & Accessibility/i })).toBeInTheDocument();
    });
    await user.click(screen.getByRole('tab', { name: /^Filters$/i }));
    expect(await screen.findByText(/1 filtered post/i)).toBeInTheDocument();

    const toggleBtn = screen.getByRole('button', { name: /Filtered posts \(1\)/i });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');

    // Remove the filtered post from the filter
    const removeBtn = await screen.findByRole('button', { name: /Remove filtered post/i });
    await user.click(removeBtn);

    await waitFor(() => {
      expect(screen.getByText(/0 filtered posts/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Filtered posts \(1\)/i })).not.toBeInTheDocument();
  }, 15000);

  it('creates a new hide filter inline in FilterPostModal and hides the post immediately', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
      expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
    });

    const firstCard = screen.getAllByRole('article')[0];
    expect(firstCard).toHaveTextContent(/Single-column timelines read/i);

    await user.click(within(firstCard).getByRole('button', { name: /More post actions/i }));
    await user.click(screen.getByRole('menuitem', { name: /Filter this post/i }));

    const dialog = await screen.findByRole('dialog', { name: /Filter this post/i });
    await within(dialog).findByRole('radio', { name: /Spoiler \/ Movie Buzz/i });

    // Switch to inline Create new filter form
    const createToggle = within(dialog).getByRole('button', { name: /Create new filter/i });
    await user.click(createToggle);
    expect(createToggle).toHaveAttribute('aria-expanded', 'true');

    await user.type(within(dialog).getByLabelText(/Filter name/i), 'Quiet Weekends');
    await user.selectOptions(within(dialog).getByLabelText(/^Action$/i), 'hide');
    await user.selectOptions(within(dialog).getByLabelText(/^Duration$/i), '86400');

    await user.click(within(dialog).getByRole('button', { name: /Apply filter/i }));

    // Modal closes and post is hidden from Home timeline
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Filter this post/i })).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.queryByText(/Single-column timelines read/i)).not.toBeInTheDocument();
    });
  }, 15000);

  it('closes FilterPostModal on Escape without filtering the post', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
    });

    const firstCard = screen.getAllByRole('article')[0];
    await user.click(within(firstCard).getByRole('button', { name: /More post actions/i }));
    await user.click(screen.getByRole('menuitem', { name: /Filter this post/i }));

    await screen.findByRole('dialog', { name: /Filter this post/i });
    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Filter this post/i })).not.toBeInTheDocument();
    });
    expect(screen.getByText(/Single-column timelines read/i)).toBeInTheDocument();
  }, 15000);
});

describe('DemoMastodonClient filter status reflection on refresh', () => {
  it('applies added FilterStatus entries on timeline refresh and removes them after deleteFilterStatus', async () => {
    const client = new DemoMastodonClient();
    const initialHome = await client.getTimeline('home');
    const target = initialHome.find((s) => !s.reblog && !s.filtered?.length);
    expect(target).toBeDefined();
    const targetId = target!.id;

    const fs = await client.addFilterStatus('flt-demo-1', targetId);
    const afterAdd = await client.getTimeline('home');
    const filteredPost = afterAdd.find((s) => s.id === targetId);
    expect(filteredPost?.filtered?.some((f) => f.filter.id === 'flt-demo-1')).toBe(true);

    await client.deleteFilterStatus(fs.id);
    const afterDelete = await client.getTimeline('home');
    const restoredPost = afterDelete.find((s) => s.id === targetId);
    expect(restoredPost?.filtered?.some((f) => f.filter.id === 'flt-demo-1')).toBeFalsy();
  });
});
