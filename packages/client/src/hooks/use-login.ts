import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { authMode } from '../lib/auth-mode.js';
import { useAuth0 } from '../lib/auth0-hook.js';
import { ROUTES } from '../router/routes.js';

/** Scopes the interactive login must request; `offline_access` buys silent renewal later. */
const LOGIN_SCOPE = 'openid profile email offline_access';

type LoginOptions = {
  /** Where to land once the callback resolves. Defaults to the app's first screen. */
  returnTo?: string;
  /**
   * Forces Auth0 to re-prompt even when it still reports a browser session, and
   * keeps any `returnTo` a previous step already stored.
   */
  isReauth?: boolean;
  /**
   * Opens Universal Login on its sign-up form, for someone who has no login yet. They can still
   * switch to signing in there. Accounter's own screen needs no telling: the same ways in make a
   * new login.
   */
  signUp?: boolean;
};

type Login = (options?: LoginOptions) => Promise<void>;

/**
 * Starts signing in: Auth0 Universal Login, or Accounter's own sign-in screen.
 *
 * Shared so that every entry point — the landing page's Log in button, the
 * login screen, a session that expired mid-use — asks for the same audience,
 * scopes and callback URL. Getting one of those wrong is the kind of bug that
 * only shows up as a silent-renewal failure days later.
 */
export const useLogin: () => Login = authMode === 'sessions' ? useOwnLogin : useAuth0Login;

function useOwnLogin(): Login {
  const navigate = useNavigate();

  return useCallback(
    async ({ returnTo = ROUTES.APP_HOME }: LoginOptions = {}) => {
      await navigate(ROUTES.LOGIN, { state: { returnTo } });
    },
    [navigate],
  );
}

function useAuth0Login(): Login {
  const { loginWithRedirect } = useAuth0();

  return useCallback(
    ({ returnTo = ROUTES.APP_HOME, isReauth = false, signUp = false }: LoginOptions = {}) => {
      // Do not overwrite a returnTo an earlier step in the reauth flow stored.
      if (!isReauth || !sessionStorage.getItem('auth:returnTo')) {
        sessionStorage.setItem('auth:returnTo', returnTo);
      }

      return loginWithRedirect({
        authorizationParams: {
          audience: import.meta.env.VITE_AUTH0_AUDIENCE,
          scope: LOGIN_SCOPE,
          ...(isReauth ? { prompt: 'login' } : {}),
          ...(signUp ? { screen_hint: 'signup' } : {}),
          redirect_uri: `${window.location.origin}${ROUTES.AUTH_CALLBACK}`,
        },
        appState: { returnTo },
      });
    },
    [loginWithRedirect],
  );
}
