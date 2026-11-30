import type { LoaderFunctionArgs } from 'react-router-dom';
import type { CombinedError } from 'urql';
import { TaxCategoryScreenDocument } from '../../gql/graphql.js';
import { getUrqlClient } from '../../providers/urql.js';
import { validateTaxCategoryParams } from '../types.js';

const isNotFound = (error: CombinedError): boolean =>
  error.graphQLErrors.some(graphQLError => graphQLError.extensions?.code === 'NOT_FOUND');

/**
 * Tax category loader - prefetches the category before the screen renders
 * Used by: /tax-categories/:taxCategoryId route
 */
export async function taxCategoryLoader({ params }: LoaderFunctionArgs) {
  const { taxCategoryId } = validateTaxCategoryParams(params);

  const client = getUrqlClient();
  const result = await client.query(TaxCategoryScreenDocument, { taxCategoryId }).toPromise();

  // A failed request is not a missing category: let the error boundary report it as an error.
  // The server reports an unknown id as NOT_FOUND, which is a 404 like any other miss.
  if (result.error && !isNotFound(result.error)) {
    throw result.error;
  }

  // The id of a business, or of any other financial entity, is not a tax category either.
  if (result.data?.financialEntity?.__typename !== 'TaxCategory') {
    throw new Response('Tax category not found', { status: 404 });
  }

  return result.data;
}
