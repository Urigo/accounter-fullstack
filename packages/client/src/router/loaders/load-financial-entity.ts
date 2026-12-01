import type { AnyVariables, CombinedError, DocumentInput } from 'urql';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../../providers/urql-error-handler.js';
import { getUrqlClient } from '../../providers/urql.js';

/** The server's answer for an id that matches no financial entity (and only that: not a nested miss) */
const isEntityNotFound = (error: CombinedError): boolean =>
  error.graphQLErrors.some(
    ({ extensions, path }) =>
      extensions?.code === 'NOT_FOUND' && path?.length === 1 && path[0] === 'financialEntity',
  );

/**
 * Runs a detail screen's `financialEntity(id)` query for its route loader, and returns the result
 * once there is an entity in it.
 *
 * A miss is a 404 page and every other failure reaches the error boundary, so neither needs the
 * global error toast on top.
 */
export async function loadFinancialEntity<Data extends { financialEntity?: unknown }>(
  query: DocumentInput<Data, AnyVariables>,
  variables: AnyVariables,
): Promise<Data> {
  const result = await getUrqlClient()
    .query(query, variables, SUPPRESS_ERROR_TOAST_CONTEXT)
    .toPromise();

  // A failed request is not a missing entity: let the error boundary report it as an error.
  // The server reports an unknown id as NOT_FOUND, which is a 404 like any other miss.
  if (result.error && !isEntityNotFound(result.error)) {
    throw result.error;
  }

  if (!result.data?.financialEntity) {
    throw new Response('Financial entity not found', { status: 404 });
  }

  return result.data;
}
