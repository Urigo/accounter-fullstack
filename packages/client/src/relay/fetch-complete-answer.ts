import type { GraphQLTaggedNode, OperationType } from 'relay-runtime';
import type { OnErrors } from './network.js';
import { fetchSectionQuery } from './section-query.js';

/**
 * Fetches a query whose answer is no use in part: a file to download. It throws, with the server's
 * message, when anything in the answer failed, also where Relay would hand over the rest. It raises
 * no toast: the caller reports the failure.
 */
export async function fetchCompleteAnswer<TQuery extends OperationType>(
  query: GraphQLTaggedNode,
  variables: TQuery['variables'],
): Promise<TQuery['response']> {
  const messages: string[] = [];
  const onErrors: OnErrors = errors => messages.push(...errors.map(error => error.message));
  const data = await fetchSectionQuery<TQuery>(query, variables, {
    metadata: { quiet: true, onErrors },
  });
  if (messages.length > 0) {
    throw new Error(messages[0]);
  }
  return data;
}
