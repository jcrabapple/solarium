import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoMastodonClient } from '../api/mockClient';
import type { ScheduledStatus, Status } from '../api/types';
import { AppProvider, useApp } from '../state/AppContext';
import { FieldError, FormField, mergeDescribedBy } from '../components/FormField';
import { CollectionsView } from '../components/CollectionsView';
import { CompactComposer } from '../components/CompactComposer';
import { ComposerModal } from '../components/ComposerModal';
import { EditProfileModal } from '../components/EditProfileModal';
import { ExploreView } from '../components/ExploreView';
import { FilterPostModal } from '../components/FilterPostModal';
import { LanguagePicker } from '../components/LanguagePicker';
import { ListsView } from '../components/ListsView';
import { ScheduledPostsModal } from '../components/ScheduledPostsModal';
import { resetDraftStoreForTests } from '../utils/drafts';

function seedDemoSession(): string {
  const sessionId = 'demo:solarium.demo';
  localStorage.setItem(
    'solarium:sessions:v1',
    JSON.stringify([
      {
        id: sessionId,
        instance: 'solarium.demo',
        accessToken: 'demo-token',
        mode: 'demo',
      },
    ]),
  );
  localStorage.setItem('solarium:active-session:v1', sessionId);
  return sessionId;
}

function makeStatus(overrides: Partial<Status> = {}): Status {
  return {
    id: 'st-form-1',
    created_at: new Date().toISOString(),
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    sensitive: false,
    spoiler_text: '',
    visibility: 'public',
    language: 'en',
    uri: 'https://solarium.demo/statuses/st-form-1',
    url: 'https://solarium.demo/@elena/st-form-1',
    replies_count: 0,
    reblogs_count: 0,
    favourites_count: 0,
    edited_at: null,
    content: '<p>Sample status for filtering</p>',
    reblog: null,
    account: {
      id: 'elena',
      username: 'elena',
      acct: 'elena@solarium.demo',
      display_name: 'Elena',
      locked: false,
      bot: false,
      created_at: '2024-01-01T00:00:00Z',
      note: '',
      url: 'https://solarium.demo/@elena',
      avatar: '',
      avatar_static: '',
      header: '',
      header_static: '',
      followers_count: 10,
      following_count: 10,
      statuses_count: 5,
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

function renderWithApp(ui: React.ReactNode) {
  let ctxRef: ReturnType<typeof useApp> | null = null;
  const Harness: React.FC = () => {
    ctxRef = useApp();
    return <>{ui}</>;
  };
  const utils = render(
    <AppProvider>
      <Harness />
    </AppProvider>,
  );
  return {
    ...utils,
    getCtx: () => ctxRef!,
  };
}

describe('FormField and FieldError primitives', () => {
  it('wires htmlFor, aria-invalid, aria-describedby, hint, and role="alert" with unique IDs', () => {
    const { rerender } = render(
      <FormField label="Server domain" hint="Enter a Mastodon host">
        {({ id, ariaDescribedBy, ariaInvalid }) => (
          <input
            id={id}
            type="text"
            aria-invalid={ariaInvalid}
            aria-describedby={ariaDescribedBy}
          />
        )}
      </FormField>,
    );

    const input = screen.getByLabelText('Server domain');
    const label = screen.getByText('Server domain').closest('label');
    expect(label).toHaveAttribute('for', input.id);
    expect(input).not.toHaveAttribute('aria-invalid');
    const hint = screen.getByText('Enter a Mastodon host');
    expect(input).toHaveAttribute('aria-describedby', hint.id);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    rerender(
      <FormField
        label="Server domain"
        hint="Enter a Mastodon host"
        error="Invalid server domain"
      >
        {({ id, ariaDescribedBy, ariaInvalid }) => (
          <input
            id={id}
            type="text"
            aria-invalid={ariaInvalid}
            aria-describedby={ariaDescribedBy}
          />
        )}
      </FormField>,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Invalid server domain');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', `${hint.id} ${alert.id}`);
  });

  it('returns null from FieldError when message is empty and deduplicates mergeDescribedBy tokens', () => {
    const { container } = render(<FieldError id="err-empty" message={null} />);
    expect(container.firstChild).toBeNull();

    expect(mergeDescribedBy(null, undefined, false, '')).toBeUndefined();
    expect(mergeDescribedBy('a', 'b a', 'c')).toBe('a b c');
  });

  it('coordinates LanguagePicker with FormField via aria-labelledby without conflicting aria-label', async () => {
    const user = userEvent.setup();
    render(
      <FormField label="Preferred language">
        {({ id, labelId }) => (
          <LanguagePicker
            id={id}
            ariaLabelledBy={labelId}
            value="en"
            onChange={() => {}}
          />
        )}
      </FormField>,
    );

    const label = screen.getByText('Preferred language');
    const trigger = screen.getByRole('button', { name: /Preferred language English/i });
    expect(trigger).not.toHaveAttribute('aria-label');
    expect(trigger).toHaveAttribute('aria-labelledby');

    await user.click(label);
    // Clicking the associated <label htmlFor> activates the LanguagePicker trigger button
    expect(await screen.findByRole('dialog', { name: /Select language/i })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
  });
});

describe('FormField and FieldError adoption across Solarium forms', () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await resetDraftStoreForTests();
    seedDemoSession();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('links FilterPostModal input#filter-new-name to actionError via aria-invalid and aria-describedby', async () => {
    const user = userEvent.setup();
    const { getCtx } = renderWithApp(<FilterPostModal />);

    await waitFor(() => {
      expect(getCtx().client?.isAuthenticated).toBe(true);
    });

    act(() => {
      getCtx().openFilterPostModal({ status: makeStatus() });
    });

    const dialog = await screen.findByRole('dialog', { name: /Filter this post/i });
    await user.click(within(dialog).getByRole('button', { name: /Create new filter/i }));

    const nameInput = within(dialog).getByLabelText('Filter name') as HTMLInputElement;
    expect(nameInput.id).toBe('filter-new-name');
    expect(nameInput).not.toHaveAttribute('aria-invalid');

    // Submit form directly with empty name (bypassing native required constraint to test validation)
    const form = nameInput.closest('form')!;
    fireEvent.submit(form);

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/Enter a name for the new filter/i);
    expect(nameInput).toHaveAttribute('aria-invalid', 'true');
    expect(nameInput).toHaveAttribute('aria-describedby', alert.id);

    await user.type(nameInput, 'Quiet Weekends');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(nameInput).not.toHaveAttribute('aria-invalid');
  });

  it('binds ExploreView serverInputError to the server input via aria-invalid and aria-describedby', async () => {
    const user = userEvent.setup();
    renderWithApp(<ExploreView />);

    const changeServerBtn = await screen.findByRole('button', { name: /Change server/i });
    await user.click(changeServerBtn);

    const serverInput = screen.getByLabelText(/Fediverse server domain to explore/i);
    await user.type(serverInput, 'not a valid host!!!');
    await user.click(screen.getByRole('button', { name: /Explore server/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/valid server domain/i);
    expect(serverInput).toHaveAttribute('aria-invalid', 'true');
    expect(serverInput).toHaveAttribute('aria-describedby', alert.id);
  });

  it('renders persistent visible labels for pre-filled CollectionsView, ListsView, and EditProfileModal edit forms', async () => {
    const user = userEvent.setup();

    // CollectionsView inline edit form
    const colView = renderWithApp(<CollectionsView />);
    const editColBtn = await screen.findByRole('button', { name: /^Edit collection /i });
    await user.click(editColBtn);

    const colName = screen.getByLabelText('Collection name') as HTMLInputElement;
    const colDesc = screen.getByLabelText('Collection description') as HTMLTextAreaElement;
    const colTag = screen.getByLabelText('Collection hashtag') as HTMLInputElement;
    const colLang = screen.getByLabelText('Collection language') as HTMLButtonElement;

    expect(colName.value.length).toBeGreaterThan(0);
    expect(screen.getByText('Collection name').tagName).toBe('LABEL');
    expect(screen.getByText('Collection description').tagName).toBe('LABEL');
    expect(screen.getByText('Collection hashtag').tagName).toBe('LABEL');
    expect(screen.getByText('Collection language').tagName).toBe('LABEL');
    expect(colDesc).toBeInTheDocument();
    expect(colTag).toBeInTheDocument();
    expect(colLang.tagName).toBe('BUTTON');
    expect(colLang).not.toHaveAttribute('aria-label');
    expect(colLang).toHaveAttribute('aria-labelledby');
    colView.unmount();

    // ListsView inline edit form
    const listView = renderWithApp(<ListsView />);
    const editListBtns = await screen.findAllByRole('button', { name: /^Edit list /i });
    await user.click(editListBtns[0]);

    const listName = screen.getByLabelText('Edit list name') as HTMLInputElement;
    const repliesPolicy = screen.getByLabelText('Edit replies policy') as HTMLSelectElement;
    expect(listName.value.length).toBeGreaterThan(0);
    expect(screen.getByText('Edit list name').tagName).toBe('LABEL');
    expect(screen.getByText('Edit replies policy').tagName).toBe('LABEL');
    expect(repliesPolicy.tagName).toBe('SELECT');
    listView.unmount();

    // EditProfileModal alt text and metadata fields
    const profileView = renderWithApp(<EditProfileModal />);
    await waitFor(() => {
      expect(profileView.getCtx().currentAccount).not.toBeNull();
    });
    act(() => {
      profileView.getCtx().setEditProfileOpen(true);
    });

    const dialog = await screen.findByRole('dialog', { name: /Edit Profile/i });
    expect(within(dialog).getByText('Avatar ALT description').tagName).toBe('LABEL');
    expect(within(dialog).getByText('Header ALT description').tagName).toBe('LABEL');
    expect(within(dialog).getByLabelText('Avatar ALT description')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Header ALT description')).toBeInTheDocument();

    if (!within(dialog).queryByLabelText('Field 1 label')) {
      await user.click(within(dialog).getByRole('button', { name: /Add field/i }));
    }
    expect(within(dialog).getByText('Field 1 label').tagName).toBe('LABEL');
    expect(within(dialog).getByText('Field 1 value').tagName).toBe('LABEL');
    expect(within(dialog).getByLabelText('Field 1 label')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Field 1 value')).toBeInTheDocument();
    profileView.unmount();
  });

  it('sets aria-invalid and non-color overflow FieldError on CompactComposer and merges with ComposerErrorBanner', async () => {
    const user = userEvent.setup();
    vi.spyOn(DemoMastodonClient.prototype, 'createStatus').mockRejectedValueOnce(
      new Error('Server overloaded'),
    );

    const { getCtx } = renderWithApp(
      <CompactComposer
        inputId="quick-test-input"
        ariaLabel="Quick post"
        placeholder="Share something"
        submitLabel="Post"
        submittingLabel="Posting…"
        surface="quick"
        draftId="quick:test"
        origin="quick"
        defaultVisibility="public"
      />,
    );

    await waitFor(() => {
      expect(getCtx().client?.isAuthenticated).toBe(true);
    });

    const textarea = screen.getByLabelText('Quick post') as HTMLTextAreaElement;

    // Trigger submit error first
    await user.type(textarea, 'Hello');
    await user.click(screen.getByRole('button', { name: /^Post$/i }));

    const submitBanner = await screen.findByRole('alert');
    expect(submitBanner).toHaveTextContent('Server overloaded');
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(textarea).toHaveAttribute('aria-describedby', submitBanner.id);

    // Exceed 500-character limit while submit banner is still visible
    fireEvent.change(textarea, { target: { value: 'a'.repeat(505) } });

    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(2);
    const overflowAlert = alerts.find((el) => /exceeds the 500-character limit by 5 characters/i.test(el.textContent ?? ''));
    expect(overflowAlert).toBeTruthy();
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    const describedByIds = (textarea.getAttribute('aria-describedby') ?? '').split(/\s+/);
    expect(describedByIds).toContain(submitBanner.id);
    expect(describedByIds).toContain(overflowAlert!.id);
  });

  it('labels ComposerModal poll inputs, shows overflow FieldError, and links schedule errors to input#composer-schedule-at', async () => {
    const user = userEvent.setup();
    const { getCtx } = renderWithApp(<ComposerModal />);

    await waitFor(() => {
      expect(getCtx().client?.isAuthenticated).toBe(true);
    });

    act(() => {
      getCtx().openComposer();
    });

    const dialog = await screen.findByRole('dialog', { name: /New Post/i });
    const textarea = within(dialog).getByLabelText(/Post text/i) as HTMLTextAreaElement;

    // Poll options have persistent visible labels even when populated
    await user.click(within(dialog).getByRole('button', { name: /^Poll$/i }));
    const opt1 = within(dialog).getByLabelText('Option 1') as HTMLInputElement;
    const opt2 = within(dialog).getByLabelText('Option 2') as HTMLInputElement;
    await user.type(opt1, 'Coffee');
    await user.type(opt2, 'Tea');
    expect(within(dialog).getByText('Option 1').tagName).toBe('LABEL');
    expect(within(dialog).getByText('Option 2').tagName).toBe('LABEL');
    expect(opt1.value).toBe('Coffee');

    // Overflow error sets aria-invalid and links non-color FieldError
    fireEvent.change(textarea, { target: { value: 'x'.repeat(503) } });
    const overflowAlert = await within(dialog).findByRole('alert');
    expect(overflowAlert).toHaveTextContent(/exceeds the 500-character limit by 3 characters/i);
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(textarea).toHaveAttribute('aria-describedby', overflowAlert.id);

    // Fix overflow, test schedule input error linking
    fireEvent.change(textarea, { target: { value: 'Scheduled post text' } });
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(textarea).not.toHaveAttribute('aria-invalid');

    await user.click(within(dialog).getByRole('button', { name: /^Schedule$/i }));
    const scheduleInput = within(dialog).getByLabelText(/Publish at:/i) as HTMLInputElement;
    expect(scheduleInput.id).toBe('composer-schedule-at');

    const submitBtn = dialog.querySelector('button[type="submit"]') as HTMLButtonElement;
    await user.click(submitBtn);

    const scheduleAlert = await within(dialog).findByRole('alert');
    expect(scheduleAlert).toHaveTextContent(/at least 5 minutes in the future/i);
    expect(scheduleInput).toHaveAttribute('aria-invalid', 'true');
    expect(scheduleInput).toHaveAttribute('aria-describedby', scheduleAlert.id);
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows a persistent linked FieldError instead of a toast for invalid reschedule times in ScheduledPostsModal', async () => {
    const user = userEvent.setup();
    const futureIso = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    const scheduledItem: ScheduledStatus = {
      id: 'sched-1',
      scheduled_at: futureIso,
      params: { text: 'Queued post', visibility: 'public' },
      media_attachments: [],
    };
    vi.spyOn(DemoMastodonClient.prototype, 'getScheduledStatuses').mockResolvedValue({
      items: [scheduledItem],
      nextMaxId: null,
    });
    const updateSpy = vi
      .spyOn(DemoMastodonClient.prototype, 'updateScheduledStatus')
      .mockResolvedValue({ ...scheduledItem, scheduled_at: new Date(Date.now() + 4 * 60 * 60_000).toISOString() });

    const { getCtx } = renderWithApp(<ScheduledPostsModal />);

    await waitFor(() => {
      expect(getCtx().client?.isAuthenticated).toBe(true);
    });

    act(() => {
      getCtx().setScheduledModalOpen(true);
    });

    const dialog = await screen.findByRole('dialog', { name: /Scheduled Posts/i });
    expect(await within(dialog).findByText('Queued post')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /^Reschedule$/i }));

    const dateInput = within(dialog).getByLabelText('New publish date and time') as HTMLInputElement;
    expect(within(dialog).getByText('New publish date and time').tagName).toBe('LABEL');

    // Enter a timestamp in the past
    fireEvent.change(dateInput, { target: { value: '2020-01-01T10:00' } });
    await user.click(within(dialog).getByRole('button', { name: /^Save$/i }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/at least 5 minutes in the future/i);
    expect(dateInput).toHaveAttribute('aria-invalid', 'true');
    expect(dateInput).toHaveAttribute('aria-describedby', alert.id);
    expect(updateSpy).not.toHaveBeenCalled();

    // Valid future timestamp clears error and saves
    const validFuture = new Date(Date.now() + 4 * 60 * 60_000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const localValid = `${validFuture.getFullYear()}-${pad(validFuture.getMonth() + 1)}-${pad(validFuture.getDate())}T${pad(validFuture.getHours())}:${pad(validFuture.getMinutes())}`;
    fireEvent.change(dateInput, { target: { value: localValid } });
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /^Save$/i }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
  });
});
