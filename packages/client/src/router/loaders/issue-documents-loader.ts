import { firstDayOf, readBillingMonth } from '../../helpers/months.js';
import { startQuery } from './start-query.js';

/**
 * Issue Monthly Documents route loader: starts the query of the month in the address as soon as the
 * router matches it (see `startQuery`). The server takes the business from the request.
 */
export function issueDocumentsLoader({ request }: { request: Request }): null {
  const issueMonth = firstDayOf(readBillingMonth(new URL(request.url).searchParams));
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/IssueDocumentsQuery.graphql.js'),
      import('../../relay/section-query.js'),
    ]),
    ([{ default: query }, { prefetchSectionQuery }]) => prefetchSectionQuery(query, { issueMonth }),
  );
}
