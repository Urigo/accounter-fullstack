import { useCallback } from 'react';
import { useRevalidator } from 'react-router-dom';

interface Options {
  /** Whether the screen renders what its route's loader fetched. */
  hasLoaderData: boolean;
  /** The screen's own urql refetch, used when there is no loader data. */
  refetch: (options: { requestPolicy: 'network-only' }) => void;
}

/**
 * How an entity screen (business, tax category) reloads its data after a save.
 *
 * With loader data, the loader is the source of truth: re-run it so the screen shows what was just
 * saved. The screen's urql query is paused then, so refetching it would update a result nobody
 * renders. (The loader's urql client has no document cache, so re-running it always reaches the
 * network.) Without loader data, the urql query is the source, and is refetched past its cache.
 */
export function useEntityScreenRefresh({ hasLoaderData, refetch }: Options): () => Promise<void> {
  const { revalidate } = useRevalidator();

  return useCallback(async (): Promise<void> => {
    if (hasLoaderData) {
      await revalidate();
      return;
    }
    refetch({ requestPolicy: 'network-only' });
  }, [hasLoaderData, revalidate, refetch]);
}
