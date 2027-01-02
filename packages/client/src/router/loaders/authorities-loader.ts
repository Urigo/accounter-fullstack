import { startQuery } from './start-query.js';

/** Starts the query of the Authorities screen: the files, the exports that are due and the pages. */
export function authoritiesLoader(): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/AuthoritiesQuery.graphql.js'),
      import('../../relay/section-query.js'),
    ]),
    ([{ default: query }, { prefetchSectionQuery }]) => prefetchSectionQuery(query, {}),
  );
}
