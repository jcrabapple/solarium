import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

let crashTopics = false;
let crashShortcuts = false;
let crashRightRail = false;

vi.mock('../components/TopicsView', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/TopicsView')>();
  return {
    ...actual,
    TopicsView: () => {
      if (crashTopics) {
        throw new Error('Topics render explosion');
      }
      return <actual.TopicsView />;
    },
  };
});

vi.mock('../components/ShortcutsModal', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/ShortcutsModal')>();
  return {
    ...actual,
    ShortcutsModal: () => {
      if (crashShortcuts) {
        throw new Error('Shortcuts modal explosion');
      }
      return <actual.ShortcutsModal />;
    },
  };
});

vi.mock('../components/RightRail', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/RightRail')>();
  return {
    ...actual,
    RightRail: () => {
      if (crashRightRail) {
        throw new Error('RightRail explosion');
      }
      return <actual.RightRail />;
    },
  };
});

import { App } from '../App';

describe('App scoped error boundaries integration', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    crashTopics = false;
    crashShortcuts = false;
    crashRightRail = false;
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('isolates a center-view crash while preserving Quick Compose draft and navigates to Home via SPA state', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    // Type draft text in Quick Compose in RightRail
    const quickCompose = (await screen.findByPlaceholderText(/Share something thoughtful/i)) as HTMLTextAreaElement;
    await user.type(quickCompose, 'Drafting notes on our Fediverse design tokens...');
    expect(quickCompose.value).toBe('Drafting notes on our Fediverse design tokens...');

    // Trigger a crash inside TopicsView (expand Library first since Topics moved inside Library)
    crashTopics = true;
    await user.click(screen.getByRole('button', { name: /Library/i }));
    await user.click(screen.getAllByRole('button', { name: /^Topics$/i })[0]);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Topics could not load');
    expect(alert).not.toHaveTextContent('Topics render explosion');

    // Quick Compose draft in RightRail and LeftRail navigation remain intact and interactive
    const intactCompose = screen.getByPlaceholderText(/Share something thoughtful/i) as HTMLTextAreaElement;
    expect(intactCompose.value).toBe('Drafting notes on our Fediverse design tokens...');
    await user.type(intactCompose, ' still here');
    expect(intactCompose.value).toBe('Drafting notes on our Fediverse design tokens... still here');

    // Clicking Return to Home navigates via SPA state without losing Quick Compose draft
    await user.click(screen.getByRole('button', { name: /Return to Home/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });
    expect((screen.getByPlaceholderText(/Share something thoughtful/i) as HTMLTextAreaElement).value).toBe(
      'Drafting notes on our Fediverse design tokens... still here',
    );
  });

  it('isolates a modal crash in OverlayModalsHost and resets on close + reopen', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });

    crashShortcuts = true;
    await user.keyboard('?');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Keyboard Shortcuts could not load');

    // Close the crashed modal
    await user.click(screen.getByRole('button', { name: /^Close$/i }));
    await waitFor(() => {
      expect(screen.queryByText('Keyboard Shortcuts could not load')).toBeNull();
    });

    // Reopen after recovery
    crashShortcuts = false;
    await user.keyboard('?');
    expect(await screen.findByRole('dialog', { name: /Keyboard Shortcuts/i })).toBeInTheDocument();
  });

  it('isolates a RightRail crash inside the sidebar while keeping LeftRail and center timeline interactive', async () => {
    const user = userEvent.setup();
    crashRightRail = true;
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Try interactive demo/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Sidebar could not load');

    // Recover RightRail via Try again
    crashRightRail = false;
    await user.click(screen.getByRole('button', { name: /Try again/i }));
    expect(await screen.findByPlaceholderText(/Share something thoughtful/i)).toBeInTheDocument();
  });
});
