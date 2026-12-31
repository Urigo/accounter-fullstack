/**
 * The GraphQL endpoint for a build: `configured` (the `GRAPHQL_URL` build variable) when it is set,
 * otherwise the default of the build's mode. The hosted defaults are our own names, not the hosting
 * provider's, so the API can move to another host with a DNS change instead of a new client.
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
      return 'https://api.accounter.tax/graphql';
    case 'staging':
      return 'https://api-staging.accounter.tax/graphql';
    default:
      return 'http://localhost:4000/graphql';
  }
}
