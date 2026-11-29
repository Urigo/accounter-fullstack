import { useCallback, useMemo } from 'react';
import { useLocation } from 'react-router-dom';

type UseUrlQuery = {
  query: URLSearchParams;
  queryString: () => string;
  get: (key: string) => string | null;
  set: (key: string, value?: string | null) => void;
};

export function useUrlQuery(): UseUrlQuery {
  const { search } = useLocation();

  const query = useMemo(() => new URLSearchParams(search), [search]);

  const updateUrl = useCallback((params: URLSearchParams) => {
    if (window.history.pushState) {
      const search = params.keys().next().done ? '' : `?${params.toString()}`;
      const newurl =
        window.location.protocol + '//' + window.location.host + window.location.pathname + search;
      window.history.pushState({ path: newurl }, '', newurl);
    }
  }, []);

  return {
    query,
    queryString: (): string => query.toString(),
    get: (key: string): string | null => query?.get(key),
    set: (key: string, value?: string | null): void => {
      // pushState doesn't notify the router, so `query` can miss params another component wrote
      // since the last navigation. Build the new URL from the live one so they are kept, and
      // update `query` too so this instance's `get` sees the change.
      const current = new URLSearchParams(window.location.search);
      for (const params of [query, current]) {
        if (value == null) {
          params.delete(key);
        } else {
          params.set(key, value);
        }
      }
      updateUrl(current);
    },
  };
}
