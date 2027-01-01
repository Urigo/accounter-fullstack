import type { ResponseError } from './response-error.js';

/**
 * A `refusal` for `useApiMutation`: a page that answers these errors of the server itself, such as by
 * asking something, gets the code back, and nothing is reported.
 */
export const refusedWith =
  <TCode extends string>(...codes: TCode[]) =>
  (error: ResponseError): TCode | undefined =>
    codes.find(code => code === error.graphQLErrors[0]?.extensions?.code);
