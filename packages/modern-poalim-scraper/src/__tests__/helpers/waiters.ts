// Test helpers for code that races several waiters (`Promise.race` / `Promise.all`) and must leave
// none of the losers' later rejections unhandled.
//
// The pitfall they exist for: in vitest 5.1.1 every promise *returned* by a `vi.fn()` gets
// `.then(onFulfilled, onRejected)` attached by the spy (to record `mock.settledResults`), which
// marks it as handled. A fake waiter built on `vi.fn(...)` that rejects after the winner settled
// therefore never reports an unhandled rejection, even when the code under test drops it, so a
// "losing waiter rejects later" test is vacuous whenever the code passes the spy's own promise
// straight into `Promise.race` or `Promise.all`. `untrackedFn` builds a waiter whose promise is
// returned untouched; `trackUnhandledRejections` observes what nobody handled. The self-test
// (`waiters.test.ts`) pins both facts, so a vitest change that alters either fails loudly.

import { expect, onTestFinished, vi, type Mock } from 'vitest';

/** Lets the timers queued so far run, so a waiter that rejects "later" does so after the winner. */
export const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** A function made by `untrackedFn`. */
export type UntrackedFn<Args extends unknown[], Result> = ((...args: Args) => Result) & {
  /**
   * Records the arguments of every call; it returns `undefined`, so no promise is ever handed to a
   * spy. Assert on it (`expect(fn.recorder).toHaveBeenCalledWith(...)`, `fn.recorder.mock.calls`).
   */
  recorder: Mock<(...args: Args) => undefined>;
  /** Replaces the implementation, like `vi.fn().mockImplementation`. Returns the function. */
  mockImplementation(impl: (...args: Args) => Result): UntrackedFn<Args, Result>;
};

/**
 * A plain function standing in for an async Playwright call (`waitFor`, `waitForURL`, ...) that
 * the code under test races. It calls `impl` and returns whatever `impl` returns, the promise
 * untouched, so a rejection nobody handles is reported as unhandled, as it would be in production.
 * Its calls are recorded in `recorder`, a `vi.fn()` that returns `undefined`.
 */
export function untrackedFn<Args extends unknown[], Result>(
  impl: (...args: Args) => Result,
): UntrackedFn<Args, Result> {
  let current = impl;
  const recorder = vi.fn((..._args: Args): undefined => undefined);
  const fn = ((...args: Args): Result => {
    recorder(...args);
    return current(...args);
  }) as UntrackedFn<Args, Result>;
  fn.recorder = recorder;
  fn.mockImplementation = next => {
    current = next;
    return fn;
  };
  return fn;
}

/**
 * Collects the rejections nobody handled from now on (vitest also fails the run on one). Call
 * `expectNone()` once the code under test, and the waiters it left behind, have had their say.
 */
export function trackUnhandledRejections() {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => void unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  // A test that never calls `collect()` must not leave its listener behind for the next ones.
  onTestFinished(() => void process.off('unhandledRejection', onUnhandled));
  let stopped = false;

  /** Gives late rejections time to surface, stops tracking and returns what was unhandled. */
  async function collect(): Promise<unknown[]> {
    if (!stopped) {
      await flush();
      await flush();
      process.off('unhandledRejection', onUnhandled);
      stopped = true;
    }
    return unhandled;
  }

  return {
    collect,
    /** Fails unless every rejection since tracking started was handled. */
    async expectNone() {
      expect(await collect()).toEqual([]);
    },
  };
}
