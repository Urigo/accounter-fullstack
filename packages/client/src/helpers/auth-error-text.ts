import { t } from '../i18n/index.js';

/**
 * What to tell a person about each refusal of the sign-in endpoints and of the account mutations,
 * by the server's code (`packages/server/src/auth/sign-in-error.ts`). The last ones never leave
 * this browser.
 */
const AUTH_ERROR_TEXT: Record<string, string> = {
  APP_UNREADABLE: t(
    'The codes of your authenticator app cannot be checked any more. Use a recovery code or a passkey, then set the app up again on your account page.',
  ),
  BAD_REQUEST: t('Something in the request was not right. Reload the page and try again.'),
  CODE_WRONG: t('This code is wrong, or it was used before.'),
  EMAIL_UNCONFIRMED: t(
    'We could not check that the email address of this login is yours: Accounter cannot send email here. Sign in another way.',
  ),
  EMAIL_NOT_SENT: t('The email could not be sent. Check the address and try again in a minute.'),
  GOOGLE_CANCELLED: t('Signing in with Google was cancelled.'),
  GOOGLE_FAILED: t('Google did not confirm who you are. Try again, or sign in another way.'),
  GOOGLE_EMAIL_UNCONFIRMED: t(
    'Google does not vouch for the email address of this account. Sign in with a link sent to the address instead.',
  ),
  LAST_METHOD: t('This is the only way left to sign in to your account. Add another one first.'),
  LAST_SECOND_STEP: t(
    'Signing in takes two steps, and this is the only second one you have. Add another one first.',
  ),
  LINK_EXPIRED: t('This link was already used or has expired.'),
  METHOD_IN_USE: t('This already signs in to another Accounter account.'),
  METHOD_REMOVED: t(
    'This way to sign in was removed from the account. Sign in another way and add it back.',
  ),
  METHOD_UNAVAILABLE: t('This way to sign in is not available here.'),
  PASSKEY_FAILED: t('The passkey could not be verified. Try again.'),
  PASSKEY_UNKNOWN: t(
    'This passkey belongs to no Accounter account. Sign in another way, and add a passkey on your account page.',
  ),
  RATE_LIMITED: t('Too many attempts. Try again in a few minutes.'),
  REAUTH_REQUIRED: t('For your protection, this needs a recent sign-in. Sign in again first.'),
  STEP_EXPIRED: t('This took too long. Start again.'),
  TOO_MANY_CODES: t(
    'Too many codes were tried for this account today. Use a recovery code or a passkey, or try again tomorrow.',
  ),
  UNAUTHENTICATED: t('You are not signed in in this browser.'),
  UNAVAILABLE: t('Signing in is not possible right now. Try again in a minute.'),

  PASSKEY_CANCELLED: t('No passkey was used.'),
  PASSKEY_EXISTS: t('This device already has a passkey for your account.'),
  SESSION_NOT_KEPT: t(
    'You signed in, but this browser did not keep it. Allow cookies for Accounter and try again.',
  ),
  UNREACHABLE: t('The server could not be reached. Check your connection and try again.'),
};

/** The words for a code. One this version does not know is told as a problem of ours. */
export function authErrorText(code: string): string {
  return Object.hasOwn(AUTH_ERROR_TEXT, code)
    ? AUTH_ERROR_TEXT[code]!
    : AUTH_ERROR_TEXT.UNAVAILABLE!;
}
