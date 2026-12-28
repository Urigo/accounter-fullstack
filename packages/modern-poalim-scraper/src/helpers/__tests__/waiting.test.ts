/* oxlint-disable vitest/valid-expect -- rejections are asserted before the clock moves and awaited after */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitUntil } from '../waiting.js';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('waitUntil', () => {
  it('resolves with the first truthy value, polling at the interval', async () => {
    const test = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValue('ready');
    const result = waitUntil(test, 'ready', 10_000, 100);

    await vi.advanceTimersByTimeAsync(0);
    expect(test).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(test).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(100);

    await expect(result).resolves.toBe('ready');
    expect(test).toHaveBeenCalledTimes(3);
  });

  it('clears its timeout timer and its poll timer once it resolved', async () => {
    const test = vi.fn().mockResolvedValueOnce(0).mockResolvedValue('ok');
    const result = waitUntil(test, 'ok', 10_000, 100);

    await vi.advanceTimersByTimeAsync(100);

    await expect(result).resolves.toBe('ok');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves no timer behind when the first poll already succeeds', async () => {
    await expect(waitUntil(async () => 'now', 'now')).resolves.toBe('now');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects with a timeout error carrying the description, and stops polling', async () => {
    const test = vi.fn(async () => null);
    const result = waitUntil(test, 'the thing', 1_000, 100);
    const rejection = expect(result).rejects.toThrow('the thing');

    await vi.advanceTimersByTimeAsync(1_000);
    await rejection;
    const callsAtTimeout = test.mock.calls.length;
    expect(callsAtTimeout).toBeGreaterThan(1);
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(10_000);

    expect(test).toHaveBeenCalledTimes(callsAtTimeout);
  });

  it('ignores a poll that settles after the timeout, and starts no new one', async () => {
    let finishPoll!: (value: string) => void;
    const test = vi.fn(
      () =>
        new Promise<string>(resolve => {
          finishPoll = resolve;
        }),
    );
    const result = waitUntil(test, 'slow', 500, 100);
    const rejection = expect(result).rejects.toThrow('slow');

    await vi.advanceTimersByTimeAsync(500);
    await rejection;
    finishPoll('too late');
    await vi.advanceTimersByTimeAsync(1_000);

    expect(test).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects with the error of a failing poll, and stops the timers', async () => {
    const test = vi.fn().mockResolvedValueOnce(null).mockRejectedValue(new Error('boom'));
    const result = waitUntil(test, 'x', 10_000, 100);
    const rejection = expect(result).rejects.toThrow('boom');

    await vi.advanceTimersByTimeAsync(100);
    await rejection;

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(test).toHaveBeenCalledTimes(2);
  });

  it('rejects when the test throws synchronously, on the first call and on a later one', async () => {
    const first = waitUntil(() => {
      throw new Error('sync');
    }, 'x');
    await expect(first).rejects.toThrow('sync');

    let calls = 0;
    const later = waitUntil(
      (() => {
        if (calls++ === 0) return Promise.resolve(null);
        throw new Error('sync later');
      }) as () => Promise<null>,
      'x',
      10_000,
      100,
    );
    const rejection = expect(later).rejects.toThrow('sync later');
    await vi.advanceTimersByTimeAsync(100);
    await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses a 10 s timeout and a 100 ms interval by default', async () => {
    const test = vi.fn(async () => null);
    const result = waitUntil(test, 'defaults');
    const rejection = expect(result).rejects.toThrow('defaults');

    await vi.advanceTimersByTimeAsync(9_999);
    expect(test.mock.calls.length).toBe(100);
    await vi.advanceTimersByTimeAsync(1);

    await rejection;
  });

  it('accepts a test that returns a plain value instead of a promise', async () => {
    const test = vi.fn().mockReturnValueOnce(0).mockReturnValue('plain');
    const result = waitUntil(test as unknown as () => Promise<string>, 'plain', 10_000, 100);

    await vi.advanceTimersByTimeAsync(100);

    await expect(result).resolves.toBe('plain');
    expect(vi.getTimerCount()).toBe(0);
  });
});
