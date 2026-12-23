import { redirect, type LoaderFunctionArgs, type ShouldRevalidateFunction } from 'react-router';
import { rememberedUserContext } from './root-loader.js';
import { startQuery, startQueryForUser } from './start-query.js';

/**
 * VAT monthly report route loader: starts the report's query as soon as the router matches the
 * URL (see `startQuery`).
 *
 * The month is in the path (`/reports/vat-monthly/2026-10`). The business defaults to the user's
 * admin business, which comes from the user context; a business named in the URL needs none.
 *
 * An old link (`?vatMonthlyReportFilters=<json>`) is redirected to the same report's new URL.
 */
export function vatMonthlyReportLoader({
  request,
  params,
}: LoaderFunctionArgs): Promise<Response | null> | null {
  const url = new URL(request.url);
  const utils = import('../../components/reports/vat-monthly-report/utils.js');

  if (url.searchParams.has('vatMonthlyReportFilters')) {
    return utils.then(({ legacyVatReportHref }) => {
      const href = legacyVatReportHref(url.searchParams, rememberedUserContext()?.adminBusinessId);
      return href ? redirect(href) : null;
    });
  }

  const code = Promise.all([
    utils,
    import('../../relay/__generated__/VatMonthlyReportQuery.graphql.js'),
    import('../../relay/section-query.js'),
  ]);
  const start = (
    [utils, { default: query }, { prefetchSectionQuery }]: Awaited<typeof code>,
    adminBusinessId?: string,
  ) => {
    const filter = utils.readVatReportFilterFromUrl(
      params['month'],
      url.searchParams,
      adminBusinessId,
    );
    return filter.financialEntityId
      ? prefetchSectionQuery(query, utils.vatReportVariables(filter))
      : null;
  };
  return url.searchParams.has('business')
    ? startQuery(code, loaded => start(loaded))
    : startQueryForUser(code, (loaded, user) => start(loaded, user.adminBusinessId));
}

/** The screen reads the URL itself and asks for each month's report as it changes. */
export const shouldRevalidateVatMonthlyReport: ShouldRevalidateFunction = () => false;
