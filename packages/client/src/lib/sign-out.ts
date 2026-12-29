import { toast } from 'sonner';
import { t } from '../i18n/index.js';
import { ROUTES } from '../router/routes.js';
import { endThisSession } from './auth-api.js';
import { forgetPerson } from './cookie-session.js';

/** Signs out of this browser and opens the sign-in screen. */
export async function signOut(): Promise<void> {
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
