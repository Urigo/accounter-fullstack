import { useEffect, useState, type ReactElement } from 'react';
import { Auth0Provider, useAuth0 } from '@auth0/auth0-react';
import { t } from '../../i18n/index.js';
import { AuthApiError, authErrorCode, tradeAuth0Token } from '../../lib/auth-api.js';
import { keptReturnTo } from '../../lib/return-to.js';
import { enter } from '../../lib/sign-in.js';
import { ROUTES } from '../../router/routes.js';
import { AccounterSpinner } from '../ui/accounter-spinner.js';
import { SignInFrame } from './sign-in-frame.js';

/**
 * "The login you had before", for a server that still trades Auth0 logins for its own sessions. The
 * page leaves for Auth0, and the way back leads here again, where the access token it brings is
 * traded and forgotten: nothing of Auth0's is kept in this browser.
 */
export function Auth0BridgePage(): ReactElement {
  // Auth0 sends a `state` back with every answer, refusals included.
  // oxlint-disable-next-line react/hook-use-state -- read once: Auth0's SDK takes it out of the address
  const [isBack] = useState(() => new URLSearchParams(window.location.search).has('state'));

  return (
    <Auth0Provider
      domain={import.meta.env.VITE_AUTH0_DOMAIN}
      clientId={import.meta.env.VITE_AUTH0_FRONTEND_CLIENT_ID}
      authorizationParams={{
        redirect_uri: `${window.location.origin}${ROUTES.AUTH_CALLBACK}`,
        audience: import.meta.env.VITE_AUTH0_AUDIENCE,
        scope: 'openid profile email',
        // Always asks who it is: a login left open at Auth0 on a shared computer lets nobody in.
        prompt: 'login',
      }}
      cacheLocation="memory"
    >
      <SignInFrame title={t('Sign In')}>
        <AccounterSpinner className="mx-auto" />
        {isBack ? <TradeLogin /> : <LeaveForAuth0 />}
      </SignInFrame>
    </Auth0Provider>
  );
}

function giveUp(error: unknown): void {
  const code = error instanceof AuthApiError ? authErrorCode(error) : 'AUTH0_FAILED';
  window.location.replace(`${ROUTES.LOGIN}?${new URLSearchParams({ error: code })}`);
}

function LeaveForAuth0(): null {
  const { loginWithRedirect } = useAuth0();

  useEffect(() => {
    loginWithRedirect().catch(giveUp);
  }, [loginWithRedirect]);

  return null;
}

function TradeLogin(): null {
  const { isLoading, error, getAccessTokenSilently, logout } = useAuth0();

  useEffect(() => {
    if (isLoading) {
      return;
    }
    const trade = async (): Promise<void> => {
      if (error) {
        throw error;
      }
      const token = await getAccessTokenSilently();
      if (!token) {
        throw new Error('Auth0 returned no access token');
      }
      // Clears what the SDK noted about this login. It does not go to Auth0.
      await logout({ openUrl: false });
      const outcome = await tradeAuth0Token({
        token,
        returnTo: keptReturnTo() ?? ROUTES.APP_HOME,
      });
      if (outcome.status === 'CONFIRM_EMAIL') {
        const confirm = new URLSearchParams({ confirm: outcome.email });
        window.location.replace(`${ROUTES.LOGIN}#${confirm}`);
        return;
      }
      enter(outcome.returnTo);
    };
    trade().catch(giveUp);
  }, [isLoading, error, getAccessTokenSilently, logout]);

  return null;
}
