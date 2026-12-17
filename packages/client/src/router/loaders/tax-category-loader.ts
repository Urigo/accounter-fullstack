import type { LoaderFunctionArgs } from 'react-router-dom';
import type { FinancialEntityRef } from '../routes.js';
import { validateTaxCategoryParams } from '../types.js';
import { loadFinancialEntity } from './load-financial-entity.js';
import { redirectToEntityType } from './redirect-to-entity-type.js';

/**
 * Starts the tax category page's query as the route is entered, so the page and its data load side
 * by side. The query lives with the screen, whose module the route loads anyway.
 */
export async function taxCategoryLoader({ params, request }: LoaderFunctionArgs) {
  const { taxCategoryId } = validateTaxCategoryParams(params);

  const { taxCategoryQuery } =
    await import('../../components/screens/tax-categories/tax-category.js');
  const data = await loadFinancialEntity<
    import('../../relay/__generated__/TaxCategoryQuery.graphql.js').TaxCategoryQuery
  >(taxCategoryQuery, { taxCategoryId });
  // Relay types __typename as any string; the server sends one of the entity types.
  redirectToEntityType(data.financialEntity as FinancialEntityRef, 'TaxCategory', request);

  return data;
}
