import type { ConcreteRequest } from 'relay-runtime';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authoritiesLoader } from '../authorities-loader.js';

const { prefetchMock } = vi.hoisted(() => ({
  prefetchMock: vi.fn<(query: ConcreteRequest, variables: Record<string, unknown>) => void>(),
}));

vi.mock('../../../relay/section-query.js', () => ({ prefetchSectionQuery: prefetchMock }));
vi.mock('../../../providers/urql.js', () => ({ canSendAuthenticatedRequests: () => true }));

describe('the loader of the Authorities screen', () => {
  beforeEach(() => {
    prefetchMock.mockReset();
  });

  it('starts the query of the screen without waiting for it', async () => {
    expect(authoritiesLoader()).toBeNull();
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));
    const [query, variables] = prefetchMock.mock.calls[0]!;
    expect(query.params.name).toBe('AuthoritiesQuery');
    expect(variables).toEqual({});
  });
});
