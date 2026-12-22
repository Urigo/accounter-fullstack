import { trackGraphqlRequest } from '../helpers/graphql-activity.js';

/**
 * The `fetch` urql's `fetchExchange` sends requests with. It aborts the request one task after
 * urql asks, instead of at once, and counts the request in the app's GraphQL activity
 * (`helpers/graphql-activity.ts`, which the header waits on). It changes nothing else.
 *
 * Why: urql (`@urql/core` 6.0.4, the latest) reads a multipart response (`@defer`) through an
 * async generator, and wonka hands the generator's `return()` promise to nobody. When an operation
 * ends while that generator is waiting on a `yield`, urql calls `return()` and then, in the same
 * tick, aborts the request. The generator resumes a microtask later and closes the response
 * stream, which the abort has errored by then: the stream's `cancel()` rejects with the abort's
 * reason, the generator rethrows it, and the browser logs an uncaught
 * `AbortError: signal is aborted without reason`. `client.query(...).toPromise()` on a deferred
 * query ends it exactly that way, as soon as the final part arrives, if the response's closing
 * bytes are still unread (the charge screen's route loader, for one).
 *
 * Aborting on the next task lets that cleanup cancel a stream that is still readable, which
 * settles quietly and stops the transfer itself. A request urql gives up on before any response
 * still ends the same way: the abort reaches it a task later, with urql's own reason.
 */
export function deferAbortFetch(fetchImpl?: typeof fetch): typeof fetch {
  return (input, init) => {
    const send = (...args: Parameters<typeof fetch>): Promise<Response> =>
      trackGraphqlRequest((fetchImpl ?? globalThis.fetch)(...args));
    const signal = init?.signal;
    if (!signal) {
      return send(input, init);
    }
    const controller = new AbortController();
    if (signal.aborted) {
      controller.abort(signal.reason);
    } else {
      signal.addEventListener(
        'abort',
        () => {
          setTimeout(() => controller.abort(signal.reason), 0);
        },
        { once: true },
      );
    }
    return send(input, { ...init, signal: controller.signal });
  };
}
