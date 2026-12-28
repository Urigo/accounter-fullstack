import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REMEMBERED_USER_CONTEXT_KEY } from '../../helpers/remembered-user-context.js';

/** What this browser keeps about Accounter's own session, page by page and tab by tab. */

const DANA = { email: 'dana@example.com' };
const OMER = { email: 'omer@example.com' };
const NOTE_KEY = 'accounter:session';

type CookieSession = typeof import('../cookie-session.js');

/** Loads a page of this tab: what it finds in storage is what the last one left. */
async function openPage(address = '/charges'): Promise<CookieSession> {
  window.history.replaceState(null, '', address);
  vi.resetModules();
  return import('../cookie-session.js');
}

/** What the browser tells this tab when another one writes. */
function writeInAnotherTab(note: unknown): void {
  if (note === undefined) {
    localStorage.removeItem(NOTE_KEY);
  } else {
    localStorage.setItem(NOTE_KEY, JSON.stringify(note));
  }
  window.dispatchEvent(new StorageEvent('storage', { key: NOTE_KEY }));
}

beforeEach(() => {
  vi.stubEnv('VITE_AUTH_SESSIONS', '1');
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('how a page opens', () => {
  it('as nobody in a browser where nobody signed in', async () => {
    expect((await openPage()).opensSignedIn).toBe(false);
  });

  it('as somebody once a page before it was answered as them', async () => {
    (await openPage()).confirmSession(DANA);

    const page = await openPage();
    expect(page.opensSignedIn).toBe(true);
    expect(page.notedPerson()).toEqual(DANA);
    // Until the server has answered this page too, nobody's data is on it.
    expect(page.personOfThisPage()).toBeNull();
  });

  it('as somebody on the way back from signing in', async () => {
    expect((await openPage('/login')).noteArriving()).toBe(true);

    expect((await openPage()).opensSignedIn).toBe(true);
  });

  it('as nobody back at the sign-in screen, after leaving for Google and giving up', async () => {
    (await openPage('/login')).noteArriving();

    expect((await openPage('/login')).opensSignedIn).toBe(false);
    expect((await openPage('/charges')).opensSignedIn).toBe(false);
  });

  it('as nobody in a build that signs people in another way', async () => {
    (await openPage()).confirmSession(DANA);
    vi.stubEnv('VITE_AUTH_SESSIONS', '');

    expect((await openPage()).opensSignedIn).toBe(false);
  });

  it('as nobody when what is stored is not a note', async () => {
    localStorage.setItem(NOTE_KEY, '{broken');

    expect((await openPage()).opensSignedIn).toBe(false);
  });
});

describe('a session the server refuses', () => {
  it('is noted, with what the browser remembered of the person forgotten', async () => {
    (await openPage()).confirmSession(DANA);
    localStorage.setItem(REMEMBERED_USER_CONTEXT_KEY, '{}');
    const page = await openPage();

    expect(page.noteSessionEnded()).toBe('ended');
    expect(page.notedPerson()).toBeNull();
    expect(localStorage.getItem(REMEMBERED_USER_CONTEXT_KEY)).toBeNull();
    expect((await openPage()).opensSignedIn).toBe(false);
  });

  it('was never kept when that comes right after signing in', async () => {
    (await openPage('/login')).noteArriving();

    expect((await openPage()).noteSessionEnded()).toBe('never-kept');
  });

  it('only ended when the page had been answered first', async () => {
    (await openPage('/login')).noteArriving();
    const page = await openPage();
    page.confirmSession(DANA);

    expect(page.noteSessionEnded()).toBe('ended');
  });
});

describe('signing out', () => {
  it('forgets the person, what was kept for them and the address to go back to', async () => {
    const page = await openPage();
    page.confirmSession(DANA);
    localStorage.setItem(REMEMBERED_USER_CONTEXT_KEY, '{}');
    sessionStorage.setItem('auth:returnTo', '/charges');

    page.forgetPerson();

    expect(page.notedPerson()).toBeNull();
    expect(localStorage.getItem(REMEMBERED_USER_CONTEXT_KEY)).toBeNull();
    expect(sessionStorage).toHaveLength(0);
  });
});

describe('what other tabs do', () => {
  it('tells of somebody who signs in, and of nothing else', async () => {
    const page = await openPage();
    const signedIn = vi.fn();
    const stop = page.onSignedInElsewhere(signedIn);

    writeInAnotherTab(OMER);
    expect(signedIn.mock.calls).toEqual([[OMER]]);

    writeInAnotherTab('ended');
    writeInAnotherTab(undefined);
    stop();
    writeInAnotherTab(DANA);
    expect(signedIn).toHaveBeenCalledOnce();
  });

  it('tells of signing out, and not of a session that ended: each tab finds that out itself', async () => {
    const page = await openPage();
    const signedOut = vi.fn();
    page.onSignedOutElsewhere(signedOut);

    writeInAnotherTab(DANA);
    writeInAnotherTab('ended');
    expect(signedOut).not.toHaveBeenCalled();

    writeInAnotherTab(undefined);
    expect(signedOut).toHaveBeenCalledOnce();
  });

  it('tells of signing out when a tab clears everything the site stored', async () => {
    const page = await openPage();
    const signedOut = vi.fn();
    page.onSignedOutElsewhere(signedOut);

    window.dispatchEvent(new StorageEvent('storage', { key: null }));

    expect(signedOut).toHaveBeenCalledOnce();
  });

  it('hears of a person once, and not each time the server answers as them', async () => {
    const setItem = vi.fn();
    const page = await openPage();
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(DANA), setItem });

    page.confirmSession(DANA);
    expect(setItem).not.toHaveBeenCalled();

    page.confirmSession(OMER);
    expect(setItem).toHaveBeenCalledExactlyOnceWith(NOTE_KEY, JSON.stringify(OMER));
  });
});

describe('a browser that keeps nothing for this site', () => {
  it('opens as nobody, and says that it will not keep a sign-in', async () => {
    const denied = (): never => {
      throw new DOMException('denied', 'SecurityError');
    };
    const blocked = { getItem: denied, setItem: denied, removeItem: denied, clear: denied };
    vi.stubGlobal('localStorage', blocked);
    vi.stubGlobal('sessionStorage', blocked);

    const page = await openPage();
    expect(page.opensSignedIn).toBe(false);
    expect(page.noteArriving()).toBe(false);
    expect(() => page.confirmSession(DANA)).not.toThrow();
    expect(() => page.forgetPerson()).not.toThrow();
  });
});
