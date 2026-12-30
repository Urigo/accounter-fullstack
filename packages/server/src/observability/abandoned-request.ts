/**
 * A read that was not run because its caller had already left.
 *
 * Leaving a page while it loads closes the `@defer` stream, and `dbCleanupPlugin` then releases the
 * request's connection. JavaScript cannot cancel the resolvers still running, so each goes on to its
 * next read, which fails here. That is how the work stops, and nobody is waiting for the answer: it
 * is not a fault. A write is never answered with this error, because a write that is not run is
 * lost work and has to be seen.
 */
export class RequestAbandonedError extends Error {
  override name = 'RequestAbandonedError';

  constructor() {
    super('The caller has left, so this read was not run');
  }
}

/** Whether `error` is, or was caused by, a read of a request whose caller has left. */
export function isRequestAbandoned(error: unknown): boolean {
  let current = error;
  for (let depth = 0; current instanceof Error && depth < 5; depth += 1) {
    if (current instanceof RequestAbandonedError) {
      return true;
    }
    current = (current as { originalError?: unknown }).originalError ?? current.cause;
  }
  return false;
}

/**
 * Keeps those errors out of `console.error`, process-wide. Returns a function that undoes it.
 *
 * Resolvers log what they catch with `console.error`, in hundreds of places, so one page left while
 * it loaded wrote an error (with its stack) per field still running. `TenantAwareDBClient` writes one
 * `db-read-after-caller-left` line for the request instead. Once those call sites use `log()`, which
 * logs an error at the boundary only, this can go.
 */
export function silenceAbandonedRequests(): () => void {
  const original = console.error;
  console.error = (...args: unknown[]) => {
    if (!args.some(isRequestAbandoned)) {
      original.apply(console, args);
    }
  };
  return () => {
    console.error = original;
  };
}
