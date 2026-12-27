/** One GraphQL error of an answer. */
export type ResponseGraphQLError = {
  readonly message: string;
  readonly extensions?: Readonly<Record<string, unknown>> | null;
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

/** What Relay adds to the error of an answer with errors and no data: the answer's errors. */
type AnswerErrorSource = { source: { errors: readonly ResponseGraphQLError[] } };

/**
 * The failure of an answer whose errors came beside data. Relay reports none for those, so whoever
 * needs one makes it here, in the shape Relay gives the failure of an answer without data.
 */
export function answerError(errors: readonly ResponseGraphQLError[]): Error {
  const source: AnswerErrorSource = { source: { errors } };
  return Object.assign(new Error(errors[0]?.message ?? 'Request failed'), source);
}

/** The GraphQL errors of a failed request, whichever client sent it; none when it got no answer. */
export function graphQLErrorsOf(error: unknown): readonly ResponseGraphQLError[] {
  const { graphQLErrors, source } = (error ?? {}) as Partial<ResponseError & AnswerErrorSource>;
  return (graphQLErrors ?? source?.errors ?? []).filter(Boolean);
}

/**
 * What went wrong with a request sent through Relay, in the server's own words. Relay fails an
 * answer that has errors and no data with a message of its own, and keeps the answer's errors.
 */
export function requestErrorMessage(error: Error): string {
  return graphQLErrorsOf(error)[0]?.message ?? error.message;
}
