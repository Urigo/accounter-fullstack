import { getRequest, type GraphQLTaggedNode, type OperationType } from 'relay-runtime';
import { getRelayEnvironment } from './environment.js';

/**
 * Asks a query of one business, whichever businesses the app is scoped to. The answer is handed
 * over as it came and is not put in the store, which holds what the app's scope sees: there, one
 * business's answer would pass for everyone's. So the query must have no fragments, whose data only
 * the store can give.
 *
 * Rejects when there is no data. It raises no toast.
 */
export async function fetchOfBusiness<TQuery extends OperationType>(
  query: GraphQLTaggedNode,
  variables: TQuery['variables'],
  businessId: string,
): Promise<TQuery['response']> {
  const answer = await getRelayEnvironment()
    .getNetwork()
    .execute(getRequest(query).params, variables, { metadata: { quiet: true, businessId } })
    .toPromise();
  const { data } = (Array.isArray(answer) ? answer[0] : answer) ?? {};
  if (!data) {
    throw new Error('The server returned no data');
  }
  return data as TQuery['response'];
}
