import { useEffect, type ReactElement } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAuth0 } from '@auth0/auth0-react';
import { useLogin } from '../hooks/use-login.js';
import { language, t } from '../i18n/index.js';
import { AUTH0_ERROR_MESSAGES } from '../lib/auth0-errors.js';
import { clearStoredAuth0Session } from '../lib/auth0-session.js';
import { ROUTES } from '../router/routes.js';
import { LANDING_ACCESS_ANCHOR } from './landing/landing-anchors.js';
import { PublicAuthLayout } from './public/auth-layout.js';
import { PublicButton } from './public/primitives.js';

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
    <PublicAuthLayout>
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-4">
          <h1 className="pub-h2 text-[var(--pub-fg)]">{t('Sign In')}</h1>
          <p className="pub-lede">
            {t(
              'Sign in with the email address you use for Accounter, or the one you were invited with.',
            )}
          </p>
          {authError ? (
            <p
              role="alert"
              className="rounded-[12px] border border-[var(--pub-danger)] bg-[var(--pub-bg)] px-4 py-3 text-sm text-[var(--pub-danger)]"
            >
              {authError}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-3">
          <PublicButton
            className="pub-btn--lg w-full"
            onClick={() => login({ returnTo, isReauth: isReauthFlow })}
            disabled={isLoading}
          >
            {isLoading ? t('Preparing sign in...') : t('Continue to sign in')}
          </PublicButton>

          {/* Someone whose session ran out has a workspace: nothing to tell them about getting one. */}
          {isReauthFlow ? null : (
            <div className="flex flex-col gap-4 border-t border-[var(--pub-line)] pt-6">
              <p className="pub-small text-[var(--pub-fg-2)]">
                {t('New here? Create a login and request a workspace for your company.')}
              </p>
              <PublicButton
                variant="secondary"
                className="w-full"
                onClick={() => login({ returnTo, signUp: true })}
                disabled={isLoading}
              >
                {t('Create a login')}
              </PublicButton>
              <Link
                to={`${language === 'he' ? ROUTES.HOME : ROUTES.HOME_EN}#${LANDING_ACCESS_ANCHOR}`}
                className="pub-link self-start text-sm font-semibold"
              >
                {t('See how to get access')}
              </Link>
            </div>
          )}
        </div>
      </div>
    </PublicAuthLayout>
  );
}
