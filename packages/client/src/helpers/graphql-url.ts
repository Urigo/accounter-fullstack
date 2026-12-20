/**
 * The GraphQL endpoint for a build: `configured` (the `GRAPHQL_URL` build variable) when it is set,
 * otherwise the default of the build's mode.
 *
 * Pure, so the build itself can read it too: `preconnect-hints.ts` opens the connection to the
 * same host in `index.html`, before any script has run.
 */
export function graphqlUrlFor(configured: string | undefined, mode: string): string {
  const url = configured?.trim();
  if (url) {
    return url;
  }
  switch (mode) {
    case 'production':
      return 'https://accounter.onrender.com/graphql';
    case 'staging':
      return 'https://accounter-staging.onrender.com/graphql';
    default:
      return 'http://localhost:4000/graphql';
  }
}
