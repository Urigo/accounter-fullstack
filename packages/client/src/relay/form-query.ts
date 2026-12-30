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
import { answerError } from '../helpers/response-error.js';
import { useCurrentRelayEnvironment } from './environment.js';
import { errorsInAnswer } from './network.js';

export type FormQueryResult<Data> = {
  /** What the server answered; undefined until it has. */
  data: Data | undefined;
  /** Whether the answer is still awaited. */
  fetching: boolean;
  /** Why there is no answer, or why a part of it is missing (a field that is null for its error). */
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
 * content: each mount is one read. A component that stays mounted while its dialog is closed passes
 * `pause` instead: nothing is asked while it is set, and each time it is lifted is one read, which
 * starts with no answer. A confirmation reads what it has to state correctly this way (how many
 * discussions a delete takes along).
 *
 * `quiet` leaves a failure to the caller: it shows in `error`, with no toast.
 */
export function useFormQuery<TQuery extends OperationType>(
  query: GraphQLTaggedNode,
  variables: TQuery['variables'],
  { pause = false, quiet = false }: { pause?: boolean; quiet?: boolean } = {},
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
    if (pause) {
      return;
    }
    const hold = environment.retain(operation);
    const request = fetchQuery(environment, query, operation.request.variables, {
      fetchPolicy: 'network-only',
      networkCacheConfig: { metadata: { quiet } },
    }).subscribe({
      next: () => {
        const errors = errorsInAnswer(query, operation.request.variables);
        setAnswer({
          operation,
          data: environment.lookup(operation.fragment).data ?? undefined,
          error: errors.length > 0 ? answerError(errors) : undefined,
        });
      },
      error: (error: Error) => setAnswer({ operation, error }),
    });
    return () => {
      request.unsubscribe();
      hold.dispose();
      // The next read, of the same variables too, starts with no answer.
      setAnswer(null);
    };
  }, [environment, query, operation, pause, quiet]);

  // An answer to an earlier read (other variables) is not this one's.
  const mine = !pause && answer?.operation === operation ? answer : null;
  return {
    data: mine?.data as TQuery['response'] | undefined,
    fetching: !pause && !mine,
    error: mine?.error,
  };
}
