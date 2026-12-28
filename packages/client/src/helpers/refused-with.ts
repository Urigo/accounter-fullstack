import type { ResponseError } from './response-error.js';

/**
 * A `refusal` for `useApiMutation`: a page that answers this error of the server itself, such as by
 * asking something, gets its code back, and nothing is reported.
 */
export const refusedWith =
  <TCode extends string>(code: TCode) =>
  (error: ResponseError): TCode | undefined =>
    error.graphQLErrors[0]?.extensions?.code === code ? code : undefined;
