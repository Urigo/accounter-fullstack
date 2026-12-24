import { useCallback, useRef, useState } from 'react';
import {
  commitMutation,
  type CacheConfig,
  type GraphQLTaggedNode,
  type MutationParameters,
  type PayloadError,
  type SelectorStoreUpdater,
  type UploadableMap,
} from 'relay-runtime';
import type { MutationResult, ResponseError } from '../helpers/response-error.js';
import { getRelayEnvironment } from './environment.js';

/**
 * A compiled mutation that knows its types, so that whoever runs it needs none of its own:
 *
 *   const mutation: MutationNode<UseAddTagMutation> = graphql`mutation UseAddTagMutation …`;
 */
export type MutationNode<TMutation extends MutationParameters> = GraphQLTaggedNode & {
  readonly ' $mutation'?: TMutation;
};

export type MutateOptions<TMutation extends MutationParameters> = {
  /**
   * Writes into the store what the payload does not file by itself (a scalar result, such as a new
   * accountant status, or an object to add to a list). Relay files every object with an id that the
   * payload selects on its own.
   */
  updater?: SelectorStoreUpdater<TMutation['response']>;
  /** Sends the call to this business alone, whichever business the app is scoped to. */
  businessId?: string;
};

/**
 * A mutation whose callers hold a variable in another form than the JSON it is sent as: a `Date`, a
 * `bigint`, a `File`. `mutate` converts them (see `toSentVariables`).
 */
export type WithVariables<TMutation extends MutationParameters, TVariables extends object> = {
  response: TMutation['response'];
  variables: TVariables;
};

type SentVariables = { variables: MutationParameters['variables']; uploadables?: UploadableMap };

/**
 * The variables as they are sent. Relay passes them on as plain JSON data, so:
 *
 * - what has a text form is put in it (a `Date`, a `URL`, a `bigint`), and
 * - files are taken out: each is left as `null` and sent beside the operation, under its path (see
 *   `requestBody` in `network.ts`).
 */
export function toSentVariables(allVariables: MutationParameters['variables']): SentVariables {
  const uploadables: UploadableMap = {};
  const convert = (value: unknown, path: string): unknown => {
    if (value instanceof Blob) {
      uploadables[path] = value;
      return null;
    }
    if (typeof value === 'bigint') {
      return String(value);
    }
    if (Array.isArray(value)) {
      return value.map((item, index) => convert(item, `${path}.${index}`));
    }
    if (!value || typeof value !== 'object') {
      return value;
    }
    if ('toJSON' in value && typeof value.toJSON === 'function') {
      return value.toJSON();
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, convert(item, `${path}.${key}`)]),
    );
  };
  const variables = convert(allVariables, 'variables') as MutationParameters['variables'];
  return Object.keys(uploadables).length > 0 ? { variables, uploadables } : { variables };
}

const answeredWith = (errors: readonly PayloadError[]): ResponseError => ({
  message: errors[0]?.message ?? '',
  graphQLErrors: errors as ResponseError['graphQLErrors'],
});

/** Relay fails an answer that has errors and no data, and keeps the answer's errors here. */
function errorOf(error: Error): ResponseError {
  const errors = (error as { source?: { errors?: PayloadError[] } }).source?.errors;
  return errors?.length
    ? answeredWith(errors)
    : { message: error.message, graphQLErrors: [], networkError: error };
}

/**
 * Runs a mutation through Relay. Never rejects: a failure is the result's `error`.
 *
 * The payload is filed into the store as it arrives, so every component that reads a changed object
 * shows the change with no request of its own.
 */
export function mutate<TMutation extends MutationParameters>(
  mutation: MutationNode<TMutation>,
  allVariables: TMutation['variables'],
  { updater, businessId }: MutateOptions<TMutation> = {},
): Promise<MutationResult<TMutation['response']>> {
  const { variables, uploadables } = toSentVariables(allVariables);
  // What the caller left out stays out of the request (see `sentVariables` in `network.ts`).
  const given = Object.keys(variables).filter(name => variables[name] !== undefined);
  const cacheConfig: CacheConfig = { force: true, metadata: { given, businessId } };
  return new Promise(resolve => {
    // The environment of the moment: it is another one after the user or the business changed.
    commitMutation<TMutation>(getRelayEnvironment(), {
      mutation,
      variables,
      uploadables,
      cacheConfig,
      updater,
      onCompleted: (data, errors) =>
        resolve({
          data: (data as TMutation['response'] | null) ?? undefined,
          error: errors?.length ? answeredWith(errors) : undefined,
        }),
      onError: error => resolve({ error: errorOf(error) }),
    });
  });
}

/**
 * `mutate` for a component: whether a call is on its way, the last call's error, and the function
 * that sends one, which stays the same across renders. A hook that saves something normally uses
 * `useApiMutation`, which also raises the notifications.
 */
export function useMutation<TMutation extends MutationParameters>(
  mutation: MutationNode<TMutation>,
): [
  { fetching: boolean; error: ResponseError | undefined },
  (
    variables: TMutation['variables'],
    options?: MutateOptions<TMutation>,
  ) => Promise<MutationResult<TMutation['response']>>,
] {
  const [state, setState] = useState<{ fetching: boolean; error: ResponseError | undefined }>({
    fetching: false,
    error: undefined,
  });
  const inFlight = useRef(0);

  const execute = useCallback(
    async (variables: TMutation['variables'], options?: MutateOptions<TMutation>) => {
      inFlight.current++;
      setState({ fetching: true, error: undefined });
      const result = await mutate(mutation, variables, options);
      inFlight.current--;
      setState({ fetching: inFlight.current > 0, error: result.error });
      return result;
    },
    [mutation],
  );

  return [state, execute];
}
