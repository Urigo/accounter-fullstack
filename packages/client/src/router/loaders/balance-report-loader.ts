import { redirect, type LoaderFunctionArgs, type ShouldRevalidateFunction } from 'react-router';
import { readLoaderUserContext, rememberedUserContext } from './root-loader.js';
import { startQuery, startQueryForUser } from './start-query.js';

/**
 * Balance report route loader: starts the report's query as soon as the router matches the URL
 * (see `startQuery`). The business defaults to the user's admin business, which comes from the user
 * context; a business named in the URL needs none.
 *
 * An old link (`?balanceReportFilters=<json>`) is redirected to the same report's new URL.
 */
export function balanceReportLoader({
  request,
}: LoaderFunctionArgs): Promise<Response | null> | null {
  const { searchParams } = new URL(request.url);
  const utils = import('../../components/screens/reports/balance-report/utils.js');

  if (searchParams.has('balanceReportFilters')) {
    // The user's own accounts decide whether the link's list is just the default one.
    return Promise.all([utils, rememberedUserContext() ?? readLoaderUserContext()]).then(
      ([{ legacyBalanceReportHref }, user]) => {
        const href = legacyBalanceReportHref(searchParams, user);
        return href ? redirect(href) : null;
      },
    );
  }

  // The charts bring a large library with them. The page shows its figures without waiting for it,
  // so nothing here waits for it either: this only has it on its way sooner.
  void import('../../components/screens/reports/balance-report/charts.js').catch(() => {});

  const code = Promise.all([
    utils,
    import('../../relay/__generated__/BalanceReportQuery.graphql.js'),
    import('../../relay/section-query.js'),
  ]);
  const start = (
    [utils, { default: query }, { prefetchSectionQuery }]: Awaited<typeof code>,
    adminBusinessId?: string,
  ) =>
    prefetchSectionQuery(
      query,
      utils.balanceReportVariables(utils.readBalanceReportFilter(searchParams), adminBusinessId),
    );
  return searchParams.has('business')
    ? startQuery(code, loaded => start(loaded))
    : startQueryForUser(code, (loaded, user) => start(loaded, user.adminBusinessId));
}

/** The screen reads the URL itself and asks for each report as its filters change. */
export const shouldRevalidateBalanceReport: ShouldRevalidateFunction = ({ nextUrl }) =>
  nextUrl.searchParams.has('balanceReportFilters');
