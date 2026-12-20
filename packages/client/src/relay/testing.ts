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
