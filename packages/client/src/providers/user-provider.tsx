import type { ReactNode } from 'react';
import { AccounterLoader } from '../components/common/loaders/loader.js';
import { useSession } from '../hooks/use-session.js';
import { lazyScreen, ScreenFallbackContext } from '../router/lazy-screen.js';

/**
 * The provider that reads the user context, with Relay, in a chunk of its own. It downloads beside
 * the app's first chunk (`preloadRouteChunks` in `vite.config.ts`), and pages that need no user
 * (the landing page, sign-in) never load it.
 */
const SignedInUserProvider = lazyScreen(() =>
  import('./signed-in-user-provider.js').then(m => ({ default: m.SignedInUserProvider })),
);

/**
 * Gives the app the signed-in user's context (`UserContext`). Without a session there is none to
 * read, and the page renders at once.
 */
export function UserProvider({ children }: { children?: ReactNode }): ReactNode {
  const { status, person } = useSession();
  if (status !== 'signed-in') {
    return children;
  }

  return (
    <ScreenFallbackContext.Provider value={<AccounterLoader />}>
      <SignedInUserProvider username={person?.email || person?.name || 'user'}>
        {children}
      </SignedInUserProvider>
    </ScreenFallbackContext.Provider>
  );
}
