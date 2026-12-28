import { graphqlUrlFor } from './src/helpers/graphql-url.js';

/**
 * The other hosts a build of the client talks to, from the variables it is built with
 * (`build-env.ts`), before Vite renames them.
 */
export type BuildEnv = Record<string, string | undefined>;

function originOf(url: string): string | null {
  // A path of this site has no origin of its own.
  return URL.canParse(url) ? new URL(url).origin : null;
}

export const apiOrigin = (env: BuildEnv, mode: string): string | null =>
  originOf(graphqlUrlFor(env.GRAPHQL_URL, mode));

/** Auth0's, or null where nobody signs in there. */
export function auth0Origin(env: BuildEnv): string | null {
  const domain = env.AUTH0_DOMAIN?.trim();
  if (!domain || env.ALLOW_DEV_AUTH === '1') {
    return null;
  }
  return originOf(domain.includes('://') ? domain : `https://${domain}`);
}

/** Whether the build signs people in with Accounter's own sessions (`src/lib/auth-mode.ts`). */
export const usesOwnSessions = (env: BuildEnv): boolean =>
  env.AUTH_SESSIONS === '1' && env.ALLOW_DEV_AUTH !== '1';
