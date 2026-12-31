import type { LoaderFunctionArgs } from 'react-router';
import { startQuery } from './start-query.js';

/** Loaders of the NetSuite screens: each starts its screen's query. */

const sectionQuery = () => import('../../relay/section-query.js');

export function netSuiteSettingsLoader(): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/NetsuiteSettingsQuery.graphql.js'),
      sectionQuery(),
    ]),
    ([{ default: query }, { prefetchSectionQuery }]) => prefetchSectionQuery(query, {}),
  );
}

export function netSuiteDocumentsLoader({ request }: LoaderFunctionArgs): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/NetsuiteDocumentsQuery.graphql.js'),
      sectionQuery(),
      import('../../components/netsuite/netsuite-documents/filters.js'),
    ]),
    ([
      { default: query },
      { prefetchSectionQuery },
      { documentsVariables, readDocumentsFilters },
    ]) =>
      prefetchSectionQuery(
        query,
        documentsVariables(readDocumentsFilters(new URL(request.url).searchParams)),
      ),
  );
}

export function netSuitePaymentsLoader({ request }: LoaderFunctionArgs): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/NetsuitePaymentsQuery.graphql.js'),
      import('../../relay/__generated__/NetsuitePaymentsBatchesQuery.graphql.js'),
      sectionQuery(),
      import('../../components/netsuite/netsuite-payments/filters.js'),
    ]),
    ([
      { default: query },
      { default: batchesQuery },
      { prefetchSectionQuery },
      { paymentsVariables, readPaymentsFilters },
    ]) =>
      Promise.all([
        prefetchSectionQuery(
          query,
          paymentsVariables(readPaymentsFilters(new URL(request.url).searchParams)),
        ),
        prefetchSectionQuery(batchesQuery, {}),
      ]),
  );
}

export function netSuiteTravelReportLoader({ request }: LoaderFunctionArgs): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/NetsuiteTravelReportQuery.graphql.js'),
      sectionQuery(),
      import('../../components/netsuite/netsuite-travel-report/filters.js'),
    ]),
    ([
      { default: query },
      { prefetchSectionQuery },
      { readTravelReportFilters, travelReportVariables },
    ]) =>
      prefetchSectionQuery(
        query,
        travelReportVariables(readTravelReportFilters(new URL(request.url).searchParams)),
      ),
  );
}

export function netSuiteBankFeedLoader(): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/NetsuiteBankFeedQuery.graphql.js'),
      sectionQuery(),
    ]),
    ([{ default: query }, { prefetchSectionQuery }]) => prefetchSectionQuery(query, {}),
  );
}
