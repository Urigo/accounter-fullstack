import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReauthOutcome } from '../lib/reauth-coordinator.js';
import { clickOn } from '../test-utils/forms.js';

/** What a page does when its session ends, or when another tab changes who is signed in. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DANA = { email: 'dana@example.com' };
const OMER = { email: 'omer@example.com' };
const NOTE_KEY = 'accounter:session';

const assign = vi.fn<(address: string) => void>();
const reload = vi.fn<() => void>();
const openTab = vi.fn<typeof window.open>();

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('VITE_AUTH_SESSIONS', '1');
  vi.stubGlobal('open', openTab);
  vi.spyOn(window.location, 'assign').mockImplementation(address => assign(String(address)));
  vi.spyOn(window.location, 'reload').mockImplementation(reload);
  localStorage.clear();
  sessionStorage.clear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Opens the app as `person`, whose data the server then sent, or as nobody. */
async function openApp(person: { email: string } | null) {
  if (person) {
    localStorage.setItem(NOTE_KEY, JSON.stringify(person));
  }
  vi.resetModules();
  const { OwnSessionApp } = await import('../own-session-app.js');
  const session = await import('../lib/cookie-session.js');
  const { requestInteractiveReauth } = await import('../lib/reauth-coordinator.js');
  if (person) {
    session.confirmSession(person);
  }
  const router = createMemoryRouter([{ path: '/', element: <p>Charges</p> }]);
  await act(async () => root.render(<OwnSessionApp router={router} />));
  return { ...session, requestInteractiveReauth };
}

/** Another tab writes, or removes, the note about who is signed in. */
function inAnotherTab(person: { email: string } | 'ended' | null): Promise<void> {
  if (person) {
    localStorage.setItem(NOTE_KEY, JSON.stringify(person));
  } else {
    localStorage.removeItem(NOTE_KEY);
  }
  return act(async () => {
    window.dispatchEvent(new StorageEvent('storage', { key: NOTE_KEY }));
  });
}

const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');

describe('when another tab changes who is signed in', () => {
  it('leaves for the sign-in screen once somebody signed out', async () => {
    await openApp(DANA);

    await inAnotherTab(null);

    expect(assign).toHaveBeenCalledExactlyOnceWith('/login');
  });

  it('stays where nobody was signed in', async () => {
    await openApp(null);

    await inAnotherTab(null);

    expect(assign).not.toHaveBeenCalled();
  });

  it('loads anew as somebody else, whose books are not on this page', async () => {
    await openApp(DANA);

    await inAnotherTab(DANA);
    expect(reload).not.toHaveBeenCalled();

    await inAnotherTab(OMER);
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('when the session ends under the page', () => {
  /** A request finds out, and asks whether the person will sign in again. */
  async function expire(app: Awaited<ReturnType<typeof openApp>>): Promise<ReauthOutcome[]> {
    app.noteSessionEnded();
    const outcomes: ReauthOutcome[] = [];
    await act(async () => {
      void app.requestInteractiveReauth().then(outcome => outcomes.push(outcome));
    });
    return outcomes;
  }

  it('keeps the page, and opens the sign-in screen in a tab of its own', async () => {
    openTab.mockReturnValue(window);
    const app = await openApp(DANA);
    const outcomes = await expire(app);
    expect(container.textContent).toBe('Charges');
    expect(dialog()?.textContent).toContain('Your session expired.');

    await clickOn(dialog()!, 'Sign in');

    expect(openTab).toHaveBeenCalledExactlyOnceWith(
      '/login?reauth=1&returnTo=%2Fsigned-in',
      '_blank',
    );
    expect(dialog()?.textContent).toContain('Sign in in the tab that opened.');
    expect(outcomes).toEqual([]);
  });

  it('carries on once the same person signed in there', async () => {
    const outcomes = await expire(await openApp(DANA));

    await inAnotherTab(DANA);

    expect(outcomes).toEqual(['authenticated']);
    expect(dialog()).toBeNull();
    expect(assign).not.toHaveBeenCalled();
  });

  it('notices it too when it was asleep, as soon as the person looks at it', async () => {
    const outcomes = await expire(await openApp(DANA));

    localStorage.setItem(NOTE_KEY, JSON.stringify(DANA));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(outcomes).toEqual(['authenticated']);
  });

  it('never carries on as somebody else', async () => {
    const outcomes = await expire(await openApp(DANA));

    await inAnotherTab(OMER);

    expect(outcomes).toEqual([]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('signs in on this tab where the browser opens no other, or when asked to', async () => {
    openTab.mockReturnValue(null);
    const app = await openApp(DANA);

    const blocked = await expire(app);
    await clickOn(dialog()!, 'Sign in');
    expect(blocked).toEqual(['redirect']);

    const givenUp = await expire(app);
    await clickOn(dialog()!, 'Go to login page');
    expect(givenUp).toEqual(['redirect']);
  });
});
