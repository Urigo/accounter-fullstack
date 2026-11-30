import type { ShouldRevalidateFunction } from 'react-router-dom';

/**
 * Reload rule for an entity detail screen (business, tax category) whose loader fetches the entity
 * by the id in the path.
 *
 * React Router re-runs a loader whenever the URL changes, search string included. The screen keeps
 * its tab in `?tab=`, so every tab click would re-fetch the whole entity for nothing: the data
 * depends on the path alone. When only the search string changes on the same path, skip the reload.
 *
 * Everything else follows React Router's default:
 * - A path change reloads.
 * - A form submission (`formMethod`) or an action result (`actionResult`) is a mutation, so the
 *   default applies even if the same navigation also changed the search string.
 * - `useRevalidator().revalidate()` re-runs the loaders without navigating, so the current and next
 *   URL are equal and the default applies. A screen refreshes its data after a save by calling it.
 *
 * Because the loader no longer re-runs on tab clicks, a section that saves must ask for a refresh
 * itself, or its tab will re-seed from stale loader data the next time it mounts.
 */
export const shouldRevalidateEntityScreen: ShouldRevalidateFunction = ({
  currentUrl,
  nextUrl,
  formMethod,
  actionResult,
  defaultShouldRevalidate,
}) => {
  if (formMethod || actionResult !== undefined) {
    return defaultShouldRevalidate;
  }
  if (currentUrl.pathname === nextUrl.pathname && currentUrl.search !== nextUrl.search) {
    return false;
  }
  return defaultShouldRevalidate;
};
