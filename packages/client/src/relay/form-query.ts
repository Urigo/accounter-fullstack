import { useEffect, useMemo, useState } from 'react';
import {
  createOperationDescriptor,
  fetchQuery,
  getRequest,
  stableCopy,
  type GraphQLTaggedNode,
  type OperationDescriptor,
  type OperationType,
} from 'relay-runtime';
import { useCurrentRelayEnvironment } from './environment.js';

export type FormQueryResult<Data> = {
  /** What the server answered; undefined until it has. */
  data: Data | undefined;
  /** Whether the answer is still awaited. */
  fetching: boolean;
  /** Why there is no answer. */
  error: Error | undefined;
};

type Answer = { operation: OperationDescriptor; data?: unknown; error?: Error };

/**
 * Reads, through Relay, what an edit form starts from. The answer is filed in the store like any
 * other, but the form does not follow the store, unlike a section (`useSectionQuery`):
 *
 * - It asks the server each time it opens, and shows nothing until the answer is in. A form takes
 *   its values once, so stored data, which an edit saved through urql does not update, would
 *   stay in it and could be saved back.
 * - What it returns then stays the same while the form is open. A change to the same object in the
 *   store (its row being read again) must not reset what the user is typing.
 *
 * It needs no `<RelayProvider>`, so a dialog works on urql screens too. Mount it with the dialog's
 * content: each mount is one read.
 */
export function useFormQuery<TQuery extends OperationType>(
  query: GraphQLTaggedNode,
  variables: TQuery['variables'],
): FormQueryResult<TQuery['response']> {
  const environment = useCurrentRelayEnvironment();
  const variablesKey = JSON.stringify(stableCopy(variables));
  // The value, not the object, decides when this is a new read.
  const operation = useMemo(
    () => createOperationDescriptor(getRequest(query), JSON.parse(variablesKey) as object),
    [query, variablesKey],
  );
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    const hold = environment.retain(operation);
    const request = fetchQuery(environment, query, operation.request.variables, {
      fetchPolicy: 'network-only',
    }).subscribe({
      next: () =>
        setAnswer({ operation, data: environment.lookup(operation.fragment).data ?? undefined }),
      error: (error: Error) => setAnswer({ operation, error }),
    });
    return () => {
      request.unsubscribe();
      hold.dispose();
    };
  }, [environment, query, operation]);

  // An answer to an earlier read (other variables) is not this one's.
  const mine = answer?.operation === operation ? answer : null;
  return {
    data: mine?.data as TQuery['response'] | undefined,
    fetching: !mine,
    error: mine?.error,
  };
}
