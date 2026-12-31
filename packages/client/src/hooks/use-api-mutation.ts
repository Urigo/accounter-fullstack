import { useCallback, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { MutationParameters, SelectorStoreUpdater } from 'relay-runtime';
import { toast, type ExternalToast } from 'sonner';
import { handleCommonErrors, type NonCommonError } from '../helpers/error-handling.js';
import {
  claimMutationCall,
  notifyDuplicateBlocked,
  type ReleaseMutationCall,
} from '../helpers/mutation-dedupe.js';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import { useMutation, type MutateOptions, type MutationNode } from '../relay/use-mutation.js';

/** Whether `data` holds a `CommonError` under `path`, as `handleCommonErrors` detects it. */
function isCommonErrorResult(data: unknown, path: PropertyKey | undefined): boolean {
  if (path === undefined || !data || typeof data !== 'object' || !(path in data)) {
    return false;
  }
  const content = (data as Record<PropertyKey, unknown>)[path];
  return (
    !!content &&
    typeof content === 'object' &&
    (content as { __typename?: unknown }).__typename === 'CommonError'
  );
}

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

/** Success notification options. `title` is the toast heading; the rest is passed to sonner. */
export type SuccessToast = ExternalToast & {
  /** Toast heading. Defaults to `'Success'`. */
  title?: string;
  /**
   * Which sonner toast to raise. Defaults to `'success'`. The other variants are for a mutation
   * that resolved without doing what was asked: `'warning'` when it partly succeeded, `'error'`
   * when the server reported the whole operation as a no-op. Both are still this branch rather
   * than the error path, because the caller needs the resolved value either way.
   */
  variant?: 'success' | 'warning' | 'info' | 'error';
};

/** Raises the notification `id`, or replaces what it says now. */
export function showSuccessToast(
  id: string,
  { title = t('Success'), variant = 'success', ...options }: SuccessToast = {},
): void {
  toast[variant](title, { ...options, id });
}

type Data<TMutation extends MutationParameters> = TMutation['response'] & object;

/** Error notification defaults: long-lived and dismissible, so a failure is never missed. */
const ERROR_TOAST_DEFAULTS = {
  duration: 100_000,
  closeButton: true,
} as const satisfies ExternalToast;

export type UseApiMutationOptions<
  TMutation extends MutationParameters,
  TKey extends keyof Data<TMutation> | undefined,
  TResult,
> = {
  /** The mutation: a `graphql` tag, typed with its artifact (see `MutationNode`). */
  mutation: MutationNode<TMutation>;
  /**
   * Sonner toast id, so the loading toast is replaced in place by the success or error one.
   * Derive it from the variables to let concurrent calls of the same mutation notify separately.
   */
  notificationId: FromVariables<TMutation['variables'], string>;
  /** Heading of the toast shown while the mutation is in flight, e.g. `'Adding tag'`. */
  loadingMessage: FromVariables<TMutation['variables'], string>;
  /** Description of the error toast, and the prefix of the logged error. */
  errorMessage: FromVariables<TMutation['variables'], string>;
  /**
   * Field of the mutation result that may hold a `CommonError`. When set, a `CommonError`
   * response is reported as an error and excluded from the type handed to `select`.
   */
  commonErrorPath?: TKey;
  /**
   * Narrows the raw mutation data down to what callers of the hook need — usually the single
   * field of the mutation. Defaults to returning the data unchanged.
   *
   * It runs inside the hook's `try`, so throwing from it rejects a response the server reported
   * as unsuccessful, turning it into the hook's error notification.
   */
  select?: (
    data: NonCommonError<Data<TMutation>, TKey>,
    variables: TMutation['variables'],
  ) => TResult;
  /** Success notification, or `false` to show none. Defaults to a plain `'Success'` toast. */
  successToast?: FromResult<TResult, TMutation['variables'], SuccessToast | false>;
  /**
   * Side effects to run once the mutation succeeded and its toast was shown — refreshing a cache,
   * or reporting the partial failures inside an otherwise successful batch. Use `select` instead
   * to shape what `execute` resolves to; it also receives the raw `data`, for the detail `select`
   * narrowed away. Runs inside the hook's `try`, so throwing from it replaces the success toast
   * with an error one and makes `execute` resolve to nothing.
   */
  onSuccess?: (
    result: TResult,
    variables: TMutation['variables'],
    data: NonCommonError<Data<TMutation>, TKey>,
  ) => void;
  /** Overrides for the error notification, on top of {@link ERROR_TOAST_DEFAULTS}. */
  errorToast?: ExternalToast;
  /**
   * Description of the error notification. Receives whatever was thrown, so a hook can surface a
   * server-provided reason instead of its generic message. Defaults to `errorMessage`.
   */
  errorDescription?: (error: unknown, variables: TMutation['variables']) => ReactNode;
  /**
   * A refusal the caller handles itself instead of reporting it as an error, such as a delete the
   * server refused with a number for the dialog to show and ask again. Called with the response's
   * error before anything is reported: a value it returns is what `execute` resolves to, and the
   * loading toast is dismissed with no error toast. Return `undefined` to report the error as usual.
   * Only for a refusal that changed nothing: it also lifts the `dedupe` guard, so the call can be
   * repeated at once.
   */
  refusal?: (error: ResponseError, variables: TMutation['variables']) => TResult | undefined;
  /**
   * Blocks a repeat of this mutation with identical variables while the first call is in flight
   * and for `windowMs` after it settles — for non-idempotent writes with external effects, such as
   * issuing documents, where an accidental double submit cannot be undone. A blocked call sends no
   * request, raises a warning toast and resolves to `undefined`.
   *
   * The guard is kept after every failure, since the mutation may still have run, fully or partly:
   * a network or GraphQL error, an empty response, a result `select` rejects (batch mutations
   * report partial failures that way), and a `CommonError` too — resolvers here commonly catch
   * everything into a `CommonError`, including failures after an external upload or a first
   * insert. Set `liftOnCommonError` only for a mutation whose resolver returns its `CommonError`
   * before any side effect; the guard is then lifted at once so the user can retry.
   *
   * Opt-in, because some mutations are legitimately repeated with identical variables (toggles,
   * and updates generally: A → B → A within the window would be blocked). Turn it on for
   * mutations that create records, reach an external service or cost money, with
   * `{ windowMs: MUTATION_DEDUPE_WINDOW_MS }` from `helpers/mutation-dedupe.ts`.
   */
  dedupe?: { windowMs: number; liftOnCommonError?: boolean };
  /**
   * Writes into the store what the payload does not file by itself (a scalar result, such as a new
   * accountant status, or an object to add to a list). Relay files every object with an id that the
   * payload selects on its own.
   */
  updater?: (variables: TMutation['variables']) => SelectorStoreUpdater<TMutation['response']>;
};

export type UseApiMutation<TVariables, TResult> = {
  fetching: boolean;
  error: ResponseError | undefined;
  /**
   * Runs the mutation. Resolves to the selected result, or to `undefined` on failure. `businessId`
   * sends this call to one business, whichever business the app is scoped to. `notificationId`
   * shows this call in the notification of another one that it goes on with.
   */
  execute: (variables: TVariables, options?: ExecuteOptions) => Promise<TResult | void>;
};

type ExecuteOptions = Pick<MutateOptions<MutationParameters>, 'businessId'> & {
  notificationId?: string;
};

/**
 * Runs a mutation through Relay with the notification and error handling every mutation hook in this
 * package shares: a loading toast while in flight, `handleCommonErrors` on the response, a
 * success toast, and an error toast plus a console entry when anything throws.
 *
 * Mutation hooks wrap this and re-expose `execute` under a domain name, so components keep
 * consuming a purpose-named hook:
 *
 * ```ts
 * const mutation: MutationNode<UseAddTagMutation> = graphql`mutation UseAddTagMutation …`;
 *
 * export const useAddTag = (): UseAddTag => {
 *   const { fetching, execute } = useApiMutation({
 *     mutation,
 *     notificationId: variables => `addTag-${variables.tagName}`,
 *     loadingMessage: t('Adding tag'),
 *     errorMessage: variables => t('Error adding new tag [{tagName}]', { tagName: variables.tagName }),
 *     successToast: (_, variables) => ({
 *       description: t('"{tagName}" tag was successfully added', { tagName: variables.tagName }),
 *     }),
 *   });
 *
 *   return { fetching, addTag: execute };
 * };
 * ```
 *
 * `execute` is referentially stable — safe to pass straight into a dependency array — even
 * though the options object and its callbacks are re-created on every render.
 */
export function useApiMutation<
  TMutation extends MutationParameters,
  TKey extends keyof Data<TMutation> | undefined = undefined,
  TResult = NonCommonError<Data<TMutation>, TKey>,
>(
  options: UseApiMutationOptions<TMutation, TKey, TResult>,
): UseApiMutation<TMutation['variables'], TResult> {
  const [{ fetching, error }, mutate] = useMutation(options.mutation);

  // Reading the options through a ref keeps `execute` stable across renders while still running
  // the latest callbacks, which close over up-to-date props and state. The ref starts out holding
  // this render's options and is refreshed in a layout effect, so it is current before the browser
  // paints the render — and so before any event handler that render wired up can call `execute`.
  // (Assigning during render would be the other way to close that gap, but React forbids touching
  // refs there, and the repo's lint rules enforce it.)
  const optionsRef = useRef(options);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });

  const execute = useCallback(
    async (
      variables: TMutation['variables'],
      { notificationId: shared, ...callOptions }: ExecuteOptions = {},
    ): Promise<TResult | void> => {
      const {
        mutation,
        commonErrorPath,
        select,
        successToast,
        onSuccess,
        errorToast,
        errorDescription,
        dedupe,
        refusal,
        updater,
      } = optionsRef.current;
      const notificationId = shared ?? resolve(optionsRef.current.notificationId, variables);
      const errorMessage = resolve(optionsRef.current.errorMessage, variables);

      // Claimed synchronously, before anything is awaited, so even two clicks in the same tick
      // cannot both get through.
      let release: ReleaseMutationCall | undefined;
      if (dedupe) {
        const claim = claimMutationCall(mutation, variables, dedupe.windowMs);
        if (!claim) {
          notifyDuplicateBlocked(notificationId);
          return void 0;
        }
        release = claim;
      }

      toast.loading(resolve(optionsRef.current.loadingMessage, variables), { id: notificationId });

      // Whether the server may have run the mutation, for the dedupe guard. Pessimistic: a network
      // error may hide a request that did run, a GraphQL error or a `CommonError` may come from a
      // resolver that failed halfway through its side effects, and a result `select` rejects may
      // describe a partly applied batch. Only a hook's `liftOnCommonError` vouches otherwise.
      let mayHaveRun = true;
      try {
        const res = await mutate(variables, { ...callOptions, updater: updater?.(variables) });

        const refused = res.error && refusal ? refusal(res.error, variables) : undefined;
        if (refused !== undefined) {
          // A refusal is the server declining before it changed anything.
          mayHaveRun = false;
          toast.dismiss(notificationId);
          return refused;
        }

        // `handleCommonErrors` raises its own error toast and returns nothing when the response
        // carries an error, so a missing result is already reported to the user.
        const data = handleCommonErrors(res, errorMessage, notificationId, commonErrorPath);
        if (!data) {
          // Only a `CommonError` the hook vouches for (`liftOnCommonError`) proves nothing ran.
          // Anything else — including an empty response — keeps the guard.
          if (dedupe?.liftOnCommonError && isCommonErrorResult(res.data, commonErrorPath)) {
            mayHaveRun = false;
          }
          return void 0;
        }

        // A result `select` rejects still keeps the guard: batch mutations report partial
        // failures this way, and retrying them would repeat the parts that succeeded.
        const result = select ? select(data, variables) : (data as unknown as TResult);

        const successOptions = resolve(successToast, result, variables);
        if (successOptions !== false) {
          showSuccessToast(notificationId, successOptions);
        }

        onSuccess?.(result, variables, data);

        return result;
      } catch (e) {
        // Pass the error as its own argument rather than interpolating it, so the console keeps
        // the Error object and its stack instead of just the message.
        console.error(`${errorMessage}:`, e);
        toast.error(t('Error'), {
          description: errorDescription ? errorDescription(e, variables) : errorMessage,
          ...ERROR_TOAST_DEFAULTS,
          ...errorToast,
          id: notificationId,
        });
      } finally {
        release?.(mayHaveRun);
      }
      return void 0;
    },
    [mutate],
  );

  return { fetching, error, execute };
}
