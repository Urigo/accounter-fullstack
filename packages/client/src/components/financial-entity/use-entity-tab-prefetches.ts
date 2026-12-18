import { useContext } from 'react';
import { useSearchParams } from 'react-router-dom';
import { prefetchBusinessYearRange } from '@/hooks/use-business-year-range.js';
import { UserContext } from '@/providers/user-provider.js';
import { prefetchBalanceSection } from './sections/balance-section.js';
import { prefetchEntityChargesTab } from './sections/charges-section-loader.js';
import { prefetchLedgerSection } from './sections/ledger-section.js';
import { entityYearRangeFromUrl, type EntityYear } from './use-entity-year.js';
import { useOwnerScopeIds } from './use-owner-scope-ids.js';
import { prefetchAll, type TabPrefetch } from './use-prefetch-tabs.js';

/**
 * The prefetches of the tabs a business and a tax category share: each fetches what its section
 * will read when it opens now, with the year in the URL (`defaultYear` without one).
 */
export function useEntityTabPrefetches(
  entityId: string,
  defaultYear: EntityYear,
): { charges: TabPrefetch; ledger: TabPrefetch; balance: TabPrefetch } {
  const { userContext } = useContext(UserContext);
  const adminBusinessId = userContext?.context.adminBusinessId;
  const ownerIds = useOwnerScopeIds();
  const [searchParams] = useSearchParams();
  const range = (): ReturnType<typeof entityYearRangeFromUrl> =>
    entityYearRangeFromUrl(searchParams, defaultYear);

  return {
    charges: () => prefetchEntityChargesTab(entityId, adminBusinessId),
    // Both tabs also show the year picker, whose bounds are the business's years.
    ledger: () =>
      prefetchAll(
        prefetchLedgerSection(entityId, ownerIds, range()),
        prefetchBusinessYearRange(userContext?.context),
      ),
    balance: () =>
      prefetchAll(
        prefetchBalanceSection(entityId, ownerIds, range()),
        prefetchBusinessYearRange(userContext?.context),
      ),
  };
}
