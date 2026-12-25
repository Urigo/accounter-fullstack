import { useContext, useEffect, type ReactElement } from 'react';
import { Navigate, useLocation } from 'react-router';
import { PageSkeleton } from '../../components/layout/page-skeleton.js';
import { useSession } from '../../hooks/use-session.js';
import { useSessionViewer, useViewer } from '../../hooks/use-viewer.js';
import { authMode } from '../../lib/auth-mode.js';
import { hasStoredAuth0Session } from '../../lib/auth0-session.js';
import { UserContext } from '../../providers/user-context.js';
import { ROUTES } from '../routes.js';

type GuardProps = {
  children: ReactElement;
};

export function ProtectedRoute({ children }: GuardProps): ReactElement {
  if (authMode === 'dev') {
    return children;
  }

  return (
    <SignedInRoute>
      <OnboardingGuard>{children}</OnboardingGuard>
    </SignedInRoute>
  );
}

function SignedInRoute({ children }: GuardProps): ReactElement {
  const { status } = useSession();
  const location = useLocation();

  if (status === 'loading') {
    return <PageSkeleton />;
  }

  if (status === 'signed-out') {
    return (
      <Navigate
        to={ROUTES.LOGIN}
        replace
        state={{ returnTo: location.pathname + location.search + location.hash }}
      />
    );
  }

  return children;
}

/**
 * Keeps an authenticated-but-unprovisioned user off the app shell.
 *
 * Being signed in is not enough to use Accounter — the identity must be linked to
 * at least one business. Without this guard such a user renders the
 * dashboard over queries that all fail, with no explanation and no way forward.
 *
 * Renders children on a query error rather than trapping the user on /welcome:
 * a network blip should not look like a missing workspace, and every underlying
 * screen handles its own failures.
 */
export function OnboardingGuard({ children }: GuardProps): ReactElement {
  // From the boot request `UserProvider` sends, rather than a query of its own: that one was sent
  // twice per load (the provider's loader remounts this guard), the second time after the boot
  // request, holding the shell back by another round trip.
  const session = useSessionViewer();
  // The boot request may be older than this render, so a not-active answer may be stale: an
  // invitation accepted since, on a page that then navigates here. Read it again before sending
  // the user away. /welcome reads `viewer` itself and sends an active user back to the app, so
  // acting on a stale answer bounced them between the two without end.
  const needsFreshRead =
    !session.fetching && !session.error && !!session.viewer && session.viewer.status !== 'ACTIVE';
  const fresh = useViewer({ pause: !needsFreshRead });
  const { fetching, error, viewer } = needsFreshRead ? fresh : session;

  // The fresh read saying active means the boot answer is out of date, and with it the user
  // context that came in the same response: empty, for someone who had no workspace then. Read
  // it again in the background, or the app stays without memberships until a reload.
  const { refreshUserContext } = useContext(UserContext);
  const bootAnswerIsOutOfDate = needsFreshRead && fresh.viewer?.status === 'ACTIVE';
  useEffect(() => {
    if (bootAnswerIsOutOfDate) {
      void refreshUserContext?.();
    }
  }, [bootAnswerIsOutOfDate, refreshUserContext]);

  if (fetching) {
    return <PageSkeleton />;
  }

  if (!error && viewer && viewer.status !== 'ACTIVE') {
    return <Navigate to={ROUTES.WELCOME} replace />;
  }

  return children;
}

/**
 * Owns the site root, which serves two audiences.
 *
 * A visitor without a session gets the public landing page; anyone already
 * signed in is sent straight into the app. Unlike the other guards this one
 * does not hold the render back while Auth0 is loading by default — the landing
 * page is the first thing a stranger ever sees, and making them wait on an Auth0
 * round trip to read marketing copy is the wrong trade. A cached session is the
 * one case worth waiting for: it means a redirect is coming, so painting the
 * marketing page first would only be a flash.
 */
export function LandingRoute({ children }: GuardProps): ReactElement {
  const { status } = useSession();

  if (status === 'loading') {
    return hasStoredAuth0Session() ? <PageSkeleton /> : children;
  }

  if (status === 'signed-in') {
    return <Navigate to={ROUTES.APP_HOME} replace />;
  }

  return children;
}

export function PublicOnlyGuard({ children }: GuardProps): ReactElement {
  const { status } = useSession();
  const location = useLocation();

  // There is no signing in under dev auth, and the page stays open to look at.
  if (authMode === 'dev') {
    return children;
  }

  const invitationReturnTo =
    typeof window === 'undefined' ? null : sessionStorage.getItem('auth:invitationReturnTo');

  if (status === 'loading') {
    return <PageSkeleton />;
  }

  // Somebody signed in still has business here when they were asked to sign in again (`reauth`),
  // and when the email address of a login they are adding must be confirmed first (`#confirm`).
  const isAskedToStay =
    new URLSearchParams(location.search).get('reauth') === '1' ||
    new URLSearchParams(location.hash.slice(1)).has('confirm');
  if (status === 'signed-in' && !isAskedToStay) {
    if (invitationReturnTo) {
      sessionStorage.removeItem('auth:invitationReturnTo');
    }
    return <Navigate to={invitationReturnTo ?? ROUTES.APP_HOME} replace />;
  }

  return children;
}
