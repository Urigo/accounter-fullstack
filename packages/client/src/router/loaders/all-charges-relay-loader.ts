import type { LoaderFunctionArgs, ShouldRevalidateFunction } from 'react-router-dom';
import {
  chargeFilterUrlSchema,
  CHARGES_FILTER_PARAM,
} from '../../components/charges/charges-filters/schema.js';
import type { ChargeFilter } from '../../gql/graphql.js';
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

/** The filter the screen will read from this URL (see `useChargesFilter`). */
export function allChargesFilterFromUrl(url: URL): Partial<ChargeFilter> {
  return decodeFilters(url.searchParams.get(CHARGES_FILTER_PARAM), chargeFilterUrlSchema);
}

export function allChargesLoader({ request }: LoaderFunctionArgs): null {
  const screen = loadAllChargesScreen();
  const filter = allChargesFilterFromUrl(new URL(request.url));
  // The screen fetches nothing until a filter is applied.
  if (Object.keys(filter).length > 0) {
    // Without a session the request would only start the re-login flow, for a screen that has not
    // asked for anything yet; the screen then makes its own request as usual.
    void Promise.all([screen, canSendAuthenticatedRequests()])
      .then(([module, canSend]) => {
        if (canSend) {
          module.preloadAllCharges(filter);
        }
      })
      // A chunk that failed to load is the route's `lazy()` to report.
      .catch(() => undefined);
  }
  return null;
}

/**
 * Preload only when the route is entered. Once the screen is mounted it fetches its own data on
 * every filter change, and those are URL changes that would otherwise re-run the loader.
 */
export const shouldRevalidateAllCharges: ShouldRevalidateFunction = () => false;
