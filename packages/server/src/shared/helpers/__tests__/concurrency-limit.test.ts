import { describe, expect, it } from 'vitest';
import { createConcurrencyLimit, createConcurrencyLimitByKey } from '../concurrency-limit.js';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>(r => {
    resolve = r;
  });
  return { promise, resolve };
};

describe('createConcurrencyLimit', () => {
  it('runs at most the given number of tasks at once, in queue order', async () => {
    const limit = createConcurrencyLimit(2);
    const gates = Array.from({ length: 5 }, deferred);
    const started: number[] = [];
    let active = 0;
    let maxActive = 0;

    const runs = gates.map((gate, i) =>
      limit(async () => {
        started.push(i);
        active += 1;
        maxActive = Math.max(maxActive, active);
        await gate.promise;
        active -= 1;
        return i;
      }),
    );

    await Promise.resolve();
    expect(started).toEqual([0, 1]);

    for (const gate of gates) {
      gate.resolve();
      await new Promise(r => setTimeout(r, 0));
    }

    await expect(Promise.all(runs)).resolves.toEqual([0, 1, 2, 3, 4]);
    expect(started).toEqual([0, 1, 2, 3, 4]);
    expect(maxActive).toBe(2);
  });

  it('frees the slot of a failed task', async () => {
    const limit = createConcurrencyLimit(1);

    await expect(limit(async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(limit(async () => 'next')).resolves.toBe('next');
  });

  it('rejects a concurrency below one', () => {
    expect(() => createConcurrencyLimit(0)).toThrow();
  });
});

describe('createConcurrencyLimitByKey', () => {
  it('counts the tasks of each key by itself', async () => {
    const limit = createConcurrencyLimitByKey(1);
    const started: string[] = [];
    const run = (key: string, name: string, gate = deferred()) => ({
      gate,
      done: limit(key, async () => {
        started.push(name);
        await gate.promise;
        return name;
      }),
    });
    const tasks = [run('a', 'a1'), run('a', 'a2'), run('b', 'b1')];
    await Promise.resolve();
    expect(started).toEqual(['a1', 'b1']);

    tasks[0]!.gate.resolve();
    expect(await tasks[0]!.done).toBe('a1');
    expect(started).toEqual(['a1', 'b1', 'a2']);

    // While one of its tasks runs, the next one still waits for it.
    const last = run('a', 'a3');
    await Promise.resolve();
    expect(started).toEqual(['a1', 'b1', 'a2']);
    for (const { gate } of [...tasks, last]) {
      gate.resolve();
    }
    expect(await Promise.all([...tasks, last].map(({ done }) => done))).toEqual([
      'a1',
      'a2',
      'b1',
      'a3',
    ]);
  });

  it('frees the slot of a failed task', async () => {
    const limit = createConcurrencyLimitByKey(1);
    const failed = limit('a', async () => Promise.reject(new Error('boom')));
    const next = limit('a', async () => 'next');
    await expect(failed).rejects.toThrow('boom');
    await expect(next).resolves.toBe('next');
  });
});
