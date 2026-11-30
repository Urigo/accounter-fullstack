import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

const TAB_PARAM = 'tab';

/**
 * Tab state of an entity detail page, kept in the `?tab=` search param so a tab is linkable.
 *
 * A missing, unknown or disallowed tab resolves to `defaultTab` without rewriting the URL.
 * `setTab` only touches `tab`: other search params and the pathname are kept, so the screen's
 * loader is not revalidated, and it pushes a history entry.
 *
 * `defaultTab` must be one of `allowedTabs`. `setTab` changes identity whenever the search params
 * change, so don't use it as a stable dependency of an effect.
 */
export function useEntityTab<T extends string>(
  allowedTabs: readonly T[],
  defaultTab: T,
): [activeTab: T, setTab: (tab: T) => void] {
  const [searchParams, setSearchParams] = useSearchParams();

  const requestedTab = searchParams.get(TAB_PARAM);
  const activeTab = allowedTabs.find(tab => tab === requestedTab) ?? defaultTab;

  const setTab = useCallback(
    (tab: T) => {
      setSearchParams(current => {
        const next = new URLSearchParams(current);
        next.set(TAB_PARAM, tab);
        return next;
      });
    },
    [setSearchParams],
  );

  return [activeTab, setTab];
}
