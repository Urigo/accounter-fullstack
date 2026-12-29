import { useEffect, type ReactElement } from 'react';
import type { DataRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { SessionExpiryDialog } from './components/session-expiry-dialog.js';
import {
  onSignedInElsewhere,
  onSignedOutElsewhere,
  opensSignedIn,
  personOfThisPage,
} from './lib/cookie-session.js';
import { ROUTES } from './router/routes.js';

/**
 * Follows what other tabs do to the session they all share, so that this one never goes on showing
 * somebody's books once they have signed out, or once somebody else has signed in.
 */
function followOtherTabs(): () => void {
  const stopSignedOut = onSignedOutElsewhere(() => {
    if (opensSignedIn) {
      window.location.assign(ROUTES.LOGIN);
    }
  });
  const stopSignedIn = onSignedInElsewhere(person => {
    const mine = personOfThisPage();
    if (mine && mine.email !== person.email) {
      window.location.reload();
    }
  });
  return () => {
    stopSignedOut();
    stopSignedIn();
  };
}

/** The app of a build that signs people in (`lib/auth-mode.ts`). */
export function SessionApp({ router }: { router: DataRouter }): ReactElement {
  useEffect(followOtherTabs, []);

  return (
    <>
      <RouterProvider router={router} />
      <SessionExpiryDialog />
    </>
  );
}
