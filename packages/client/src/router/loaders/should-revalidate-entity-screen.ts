import type { ShouldRevalidateFunction } from 'react-router-dom';

/**
 * Reload rule for an entity detail screen (business, tax category) whose loader fetches the entity
 * by the id in the path.
 *
 * React Router re-runs a loader whenever the URL changes, search string included. The screen keeps
 * its tab in `?tab=`, so every tab click would re-fetch the whole entity for nothing: the data
 * depends on the path alone. When only the search string changes on the same path, skip the reload.
 *
 * Everything else follows React Router's default, so the loader still runs when the path changes,
 * after a submitted action, and on `useRevalidator().revalidate()` (which navigates to the same
 * URL). A screen refreshes its data after a save by calling that.
 */
export const shouldRevalidateEntityScreen: ShouldRevalidateFunction = ({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
}) => {
  if (currentUrl.pathname === nextUrl.pathname && currentUrl.search !== nextUrl.search) {
    return false;
  }
  return defaultShouldRevalidate;
};
