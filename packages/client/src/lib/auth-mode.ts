/**
 * Whether people sign in, which is decided when the app is built (`build-env.ts`):
 *
 * - `sessions`: they do. The session is a cookie only the server can read, so this code never holds a
 *   credential.
 * - `dev`: local development without any sign-in. A header names the user.
 */
export type AuthMode = 'sessions' | 'dev';

export const authMode: AuthMode = import.meta.env.VITE_DEV_AUTH === '1' ? 'dev' : 'sessions';

/**
 * What every request to the API adds to its `fetch` options. The API is on another origin, where a
 * browser sends the session cookie only when it is told to.
 */
export const API_FETCH_OPTIONS: Pick<RequestInit, 'credentials'> =
  authMode === 'sessions' ? { credentials: 'include' } : {};
