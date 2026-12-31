import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { LeftRail } from '../components/LeftRail';
import {
  AppProvider,
  resolveRouteForSessionSwitch,
  useApp,
  type RouteState,
} from '../state/AppContext';
import type { AuthSession, CredentialAccount } from '../api/types';
import { countDrafts, deleteDraftsForSession, saveDraft } from '../utils/drafts';

const SESSIONS_KEY = 'solarium:sessions:v1';
const ACTIVE_SESSION_KEY = 'solarium:active-session:v1';

function makeAccount(overrides: Partial<CredentialAccount>): CredentialAccount {
  return {
    id: 'acc-1',
    username: 'alex',
    acct: 'alex',
    display_name: 'Alex Rivera',
    locked: false,
    bot: false,
    created_at: '2024-01-01T00:00:00.000Z',
    note: '',
    url: 'https://solarium.demo/@alex',
    avatar: 'https://solarium.demo/avatars/alex.png',
    avatar_static: 'https://solarium.demo/avatars/alex.png',
    header: '',
    header_static: '',
    followers_count: 642,
    following_count: 218,
    statuses_count: 104,
    emojis: [],
    fields: [],
    ...overrides,
  };
}

function makeOAuthSession(
  instance: string,
  accountOverrides: Partial<CredentialAccount>,
): AuthSession {
  const account = makeAccount(accountOverrides);
  return {
    id: `oauth:${instance}:${account.id}`,
    instance,
    accessToken: `token-${instance}`,
    clientId: `client-${instance}`,
    clientSecret: `secret-${instance}`,
    mode: 'oauth',
    account,
  };
}

function makeDraft(sessionId: string, id: string, text: string) {
  const now = Date.now();
  return {
    id,
    sessionId,
    surface: 'composer' as const,
    text,
    spoilerText: '',
    showCW: false,
    visibility: 'public' as const,
    quotePolicy: 'public' as const,
    language: 'en',
    sensitiveMedia: false,
    media: [],
    poll: null,
    scheduleOpen: false,
    scheduledAt: '',
    replyTo: null,
    quoteStatus: null,
    directTo: null,
    createdAt: now,
    updatedAt: now,
  };
}

