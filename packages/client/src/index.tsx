import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { Auth0Provider, useAuth0 } from '@auth0/auth0-react';
import { LandingPage, routes } from './router/config.js';
import './index.css';
import 'json-bigint-patch';
import { ROUTES } from '@/router/routes.js';
import { SessionExpiryDialog } from './components/session-expiry-dialog.js';
import { hasStoredAuth0Session } from './lib/auth0-session.js';
import { createAuth0AccessTokenProvider } from './lib/auth0-token-provider.js';
import { installStaleChunkReload } from './lib/stale-chunk-reload.js';
import { setUrqlAccessTokenProvider } from './providers/urql.js';

// A tab opened before a deploy reloads when it asks for a chunk the new build no longer has.
installStaleChunkReload();

const rootElement = document.getElementById('root');
const root = createRoot(rootElement!);
const isDevAuthEnabled = import.meta.env.VITE_DEV_AUTH === '1';

// Create router with object-based configuration
const router = createBrowserRouter(routes);

const domain = import.meta.env.VITE_AUTH0_DOMAIN;
const clientId = import.meta.env.VITE_AUTH0_FRONTEND_CLIENT_ID;
const audience = import.meta.env.VITE_AUTH0_AUDIENCE;
const redirectUri = `${window.location.origin}${ROUTES.AUTH_CALLBACK}`;
const shouldSkipRedirectCallback = window.location.pathname.startsWith(ROUTES.AUTH_CALLBACK);

if (!domain || !clientId || !audience) {
  console.warn('Auth0 environment variables not set. Auth0 login will fail.');
}

function Auth0UrqlTokenBridge() {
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

function DevAuthApp() {
  // Dev auth mode does not require token provider wiring.
  setUrqlAccessTokenProvider(null);
  return <RouterProvider router={router} />;
}

/**
 * Whether to draw over the landing page that is in the HTML, which only someone without a session
 * is shown.
 */
function showsLandingPage(): boolean {
  const isInPage = !!rootElement?.querySelector('[data-prerendered]');
  return isInPage && !isDevAuthEnabled && !hasStoredAuth0Session();
}

/**
 * The landing page arrives written into the HTML (`landing-head.ts`), and the first render replaces
 * it. So that render waits until it can draw the same page: before that it would draw a blank one.
 */
async function landingPageIsReady(): Promise<void> {
  // A chunk that fails to load is reported by the route, once rendered.
  await Promise.allSettled([LandingPage.preload(), routerIsInitialized()]);
}

function routerIsInitialized(): Promise<void> {
  return new Promise(resolve => {
    if (router.state.initialized) {
      resolve();
      return;
    }
    const unsubscribe = router.subscribe(state => {
      if (state.initialized) {
        unsubscribe();
        resolve();
      }
    });
  });
}

function renderApp(): void {
  root.render(
    <StrictMode>
      {isDevAuthEnabled ? (
        <DevAuthApp />
      ) : (
        <Auth0Provider
          domain={domain}
          clientId={clientId}
          authorizationParams={{
            redirect_uri: redirectUri,
            audience,
            scope: 'openid profile email offline_access',
          }}
          useRefreshTokens
          cacheLocation="localstorage"
          skipRedirectCallback={shouldSkipRedirectCallback}
        >
          <Auth0UrqlTokenBridge />
        </Auth0Provider>
      )}
    </StrictMode>,
  );
}

// Not a top-level `await`: with one in the entry, the bundler splits the first download into dozens
// of files.
if (showsLandingPage()) {
  void landingPageIsReady().then(renderApp);
} else {
  renderApp();
}
