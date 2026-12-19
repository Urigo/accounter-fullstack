import { redirect, type LoaderFunctionArgs, type ShouldRevalidateFunction } from 'react-router-dom';
import { canSendAuthenticatedRequests } from '../../providers/urql.js';
import { readLoaderUserContext, rememberedUserContext } from './root-loader.js';

/**
 * VAT monthly report route loader: starts the report's query as soon as the router matches the
 * URL, beside the screen's code, instead of after the screen has mounted. It does not wait for the
 * result: the screen reads the same query with the same variables and joins the request in flight,
 * or reads the answer from the store.
 *
 * The month is in the path (`/reports/vat-monthly/2026-10`). The business defaults to the user's
 * admin business: the one remembered from the last visit when there is one, so the report goes out
 * beside the user context instead of after it; otherwise the root loader's read. Relay and the
 * query's artifact are imported here, when the route is entered: the router is in the first chunk
 * of every screen.
 *
 * An old link (`?vatMonthlyReportFilters=<json>`) is redirected to the same report's new URL.
 */
export function vatMonthlyReportLoader({
  request,
  params,
}: LoaderFunctionArgs): Promise<Response | null> | null {
  const url = new URL(request.url);
  const remembered = rememberedUserContext();
  const utils = import('../../components/reports/vat-monthly-report/utils.js');

  if (url.searchParams.has('vatMonthlyReportFilters')) {
    return utils.then(({ legacyVatReportHref }) => {
      const href = legacyVatReportHref(url.searchParams, remembered?.adminBusinessId);
      return href ? redirect(href) : null;
    });
  }

  void Promise.all([
    url.searchParams.has('business') || remembered
      ? Promise.resolve(canSendAuthenticatedRequests()).then(canSend =>
          canSend ? remembered : null,
        )
      : readLoaderUserContext(),
    utils,
    import('../../relay/__generated__/VatMonthlyReportQuery.graphql.js'),
    import('../../relay/section-query.js'),
  ])
    .then(([context, utils, { default: query }, { prefetchSectionQuery }]) => {
      const filter = utils.readVatReportFilterFromUrl(
        params['month'],
        url.searchParams,
        context?.adminBusinessId,
      );
      if (!filter.financialEntityId) {
        return;
      }
      prefetchSectionQuery(query, utils.vatReportVariables(filter));
    })
    .catch(() => undefined);
  return null;
}

/** The screen reads the URL itself and asks for each month's report as it changes. */
export const shouldRevalidateVatMonthlyReport: ShouldRevalidateFunction = () => false;
