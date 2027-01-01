import { useEffect, useMemo, useState } from 'react';
import { fetchQuery, useRelayEnvironment } from 'react-relay';
import {
  createOperationDescriptor,
  getRequest,
  type GraphQLTaggedNode,
  type OperationType,
} from 'relay-runtime';

/**
 * How `useStoreQuery` reads: from the store when it has everything, else from the network
 * (`store-or-network`); from the store at once and from the network as well, to bring it up to
 * date (`store-and-network`); or from the network only (`network-only`).
 */
export type StoreQueryPolicy = 'store-or-network' | 'store-and-network' | 'network-only';

/**
 * Reads a query without suspending: null until its first payload is in the store, then its data,
 * kept current as the store changes. Errors are thrown for an error boundary, unless data is
 * already showing (a refresh that failed leaves what was there).
 *
 * `useLazyLoadQuery` and `usePreloadedQuery` suspend, and a component that suspended shows again
 * only through a Suspense retry, which React holds back until 300 ms after the last fallback it
 * showed. So data that came in a moment after the fallback appeared still waited for that.
 *
 * Keep the variables and the policy the same for as long as the component is mounted (memoize
 * them), and give it a new key to read other ones.
 */
export function useStoreQuery<TQuery extends OperationType>(
  query: GraphQLTaggedNode,
  variables: TQuery['variables'],
  policy: StoreQueryPolicy,
): TQuery['response'] | null {
  const environment = useRelayEnvironment();
  const operation = useMemo(
    () => createOperationDescriptor(getRequest(query), variables),
    [query, variables],
  );
  const [data, setData] = useState<TQuery['response'] | null>(() =>
    policy !== 'network-only' && environment.check(operation).status === 'available'
      ? (environment.lookup(operation.fragment).data as TQuery['response'])
      : null,
  );
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const hold = environment.retain(operation);
    const snapshot = environment.lookup(operation.fragment);
    const show = (): void => {
      const current = environment.lookup(operation.fragment);
      if (!current.isMissingData) {
        setData(current.data as TQuery['response']);
      }
    };
    // A later change in the store (an edit, a refresh) shows as well. Before the answer is in, it
    // can be another query's, without the fields this one's fragments need: only the whole counts.
    let answered = false;
    const updates = environment.subscribe(snapshot, () => {
      answered ||= environment.check(operation).status !== 'missing';
      if (answered) {
        show();
      }
    });
    const request = fetchQuery<TQuery>(environment, query, operation.request.variables, {
      fetchPolicy: policy === 'store-or-network' ? 'store-or-network' : 'network-only',
    }).subscribe({
      next: () => {
        answered = true;
        show();
      },
      complete: show,
      error: setError,
    });
    return () => {
      request.unsubscribe();
      updates.dispose();
      hold.dispose();
    };
  }, [environment, query, operation, policy]);

  if (error && !data) {
    throw error;
  }
  return data;
}
