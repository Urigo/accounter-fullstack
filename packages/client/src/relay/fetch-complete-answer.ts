import type { GraphQLTaggedNode, OperationType } from 'relay-runtime';
import { answerError } from '../helpers/response-error.js';
import type { GraphQLError } from './incremental-delivery.js';
import type { OnErrors } from './network.js';
import { fetchSectionQuery } from './section-query.js';

/**
 * Fetches a query whose answer is no use in part: a file to download. It throws, with the server's
 * errors (`graphQLErrorsOf`), when anything in the answer failed, also where Relay would hand over
 * the rest. It raises no toast: the caller reports the failure.
 */
export async function fetchCompleteAnswer<TQuery extends OperationType>(
  query: GraphQLTaggedNode,
  variables: TQuery['variables'],
): Promise<TQuery['response']> {
  const errors: GraphQLError[] = [];
  const onErrors: OnErrors = received => errors.push(...received);
  const data = await fetchSectionQuery<TQuery>(query, variables, {
    metadata: { quiet: true, onErrors },
  });
  if (errors.length > 0) {
    throw answerError(errors);
  }
  return data;
}
