import type { LoaderFunctionArgs } from 'react-router';
import type { FinancialEntityRef } from '../routes.js';
import { validateBusinessParams } from '../types.js';
import { loadFinancialEntity } from './load-financial-entity.js';
import { redirectToEntityType } from './redirect-to-entity-type.js';
import { startQueryForUser } from './start-query.js';

/**
 * Starts the business page's query as the route is entered, so the page and its data load side by
 * side. The query lives with the screen, whose module the route loads anyway.
 */
/** The business screen's module: the route's element and the loader both start it. */
export function loadBusinessScreen() {
  return import('../../components/screens/businesses/business.js');
}

export async function businessLoader({ params, request }: LoaderFunctionArgs) {
  const { businessId } = validateBusinessParams(params);

  // The screen's code downloads alongside the query: the query needs only its compiled document,
  // not the screen module that declares it (every tab of the page).
  const screen = loadBusinessScreen();
  // The tab named in the URL fetches its data now too, instead of after the page has rendered.
  const { searchParams } = new URL(request.url);
  startQueryForUser(screen, (module, context) =>
    module.prefetchBusinessLandingTab(businessId, searchParams, context),
  );
  const { default: businessQuery } =
    await import('../../relay/__generated__/BusinessQuery.graphql.js');
  const data = await loadFinancialEntity<
    import('../../relay/__generated__/BusinessQuery.graphql.js').BusinessQuery
  >(businessQuery, { businessId });
  // Relay types __typename as any string; the server sends one of the entity types.
  redirectToEntityType(data.financialEntity as FinancialEntityRef, 'Business', request);

  return data;
}
