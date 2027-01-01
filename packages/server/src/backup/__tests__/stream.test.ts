import { randomBytes } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NobodyWaits, streamOf, type Sink } from '../stream.js';

const TEN_BYTES = new Uint8Array(10).fill(7);

const setUp = (more: { signal?: AbortSignal; maxWaitingBytes?: number } = {}) => ({
  signal: new AbortController().signal,
  maxWaitingBytes: 100,
  maxWaitMs: 60_000,
  onDone: vi.fn(),
  onFailed: vi.fn(),
  ...more,
});

afterEach(() => {
  vi.useRealTimers();
});

describe('streamOf', () => {
  it('passes on what is written', async () => {
    const options = setUp();
    const write = async (sink: Sink) => {
      await sink(new Uint8Array([1, 2]));
      await setImmediate();
      await sink(new Uint8Array([3]));
      return 'done';
    };
    const stream = await streamOf(write, options);
    expect(new Uint8Array(await new Response(stream).arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    expect(options.onDone).toHaveBeenCalledExactlyOnceWith('done');
    expect(options.onFailed).not.toHaveBeenCalled();
  });

  it('passes on a large file in pieces', async () => {
    const large = randomBytes(2_500_000);
    const stream = await streamOf(sink => sink(large), setUp());
    const pieces = await Array.fromAsync(stream);
    expect(pieces.map(({ length }) => length)).toEqual([1_048_576, 1_048_576, 402_848]);
    expect(Buffer.concat(pieces).equals(large)).toBe(true);
  });

  it('fails as a whole when there is nothing to pass on yet', async () => {
    const options = setUp();
    const error = new Error('no database');
    const write = async () => {
      await setImmediate();
      throw error;
    };
    await expect(streamOf(write, options)).rejects.toBe(error);
    expect(options.onFailed).toHaveBeenCalledExactlyOnceWith(error);
    expect(options.onDone).not.toHaveBeenCalled();
  });

  it('breaks off when it fails later', async () => {
    const options = setUp();
    const write = async (sink: Sink) => {
      await sink(TEN_BYTES);
      await setImmediate();
      throw new Error('the database went away');
    };
    const stream = await streamOf(write, options);
    await expect(new Response(stream).arrayBuffer()).rejects.toThrow('the database went away');
    expect(options.onFailed).toHaveBeenCalledOnce();
  });

  it('waits for a slow reader, with no more than allowed in memory', async () => {
    const options = setUp({ maxWaitingBytes: 30 });
    let written = 0;
    const write = async (sink: Sink) => {
      for (let n = 0; n < 6; n += 1) {
        await sink(TEN_BYTES);
        written += 1;
      }
    };
    const stream = await streamOf(write, options);
    await setImmediate();
    // The third one fills what may wait, so its write has not come back yet.
    expect(written).toBe(2);

    const reader = stream.getReader();
    await reader.read();
    await setImmediate();
    expect(written).toBe(3);
    expect(options.onDone).not.toHaveBeenCalled();

    while (!(await reader.read()).done) {
      // Reads the rest.
    }
    expect(written).toBe(6);
    expect(options.onDone).toHaveBeenCalledOnce();
  });

  it('gives up on a reader who takes nothing for too long', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const options = setUp({ maxWaitingBytes: 10 });
    const stream = await streamOf(sink => sink(TEN_BYTES), options);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(options.onFailed).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2000);
    expect(options.onFailed).toHaveBeenCalledExactlyOnceWith(expect.any(NobodyWaits));
    expect(options.onDone).not.toHaveBeenCalled();
    // Whoever comes back after all must not take it for the whole file.
    await expect(new Response(stream).arrayBuffer()).rejects.toThrow(NobodyWaits);
  });

  it('goes on for a reader who is slow, however long it takes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const options = setUp({ maxWaitingBytes: 10 });
    const write = async (sink: Sink) => {
      for (let n = 0; n < 5; n += 1) {
        await sink(TEN_BYTES);
      }
    };
    const reader = (await streamOf(write, options)).getReader();
    for (let n = 0; n < 5; n += 1) {
      await vi.advanceTimersByTimeAsync(50_000);
      expect(await reader.read()).toMatchObject({ done: false });
    }
    expect(await reader.read()).toMatchObject({ done: true });
    expect(options.onDone).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['cancels while it waits for room', 10, 'cancel'],
    ['cancels while it is at work', 1000, 'cancel'],
    ['hangs up while it waits for room', 10, 'abort'],
    ['hangs up while it is at work', 1000, 'abort'],
  ])('stops when the reader %s', async (_, maxWaitingBytes, how) => {
    const connection = new AbortController();
    const options = setUp({ signal: connection.signal, maxWaitingBytes });
    let written = 0;
    const write = async (sink: Sink) => {
      for (;;) {
        await sink(TEN_BYTES);
        written += 1;
        await setImmediate();
      }
    };
    const stream = await streamOf(write, options);
    if (how === 'cancel') {
      await stream.cancel();
    } else {
      connection.abort();
    }
    await vi.waitFor(() =>
      expect(options.onFailed).toHaveBeenCalledExactlyOnceWith(expect.any(NobodyWaits)),
    );
    const until = written;
    await setImmediate();
    expect(written).toBe(until);
    expect(options.onDone).not.toHaveBeenCalled();
  });
});
