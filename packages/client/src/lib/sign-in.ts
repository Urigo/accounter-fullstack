import { ROUTES } from '../router/routes.js';
import { AuthApiError, startGoogle } from './auth-api.js';
import { noteArriving } from './cookie-session.js';
import { keepReturnTo, localPath } from './return-to.js';

/**
 * Opens a page as the person who has just signed in. It is loaded anew, so nothing is left in
 * memory of whoever was signed in before.
 */
export function enter(returnTo: string): 'leaving' {
  if (!noteArriving()) {
    throw new AuthApiError('SESSION_NOT_KEPT');
  }
  window.location.assign(localPath(returnTo) ?? ROUTES.APP_HOME);
  return 'leaving';
}

/**
 * Leaves for Google, which leads back to `returnTo` signed in, or to the sign-in screen with an
 * `?error`. That address has no room for `returnTo`, so this tab keeps it.
 */
export async function leaveForGoogle(returnTo: string): Promise<'leaving'> {
  const address = await startGoogle({ returnTo });
  keepReturnTo(returnTo);
  noteArriving();
  window.location.assign(address);
  return 'leaving';
}
