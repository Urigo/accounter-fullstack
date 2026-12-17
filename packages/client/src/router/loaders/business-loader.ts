import type { LoaderFunctionArgs } from 'react-router-dom';
import { validateBusinessParams } from '../types.js';
import { loadFinancialEntity } from './load-financial-entity.js';
import { redirectToEntityType } from './redirect-to-entity-type.js';

/**
 * Business loader - prefetches business data before component renders
 * Used by: /businesses/:businessId route
 *
 * The id of a tax category is not a business: it redirects to the tax category page.
 */
export async function businessLoader({ params, request }: LoaderFunctionArgs) {
  const { businessId } = validateBusinessParams(params);

  const data = await loadFinancialEntity(
    (await import('../../relay/mirrored/business-screen.js')).businessScreenQuery,
    { businessId },
  );
  redirectToEntityType(data.financialEntity, 'Business', request);

  return data;
}
