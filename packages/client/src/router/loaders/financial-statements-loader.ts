import type { LoaderFunctionArgs, ShouldRevalidateFunction } from 'react-router';
import { startQuery } from './start-query.js';

/**
 * Financial statements route loader: starts the screen's query as soon as the router matches the
 * URL (see `startQuery`). The year is in the query string and the business is the active one, so
 * the variables need nothing but the URL.
 */
export function financialStatementsLoader({ request }: LoaderFunctionArgs): null {
  const { searchParams } = new URL(request.url);
  return startQuery(
    Promise.all([
      import('../../components/screens/reports/financial-statements/years.js'),
      import('../../relay/__generated__/FinancialStatementsQuery.graphql.js'),
      import('../../relay/section-query.js'),
    ]),
    ([{ resolveStatementsYear }, { default: query }, { prefetchSectionQuery }]) =>
      prefetchSectionQuery(query, { year: resolveStatementsYear(searchParams.get('year')) }),
  );
}

/** The screen reads the URL itself and asks for each year's settings as it changes. */
export const shouldRevalidateFinancialStatements: ShouldRevalidateFunction = () => false;
