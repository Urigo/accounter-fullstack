import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { commitMutation, useRelayEnvironment } from 'react-relay';
import type {
  GraphQLTaggedNode,
  MutationParameters,
  PayloadError,
  SelectorStoreUpdater,
} from 'relay-runtime';
import { toast, type ExternalToast } from 'sonner';
import { handleCommonErrors, type NonCommonError } from '../../helpers/error-handling.js';
import type { SuccessToast } from '../../hooks/use-api-mutation.js';
import { t } from '../../i18n/index.js';

/** A constant, or a value derived from the mutation variables. */
type FromVariables<TVariables, TValue> = TValue | ((variables: TVariables) => TValue);

/** A constant, or a value derived from the mutation's result and the variables it ran with. */
type FromResult<TResult, TVariables, TValue> =
  TValue | ((result: TResult, variables: TVariables) => TValue);

function resolve<TArgs extends unknown[], TValue>(
  value: TValue | ((...args: TArgs) => TValue),
  ...args: TArgs
): TValue {
  return typeof value === 'function' ? (value as (...args: TArgs) => TValue)(...args) : value;
}

/** Error notification defaults, as `useApiMutation` has them: a failure is never missed. */
const ERROR_TOAST_DEFAULTS = {
  duration: 100_000,
  closeButton: true,
} as const satisfies ExternalToast;

type Data<TMutation extends MutationParameters> = TMutation['response'] & object;

export type UseRelayApiMutationOptions<
  TMutation extends MutationParameters,
  TKey extends keyof Data<TMutation> | undefined,
  TResult,
> = {
  /** The compiled mutation (a `graphql` tag). */
  mutation: GraphQLTaggedNode;
  /** Sonner toast id: the loading toast is replaced in place by the success or error one. */
  notificationId: FromVariables<TMutation['variables'], string>;
  /** Heading of the toast shown while the mutation is in flight. */
  loadingMessage: FromVariables<TMutation['variables'], string>;
  /** Description of the error toast, and the prefix of the logged error. */
  errorMessage: FromVariables<TMutation['variables'], string>;
  /** Field of the result that may hold a `CommonError`, reported as an error. */
  commonErrorPath?: TKey;
  /** Narrows the result to what callers need. Throwing from it reports an error. */
  select?: (
    data: NonCommonError<Data<TMutation>, TKey>,
    variables: TMutation['variables'],
  ) => TResult;
  /** Success notification, or `false` for none. */
  successToast?: FromResult<TResult, TMutation['variables'], SuccessToast | false>;
  /** Description of the error toast from what was thrown. Defaults to `errorMessage`. */
  errorDescription?: (error: unknown, variables: TMutation['variables']) => ReactNode;
  /**
   * Writes into the store what the payload does not file by itself (a scalar result, such as a new
   * accountant status). Relay files every object with an id that the payload selects on its own.
   */
  updater?: (variables: TMutation['variables']) => SelectorStoreUpdater<TMutation['response']>;
};

export type UseRelayApiMutation<TVariables, TResult> = {
  fetching: boolean;
  /** Runs the mutation. Resolves to the selected result, or to `undefined` on failure. */
  execute: (variables: TVariables) => Promise<TResult | void>;
};

/**
 * `useApiMutation` for a Relay mutation: the same loading, success and error toasts and the same
 * `CommonError` handling (`handleCommonErrors`), with the mutation committed through Relay. Its
 * payload is filed into the store as it arrives, so every component that reads a changed object
 * shows the change with no request of its own.
 *
 * `execute` is referentially stable, like `useApiMutation`'s.
 */
export function useRelayApiMutation<
  TMutation extends MutationParameters,
  TKey extends keyof Data<TMutation> | undefined = undefined,
  TResult = NonCommonError<Data<TMutation>, TKey>,
>(
  options: UseRelayApiMutationOptions<TMutation, TKey, TResult>,
): UseRelayApiMutation<TMutation['variables'], TResult> {
  const environment = useRelayEnvironment();
  const [inFlight, setInFlight] = useState(0);

  const optionsRef = useRef(options);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });

  const execute = useCallback(
    async (variables: TMutation['variables']): Promise<TResult | void> => {
      const { mutation, commonErrorPath, select, successToast, updater, errorDescription } =
        optionsRef.current;
      const notificationId = resolve(optionsRef.current.notificationId, variables);
      const errorMessage = resolve(optionsRef.current.errorMessage, variables);

      toast.loading(resolve(optionsRef.current.loadingMessage, variables), { id: notificationId });
      setInFlight(count => count + 1);
      try {
        const response = await new Promise<{
          data: TMutation['response'] | null;
          errors: readonly PayloadError[] | null;
        }>((resolvePromise, reject) => {
          commitMutation<TMutation>(environment, {
            mutation,
            variables,
            updater: updater?.(variables),
            onCompleted: (data, errors) =>
              resolvePromise({ data: data as TMutation['response'], errors: errors ?? null }),
            onError: error => {
              // A response with errors and no data: Relay fails it, keeping the response's errors.
              const errors = (error as { source?: { errors?: PayloadError[] } }).source?.errors;
              if (errors?.length) {
                resolvePromise({ data: null, errors });
              } else {
                reject(error);
              }
            },
          });
        });

        // `handleCommonErrors` reads a urql result; the response is put in that shape so a Relay
        // mutation reports exactly as a urql one does, and raises its own error toast.
        const result = {
          data: response.data ?? undefined,
          error: response.errors?.length
            ? { graphQLErrors: response.errors, message: response.errors[0]?.message }
            : undefined,
        } as unknown as Parameters<typeof handleCommonErrors<Data<TMutation>, TKey>>[0];
        const data = handleCommonErrors(result, errorMessage, notificationId, commonErrorPath);
        if (!data) {
          return void 0;
        }

        const selected = select ? select(data, variables) : (data as unknown as TResult);
        const successOptions = resolve(successToast, selected, variables);
        if (successOptions !== false) {
          const {
            title = t('Success'),
            variant = 'success',
            ...toastOptions
          } = successOptions ?? {};
          toast[variant](title, { ...toastOptions, id: notificationId });
        }
        return selected;
      } catch (e) {
        console.error(`${errorMessage}:`, e);
        toast.error(t('Error'), {
          description: errorDescription ? errorDescription(e, variables) : errorMessage,
          ...ERROR_TOAST_DEFAULTS,
          id: notificationId,
        });
        return void 0;
      } finally {
        setInFlight(count => count - 1);
      }
    },
    [environment],
  );

  return { fetching: inFlight > 0, execute };
}
