import { useEffect, type ReactElement } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAuth0 } from '@auth0/auth0-react';
import { useLogin } from '../hooks/use-login.js';
import { language, t } from '../i18n/index.js';
import { AUTH0_ERROR_MESSAGES } from '../lib/auth0-errors.js';
import { clearStoredAuth0Session } from '../lib/auth0-session.js';
import { ROUTES } from '../router/routes.js';
import { LANDING_ACCESS_ANCHOR } from './landing/landing-anchors.js';
import { Button } from './ui/button.js';

/**
 * The one screen between the app and the hosted sign-in. It is where a visitor lands who opens an
 * app address without a session, so it says who can sign in and where everyone else should go: the
 * name of the sign-in provider means nothing to them.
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
    <div className="w-full flex flex-col justify-center items-center h-screen lg:grid lg:min-h-[200px] lg:grid-cols-2 xl:min-h-screen">
      <div className="flex items-center justify-center">
        <div className="space-y-8 w-[320px]">
          <div className="grid gap-2 text-center">
            <h1 className="text-3xl font-bold">Accounter</h1>
            <h2 className="text-3xl font-bold">{t('Sign In')}</h2>
            <p className="text-balance text-muted-foreground">
              {t(
                'Sign in with the email address you use for Accounter, or the one you were invited with.',
              )}
            </p>
            {authError ? <p className="text-sm text-destructive">{authError}</p> : null}
          </div>

          <Button
            onClick={() => login({ returnTo, isReauth: isReauthFlow })}
            className="w-full font-semibold"
            disabled={isLoading}
          >
            {isLoading ? t('Preparing sign in...') : t('Continue to sign in')}
          </Button>

          {/* Someone whose session ran out has a workspace: nothing to tell them about getting one. */}
          {isReauthFlow ? null : (
            <div className="space-y-3 border-t pt-6 text-center text-sm text-muted-foreground">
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
              <Link
                to={`${language === 'he' ? ROUTES.HOME : ROUTES.HOME_EN}#${LANDING_ACCESS_ANCHOR}`}
                className="inline-block font-medium text-foreground underline underline-offset-4"
              >
                {t('See how to get access')}
              </Link>
            </div>
          )}
        </div>
      </div>

      <div className="hidden bg-muted lg:block rounded-ss-3xl rounded-es-3xl">
        <div className="flex flex-row justify-center items-center h-screen">
          <img
            src="../../icons/guild-logo.svg"
            alt={t('Guild logo')}
            // The file is white: inverted to dark on the light panel, left white in the dark theme.
            className="w-[100px] h-[100px] object-cover invert dark:invert-0"
          />
        </div>
      </div>
    </div>
  );
}
