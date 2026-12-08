import type { LoaderFunctionArgs, ShouldRevalidateFunction } from 'react-router-dom';
import { canSendAuthenticatedRequests } from '../../providers/urql.js';
import { decodeFilters } from '../routes.js';

/**
 * All Charges route loader: starts the screen's first query as soon as the router matches the
 * URL, instead of when the lazy screen has mounted.
 *
 * The screen reads through Relay, and Relay, the screen and its query ship in one chunk that only
 * this route loads. So the loader fetches that chunk (the route's `lazy()` shares the import) and
 * asks it to start the query. It does not wait for the result: the screen reads the same query
 * with the same variables and joins the request in flight.
 */

/** The screen's chunk; shared with the route's `lazy()` so the two load it once. */
export function loadAllChargesScreen() {
  return import('../../relay/all-charges/all-charges-screen.js');
}

/**
 * The filter schema, imported when the loader runs rather than with the router: it is built on
 * `zod`, which would otherwise be in the first bundle of every screen. The screen's chunk imports
 * it too, so it is fetched alongside that chunk.
 */
function loadFilterSchema() {
  return import('../../components/charges/charges-filters/schema.js');
}

export function allChargesLoader({ request }: LoaderFunctionArgs): null {
  const url = new URL(request.url);
  void Promise.all([loadAllChargesScreen(), loadFilterSchema()])
    .then(async ([screen, { chargeFilterUrlSchema, CHARGES_FILTER_PARAM }]) => {
      // The filter the screen will read from this URL (see `useChargesFilter`).
      const filter = decodeFilters(
        url.searchParams.get(CHARGES_FILTER_PARAM),
        chargeFilterUrlSchema,
      );
      // The screen fetches nothing until a filter is applied.
      if (Object.keys(filter).length === 0) {
        return;
      }
      // Without a session the request would only start the re-login flow, for a screen that has
      // not asked for anything yet; the screen then makes its own request as usual.
      if (await canSendAuthenticatedRequests()) {
        screen.preloadAllCharges(filter);
      }
    })
    // A chunk that failed to load is the route's `lazy()` to report.
    .catch(() => undefined);
  return null;
}

/**
 * Preload only when the route is entered. Once the screen is mounted it fetches its own data on
 * every filter change, and those are URL changes that would otherwise re-run the loader.
 */
export const shouldRevalidateAllCharges: ShouldRevalidateFunction = () => false;
