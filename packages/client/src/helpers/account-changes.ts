import type { ResponseError } from './response-error.js';

/**
 * What a change to the account came to. The server makes the ones that matter most only for somebody
 * who has signed in lately, and otherwise changes nothing.
 */
export type AccountChange = 'DONE' | 'REAUTH_REQUIRED';

/** The `refusal` (`useApiMutation`) of such a change: the page asks the person to sign in again. */
export const refusedForReauth = (error: ResponseError): 'REAUTH_REQUIRED' | undefined =>
  error.graphQLErrors[0]?.extensions?.code === 'REAUTH_REQUIRED' ? 'REAUTH_REQUIRED' : undefined;
