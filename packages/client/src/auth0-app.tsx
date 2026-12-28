import { useEffect, type ReactElement } from 'react';
import type { DataRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { Auth0Provider, useAuth0 } from '@auth0/auth0-react';
import { SessionExpiryDialog } from './components/session-expiry-dialog.js';
import { createAuth0AccessTokenProvider } from './lib/auth0-token-provider.js';
import { setUrqlAccessTokenProvider } from './providers/urql.js';
import { ROUTES } from './router/routes.js';

const domain = import.meta.env.VITE_AUTH0_DOMAIN;
const clientId = import.meta.env.VITE_AUTH0_FRONTEND_CLIENT_ID;
const audience = import.meta.env.VITE_AUTH0_AUDIENCE;

function Auth0UrqlTokenBridge({ router }: { router: DataRouter }): ReactElement {
  const { getAccessTokenSilently } = useAuth0();

  // Register token provider during render so route loaders can read it immediately.
  setUrqlAccessTokenProvider(createAuth0AccessTokenProvider(getAccessTokenSilently, audience));

  useEffect(() => {
    return () => {
      setUrqlAccessTokenProvider(null);
    };
  }, []);

  return (
    <>
      <RouterProvider router={router} />
      <SessionExpiryDialog />
    </>
  );
}

/** The app of a build that signs people in with Auth0 (`lib/auth-mode.ts`). */
export function Auth0App({ router }: { router: DataRouter }): ReactElement {
  if (!domain || !clientId || !audience) {
    console.warn('Auth0 environment variables not set. Auth0 login will fail.');
  }

  return (
    <Auth0Provider
      domain={domain}
      clientId={clientId}
      authorizationParams={{
        redirect_uri: `${window.location.origin}${ROUTES.AUTH_CALLBACK}`,
        audience,
        scope: 'openid profile email offline_access',
      }}
      useRefreshTokens
      cacheLocation="localstorage"
      skipRedirectCallback={window.location.pathname.startsWith(ROUTES.AUTH_CALLBACK)}
    >
      <Auth0UrqlTokenBridge router={router} />
    </Auth0Provider>
  );
}
