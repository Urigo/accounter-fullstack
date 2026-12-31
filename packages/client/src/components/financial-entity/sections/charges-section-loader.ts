import { lazy } from 'react';

/**
 * The Charges tab, loaded on its own: it brings the All Charges list and its table (about half a
 * megabyte), which the page's other tabs never use. This module is all the page imports of it.
 */
export function loadEntityChargesSection() {
  return import('./charges-section.js');
}

/**
 * The tab's prefetch: its code, then its first charges (`prefetchEntityChargesSection`), so a
 * click finds both ready.
 */
export function prefetchEntityChargesTab(
  entityId: string,
  adminBusinessId: string | undefined,
): Promise<void> {
  return loadEntityChargesSection().then(module => {
    return module.prefetchEntityChargesSection(entityId, adminBusinessId) ?? undefined;
  });
}

/** The section itself, rendered inside a `Suspense` while its code loads. */
export const LazyEntityChargesSection = lazy(() =>
  loadEntityChargesSection().then(module => ({ default: module.EntityChargesSection })),
);
