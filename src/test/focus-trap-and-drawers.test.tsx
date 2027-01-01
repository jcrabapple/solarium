import { useRef, useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { DemoMastodonClient } from '../api/mockClient';
import { deleteDraftsForSession, saveDraft, type DraftRecord } from '../utils/drafts';
import { COMPACT_VIEWPORT_QUERY } from '../utils/useCompactViewport';
import { getFocusableElements, isElementInert, useDialogFocusTrap } from '../utils/useDialogFocusTrap';

interface ControlledMediaQuery {
  setCompact: (compact: boolean) => void;
  restore: () => void;
}

function mockCompactMatchMedia(initialCompact: boolean): ControlledMediaQuery {
  const originalMatchMedia = window.matchMedia;
  let matches = initialCompact;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();

  window.matchMedia = ((query: string) => {
    const isCompactQuery = query === COMPACT_VIEWPORT_QUERY;
    const mql: MediaQueryList = {
      get matches() {
        return isCompactQuery ? matches : false;
      },
      media: query,
      onchange: null,
      addListener: (cb) => {
        if (isCompactQuery && cb) listeners.add(cb);
      },
      removeListener: (cb) => {
        if (isCompactQuery && cb) listeners.delete(cb);
      },
      addEventListener: (type: string, cb: EventListenerOrEventListenerObject | null) => {
        if (isCompactQuery && type === 'change' && typeof cb === 'function') {
          listeners.add(cb as (event: MediaQueryListEvent) => void);
        }
      },
      removeEventListener: (type: string, cb: EventListenerOrEventListenerObject | null) => {
        if (isCompactQuery && type === 'change' && typeof cb === 'function') {
          listeners.delete(cb as (event: MediaQueryListEvent) => void);
        }
      },
      dispatchEvent: () => false,
    };
    return mql;
  }) as typeof window.matchMedia;

  return {
    setCompact(nextCompact: boolean) {
      if (matches === nextCompact) return;
      matches = nextCompact;
      const event = { matches: nextCompact, media: COMPACT_VIEWPORT_QUERY } as MediaQueryListEvent;
      for (const listener of Array.from(listeners)) {
        listener(event);
      }
    },
    restore() {
      window.matchMedia = originalMatchMedia;
    },
  };
}

function makeDraft(sessionId: string, id: string, text: string): DraftRecord {
  const now = Date.now();
  return {
    storageKey: `${sessionId}:${id}`,
    id,
    sessionId,
    surface: 'composer',
    text,
    spoilerText: '',
    showCW: false,
    visibility: 'public',
    quotePolicy: 'public',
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

async function launchDemo(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
}

describe('getFocusableElements visibility and inert filtering', () => {
  it('excludes CSS-hidden, ancestor-hidden, inert, hidden, and aria-hidden controls', () => {
    const container = document.createElement('div');
    container.innerHTML = `
      <button id="visible-1" type="button">Visible 1</button>
      <button id="display-none" type="button" style="display: none">Display none</button>
      <div style="display: none">
        <button id="ancestor-display-none" type="button">Ancestor display none</button>
      </div>
      <button id="visibility-hidden" type="button" style="visibility: hidden">Visibility hidden</button>
      <div style="visibility: hidden">
        <button id="ancestor-visibility-hidden" type="button">Ancestor visibility hidden</button>
      </div>
      <button id="inert-self" type="button" inert>Inert self</button>
      <div id="inert-wrapper" inert>
        <button id="inert-descendant" type="button">Inert descendant</button>
      </div>
      <div hidden>
        <button id="hidden-descendant" type="button">Hidden descendant</button>
      </div>
      <button id="aria-hidden-self" type="button" aria-hidden="true">Aria hidden</button>
      <button id="visible-2" type="button">Visible 2</button>
    `;
    document.body.appendChild(container);
    try {
      const inertWrapper = container.querySelector('#inert-wrapper') as HTMLElement;
      inertWrapper.inert = true;

      const focusables = getFocusableElements(container);
      expect(focusables.map((el) => el.id)).toEqual(['visible-1', 'visible-2']);
    } finally {
      container.remove();
    }
  });

  it('filters out elements with empty getClientRects() when layout metrics exist', () => {
    const container = document.createElement('div');
    const visibleBtn = document.createElement('button');
    visibleBtn.id = 'has-rect';
    visibleBtn.textContent = 'Has rect';

    const collapsedBtn = document.createElement('button');
    collapsedBtn.id = 'no-rect';
    collapsedBtn.textContent = 'No rect';

    container.append(visibleBtn, collapsedBtn);
    document.body.appendChild(container);
    try {
      const fakeRect = {
        x: 0,
        y: 0,
        width: 100,
        height: 32,
        top: 0,
        left: 0,
        right: 100,
        bottom: 32,
        toJSON: () => ({}),
      } as DOMRect;
      container.getClientRects = () => [fakeRect] as unknown as DOMRectList;
      visibleBtn.getClientRects = () => [fakeRect] as unknown as DOMRectList;
      collapsedBtn.getClientRects = () => [] as unknown as DOMRectList;

      const focusables = getFocusableElements(container);
      expect(focusables.map((el) => el.id)).toEqual(['has-rect']);
    } finally {
      container.remove();
    }
  });
});

describe('useDialogFocusTrap fallback and stacked behavior', () => {
  function FallbackHarness({ useCustomFallback }: { useCustomFallback: boolean }) {
    const [showTrigger, setShowTrigger] = useState(true);
    const [open, setOpen] = useState(false);
    const modalRef = useRef<HTMLDivElement>(null);
    const fallbackRef = useRef<HTMLButtonElement>(null);

    useDialogFocusTrap(
      open,
      modalRef,
      undefined,
      useCustomFallback ? { returnFocusTo: fallbackRef } : undefined,
    );

    return (
      <div>
        <main id="main-timeline" tabIndex={-1}>
          Main timeline
        </main>
        <button ref={fallbackRef} type="button">
          Fallback button
        </button>
        {showTrigger && (
          <button
            type="button"
            onClick={() => {
              setOpen(true);
              setShowTrigger(false);
            }}
          >
            Ephemeral trigger
          </button>
        )}
        {open && (
          <div ref={modalRef} role="dialog" aria-label="Fallback dialog" tabIndex={-1}>
            <button type="button" onClick={() => setOpen(false)}>
              Close dialog
            </button>
          </div>
        )}
      </div>
    );
  }

  it('falls back to returnFocusTo ref when the original trigger unmounts before close', async () => {
    const user = userEvent.setup();
    render(<FallbackHarness useCustomFallback />);

    await user.click(screen.getByRole('button', { name: 'Ephemeral trigger' }));
    const closeBtn = await screen.findByRole('button', { name: 'Close dialog' });
    await waitFor(() => expect(closeBtn).toHaveFocus());

    await user.click(closeBtn);
    expect(screen.getByRole('button', { name: 'Fallback button' })).toHaveFocus();
  });

  it('falls back to #main-timeline when trigger unmounts and no returnFocusTo ref is provided', async () => {
    const user = userEvent.setup();
    render(<FallbackHarness useCustomFallback={false} />);

    await user.click(screen.getByRole('button', { name: 'Ephemeral trigger' }));
    const closeBtn = await screen.findByRole('button', { name: 'Close dialog' });
    await waitFor(() => expect(closeBtn).toHaveFocus());

    await user.click(closeBtn);
    expect(document.getElementById('main-timeline')).toHaveFocus();
  });
});

describe('Drawer dialog semantics, reactive breakpoints, background inertness, and chained/stacked modals', () => {
  let mqControl: ControlledMediaQuery | null = null;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    mqControl?.restore();
    mqControl = null;
  });

  it('gives LeftRail dialog semantics on <= 1180px, skips CSS-hidden .tablet-search-btn on Tab, sets background inert, and restores focus on Escape', async () => {
    mqControl = mockCompactMatchMedia(true);
    const user = userEvent.setup();
    await launchDemo(user);

    const mobileMenuBtn = screen.getByRole('button', { name: /Open navigation menu and timeline filters/i });
    await user.click(mobileMenuBtn);

    const leftDialog = screen.getByRole('dialog', { name: 'Primary navigation and timeline controls' });
    expect(leftDialog).toHaveAttribute('aria-modal', 'true');
    expect(leftDialog).toHaveClass('left-rail', 'is-mobile-open');

    // Simulate mobile CSS rule (.btn.tablet-search-btn { display: none; }) in jsdom
    const tabletSearchBtn = leftDialog.querySelector('.btn.tablet-search-btn') as HTMLButtonElement;
    expect(tabletSearchBtn).not.toBeNull();
    tabletSearchBtn.style.display = 'none';

    // Focus should enter the drawer and Tab should skip the hidden tablet-search-btn
    const focusables = getFocusableElements(leftDialog);
    expect(focusables).not.toContain(tabletSearchBtn);
    const firstVisible = focusables[0];
    const lastVisible = focusables[focusables.length - 1];

    await waitFor(() => {
      expect(firstVisible).toHaveFocus();
    });

    // Shift+Tab from first visible wraps to last visible, never touching tabletSearchBtn
    await user.tab({ shift: true });
    expect(lastVisible).toHaveFocus();
    expect(tabletSearchBtn).not.toHaveFocus();

    // Tab from last visible wraps back to first visible
    await user.tab();
    expect(firstVisible).toHaveFocus();

    // Inactive background regions are inert while LeftRail and FeedbackAnnouncer remain active
    expect(isElementInert(document.getElementById('main-timeline'))).toBe(true);
    expect(isElementInert(document.querySelector('.right-rail'))).toBe(true);
    expect(isElementInert(document.querySelector('nav.mobile-nav'))).toBe(true);
    expect(isElementInert(document.querySelector('.skip-link'))).toBe(true);
    expect(isElementInert(leftDialog)).toBe(false);
    const announcer = document.querySelector<HTMLElement>(
      '[data-feedback-announcer].sr-only[role="status"][aria-live="polite"][aria-atomic="true"]',
    );
    expect(announcer).not.toBeNull();
    expect(isElementInert(announcer)).toBe(false);

    // Escape closes LeftRail, clears inert, and restores focus to MobileMenuButton
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Primary navigation and timeline controls' })).not.toBeInTheDocument();
    expect(isElementInert(document.getElementById('main-timeline'))).toBe(false);
    expect(isElementInert(document.querySelector('.right-rail'))).toBe(false);
    expect(isElementInert(document.querySelector('nav.mobile-nav'))).toBe(false);
    expect(mobileMenuBtn).toHaveFocus();
  });

  it('reactively toggles RightRail dialog semantics, focus trap, and background inertness across 1180px breakpoint', async () => {
    mqControl = mockCompactMatchMedia(true);
    const user = userEvent.setup();
    await launchDemo(user);

    const mobileSearchBtn = screen.getByRole('button', { name: /Open search and discover/i });
    await user.click(mobileSearchBtn);

    const rightDialog = screen.getByRole('dialog', { name: 'Companion dashboard' });
    expect(rightDialog).toHaveAttribute('aria-modal', 'true');
    expect(rightDialog).toHaveClass('right-rail', 'is-drawer-open');
    expect(isElementInert(document.getElementById('main-timeline'))).toBe(true);
    expect(isElementInert(document.querySelector('.left-rail'))).toBe(true);
    expect(isElementInert(rightDialog)).toBe(false);

    const searchInput = within(rightDialog).getByRole('searchbox', { name: /Search posts, people, and hashtags/i });
    await waitFor(() => {
      expect(searchInput).toHaveFocus();
    });

    // Resize above 1180px: removes role="dialog", aria-modal, clears inert, deactivates focus trap
    act(() => {
      mqControl!.setCompact(false);
    });

    expect(screen.queryByRole('dialog', { name: 'Companion dashboard' })).not.toBeInTheDocument();
    const rightAside = document.querySelector('aside.right-rail') as HTMLElement;
    expect(rightAside).not.toHaveAttribute('role');
    expect(rightAside).not.toHaveAttribute('aria-modal');
    expect(rightAside).not.toHaveAttribute('tabindex');
    expect(isElementInert(document.getElementById('main-timeline'))).toBe(false);
    expect(isElementInert(document.querySelector('.left-rail'))).toBe(false);

    // Resize back to <= 1180px: reactively restores dialog role, aria-modal, and background inertness
    act(() => {
      mqControl!.setCompact(true);
    });

    const restoredDialog = screen.getByRole('dialog', { name: 'Companion dashboard' });
    expect(restoredDialog).toHaveAttribute('aria-modal', 'true');
    expect(isElementInert(document.getElementById('main-timeline'))).toBe(true);
    expect(isElementInert(document.querySelector('.left-rail'))).toBe(true);
  });

  it('preserves root trigger across chained ComposerModal -> DraftsModal and ComposerModal -> ScheduledPostsModal transitions', async () => {
    mqControl = mockCompactMatchMedia(false);
    const user = userEvent.setup();
    await launchDemo(user);

    const newPostBtn = screen.getByRole('button', { name: /^New Post$/i });
    await user.click(newPostBtn);

    const composerDialog = await screen.findByRole('dialog', { name: /New Post/i });
    expect(isElementInert(document.querySelector('.app-shell'))).toBe(true);
    expect(isElementInert(document.querySelector('nav.mobile-nav'))).toBe(true);
    const announcer = document.querySelector<HTMLElement>(
      '[data-feedback-announcer].sr-only[role="status"][aria-live="polite"][aria-atomic="true"]',
    );
    expect(announcer).not.toBeNull();
    expect(isElementInert(announcer)).toBe(false);

    // Stack: ComposerModal -> DraftsModal (ComposerModal stays mounted underneath)
    const draftsBtn = within(composerDialog).getByRole('button', { name: /^Drafts/i });
    await user.click(draftsBtn);
    const draftsDialog = await screen.findByRole('dialog', { name: /Drafts/i });
    expect(screen.getByRole('dialog', { name: /New Post/i })).toBeInTheDocument();
    expect(isElementInert(document.querySelector('.app-shell'))).toBe(true);

    // Closing DraftsModal returns focus to Drafts button in ComposerModal while keeping background inert
    await user.click(within(draftsDialog).getByRole('button', { name: 'Close drafts' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Drafts/i })).not.toBeInTheDocument();
    });
    expect(isElementInert(document.querySelector('.app-shell'))).toBe(true);
    expect(draftsBtn).toHaveFocus();

    // Stack: ComposerModal -> ScheduledPostsModal -> close -> close ComposerModal
    const scheduledBtn = within(composerDialog).getByRole('button', { name: /^Scheduled/i });
    await user.click(scheduledBtn);
    const scheduledDialog = await screen.findByRole('dialog', { name: /Scheduled Posts/i });
    expect(screen.getByRole('dialog', { name: /New Post/i })).toBeInTheDocument();

    await user.click(within(scheduledDialog).getByRole('button', { name: 'Close scheduled posts' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Scheduled Posts/i })).not.toBeInTheDocument();
    });
    expect(isElementInert(document.querySelector('.app-shell'))).toBe(true);
    expect(scheduledBtn).toHaveFocus();

    // Closing ComposerModal returns focus to root New Post trigger and clears inert
    await user.click(within(composerDialog).getByRole('button', { name: 'Close composer' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });
    expect(isElementInert(document.querySelector('.app-shell'))).toBe(false);
    expect(newPostBtn).toHaveFocus();
  }, 15_000);

  it('restores a draft from DraftsModal into ComposerModal and returns focus to the chain trigger on close', async () => {
    mqControl = mockCompactMatchMedia(false);
    const user = userEvent.setup();
    await launchDemo(user);

    // Seed a draft for the active demo session
    const activeSessionId = localStorage.getItem('solarium:active-session:v1')!;
    await deleteDraftsForSession(activeSessionId);
    await saveDraft(makeDraft(activeSessionId, 'chain-draft-1', 'Saved draft for focus return'));

    const draftsTrigger = screen.getAllByRole('button', { name: /^Drafts/i })[0];
    await user.click(draftsTrigger);

    const draftsDialog = await screen.findByRole('dialog', { name: /Drafts/i });
    const restoreBtn = await within(draftsDialog).findByRole('button', { name: /Restore/i });
    await user.click(restoreBtn);

    // DraftsModal closes and ComposerModal opens with the draft text
    const composerDialog = await screen.findByRole('dialog', { name: /New Post/i });
    expect(screen.queryByRole('dialog', { name: /Drafts/i })).not.toBeInTheDocument();
    const textarea = within(composerDialog).getByPlaceholderText(/What’s on your mind/i) as HTMLTextAreaElement;
    expect(textarea.value).toBe('Saved draft for focus return');

    // Close ComposerModal (dismissing the save/discard draft prompt if shown)
    await user.click(within(composerDialog).getByRole('button', { name: 'Close composer' }));
    const discardBtn = within(composerDialog).queryByRole('button', { name: /^Discard/i });
    if (discardBtn) {
      await user.click(discardBtn);
    }

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
    });
    expect(isElementInert(document.querySelector('.app-shell'))).toBe(false);
    expect(draftsTrigger).toHaveFocus();
  }, 15_000);

  it('stacks ConfirmDialog over ScheduledPostsModal, traps focus, and returns focus to the underlying modal on dismiss', async () => {
    mqControl = mockCompactMatchMedia(false);
    const scheduledSpy = vi.spyOn(DemoMastodonClient.prototype, 'getScheduledStatuses').mockResolvedValue({
      items: [
        {
          id: 'sched-1',
          scheduled_at: new Date(Date.now() + 3600_000).toISOString(),
          params: {
            text: 'Scheduled accessibility check',
            visibility: 'public',
          },
          media_attachments: [],
        },
      ],
      nextMaxId: null,
    });
    try {
      const user = userEvent.setup();
      await launchDemo(user);

      const newPostBtn = screen.getByRole('button', { name: /^New Post$/i });
      await user.click(newPostBtn);
      const composerDialog = await screen.findByRole('dialog', { name: /New Post/i });

      // Stack ScheduledPostsModal over ComposerModal
      const scheduledBtn = within(composerDialog).getByRole('button', { name: /^Scheduled/i });
      await user.click(scheduledBtn);
      const scheduledDialog = await screen.findByRole('dialog', { name: /Scheduled Posts/i });

      const cancelPostButtons = await within(scheduledDialog).findAllByRole('button', { name: /Cancel post/i });
      await user.click(cancelPostButtons[0]);

      const confirmDialog = await screen.findByRole('alertdialog', { name: /Cancel scheduled post\?/i });
      const cancelBtn = within(confirmDialog).getByRole('button', { name: 'Cancel' });
      await waitFor(() => expect(cancelBtn).toHaveFocus());
      expect(isElementInert(document.querySelector('.overlay-modals-host'))).toBe(true);

      // Dismiss ConfirmDialog with Escape -> returns focus to Cancel post button in ScheduledPostsModal
      await user.keyboard('{Escape}');
      await waitFor(() => {
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      });
      expect(isElementInert(document.querySelector('.overlay-modals-host'))).toBe(false);
      expect(cancelPostButtons[0]).toHaveFocus();

      // Closing ScheduledPostsModal returns focus to Scheduled button in ComposerModal
      await user.click(within(scheduledDialog).getByRole('button', { name: 'Close scheduled posts' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: /Scheduled Posts/i })).not.toBeInTheDocument();
      });
      expect(scheduledBtn).toHaveFocus();

      // Closing ComposerModal restores focus to New Post trigger from the start of the stack
      await user.click(within(composerDialog).getByRole('button', { name: 'Close composer' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: /New Post/i })).not.toBeInTheDocument();
      });
      expect(newPostBtn).toHaveFocus();
    } finally {
      scheduledSpy.mockRestore();
    }
  }, 15_000);

  it('stacks ConfirmDialog over DraftsModal, returns focus to Clear all on dismiss, and preserves root trigger when DraftsModal closes', async () => {
    mqControl = mockCompactMatchMedia(false);
    const user = userEvent.setup();
    await launchDemo(user);

    const activeSessionId = localStorage.getItem('solarium:active-session:v1')!;
    await deleteDraftsForSession(activeSessionId);
    await saveDraft(makeDraft(activeSessionId, 'stacked-draft-1', 'Draft to test stacked confirm'));

    const draftsTrigger = screen.getAllByRole('button', { name: /^Drafts/i })[0];
    await user.click(draftsTrigger);

    const draftsDialog = await screen.findByRole('dialog', { name: /Drafts/i });
    const clearAllBtn = await within(draftsDialog).findByRole('button', { name: /Clear all/i });
    await user.click(clearAllBtn);

    const confirmDialog = await screen.findByRole('alertdialog', { name: /Delete all 1 saved draft\?/i });
    const cancelBtn = within(confirmDialog).getByRole('button', { name: 'Cancel' });
    const confirmBtn = within(confirmDialog).getByRole('button', { name: 'Delete all drafts' });

    // ConfirmDialog traps focus and makes underlying overlay modal host inert
    await waitFor(() => expect(cancelBtn).toHaveFocus());
    expect(isElementInert(document.querySelector('.overlay-modals-host'))).toBe(true);
    expect(isElementInert(confirmDialog)).toBe(false);

    await user.tab();
    expect(confirmBtn).toHaveFocus();
    await user.tab();
    expect(cancelBtn).toHaveFocus();

    // Dismissing ConfirmDialog returns focus to Clear all inside DraftsModal
    await user.click(cancelBtn);
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(isElementInert(document.querySelector('.overlay-modals-host'))).toBe(false);
    expect(clearAllBtn).toHaveFocus();

    // Closing DraftsModal still returns focus to the original draftsTrigger on the page
    await user.click(within(draftsDialog).getByRole('button', { name: 'Close drafts' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Drafts/i })).not.toBeInTheDocument();
    });
    expect(draftsTrigger).toHaveFocus();
  }, 15_000);
});
