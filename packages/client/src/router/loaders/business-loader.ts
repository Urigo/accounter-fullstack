import type { LoaderFunctionArgs } from 'react-router-dom';
import type { FinancialEntityRef } from '../routes.js';
import { validateBusinessParams } from '../types.js';
import { loadFinancialEntity } from './load-financial-entity.js';
import { redirectToEntityType } from './redirect-to-entity-type.js';

/**
 * Starts the business page's query as the route is entered, so the page and its data load side by
 * side. The query lives with the screen, whose module the route loads anyway.
 */
export async function businessLoader({ params, request }: LoaderFunctionArgs) {
  const { businessId } = validateBusinessParams(params);

  const { businessQuery } = await import('../../components/screens/businesses/business.js');
  const data = await loadFinancialEntity<
    import('../../relay/__generated__/BusinessQuery.graphql.js').BusinessQuery
  >(businessQuery, { businessId });
  // Relay types __typename as any string; the server sends one of the entity types.
  redirectToEntityType(data.financialEntity as FinancialEntityRef, 'Business', request);

  return data;
}
