import { startQueryForUser } from './start-query.js';

/**
 * Contracts route loader: starts the list's query as soon as the router matches the URL (see
 * `startQueryForUser`), for the user's admin business.
 */
export function contractsLoader(): null {
  return startQueryForUser(
    Promise.all([
      import('../../relay/__generated__/ContractsQuery.graphql.js'),
      import('../../relay/section-query.js'),
    ]),
    ([{ default: query }, { prefetchSectionQuery }], { adminBusinessId }) =>
      prefetchSectionQuery(query, { adminId: adminBusinessId }),
  );
}
