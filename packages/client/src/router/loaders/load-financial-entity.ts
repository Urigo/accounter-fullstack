import { toast } from 'sonner';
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
 * A miss is a 404 page and a failure with no entity reaches the error boundary, so neither needs
 * the global error toast on top. A failure beside an entity is reported with a toast instead.
 */
export async function loadFinancialEntity<Data extends { financialEntity?: unknown }>(
  query: DocumentInput<Data, AnyVariables>,
  variables: AnyVariables,
): Promise<Data> {
  const result = await getUrqlClient()
    .query(query, variables, SUPPRESS_ERROR_TOAST_CONTEXT)
    .toPromise();

  if (!result.data?.financialEntity) {
    // A failed request is not a missing entity: let the error boundary report it as an error.
    // The server reports an unknown id as NOT_FOUND, which is a 404 like any other miss.
    if (result.error && !isEntityNotFound(result.error)) {
      throw result.error;
    }
    throw new Response('Financial entity not found', { status: 404 });
  }

  // A partial failure (a nested field's error beside the entity) must not take the page down: it
  // renders what came back, and the error is reported the way the global handler would have.
  if (result.error) {
    console.error('GraphQL Error:', result.error);
    toast.error('Operation Error', {
      description:
        result.error.graphQLErrors[0]?.message ??
        'An error occurred while processing your request.',
      duration: 5000,
    });
  }

  return result.data;
}
