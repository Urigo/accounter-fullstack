import type { LoaderFunctionArgs } from 'react-router';
import { startQuery, startQueryForUser } from './start-query.js';

/**
 * Starts what the annual audit opens with: the saved steps, and the facts its steps check on their
 * own. The steps show once the saved ones are in, so without this their checks would leave a round
 * trip later.
 */
export function annualAuditLoader({ params }: LoaderFunctionArgs): null {
  return startQueryForUser(
    import('../../components/screens/operations/annual-audit/prefetch.js'),
    ({ prefetchAnnualAudit }, { adminBusinessId }) =>
      adminBusinessId ? prefetchAnnualAudit(adminBusinessId, params['year']) : null,
  );
}

/** The prices held at a year's end, for the year in the address, and the charge booked on them. */
export function yearEndPricesLoader({ request }: LoaderFunctionArgs): null {
  const year = new URL(request.url).searchParams.get('year');
  return startQuery(
    import('../../components/screens/securities/year-end-prices/prefetch.js'),
    ({ prefetchYearEndPrices }) => prefetchYearEndPrices(year),
  );
}
