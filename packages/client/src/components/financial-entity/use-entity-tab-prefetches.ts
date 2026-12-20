import { useContext } from 'react';
import { useSearchParams } from 'react-router-dom';
import { prefetchBusinessYearRange } from '@/hooks/use-business-year-range.js';
import { UserContext, type UserInfo } from '@/providers/user-provider.js';
import { prefetchBalanceSection } from './sections/balance-section.js';
import { prefetchEntityChargesTab } from './sections/charges-section-loader.js';
import { prefetchLedgerSection } from './sections/ledger-section.js';
import { entityYearRangeFromUrl, type EntityYear } from './use-entity-year.js';
import { prefetchAll, type TabPrefetch } from './use-prefetch-tabs.js';

export interface EntityTabPrefetches {
  charges: TabPrefetch;
  ledger: TabPrefetch;
  balance: TabPrefetch;
}

/**
 * The prefetches of the tabs a business and a tax category share: each fetches what its section
 * will read when it opens, with the year in `searchParams` (`defaultYear` without one). Outside
 * React, for a route loader; components use {@link useEntityTabPrefetches}.
 */
export function entityTabPrefetches(
  entityId: string,
  defaultYear: EntityYear,
  searchParams: URLSearchParams,
  context: UserInfo['context'] | undefined,
): EntityTabPrefetches {
  // The sections' owner filter, as useOwnerScopeIds reads it: the read scope, or none for an
  // empty one.
  const activeReadScope = context?.activeReadScope;
  const ownerIds = activeReadScope?.length ? activeReadScope : undefined;
  const range = (): ReturnType<typeof entityYearRangeFromUrl> =>
    entityYearRangeFromUrl(searchParams, defaultYear);

  return {
    charges: () => prefetchEntityChargesTab(entityId, context?.adminBusinessId),
    // Both tabs also show the year picker, whose bounds are the business's years.
    ledger: () =>
      prefetchAll(
        prefetchLedgerSection(entityId, ownerIds, range()),
        prefetchBusinessYearRange(context),
      ),
    balance: () =>
      prefetchAll(
        prefetchBalanceSection(entityId, ownerIds, range()),
        prefetchBusinessYearRange(context),
      ),
  };
}

/**
 * {@link entityTabPrefetches} for the signed-in user and the page's search params: each tab
 * fetches what its section will read when it opens now.
 */
export function useEntityTabPrefetches(
  entityId: string,
  defaultYear: EntityYear,
): EntityTabPrefetches {
  const { userContext } = useContext(UserContext);
  const [searchParams] = useSearchParams();
  return entityTabPrefetches(entityId, defaultYear, searchParams, userContext?.context);
}
