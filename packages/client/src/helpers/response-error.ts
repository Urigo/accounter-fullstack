/** One GraphQL error of an answer. */
export type ResponseGraphQLError = {
  readonly message: string;
  readonly extensions?: Readonly<Record<string, unknown>>;
};

/**
 * Why a request failed, for whoever reports it: the GraphQL errors of the answer, or the failure of
 * the connection. urql's `CombinedError` fits it too, so one helper reads the errors of both
 * clients.
 */
export type ResponseError = {
  readonly message: string;
  readonly graphQLErrors: readonly ResponseGraphQLError[];
  readonly networkError?: Error;
};

/** A mutation's answer: its data, its error, or both when only a part of it failed. */
export type MutationResult<TData> = {
  data?: TData;
  error?: ResponseError;
};

/**
 * What went wrong with a request sent through Relay, in the server's own words. Relay fails an
 * answer that has errors and no data with a message of its own, and keeps the answer's errors.
 */
export function requestErrorMessage(error: Error): string {
  const errors = (error as { source?: { errors?: readonly ResponseGraphQLError[] | null } }).source
    ?.errors;
  return errors?.[0]?.message ?? error.message;
}
