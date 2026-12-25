import { refusedWith } from './refused-with.js';

/**
 * What a change to the account came to. The server makes the ones that matter most only for somebody
 * who has signed in lately, and otherwise changes nothing.
 */
export type AccountChange = 'DONE' | 'REAUTH_REQUIRED';

/** The `refusal` (`useApiMutation`) of such a change: the page asks the person to sign in again. */
export const refusedForReauth = refusedWith('REAUTH_REQUIRED');
