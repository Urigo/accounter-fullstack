import { graphqlUrlFor } from './src/helpers/graphql-url.js';

/**
 * What a build of the client is told about the hosts it talks to: the variables it is built with
 * (`build-env.ts`), before Vite renames them.
 */
export type BuildEnv = Record<string, string | undefined>;

function originOf(url: string): string | null {
  // A path of this site has no origin of its own.
  return URL.canParse(url) ? new URL(url).origin : null;
}

/** The API's, or null when the API is on the site itself. */
export const apiOrigin = (env: BuildEnv, mode: string): string | null =>
  originOf(graphqlUrlFor(env.GRAPHQL_URL, mode));
