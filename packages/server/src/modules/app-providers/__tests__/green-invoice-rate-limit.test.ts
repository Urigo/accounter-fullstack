import { GraphQLError } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import {
  isRateLimitError,
  rateLimitDelayMs,
  retryOnRateLimit,
} from '../green-invoice-rate-limit.js';

/** What `@graphql-mesh/transport-rest` throws for a non-2xx response. */
function upstreamHttpError(status: number, headers: Record<string, string> = {}) {
  return new GraphQLError(
    `Upstream HTTP Error: ${status}, Could not invoke operation GET /documents/{args.id}`,
    {
      extensions: {
        code: 'DOWNSTREAM_SERVICE_ERROR',
        response: { status, statusText: 'Too Many Requests', headers, body: '' },
      },
    },
  );
}

describe('isRateLimitError', () => {
  it('is true for an upstream 429, also inside an AggregateError or a cause', () => {
    expect(isRateLimitError(upstreamHttpError(429))).toBe(true);
    expect(isRateLimitError(new AggregateError([new Error('x'), upstreamHttpError(429)]))).toBe(
      true,
    );
    expect(isRateLimitError(new Error('wrapped', { cause: upstreamHttpError(429) }))).toBe(true);
  });

  it('is false for other statuses and plain errors', () => {
    expect(isRateLimitError(upstreamHttpError(404))).toBe(false);
    expect(isRateLimitError(new Error('fetch failed'))).toBe(false);
  });
});

describe('rateLimitDelayMs', () => {
  it('follows Retry-After in seconds, capped', () => {
    expect(rateLimitDelayMs(upstreamHttpError(429, { 'retry-after': '2' }), 0)).toBe(2000);
    expect(rateLimitDelayMs(upstreamHttpError(429, { 'retry-after': '600' }), 0)).toBe(8000);
  });

  it('follows Retry-After as a date', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    const error = upstreamHttpError(429, { 'retry-after': 'Thu, 01 Jan 2026 00:00:03 GMT' });

    expect(rateLimitDelayMs(error, 0, now)).toBe(3000);
  });

  it('backs off exponentially without Retry-After', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);

    expect(rateLimitDelayMs(upstreamHttpError(429), 0)).toBe(500);
    expect(rateLimitDelayMs(upstreamHttpError(429), 2)).toBe(2000);
    expect(rateLimitDelayMs(upstreamHttpError(429), 10)).toBe(8000);

    vi.restoreAllMocks();
  });
});

describe('retryOnRateLimit', () => {
  const sleep = vi.fn(async () => {});

  it('retries a 429 and returns the result', async () => {
    const call = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(upstreamHttpError(429, { 'retry-after': '1' }))
      .mockResolvedValueOnce('document');

    await expect(retryOnRateLimit(call, { sleep })).resolves.toBe('document');
    expect(call).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it('gives up after the given number of retries and throws the last 429', async () => {
    const call = vi.fn(async () => {
      throw upstreamHttpError(429);
    });

    await expect(retryOnRateLimit(call, { retries: 2, sleep })).rejects.toThrow(
      'Upstream HTTP Error: 429',
    );
    expect(call).toHaveBeenCalledTimes(3);
  });

  it('does not retry other errors', async () => {
    const call = vi.fn(async () => {
      throw upstreamHttpError(404);
    });

    await expect(retryOnRateLimit(call, { sleep })).rejects.toThrow('Upstream HTTP Error: 404');
    expect(call).toHaveBeenCalledTimes(1);
  });
});
