import type { LoaderFunctionArgs } from 'react-router';
import type { FinancialEntityRef } from '../routes.js';
import { validateTaxCategoryParams } from '../types.js';
import { loadFinancialEntity } from './load-financial-entity.js';
import { redirectToEntityType } from './redirect-to-entity-type.js';
import { startQueryForUser } from './start-query.js';

/**
 * Starts the tax category page's query as the route is entered, so the page and its data load side
 * by side. The query lives with the screen, whose module the route loads anyway.
 */
/** The tax category screen's module: the route's element and the loader both start it. */
export function loadTaxCategoryScreen() {
  return import('../../components/screens/tax-categories/tax-category.js');
}

export async function taxCategoryLoader({ params, request }: LoaderFunctionArgs) {
  const { taxCategoryId } = validateTaxCategoryParams(params);

  // The screen's code downloads alongside the query: the query needs only its compiled document,
  // not the screen module that declares it.
  const screen = loadTaxCategoryScreen();
  // The tab named in the URL fetches its data now too, instead of after the page has rendered.
  const { searchParams } = new URL(request.url);
  startQueryForUser(screen, (module, context) =>
    module.prefetchTaxCategoryLandingTab(taxCategoryId, searchParams, context),
  );
  const { default: taxCategoryQuery } =
    await import('../../relay/__generated__/TaxCategoryQuery.graphql.js');
  const data = await loadFinancialEntity<
    import('../../relay/__generated__/TaxCategoryQuery.graphql.js').TaxCategoryQuery
  >(taxCategoryQuery, { taxCategoryId });
  // Relay types __typename as any string; the server sends one of the entity types.
  redirectToEntityType(data.financialEntity as FinancialEntityRef, 'TaxCategory', request);

  return data;
}
