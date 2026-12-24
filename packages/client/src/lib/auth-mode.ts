/**
 * How people sign in. It is decided when the app is built (`build-env.ts`), so a build carries the
 * code of one way in:
 *
 * - `sessions`: Accounter's own sign-in. The session is a cookie only the server can read, so this
 *   code never holds a credential.
 * - `auth0`: Auth0's hosted login, whose access tokens this browser keeps and sends.
 * - `dev`: local development without any sign-in. A header names the user.
 */
export type AuthMode = 'sessions' | 'auth0' | 'dev';

/**
 * The bundler does not see through this constant. Where a build must not carry the code of another
 * way in, the module writes the `import.meta.env.VITE_…` condition out itself, as `index.tsx` does.
 */
export const authMode: AuthMode =
  import.meta.env.VITE_DEV_AUTH === '1'
    ? 'dev'
    : import.meta.env.VITE_AUTH_SESSIONS === '1'
      ? 'sessions'
      : 'auth0';

/**
 * What every request to the API adds to its `fetch` options. The API is on another origin, where a
 * browser sends the session cookie only when it is told to.
 */
export const API_FETCH_OPTIONS: Pick<RequestInit, 'credentials'> =
  authMode === 'sessions' ? { credentials: 'include' } : {};
