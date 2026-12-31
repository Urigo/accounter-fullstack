import type { LoaderFunctionArgs } from 'react-router';
import { startQuery } from './start-query.js';

/** The report of one traveller reads their whole trip. */
export function travellerReportLoader({ params }: LoaderFunctionArgs): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/TravellerReportQuery.graphql.js'),
      import('../../relay/section-query.js'),
    ]),
    ([{ default: query }, { prefetchSectionQuery }]) =>
      prefetchSectionQuery(query, { businessTripId: params.businessTripId }),
  );
}
