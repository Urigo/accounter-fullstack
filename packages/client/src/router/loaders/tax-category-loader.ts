import type { LoaderFunctionArgs } from 'react-router-dom';
import { validateTaxCategoryParams } from '../types.js';
import { loadFinancialEntity } from './load-financial-entity.js';
import { redirectToEntityType } from './redirect-to-entity-type.js';

/**
 * Tax category loader - prefetches the category before the screen renders
 * Used by: /tax-categories/:taxCategoryId route
 *
 * The id of a business, or of any other financial entity, belongs on the business page: it
 * redirects there.
 */
export async function taxCategoryLoader({ params, request }: LoaderFunctionArgs) {
  const { taxCategoryId } = validateTaxCategoryParams(params);

  const data = await loadFinancialEntity(
    (await import('../../relay/mirrored/tax-category-screen.js')).taxCategoryScreenQuery,
    { taxCategoryId },
  );
  redirectToEntityType(data.financialEntity, 'TaxCategory', request);

  return data;
}
