import { refusedWith } from './refused-with.js';

/**
 * The `refusal` (`useApiMutation`) of the changes to the account that matter most. The server makes
 * them only for somebody who has signed in lately, so the page asks the person to sign in again.
 */
export const refusedForReauth = refusedWith('REAUTH_REQUIRED');

/**
 * What removing a way to sign in, or a second step, came to. Where everybody needs a second step, the
 * server also keeps the last one.
 */
export type AccountRemoval = 'DONE' | NonNullable<ReturnType<typeof refusedRemoval>>;

export const refusedRemoval = refusedWith('REAUTH_REQUIRED', 'LAST_SECOND_STEP');
