/**
 * The tab an entity detail page shows for a `?tab=` value: the requested tab when the page has it
 * enabled, else `defaultTab`, else (when the default is disabled too) the first enabled tab.
 *
 * `EntityPageLayout` and the detail routes' breadcrumbs both resolve the tab through this, so the
 * breadcrumb names the tab that is actually open.
 */
export function resolveEntityTab<T extends string>(
  requested: string | null,
  enabledTabs: readonly T[],
  defaultTab: T,
): T {
  const requestedTab = enabledTabs.find(tab => tab === requested);
  if (requestedTab !== undefined) {
    return requestedTab;
  }
  return enabledTabs.includes(defaultTab) ? defaultTab : (enabledTabs[0] ?? defaultTab);
}
