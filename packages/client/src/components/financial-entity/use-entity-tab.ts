import { useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

const TAB_PARAM = 'tab';

/**
 * Tab state of an entity detail page, kept in the `?tab=` search param so a tab is linkable.
 *
 * A missing, unknown or disallowed tab resolves to `defaultTab` without rewriting the URL.
 * `setTab` only touches `tab`: other search params and the pathname are kept, so the screen's
 * loader is not revalidated, and it pushes a history entry. Asking again for the tab already asked for
 * does nothing: the router treats a navigation to the URL it is on as a reload, and runs the
 * screen's loader again.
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

  // The tab last navigated to. A click hands the tab to `setTab` twice (Radix tabs activate on
  // pointer down and again on focus), and the router renders the new URL in a transition, so the
  // second call can come before `activeTab` has changed: the screen's state cannot tell it apart.
  const lastTab = useRef<string | null>(requestedTab);
  useEffect(() => {
    lastTab.current = requestedTab;
  }, [requestedTab]);

  const setTab = useCallback(
    (tab: T) => {
      if (lastTab.current === tab) {
        return;
      }
      lastTab.current = tab;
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
