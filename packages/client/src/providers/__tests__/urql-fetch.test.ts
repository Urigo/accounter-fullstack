// @vitest-environment node
// Node's own fetch types (Response, ReadableStream, AbortController), which are what urql uses in
// a browser too.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'graphql';
import { createClient, fetchExchange } from 'urql';
import { deferAbortFetch } from '../urql-fetch.js';

/**
 * Ending a deferred query as its final part arrives, before the response's closing bytes are read,
 * is what `client.query(...).toPromise()` does. urql aborts the request and then closes the errored
 * stream, and the rejection of that close reaches nobody: an uncaught AbortError.
 */

const encoder = new TextEncoder();
// Parsed rather than tagged: the fake response below answers it, not the app's schema, so
// `yarn graphql:validate` (which checks every tagged document in the client) must not see it.
const DEFERRED_QUERY = parse('query Deferred { a ... @defer { b } }');

/** A multipart response whose last part arrives, with its closing boundary still unread. */
function multipartFetch(): { fetch: typeof fetch; signals: AbortSignal[] } {
  const signals: AbortSignal[] = [];
  const fetchImpl: typeof fetch = async (_input, init) => {
    const signal = init!.signal!;
    signals.push(signal);
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
        c.enqueue(
          encoder.encode(
            '\r\n---\r\ncontent-type: application/json\r\n\r\n{"data":{"a":1},"hasNext":true}\r\n---',
          ),
        );
        setTimeout(() => {
          c.enqueue(
            encoder.encode(
              '\r\ncontent-type: application/json\r\n\r\n{"incremental":[{"data":{"b":2},"path":[]}],"hasNext":false}\r\n---',
            ),
          );
          c.enqueue(encoder.encode('--\r\n'));
          c.close();
        }, 5);
      },
    });
    // What a browser does to a response body when its request is aborted.
    signal.addEventListener('abort', () => {
      try {
        controller.error(signal.reason);
      } catch {
        // already closed
      }
    });
    return new Response(body, { headers: { 'content-type': 'multipart/mixed; boundary="-"' } });
  };
  return { fetch: fetchImpl, signals };
}

/** Runs `run` with every unhandled rejection collected instead of failing the test run. */
async function collectUnhandledRejections(run: () => Promise<void>): Promise<unknown[]> {
  const previous = process.listeners('unhandledRejection');
  const rejections: unknown[] = [];
  const collect = (reason: unknown): void => {
    rejections.push(reason);
  };
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', collect);
  try {
    await run();
    // Unhandled rejections are reported after the microtask queue drains.
    await new Promise(resolve => setTimeout(resolve, 50));
  } finally {
    process.off('unhandledRejection', collect);
    for (const listener of previous) {
      process.on('unhandledRejection', listener);
    }
  }
  return rejections;
}

function queryOnce(fetchImpl: typeof fetch): Promise<unknown> {
  const client = createClient({
    url: 'http://localhost/graphql',
    exchanges: [fetchExchange],
    preferGetMethod: false,
    fetch: fetchImpl,
  });
  return client
    .query(DEFERRED_QUERY, {})
    .toPromise()
    .then(result => result.data);
}

describe('deferAbortFetch', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reproduces the uncaught AbortError with the plain fetch (remove the wrapper once this fails)', async () => {
    const { fetch } = multipartFetch();
    let data: unknown;
    const rejections = await collectUnhandledRejections(async () => {
      data = await queryOnce(fetch);
    });
    expect(data).toEqual({ a: 1, b: 2 });
    expect(rejections).toHaveLength(1);
    expect((rejections[0] as Error).name).toBe('AbortError');
  });

  it('ends a deferred query without an unhandled rejection', async () => {
    const { fetch, signals } = multipartFetch();
    let data: unknown;
    const rejections = await collectUnhandledRejections(async () => {
      data = await queryOnce(deferAbortFetch(fetch));
    });
    expect(data).toEqual({ a: 1, b: 2 });
    expect(rejections).toEqual([]);
    // The request is still aborted, a task later.
    expect(signals[0]!.aborted).toBe(true);
  });

  it('aborts the request a task after the caller does, with the same reason', async () => {
    vi.useFakeTimers();
    const send = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}));
    const caller = new AbortController();
    void deferAbortFetch(send)('http://localhost/graphql', { signal: caller.signal });
    const sent = send.mock.calls[0]![1]!.signal!;

    caller.abort();
    expect(sent.aborted).toBe(false);
    vi.runAllTimers();
    expect(sent.aborted).toBe(true);
    expect(sent.reason).toBe(caller.signal.reason);
  });

  it('sends an already aborted request aborted, and one without a signal as it is', () => {
    const send = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}));
    const caller = new AbortController();
    caller.abort();
    void deferAbortFetch(send)('http://localhost/graphql', { signal: caller.signal });
    expect(send.mock.calls[0]![1]!.signal!.aborted).toBe(true);

    const init = { method: 'POST' };
    void deferAbortFetch(send)('http://localhost/graphql', init);
    expect(send.mock.calls[1]![1]).toBe(init);
  });
});
