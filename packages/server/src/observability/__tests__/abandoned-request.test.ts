import { GraphQLError } from 'graphql';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isRequestAbandoned,
  RequestAbandonedError,
  silenceAbandonedRequests,
} from '../abandoned-request.js';

describe('isRequestAbandoned', () => {
  it('finds the error itself, as a cause and under a GraphQLError', () => {
    const error = new RequestAbandonedError();
    const wrapped = new Error('Green Invoice SDK error', { cause: error });

    expect(isRequestAbandoned(error)).toBe(true);
    expect(isRequestAbandoned(wrapped)).toBe(true);
    expect(isRequestAbandoned(new GraphQLError('failed', { originalError: wrapped }))).toBe(true);
  });

  it('leaves everything else alone', () => {
    for (const other of [new Error('TenantAwareDBClient is already disposed'), 'text', null]) {
      expect(isRequestAbandoned(other)).toBe(false);
    }
  });
});

describe('silenceAbandonedRequests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('drops only those errors, and can be undone', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const restore = silenceAbandonedRequests();

    console.error('Error fetching:', new RequestAbandonedError());
    expect(consoleError).not.toHaveBeenCalled();

    const fault = new Error('boom');
    console.error('Error fetching:', fault);
    expect(consoleError).toHaveBeenCalledExactlyOnceWith('Error fetching:', fault);

    restore();
    console.error(new RequestAbandonedError());
    expect(consoleError).toHaveBeenCalledTimes(2);
  });
});
