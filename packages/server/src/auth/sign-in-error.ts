import { GraphQLError } from 'graphql';

/**
 * Why a sign-in, or a change to how someone signs in, was refused. The web app shows its own
 * wording for each code; the message is for the logs and for whoever calls the API directly.
 */
const SIGN_IN_ERRORS = {
  APP_UNREADABLE: {
    status: 503,
    message:
      'The codes of your authenticator app cannot be checked any more. Use a recovery code or a passkey, then set the app up again.',
  },
  BAD_REQUEST: { status: 400, message: 'The request is missing something or has a wrong value.' },
  CODE_WRONG: { status: 403, message: 'This code is wrong, or it was used before.' },
  EMAIL_UNCONFIRMED: {
    status: 403,
    message:
      'The email address of this login has to be confirmed first, and this server sends no email.',
  },
  EMAIL_NOT_SENT: { status: 502, message: 'The email could not be sent. Try again in a minute.' },
  GOOGLE_CANCELLED: { status: 400, message: 'Signing in with Google was cancelled.' },
  GOOGLE_FAILED: { status: 502, message: 'Google did not confirm who you are. Try again.' },
  GOOGLE_EMAIL_UNCONFIRMED: {
    status: 403,
    message:
      'Google does not vouch for this email address. Sign in with a link sent to it instead.',
  },
  LAST_METHOD: {
    status: 409,
    message: 'This is the only way left to sign in to the account. Add another one first.',
  },
  LAST_SECOND_STEP: {
    status: 409,
    message:
      'Signing in takes two steps, and this is the only second one you have. Add another one first.',
  },
  LINK_EXPIRED: { status: 410, message: 'This link was already used or has expired.' },
  METHOD_IN_USE: { status: 409, message: 'This already signs in to another Accounter account.' },
  METHOD_REMOVED: {
    status: 403,
    message:
      'This way to sign in was removed from the account. Sign in another way and add it back.',
  },
  METHOD_UNAVAILABLE: { status: 404, message: 'This way to sign in is not available here.' },
  PASSKEY_FAILED: { status: 400, message: 'The passkey could not be verified. Try again.' },
  PASSKEY_UNKNOWN: { status: 403, message: 'This passkey belongs to no Accounter account.' },
  RATE_LIMITED: { status: 429, message: 'Too many attempts. Try again in a few minutes.' },
  REAUTH_REQUIRED: {
    status: 403,
    message: 'Sign in again first: this needs a recent sign-in.',
  },
  STEP_EXPIRED: { status: 410, message: 'This took too long. Start again.' },
  TOO_MANY_CODES: {
    status: 429,
    message:
      'Too many codes were tried for this account today. Use a recovery code or a passkey, or try again tomorrow.',
  },
  UNAUTHENTICATED: { status: 401, message: 'You are not signed in.' },
} as const;

export type SignInErrorCode = keyof typeof SIGN_IN_ERRORS;

/** A GraphQL error too, so that it reaches the caller as it is from a resolver. */
export class SignInError extends GraphQLError {
  readonly status: number;
  /** Whose account it was about, when the browser is not signed in to it. */
  readonly userId: string | undefined;

  constructor(
    readonly code: SignInErrorCode,
    options?: { cause?: unknown; userId?: string },
  ) {
    super(SIGN_IN_ERRORS[code].message, { extensions: { code } });
    this.name = 'SignInError';
    this.status = SIGN_IN_ERRORS[code].status;
    this.userId = options?.userId;
    // Not passed on: a GraphQL error with a cause of another kind is masked in the response.
    this.cause = options?.cause;
  }
}
