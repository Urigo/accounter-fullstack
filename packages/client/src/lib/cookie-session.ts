import { REMEMBERED_USER_CONTEXT_KEY } from '../helpers/remembered-user-context.js';
import { authMode } from './auth-mode.js';
import { forgetReturnTo } from './return-to.js';

/**
 * This browser's side of somebody's session.
 *
 * The session is a cookie that only the server can read. What is kept here is a note of who signed
 * in, so that a page knows before the server has answered whether to open the app or the sign-in
 * screen, and so that tabs notice each other. The note opens nothing: when it is wrong the first
 * request is refused, and `refreshAuth` (`providers/urql.tsx`) sends the person to sign in.
 *
 * Signing in and signing out both load a page, so what a page finds as it loads holds for as long
 * as it is open.
 */
const NOTE_KEY = 'accounter:session';

/** Somebody the server has answered this browser as. */
export type Person = { email: string | null };

/**
 * `ended` is a session the server refused. Unlike signing out, which removes the note, it does not
 * concern the other tabs: each finds out by itself, and keeps what was typed in it.
 */
type Note = Person | 'ended';

/**
 * This tab is on its way back from signing in, and nothing was answered since. Of the tab alone, so
 * that somebody who gives up half way leaves nothing behind for the others.
 */
const ARRIVING_KEY = 'accounter:arriving';

/** What `task` returns, or null when the browser keeps nothing for this site, cookies included. */
function withStorage<T>(task: () => T): T | null {
  try {
    return task();
  } catch {
    return null;
  }
}

const readNote = (): Note | null =>
  withStorage(() => JSON.parse(localStorage.getItem(NOTE_KEY) ?? 'null') as Note | null);

function writeNote(note: Note): void {
  withStorage(() => {
    const text = JSON.stringify(note);
    // Writing the same again would tell the other tabs of a change.
    if (localStorage.getItem(NOTE_KEY) !== text) {
      localStorage.setItem(NOTE_KEY, text);
    }
  });
}

/** Who is signed in in this browser, as far as its tabs know. */
export function notedPerson(): Person | null {
  const note = readNote();
  return note === 'ended' ? null : note;
}

const isArriving = (): boolean => !!withStorage(() => sessionStorage.getItem(ARRIVING_KEY));
const forgetArriving = (): void => void withStorage(() => sessionStorage.removeItem(ARRIVING_KEY));

/** Whether this page opens as somebody's, which under dev auth it always does. */
export const opensSignedIn = ((): boolean => {
  if (authMode === 'dev') {
    return true;
  }
  if (globalThis.location?.pathname === '/login') {
    // Whoever is back here left to sign in and did not.
    forgetArriving();
  }
  return isArriving() || notedPerson() !== null;
})();

/** Whose data this page shows, once the server has said so. */
let person: Person | null = null;

export const personOfThisPage = (): Person | null => person;

/** The server answered a request of this page as this person. */
export function confirmSession(answeredAs: Person): void {
  person = answeredAs;
  forgetArriving();
  forgetReturnTo();
  writeNote(answeredAs);
}

/**
 * The next page of this tab may open as somebody's: before leaving to sign in elsewhere, and once
 * signing in here has succeeded. False when the browser keeps nothing for this site, and so will
 * not keep the session either.
 */
export const noteArriving = (): boolean =>
  withStorage(() => {
    sessionStorage.setItem(ARRIVING_KEY, '1');
    return true;
  }) ?? false;

/**
 * The server refused the session. `never-kept` when it did so right after the person signed in,
 * which means that the browser did not keep the cookie.
 */
export function noteSessionEnded(): 'ended' | 'never-kept' {
  const neverKept = isArriving() && !person;
  forgetArriving();
  forgetUserContext();
  writeNote('ended');
  return neverKept ? 'never-kept' : 'ended';
}

/** Forgets all that this browser keeps of the person who signed out. Their other tabs notice. */
export function forgetPerson(): void {
  withStorage(() => sessionStorage.clear());
  forgetUserContext();
  withStorage(() => localStorage.removeItem(NOTE_KEY));
}

/** The next person to sign in must not start from this one's businesses. */
const forgetUserContext = (): void =>
  void withStorage(() => localStorage.removeItem(REMEMBERED_USER_CONTEXT_KEY));

/** Calls `listener` when another tab of this browser changes the note. Returns the way to stop. */
function onNoteElsewhere(listener: (note: Note | null) => void): () => void {
  // The browser tells every tab but the one that made the change.
  const onStorage = (event: StorageEvent): void => {
    // Clearing the whole storage comes without a key.
    if (event.key === NOTE_KEY || event.key === null) {
      listener(readNote());
    }
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

/** Calls `listener` when somebody signs in in another tab. Returns the way to stop. */
export const onSignedInElsewhere = (listener: (person: Person) => void): (() => void) =>
  onNoteElsewhere(note => {
    if (note && note !== 'ended') {
      listener(note);
    }
  });

/** Calls `listener` when the person signs out in another tab. Returns the way to stop. */
export const onSignedOutElsewhere = (listener: () => void): (() => void) =>
  onNoteElsewhere(note => {
    if (!note) {
      listener();
    }
  });
