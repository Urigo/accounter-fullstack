import { describe, expect, it, vi } from 'vitest';
import { flush, trackUnhandledRejections, untrackedFn } from './waiters.js';

/** A promise that rejects one timer tick from now, like a waiter on a page that went away. */
const rejectsLater = (message = 'page closed') =>
  new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error(message)), 0));

/**
 * Runs `run` with the test runner's own `unhandledRejection` handlers set aside: a rejection that
 * is deliberately left unhandled here must be seen by the tracker, not fail the run.
 */
async function withoutRunnerHandlers<T>(run: () => Promise<T>): Promise<T> {
  const saved = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  try {
    return await run();
  } finally {
    for (const listener of saved) {
      process.on('unhandledRejection', listener);
    }
  }
}

describe('untrackedFn', () => {
  it('returns the promise of its implementation untouched', () => {
    const promise = Promise.resolve('value');
    const fn = untrackedFn(() => promise);

    expect(fn()).toBe(promise);
  });

  it('records the arguments of every call in its recorder, which returns undefined', () => {
    const fn = untrackedFn(async (_selector: string, _options?: { timeout: number }) => 'ok');

    void fn('a', { timeout: 1 });
    void fn('b');

    expect(fn.recorder).toHaveBeenCalledTimes(2);
    expect(fn.recorder).toHaveBeenNthCalledWith(1, 'a', { timeout: 1 });
    expect(fn.recorder).toHaveBeenNthCalledWith(2, 'b');
    expect(fn.recorder.mock.results.map(result => result.value)).toEqual([undefined, undefined]);
  });

  it('can have its implementation replaced', async () => {
    const fn = untrackedFn(async () => 'first');

    expect(fn.mockImplementation(async () => 'second')).toBe(fn);

    await expect(fn()).resolves.toBe('second');
    expect(fn.recorder).toHaveBeenCalledTimes(1);
  });
});

describe('trackUnhandledRejections', () => {
  it('reports a rejection dropped from an untrackedFn', async () => {
    const waiter = untrackedFn(() => rejectsLater('dropped'));

    const unhandled = await withoutRunnerHandlers(async () => {
      const tracker = trackUnhandledRejections();
      void waiter(); // the code under test drops the waiter's promise
      return tracker.collect();
    });

    expect(unhandled).toHaveLength(1);
    expect((unhandled[0] as Error).message).toBe('dropped');
  });

  it('does not report the same dropped rejection when it comes from a vi.fn (the pitfall)', async () => {
    // vitest attaches handlers to the promises a spy returns, so nothing is ever unhandled. If this
    // fails, vitest stopped doing that: `untrackedFn` may no longer be needed.
    const waiter = vi.fn(() => rejectsLater('dropped'));

    const unhandled = await withoutRunnerHandlers(async () => {
      const tracker = trackUnhandledRejections();
      void waiter();
      return tracker.collect();
    });

    expect(unhandled).toEqual([]);
  });

  it('reports nothing when the loser of a race is handled by the race', async () => {
    const winner = untrackedFn(async () => 'won');
    const loser = untrackedFn(() => rejectsLater('lost'));
    const tracker = trackUnhandledRejections();

    await expect(Promise.race([winner(), loser()])).resolves.toBe('won');

    await tracker.expectNone();
  });

  it('expectNone fails when a rejection was dropped', async () => {
    const waiter = untrackedFn(() => rejectsLater('dropped'));

    await withoutRunnerHandlers(async () => {
      const tracker = trackUnhandledRejections();
      void waiter();
      await expect(tracker.expectNone()).rejects.toThrow();
    });
  });

  it('stops tracking after collect(): later rejections are not its business', async () => {
    const before = process.listenerCount('unhandledRejection');
    const tracker = trackUnhandledRejections();
    expect(process.listenerCount('unhandledRejection')).toBe(before + 1);

    await tracker.collect();

    expect(process.listenerCount('unhandledRejection')).toBe(before);
    await tracker.collect();
    expect(process.listenerCount('unhandledRejection')).toBe(before);
    await flush();
  });
});

describe('trackUnhandledRejections, a test that never calls collect()', () => {
  const baseline = process.listenerCount('unhandledRejection');

  it('leaves its listener registered while the test runs', () => {
    trackUnhandledRejections();

    expect(process.listenerCount('unhandledRejection')).toBe(baseline + 1);
  });

  it('has its listener removed once that test is over', () => {
    expect(process.listenerCount('unhandledRejection')).toBe(baseline);
  });
});
