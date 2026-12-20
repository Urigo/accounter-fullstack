/**
 * How busy the app's GraphQL traffic is: the requests urql and Relay have sent and not yet had an
 * answer to, and when the last answer came. The header waits on it (`useAfterPageLoad`), so its
 * badges are read only once the page's own requests are done.
 */
let inFlight = 0;
let lastAnsweredAt = 0;

/** Counts a request from when it is sent until its answer (or failure) arrives. */
export function trackGraphqlRequest<T>(request: Promise<T>): Promise<T> {
  inFlight += 1;
  const settle = (): void => {
    inFlight -= 1;
    lastAnsweredAt = performance.now();
  };
  request.then(settle, settle);
  return request;
}

export function graphqlActivity(): { inFlight: number; lastAnsweredAt: number } {
  return { inFlight, lastAnsweredAt };
}

/** For tests: forget earlier requests. */
export function resetGraphqlActivityForTests(): void {
  inFlight = 0;
  lastAnsweredAt = 0;
}
