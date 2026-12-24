/**
 * Where a person goes once they have signed in, kept for the tab while they are away signing in.
 */
const RETURN_TO_KEY = 'auth:returnTo';
const INVITATION_RETURN_TO_KEY = 'auth:invitationReturnTo';

/** The server refuses a longer one, and would send the person to the start page instead. */
const MAX_LENGTH = 2000;

/**
 * The path, search and hash of an address inside this app, or null. A `returnTo` read from the
 * address bar is anybody's to write: a link could sign a person in and then take them to a copy of
 * this app somewhere else.
 */
export function localPath(address: unknown): string | null {
  if (typeof address !== 'string' || !address.startsWith('/') || address.length > MAX_LENGTH) {
    return null;
  }
  try {
    const { origin } = window.location;
    const url = new URL(address, origin);
    // `/.//host` is a page of this app, but its path is `//host`: another site once it is opened.
    const isOurs = url.origin === origin && !url.pathname.startsWith('//');
    return isOurs ? url.pathname + url.search + url.hash : null;
  } catch {
    return null;
  }
}

function read(key: string): string | null {
  try {
    return localPath(sessionStorage.getItem(key));
  } catch {
    // Storage is blocked: nothing was kept.
    return null;
  }
}

/** The address kept in this tab: an invitation's page first, which is what the person came for. */
export function keptReturnTo(): string | null {
  return read(INVITATION_RETURN_TO_KEY) ?? read(RETURN_TO_KEY);
}

export function keepReturnTo(address: string): void {
  try {
    sessionStorage.setItem(RETURN_TO_KEY, address);
  } catch {
    // Storage is blocked: signing in leads to the app's first screen.
  }
}

export function forgetReturnTo(): void {
  try {
    sessionStorage.removeItem(RETURN_TO_KEY);
    sessionStorage.removeItem(INVITATION_RETURN_TO_KEY);
  } catch {
    // Storage is blocked: nothing was kept.
  }
}
