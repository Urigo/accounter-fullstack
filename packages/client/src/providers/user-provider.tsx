import type { ReactNode } from 'react';
import { useAuth0 } from '@auth0/auth0-react';
import { AccounterLoader } from '../components/common/loaders/loader.js';
import { lazyScreen, ScreenFallbackContext } from '../router/lazy-screen.js';

/**
 * The provider that reads the user context, with Relay, in a chunk of its own. It downloads beside
 * the app's first chunk (`preloadRouteChunks` in `vite.config.ts`), and pages that need no user
 * (the landing page, sign-in) never load it.
 */
const SignedInUserProvider = lazyScreen(() =>
  import('./signed-in-user-provider.js').then(m => ({ default: m.SignedInUserProvider })),
);

const isDevAuthEnabled = import.meta.env.VITE_DEV_AUTH === '1';

/**
 * Gives the app the signed-in user's context (`UserContext`). Without a session there is none to
 * read, and the page renders at once.
 */
export function UserProvider({ children }: { children?: ReactNode }): ReactNode {
  if (isDevAuthEnabled) {
    return <ForUser username="dev-user">{children}</ForUser>;
  }

  return <Auth0UserProvider>{children}</Auth0UserProvider>;
}

function Auth0UserProvider({ children }: { children?: ReactNode }): ReactNode {
  const { isAuthenticated, user } = useAuth0();
  if (!isAuthenticated || !user) {
    return children;
  }
  return (
    <ForUser username={user.email || user.name || user.nickname || 'unknown-user'}>
      {children}
    </ForUser>
  );
}

function ForUser({ username, children }: { username: string; children?: ReactNode }): ReactNode {
  return (
    <ScreenFallbackContext.Provider value={<AccounterLoader />}>
      <SignedInUserProvider username={username}>{children}</SignedInUserProvider>
    </ScreenFallbackContext.Provider>
  );
}
