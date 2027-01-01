/**
 * Keeps per-id reads of Green Invoice under its rate limit.
 *
 * A list screen resolves one Green Invoice object per row (the Documents table reads each issued
 * document's original for its description), so a single GraphQL operation can ask for a whole page of
 * documents at once. Sent together, those requests are answered with HTTP 429. Here they are sent a
 * few at a time, and a 429 is retried after a pause instead of failing the row.
 */

/** How many per-id reads one operation sends to Green Invoice at the same time. */
export const GREEN_INVOICE_READ_CONCURRENCY = 4;

/** How many times a rate-limited read is retried before its error is passed on. */
export const GREEN_INVOICE_RATE_LIMIT_RETRIES = 4;

const BASE_DELAY_MS = 500;
/** A longer `Retry-After` is cut to this, so one row cannot hold the whole operation for minutes. */
const MAX_DELAY_MS = 8000;

export type Sleep = (ms: number) => Promise<void>;

const defaultSleep: Sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Runs at most `concurrency` of the given tasks at a time, in the order they were queued. A task's
 * failure is its own: it releases its slot and the next task starts.
 */
export function createConcurrencyLimit(concurrency: number) {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error(`Concurrency must be a positive integer, got ${concurrency}`);
  }
  let active = 0;
  const queue: Array<() => void> = [];

  // A finished task hands its slot straight to the next queued one, so a task queued later cannot
  // take the slot in between.
  const next = () => {
    const waiting = queue.shift();
    if (waiting) {
      waiting();
    } else {
      active -= 1;
    }
  };

  return async function limit<T>(task: () => Promise<T>): Promise<T> {
    if (active >= concurrency) {
      await new Promise<void>(resolve => queue.push(resolve));
    } else {
      active += 1;
    }
    try {
      return await task();
    } finally {
      next();
    }
  };
}

type UpstreamResponse = { status?: unknown; headers?: unknown };

/** The upstream response behind an SDK error (also inside an `AggregateError` or a `cause`). */
function upstreamResponse(error: unknown, depth = 0): UpstreamResponse | null {
  if (typeof error !== 'object' || error === null || depth > 4) {
    return null;
  }
  const response = (error as { extensions?: { response?: UpstreamResponse } }).extensions?.response;
  if (response) {
    return response;
  }
  if (error instanceof AggregateError) {
    for (const inner of error.errors) {
      const found = upstreamResponse(inner, depth + 1);
      if (found) {
        return found;
      }
    }
  }
  return upstreamResponse((error as { cause?: unknown }).cause, depth + 1);
}

/** Whether Green Invoice answered the call with HTTP 429 (Too Many Requests). */
export function isRateLimitError(error: unknown): boolean {
  return upstreamResponse(error)?.status === 429;
}

function retryAfterHeader(headers: unknown): string | null {
  if (typeof headers !== 'object' || headers === null) {
    return null;
  }
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get('retry-after');
  }
  const record = headers as Record<string, unknown>;
  const value = record['retry-after'] ?? record['Retry-After'];
  return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
}

/**
 * How long to wait before retry number `attempt` (0-based): the response's `Retry-After` when it
 * gives one, in seconds or as a date, otherwise an exponential backoff with jitter. Capped.
 */
export function rateLimitDelayMs(error: unknown, attempt: number, now = Date.now()): number {
  const header = retryAfterHeader(upstreamResponse(error)?.headers);
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(seconds * 1000, MAX_DELAY_MS);
    }
    const date = Date.parse(header);
    if (!Number.isNaN(date)) {
      return Math.min(Math.max(date - now, 0), MAX_DELAY_MS);
    }
  }
  const backoff = BASE_DELAY_MS * 2 ** attempt;
  const jitter = Math.random() * BASE_DELAY_MS;
  return Math.min(backoff + jitter, MAX_DELAY_MS);
}

/**
 * Runs `call`, and when Green Invoice answers with 429 runs it again after a pause, up to `retries`
 * times. Any other error, and the last 429, is thrown as is. A write is safe here too: a call that
 * is answered with 429 was turned away, not carried out.
 */
export async function retryOnRateLimit<T>(
  call: () => Promise<T>,
  { retries = GREEN_INVOICE_RATE_LIMIT_RETRIES, sleep = defaultSleep } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await call();
    } catch (error) {
      if (attempt >= retries || !isRateLimitError(error)) {
        throw error;
      }
      await sleep(rateLimitDelayMs(error, attempt));
    }
  }
}
