import type { LoaderFunctionArgs, ShouldRevalidateFunction } from 'react-router-dom';
import { readLoaderUserContext } from './root-loader.js';

/**
 * VAT monthly report route loader: starts the report's query as soon as the router matches the
 * URL, beside the screen's code, instead of after the screen has mounted. It does not wait for the
 * result: the screen reads the same query with the same variables and joins the request in flight,
 * or reads the answer from the store.
 *
 * The filter defaults to the user's admin business, which comes from the user context the root
 * loader is already reading. Relay and the query's artifact are imported here, when the route is
 * entered: the router is in the first chunk of every screen.
 */
export function vatMonthlyReportLoader({ request }: LoaderFunctionArgs): null {
  const url = new URL(request.url);
  void Promise.all([
    readLoaderUserContext(),
    import('../../components/reports/vat-monthly-report/utils.js'),
    import('../../relay/__generated__/VatMonthlyReportQuery.graphql.js'),
    import('../../relay/section-query.js'),
  ])
    .then(([context, utils, { default: query }, { prefetchSectionQuery }]) => {
      // No user context: no session, or it failed. The screen asks, and reports, itself.
      if (!context) {
        return;
      }
      const filter = utils.readVatReportFilter(
        url.searchParams.get(utils.VAT_REPORT_FILTER_PARAM),
        context.adminBusinessId,
      );
      if (!filter.financialEntityId || !filter.monthDate) {
        return;
      }
      prefetchSectionQuery(query, utils.vatReportVariables(filter));
    })
    // A failure here costs only the head start: the screen sends the query itself.
    .catch(() => undefined);
  return null;
}

/**
 * Preload only when the route is entered. Once the screen is mounted it fetches on every filter
 * change, and those are URL changes that would otherwise run the loader again.
 */
export const shouldRevalidateVatMonthlyReport: ShouldRevalidateFunction = () => false;
