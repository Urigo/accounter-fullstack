import { toast } from 'sonner';
import { REMEMBERED_USER_CONTEXT_KEY } from '../helpers/remembered-user-context.js';
import { t } from '../i18n/index.js';
import { endThisSession } from '../lib/auth-api.js';
import { authMode } from '../lib/auth-mode.js';
import { useAuth0 } from '../lib/auth0-hook.js';
import { forgetPerson } from '../lib/cookie-session.js';
import { resetUrqlClientAndNotify } from '../providers/urql.js';
import { ROUTES } from '../router/routes.js';

type Logout = () => Promise<void>;

/** Signs out of this browser and opens the sign-in screen. */
export const useLogout: () => Logout =
  authMode === 'sessions' ? () => signOutOfOwnSession : useAuth0Logout;

async function signOutOfOwnSession(): Promise<void> {
  try {
    await endThisSession();
  } catch {
    // Only the server can end the session: a page that looked signed out would be a lie.
    toast.error(t('You are still signed in'), {
      description: t('The server could not be reached to sign you out. Try again in a moment.'),
    });
    return;
  }
  forgetPerson();
  // A page load, so nothing of this person is left in memory either.
  window.location.assign(ROUTES.LOGIN);
}

function useAuth0Logout(): Logout {
  const { logout } = useAuth0();

  return async () => {
    sessionStorage.clear();
    // The signed-in user's context, kept for the next cold load: the next user must not start
    // from it.
    try {
      localStorage.removeItem(REMEMBERED_USER_CONTEXT_KEY);
    } catch {
      // No storage, so nothing was kept either.
    }

    // Before `logout()`, not after: it navigates away, so anything queued
    // behind it may never run. Dropping the client here discards the bearer
    // token and hands the Provider a fresh one, so nothing a later session
    // renders can be served from the previous user's state.
    resetUrqlClientAndNotify();

    await logout({
      logoutParams: {
        returnTo: `${window.location.origin}${ROUTES.LOGIN}`,
      },
    });
  };
}
