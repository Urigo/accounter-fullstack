import type { LoaderFunctionArgs } from 'react-router-dom';
import type { CombinedError } from 'urql';
import { TaxCategoryScreenDocument } from '../../gql/graphql.js';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../../providers/urql-error-handler.js';
import { getUrqlClient } from '../../providers/urql.js';
import { validateTaxCategoryParams } from '../types.js';

/** The server's answer for an id that matches no financial entity (and only that: not a nested miss) */
const isEntityNotFound = (error: CombinedError): boolean =>
  error.graphQLErrors.some(
    ({ extensions, path }) =>
      extensions?.code === 'NOT_FOUND' && path?.length === 1 && path[0] === 'financialEntity',
  );

/**
 * Tax category loader - prefetches the category before the screen renders
 * Used by: /tax-categories/:taxCategoryId route
 */
export async function taxCategoryLoader({ params }: LoaderFunctionArgs) {
  const { taxCategoryId } = validateTaxCategoryParams(params);

  const client = getUrqlClient();
  // A miss is a 404 page and every other failure reaches the error boundary, so neither needs the
  // global error toast on top.
  const result = await client
    .query(TaxCategoryScreenDocument, { taxCategoryId }, SUPPRESS_ERROR_TOAST_CONTEXT)
    .toPromise();

  // A failed request is not a missing category: let the error boundary report it as an error.
  // The server reports an unknown id as NOT_FOUND, which is a 404 like any other miss.
  if (result.error && !isEntityNotFound(result.error)) {
    throw result.error;
  }

  // The id of a business, or of any other financial entity, is not a tax category either.
  if (result.data?.financialEntity?.__typename !== 'TaxCategory') {
    throw new Response('Tax category not found', { status: 404 });
  }

  return result.data;
}
