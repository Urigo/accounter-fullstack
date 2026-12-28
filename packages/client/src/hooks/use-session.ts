import type { User } from '@auth0/auth0-react';
import { authMode } from '../lib/auth-mode.js';
import { useAuth0 } from '../lib/auth0-hook.js';
import { opensSignedIn } from '../lib/cookie-session.js';

/**
 * Whether somebody is signed in, as far as this browser can tell before asking the server. What the
 * server says about them is `useSessionViewer`.
 */
export type Session = {
  /** `loading` while Auth0 looks for a session. Accounter's own is known at once. */
  status: 'loading' | 'signed-in' | 'signed-out';
  /** Who it is, where the browser knows it: Auth0 hands over a profile, a cookie does not. */
  person: SessionPerson | null;
};

export type SessionPerson = { name?: string; email?: string; picture?: string; role?: string };

const OWN_SESSION: Session = { status: opensSignedIn ? 'signed-in' : 'signed-out', person: null };
const DEV_SESSION: Session = { status: 'signed-in', person: null };

/** The app's session, the same for every way of signing in (`auth-mode.ts`). */
export const useSession: () => Session =
  authMode === 'auth0'
    ? useAuth0Session
    : () => (authMode === 'sessions' ? OWN_SESSION : DEV_SESSION);

function useAuth0Session(): Session {
  const { isAuthenticated, isLoading, user } = useAuth0();
  return {
    // Signed in first: Auth0 is loading again while somebody signs in over an expired session, and
    // the page behind the dialog must stay as it is.
    status: isAuthenticated ? 'signed-in' : isLoading ? 'loading' : 'signed-out',
    person: isAuthenticated && user ? personOf(user) : null,
  };
}

function personOf(user: User): SessionPerson {
  return {
    name: user.name || user.nickname,
    email: user.email,
    picture: user.picture,
    role: roleClaim(user),
  };
}

const CLAIMS = 'https://accounter.app/';

function roleClaim(user: User): string | undefined {
  const claims = user as Record<string, unknown>;
  for (const claim of [
    claims[`${CLAIMS}role`],
    claims.role,
    [claims[`${CLAIMS}roles`]].flat()[0],
    [claims.roles].flat()[0],
  ]) {
    if (claim != null) {
      return String(claim);
    }
  }
  return undefined;
}