function mockMastodonFetch(sessionsByHost: Record<string, CredentialAccount | null>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const host = new URL(url).host;

    if (url.includes('/oauth/revoke')) {
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/v1/accounts/verify_credentials')) {
      const account = sessionsByHost[host];
      if (account) {
        return new Response(JSON.stringify(account), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }
    if (url.includes('/api/v2/instance') || url.includes('/api/v1/instance')) {
      return new Response(
        JSON.stringify({ domain: host, title: host, version: '4.3.0', description: '' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/v1/preferences')) {
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

describe('resolveRouteForSessionSwitch', () => {
  const nonAccountScopedRoutes: RouteState[] = [
    { view: 'home' },
    { view: 'notifications' },
    { view: 'messages' },
    { view: 'local' },
    { view: 'federated' },
    { view: 'explore' },
    { view: 'search', query: 'mastodon', tab: 'posts' },
    { view: 'topics' },
    { view: 'bookmarks' },
    { view: 'favourites' },
    { view: 'lists' },
    { view: 'tag', tag: 'fediverse' },
    { view: 'settings', tab: 'preferences' },
  ];

  it('preserves all non-account-scoped routes when switching to an authenticated session', () => {
    for (const route of nonAccountScopedRoutes) {
      expect(resolveRouteForSessionSwitch(route, 'oauth')).toEqual(route);
      expect(resolveRouteForSessionSwitch(route, 'demo')).toEqual(route);
    }
  });

  it('falls back to home for server-ID-scoped routes when switching to an authenticated session', () => {
    expect(resolveRouteForSessionSwitch({ view: 'list', listId: '42', title: 'Tech' }, 'oauth')).toEqual({
      view: 'home',
    });
    expect(resolveRouteForSessionSwitch({ view: 'profile', accountId: '99' }, 'oauth')).toEqual({
      view: 'home',
    });
    expect(resolveRouteForSessionSwitch({ view: 'thread', statusId: '123' }, 'oauth')).toEqual({
      view: 'home',
    });
  });

  it('preserves public-compatible routes and falls back to local for auth-only or server-ID-scoped routes when switching to public', () => {
    const publicRoutes: RouteState[] = [
      { view: 'local' },
      { view: 'federated' },
      { view: 'explore' },
      { view: 'search', query: 'coffee' },
      { view: 'tag', tag: 'photography' },
      { view: 'settings', tab: 'about' },
    ];
    for (const route of publicRoutes) {
      expect(resolveRouteForSessionSwitch(route, 'public')).toEqual(route);
    }

    const fallbackRoutes: RouteState[] = [
      { view: 'home' },
      { view: 'notifications' },
      { view: 'messages' },
      { view: 'bookmarks' },
      { view: 'favourites' },
      { view: 'lists' },
      { view: 'topics' },
      { view: 'list', listId: '42' },
      { view: 'profile', accountId: '99' },
      { view: 'thread', statusId: '123' },
    ];
    for (const route of fallbackRoutes) {
      expect(resolveRouteForSessionSwitch(route, 'public')).toEqual({ view: 'local' });
    }
  });

  it('normalizes authenticated-only settings tabs to preferences when switching to a public session', () => {
    for (const tab of ['account', 'filters', 'moderation'] as const) {
      expect(resolveRouteForSessionSwitch({ view: 'settings', tab }, 'public')).toEqual({
        view: 'settings',
        tab: 'preferences',
      });
      expect(resolveRouteForSessionSwitch({ view: 'settings', tab }, 'oauth')).toEqual({
        view: 'settings',
        tab,
      });
    }
    expect(resolveRouteForSessionSwitch({ view: 'settings', tab: 'preferences' }, 'public')).toEqual({
      view: 'settings',
      tab: 'preferences',
    });
    expect(resolveRouteForSessionSwitch({ view: 'settings', tab: 'about' }, 'public')).toEqual({
      view: 'settings',
      tab: 'about',
    });
    expect(resolveRouteForSessionSwitch({ view: 'settings' }, 'public')).toEqual({
      view: 'settings',
    });
  });

  it('uses the defined danger color token for the account switcher sign-out control', () => {
    const appCss = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
    expect(appCss).toMatch(/\.account-switcher-signout:hover,[\s\S]*?color:\s*var\(--danger-color\);/);
    expect(appCss).not.toMatch(/var\(--danger\)/);
  });
});

describe('Account switcher UI, sign-out confirmation, and route preservation', () => {
  const sessionA = makeOAuthSession('solarium.demo', {
    id: 'acc-a',
    username: 'alex',
    acct: 'alex',
    display_name: 'Alex Rivera',
    avatar: 'https://solarium.demo/avatars/alex-a.png',
    avatar_static: 'https://solarium.demo/avatars/alex-a.png',
  });
  const sessionB = makeOAuthSession('mastodon.social', {
    id: 'acc-b',
    username: 'alex',
    acct: 'alex',
    display_name: 'Alex Rivera',
    avatar: 'https://mastodon.social/avatars/alex-b.png',
    avatar_static: 'https://mastodon.social/avatars/alex-b.png',
  });
  const publicSession: AuthSession = {
    id: 'public:hachyderm.io',
    instance: 'hachyderm.io',
    accessToken: null,
    mode: 'public',
    account: null,
  };

  let fetchSpy: ReturnType<typeof mockMastodonFetch> | null = null;

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
    await deleteDraftsForSession(sessionA.id);
    await deleteDraftsForSession(sessionB.id);
    await deleteDraftsForSession(publicSession.id);
  });

  afterEach(() => {
    fetchSpy?.mockRestore();
    fetchSpy = null;
  });

  it('shows avatars, full @username@domain handles, active checkmark, and guest label in switcher', async () => {
    const user = userEvent.setup();
    localStorage.setItem(SESSIONS_KEY, JSON.stringify([sessionA, sessionB, publicSession]));
    localStorage.setItem(ACTIVE_SESSION_KEY, sessionA.id);
    fetchSpy = mockMastodonFetch({
      'solarium.demo': sessionA.account,
      'mastodon.social': sessionB.account,
      'hachyderm.io': null,
    });

    let ctxRef: ReturnType<typeof useApp> | null = null;
    const Harness: React.FC = () => {
      ctxRef = useApp();
      return (
        <>
          <LeftRail />
          <ConfirmDialog />
        </>
      );
    };

    render(
      <AppProvider>
        <Harness />
      </AppProvider>,
    );

    const switcherToggle = await screen.findByRole('button', { name: /Switch or add account/i });
    await user.click(switcherToggle);

    const group = screen.getByRole('group', { name: /Connected accounts/i });

    // Both duplicate @alex accounts display distinct full handles with title tooltips
    const handleA = within(group).getByText('@alex@solarium.demo');
    const handleB = within(group).getByText('@alex@mastodon.social');
    expect(handleA).toHaveAttribute('title', '@alex@solarium.demo');
    expect(handleB).toHaveAttribute('title', '@alex@mastodon.social');

    // Avatars are rendered for both accounts
    const avatars = group.querySelectorAll('img.account-switcher-avatar');
    expect(avatars).toHaveLength(2);
    expect(avatars[0]).toHaveAttribute('src', 'https://solarium.demo/avatars/alex-a.png');
    expect(avatars[1]).toHaveAttribute('src', 'https://mastodon.social/avatars/alex-b.png');

    // Guest session shows server domain with (Guest) label
    expect(within(group).getByTitle('hachyderm.io (Guest)')).toHaveTextContent('hachyderm.io (Guest)');

    // Active row has aria-current="true" and a Check icon; inactive row does not
    const activeBtn = handleA.closest('button')!;
    const inactiveBtn = handleB.closest('button')!;
    expect(activeBtn).toHaveAttribute('aria-current', 'true');
    expect(activeBtn.querySelector('svg.lucide-check')).not.toBeNull();
    expect(inactiveBtn).not.toHaveAttribute('aria-current');
    expect(inactiveBtn.querySelector('svg.lucide-check')).toBeNull();

    // Clicking the active row closes the switcher without resetting an open inspector or route
    act(() => {
      ctxRef!.navigate({ view: 'notifications' });
      ctxRef!.openInspector({ kind: 'profile', accountId: '42' });
    });
    expect(ctxRef!.inspector).toEqual({ kind: 'profile', accountId: '42' });

    await user.click(activeBtn);
    expect(screen.queryByRole('group', { name: /Connected accounts/i })).not.toBeInTheDocument();
    expect(switcherToggle).toHaveFocus();
    expect(ctxRef!.route).toEqual({ view: 'notifications' });
    expect(ctxRef!.inspector).toEqual({ kind: 'profile', accountId: '42' });

    // Reopening and pressing Escape closes the switcher and returns focus to the toggle
    await user.click(switcherToggle);
    const groupReopened = screen.getByRole('group', { name: /Connected accounts/i });
    within(groupReopened).getByText('@alex@mastodon.social').closest('button')!.focus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: /Connected accounts/i })).not.toBeInTheDocument();
    expect(switcherToggle).toHaveFocus();
  });

  it('gates sign-out behind danger ConfirmDialog with draft count, preserves state on cancel, and removes session on confirm', async () => {
    const user = userEvent.setup();
    localStorage.setItem(SESSIONS_KEY, JSON.stringify([sessionA, sessionB, publicSession]));
    localStorage.setItem(ACTIVE_SESSION_KEY, sessionA.id);
    fetchSpy = mockMastodonFetch({
      'solarium.demo': sessionA.account,
      'mastodon.social': sessionB.account,
      'hachyderm.io': null,
    });

    await saveDraft(makeDraft(sessionA.id, 'composer:1', 'First draft for Alex A'));
    await saveDraft(makeDraft(sessionA.id, 'composer:2', 'Second draft for Alex A'));
    await saveDraft(makeDraft(sessionB.id, 'composer:1', 'Draft for Alex B'));

    render(
      <AppProvider>
        <LeftRail />
        <ConfirmDialog />
      </AppProvider>,
    );

    await user.click(await screen.findByRole('button', { name: /Switch or add account/i }));

    // Public guest session skips draft-count phrasing when draft count is 0
    await user.click(screen.getByRole('button', { name: 'Sign out of hachyderm.io' }));
    const guestDialog = await screen.findByRole('alertdialog', { name: 'Sign out of hachyderm.io?' });
    expect(guestDialog).toHaveAccessibleDescription(
      'Signing out removes this guest session from your browser.',
    );
    await user.click(within(guestDialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    // Clicking sign-out on sessionA opens danger dialog naming full handle and exact draft count
    const signOutA = screen.getByRole('button', { name: 'Sign out of @alex@solarium.demo' });
    await user.click(signOutA);

    const dialog = await screen.findByRole('alertdialog', {
      name: 'Sign out of @alex@solarium.demo?',
    });
    expect(dialog).toHaveAccessibleDescription(
      'Signing out revokes this session and permanently deletes 2 saved drafts for this account.',
    );

    const cancelBtn = within(dialog).getByRole('button', { name: 'Cancel' });
    const confirmBtn = within(dialog).getByRole('button', { name: 'Sign out' });
    expect(confirmBtn).toHaveClass('btn-danger');
    await waitFor(() => {
      expect(cancelBtn).toHaveFocus();
    });

    // Cancelling keeps sessionA active and preserves its drafts
    await user.click(cancelBtn);
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(await countDrafts(sessionA.id)).toBe(2);
    expect(screen.getByRole('button', { name: 'Sign out of @alex@solarium.demo' })).toBeInTheDocument();

    // Confirming removes sessionA, deletes its drafts, and leaves sessionB's drafts intact
    await user.click(screen.getByRole('button', { name: 'Sign out of @alex@solarium.demo' }));
    const dialog2 = await screen.findByRole('alertdialog', {
      name: 'Sign out of @alex@solarium.demo?',
    });
    await user.click(within(dialog2).getByRole('button', { name: 'Sign out' }));

    await waitFor(async () => {
      expect(await countDrafts(sessionA.id)).toBe(0);
    });
    expect(await countDrafts(sessionB.id)).toBe(1);
    expect(screen.queryByRole('group', { name: /Connected accounts/i })).not.toBeInTheDocument();
  });

  it('preserves non-account-scoped routes on switchSession and falls back only when required', async () => {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify([sessionA, sessionB, publicSession]));
    localStorage.setItem(ACTIVE_SESSION_KEY, sessionA.id);
    fetchSpy = mockMastodonFetch({
      'solarium.demo': sessionA.account,
      'mastodon.social': sessionB.account,
      'hachyderm.io': null,
    });

    let ctxRef: ReturnType<typeof useApp> | null = null;
    const Harness: React.FC = () => {
      ctxRef = useApp();
      return null;
    };

    render(
      <AppProvider>
        <Harness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(ctxRef?.activeSession?.id).toBe(sessionA.id);
    });

    // Switching to the same session is a no-op
    act(() => {
      ctxRef!.navigate({ view: 'notifications' });
      ctxRef!.openInspector({ kind: 'thread', statusId: 'st-1' });
    });
    act(() => {
      ctxRef!.switchSession(sessionA.id);
    });
    expect(ctxRef!.route).toEqual({ view: 'notifications' });
    expect(ctxRef!.inspector).toEqual({ kind: 'thread', statusId: 'st-1' });

    // Switching to another authenticated account preserves notifications and clears inspector
    act(() => {
      ctxRef!.switchSession(sessionB.id);
    });
    expect(ctxRef!.activeSession?.id).toBe(sessionB.id);
    expect(ctxRef!.route).toEqual({ view: 'notifications' });
    expect(ctxRef!.inspector).toBeNull();

    // Switching from a server-ID-scoped profile route falls back to home
    act(() => {
      ctxRef!.navigate({ view: 'profile', accountId: 'remote-77' });
    });
    act(() => {
      ctxRef!.switchSession(sessionA.id);
    });
    expect(ctxRef!.activeSession?.id).toBe(sessionA.id);
    expect(ctxRef!.route).toEqual({ view: 'home' });

    // Switching from an auth-only route to a public session falls back to local
    act(() => {
      ctxRef!.navigate({ view: 'bookmarks' });
    });
    act(() => {
      ctxRef!.switchSession(publicSession.id);
    });
    expect(ctxRef!.activeSession?.id).toBe(publicSession.id);
    expect(ctxRef!.route).toEqual({ view: 'local' });

    // Switching from a public-compatible route (explore) back to authenticated preserves explore
    act(() => {
      ctxRef!.navigate({ view: 'explore' });
    });
    act(() => {
      ctxRef!.switchSession(sessionA.id);
    });
    expect(ctxRef!.activeSession?.id).toBe(sessionA.id);
    expect(ctxRef!.route).toEqual({ view: 'explore' });

    // Switching from an authenticated-only settings tab to public normalizes to preferences
    act(() => {
      ctxRef!.navigate({ view: 'settings', tab: 'account' });
    });
    act(() => {
      ctxRef!.switchSession(publicSession.id);
    });
    expect(ctxRef!.activeSession?.id).toBe(publicSession.id);
    expect(ctxRef!.route).toEqual({ view: 'settings', tab: 'preferences' });
  });

  it('surfaces persistent demo identity in account card, switcher, exit dialog, and clears it when switching to live OAuth', async () => {
    const user = userEvent.setup();
    const demoSession: AuthSession = {
      id: 'demo:solarium.demo',
      instance: 'solarium.demo',
      accessToken: 'demo-token',
      mode: 'demo',
      account: makeAccount({
        id: 'demo-alex',
        username: 'alex',
        acct: 'alex@solarium.demo',
        display_name: 'Alex Rivera',
      }),
    };
    const liveSession = makeOAuthSession('mastodon.social', {
      id: 'acc-live',
      username: 'elena',
      acct: 'elena',
      display_name: 'Elena Rostova',
      avatar: 'https://mastodon.social/avatars/elena.png',
      avatar_static: 'https://mastodon.social/avatars/elena.png',
    });

    await deleteDraftsForSession(demoSession.id);
    await deleteDraftsForSession(liveSession.id);

    localStorage.setItem(SESSIONS_KEY, JSON.stringify([demoSession, liveSession]));
    localStorage.setItem(ACTIVE_SESSION_KEY, demoSession.id);
    fetchSpy = mockMastodonFetch({
      'mastodon.social': liveSession.account,
    });

    let ctxRef: ReturnType<typeof useApp> | null = null;
    const Harness: React.FC = () => {
      ctxRef = useApp();
      return (
        <>
          <LeftRail />
          <ConfirmDialog />
        </>
      );
    };

    const { container } = render(
      <AppProvider>
        <Harness />
      </AppProvider>,
    );

    // 1. Account card shows persistent Demo badge, tinted class, local-sandbox note, and Connect account CTA
    const accountCard = container.querySelector('.account-card') as HTMLElement;
    expect(accountCard).toHaveClass('is-demo');
    expect(within(accountCard).getByText('Demo')).toBeInTheDocument();
    expect(within(accountCard).getByText(/Local sandbox · stays on this device/i)).toBeInTheDocument();

    const connectBtn = within(accountCard).getByRole('button', { name: 'Connect account' });
    await user.click(connectBtn);
    expect(ctxRef!.authModalOpen).toBe(true);
    act(() => {
      ctxRef!.setAuthModalOpen(false);
    });

    // 2. Switcher renders Demo badge next to populated Alex Rivera account, and omits it on live OAuth account
    const switcherToggle = screen.getByRole('button', { name: /Switch or add account/i });
    await user.click(switcherToggle);
    const group = screen.getByRole('group', { name: /Connected accounts/i });

    const demoRow = within(group).getByText('@alex@solarium.demo').closest('.account-switcher-row') as HTMLElement;
    const liveRow = within(group).getByText('@elena@mastodon.social').closest('.account-switcher-row') as HTMLElement;
    expect(within(demoRow).getByText('Demo')).toBeInTheDocument();
    expect(within(liveRow).queryByText('Demo')).not.toBeInTheDocument();

    // 3. Clicking Exit demo workspace opens non-destructive dialog with local-sandbox copy (no drafts)
    await user.click(within(demoRow).getByRole('button', { name: 'Exit demo workspace' }));
    const demoDialog = await screen.findByRole('alertdialog', { name: 'Exit demo workspace?' });
    expect(demoDialog).toHaveAccessibleDescription(
      'Exiting the demo workspace removes this local sandbox from your browser and clears any local demo drafts. No live Mastodon server is affected.',
    );
    const exitDemoBtn = within(demoDialog).getByRole('button', { name: 'Exit demo' });
    expect(exitDemoBtn).toHaveClass('btn-primary');
    expect(exitDemoBtn).not.toHaveClass('btn-danger');
    await user.click(within(demoDialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    // With a saved demo draft, the exit dialog reports the exact local demo draft count
    await saveDraft(makeDraft(demoSession.id, 'composer:demo-1', 'Sample demo draft'));
    await user.click(within(demoRow).getByRole('button', { name: 'Exit demo workspace' }));
    const demoDraftDialog = await screen.findByRole('alertdialog', { name: 'Exit demo workspace?' });
    expect(demoDraftDialog).toHaveAccessibleDescription(
      'Exiting the demo workspace removes this local sandbox from your browser and clears 1 saved demo draft. No live Mastodon server is affected.',
    );
    await user.click(within(demoDraftDialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    // 4. Switching to the live OAuth session removes demo card cues and restores live-account sign-out copy
    await user.click(within(liveRow).getByRole('button', { name: /Elena Rostova/i }));
    await waitFor(() => {
      expect(ctxRef!.activeSession?.id).toBe(liveSession.id);
    });
    expect(accountCard).not.toHaveClass('is-demo');
    expect(within(accountCard).queryByText('Demo')).not.toBeInTheDocument();
    expect(within(accountCard).queryByText(/Local sandbox/i)).not.toBeInTheDocument();
    expect(within(accountCard).queryByRole('button', { name: 'Connect account' })).not.toBeInTheDocument();

    // Live session sign-out still shows danger revocation dialog
    await user.click(screen.getByRole('button', { name: /Switch or add account/i }));
    const liveSignOutBtn = screen.getByRole('button', { name: 'Sign out of @elena@mastodon.social' });
    await user.click(liveSignOutBtn);
    const liveDialog = await screen.findByRole('alertdialog', {
      name: 'Sign out of @elena@mastodon.social?',
    });
    expect(liveDialog).toHaveAccessibleDescription(
      'Signing out revokes this session and permanently deletes any saved drafts for this account.',
    );
    expect(within(liveDialog).getByRole('button', { name: 'Sign out' })).toHaveClass('btn-danger');
    await user.click(within(liveDialog).getByRole('button', { name: 'Cancel' }));

    await deleteDraftsForSession(demoSession.id);
  });
});
