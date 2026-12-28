import { useEffect, type ReactElement } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAuth0 } from '@auth0/auth0-react';
import { useLogin } from '../hooks/use-login.js';
import { t } from '../i18n/index.js';
import { AUTH0_ERROR_MESSAGES } from '../lib/auth0-errors.js';
import { clearStoredAuth0Session } from '../lib/auth0-session.js';
import { ROUTES } from '../router/routes.js';
import { NewcomerNote, SignInFrame } from './sign-in/sign-in-frame.js';
import { Button } from './ui/button.js';

/**
 * The one screen between the app and Auth0's hosted sign-in. It is where a visitor lands who opens
 * an app address without a session, so it says who can sign in and where everyone else should go:
 * the name of the sign-in provider means nothing to them. (With Accounter's own sessions the screen
 * is `SignInPage`.)
 */
export function LoginPage(): ReactElement {
  const { isAuthenticated, isLoading } = useAuth0();
  const login = useLogin();
  const navigate = useNavigate();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const isReauthFlow = searchParams.get('reauth') === '1';
  const returnTo =
    (location.state as { returnTo?: string } | null)?.returnTo ??
    (isReauthFlow ? sessionStorage.getItem('auth:invitationReturnTo') : null) ??
    ROUTES.APP_HOME;
  const errorParam = searchParams.get('error');

  const authError = errorParam
    ? errorParam === 'auth_failed'
      ? t('Authentication failed. Please try again.')
      : (AUTH0_ERROR_MESSAGES[errorParam] ?? errorParam)
    : isReauthFlow
      ? t('Your session expired. Please sign in again.')
      : null;

  useEffect(() => {
    if (!isLoading && isAuthenticated && !isReauthFlow) {
      navigate(returnTo, { replace: true });
    }
  }, [isAuthenticated, isLoading, isReauthFlow, navigate, returnTo]);

  useEffect(() => {
    // Clean up legacy user session from localStorage
    localStorage.removeItem('user');

    if (isReauthFlow) {
      // Recover from stale/rotated refresh tokens that can keep silent renewal failing.
      clearStoredAuth0Session();
    }
  }, [isReauthFlow]);

  return (
    <SignInFrame
      title={t('Sign In')}
      description={t(
        'Sign in with the email address you use for Accounter, or the one you were invited with.',
      )}
      error={authError}
    >
      <Button
        onClick={() => login({ returnTo, isReauth: isReauthFlow })}
        className="w-full font-semibold"
        disabled={isLoading}
      >
        {isLoading ? t('Preparing sign in...') : t('Continue to sign in')}
      </Button>

      {/* Someone whose session ran out has a workspace: nothing to tell them about getting one. */}
      {isReauthFlow ? null : (
        <NewcomerNote>
          <p className="text-balance">
            {t('New here? Create a login and request a workspace for your company.')}
          </p>
          {/* The hosted sign-up form. A new login has no workspace, so it lands on the screen
              the request is sent from. */}
          <Button
            variant="outline"
            onClick={() => login({ returnTo, signUp: true })}
            className="w-full"
            disabled={isLoading}
          >
            {t('Create a login')}
          </Button>
        </NewcomerNote>
      )}
    </SignInFrame>
  );
}
