import { getRequest, type GraphQLTaggedNode } from 'relay-runtime';

/**
 * For unit tests of a component that reads a Relay fragment.
 *
 * A test mocks `useFragment` to hand back what it is given:
 *
 *   vi.mock('react-relay', async importOriginal => ({
 *     ...(await importOriginal<typeof import('react-relay')>()),
 *     useFragment: (_fragment: unknown, key: unknown) => key,
 *   }));
 *
 * and passes the fragment's data, typed as its key, with `fragmentKey`. The component then reads
 * that data as it would read the store. Tests that need the store itself (a refetch, an update
 * after a save) use a real environment instead, as `section-query.test.tsx` does.
 */
export function fragmentKey<TKey>(data: object): TKey {
  return data as unknown as TKey;
}

/** What a mocked `useSectionQuery` or `useFormQuery` is told: the query by its name, as sent. */
export type MockedQueryOptions = {
  query: string;
  variables: Record<string, unknown>;
  pause?: boolean;
};

/**
 * Stands in for `useSectionQuery` in a test: `mock` gets one object with the query's name, its
 * variables and the options, and returns `[result, refetch]`.
 *
 *   vi.mock('…/relay/section-query.js', async importOriginal => ({
 *     ...(await importOriginal<object>()),
 *     useSectionQuery: (await import('…/relay/testing.js')).mockedSectionQuery(useQueryMock),
 *   }));
 */
export function mockedSectionQuery<TResult>(mock: (options: MockedQueryOptions) => TResult) {
  return (query: GraphQLTaggedNode, variables: Record<string, unknown>, options?: object) =>
    mock({ query: getRequest(query).params.name, variables, ...options });
}

/** The same for `useFormQuery`, whose result is the first thing `mock` returns. */
export function mockedFormQuery(mock: (options: MockedQueryOptions) => unknown) {
  const read = mockedSectionQuery(mock);
  return (...args: Parameters<typeof read>) => (read(...args) as readonly unknown[])[0];
}
