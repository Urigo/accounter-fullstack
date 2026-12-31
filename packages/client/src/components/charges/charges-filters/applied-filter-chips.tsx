import { useContext, useMemo, type ReactElement } from 'react';
import { normalizeFilter } from '@/router/routes.js';
import type { ChargeFilter } from '../../../gql/graphql.js';
import { useGetAdminBusinesses } from '../../../hooks/use-get-admin-businesses.js';
import { useGetBusinessTrips } from '../../../hooks/use-get-business-trips.js';
import { useGetFinancialAccounts } from '../../../hooks/use-get-financial-accounts.js';
import { useGetFinancialEntities } from '../../../hooks/use-get-financial-entities.js';
import { useGetTags } from '../../../hooks/use-get-tags.js';
import { t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/user-context.js';
import { accountantApprovalOptions } from '../../common/inputs/update-accountant-status.js';
import { buildChips, FilterChipList, type ChipLabelSources } from './active-filter-chips.js';
import {
  buildDefaultFormValues,
  buildEmptyFormValues,
  chargeTypeNameOptions,
} from './constants.js';
import { filterToFormValues, formValuesToFilter } from './schema.js';

/**
 * The applied filter as removable chips, outside the filters dialog. Removing a chip applies the
 * filter without it at once; "Reset" goes back to the filter a fresh visit starts with.
 */
export function AppliedFilterChips({
  filter,
  setFilter,
  withDefaultDateRange = true,
}: {
  filter: ChargeFilter;
  setFilter: (filter: ChargeFilter) => void;
  withDefaultDateRange?: boolean;
}): ReactElement | null {
  const { userContext } = useContext(UserContext);
  const values = useMemo(() => filterToFormValues(filter, buildEmptyFormValues()), [filter]);

  // A chip names the entities its filter holds, so each list is loaded only while the filter
  // refers to it: the default filter needs the owners alone, and the counterparties, the largest
  // list by far, are loaded only for a counterparty filter.
  const has = (...lists: (string[] | undefined)[]): boolean =>
    lists.some(list => (list?.length ?? 0) > 0);
  // The owners are usually the user's own businesses, whose names the user context already has.
  const memberOwners = useMemo(
    () =>
      (userContext?.context.memberships ?? []).flatMap(membership =>
        membership.businessName
          ? [{ value: membership.businessId, label: membership.businessName }]
          : [],
      ),
    [userContext],
  );
  const { selectableAdminBusinesses: adminBusinesses } = useGetAdminBusinesses({
    pause: !(values.byOwners ?? []).some(id => !memberOwners.some(owner => owner.value === id)),
  });
  const owners = adminBusinesses.length > 0 ? adminBusinesses : memberOwners;
  const { selectableFinancialEntities: businesses } = useGetFinancialEntities({
    pause: !has(values.byBusinesses, values.excludedBusinesses),
  });
  const { selectableFinancialAccounts: financialAccounts } = useGetFinancialAccounts({
    pause: !has(values.byFinancialAccounts, values.excludedFinancialAccounts),
  });
  const { selectableTags: tags } = useGetTags({ pause: !has(values.byTags, values.excludedTags) });
  const { selectableBusinessTrips: businessTrips, selectableTravellers: tripTravellers } =
    useGetBusinessTrips({ pause: !has(values.byBusinessTrips, values.byTripTravellers) });

  const sources = useMemo<ChipLabelSources>(
    () => ({
      owners,
      businesses,
      financialAccounts,
      tags,
      businessTrips,
      tripTravellers,
      chargeTypes: chargeTypeNameOptions,
      accountantStatus: Object.values(accountantApprovalOptions),
    }),
    [owners, businesses, financialAccounts, tags, businessTrips, tripTravellers],
  );

  const chips = useMemo(
    () =>
      buildChips(values, sources, (field, value) =>
        setFilter(normalizeFilter(formValuesToFilter({ ...values, [field]: value }))),
      ),
    [values, sources, setFilter],
  );

  const adminBusinessId = userContext?.context.adminBusinessId;
  return (
    <FilterChipList
      chips={chips}
      clearLabel={t('Reset')}
      onClearAll={(): void =>
        setFilter(
          normalizeFilter(
            formValuesToFilter(buildDefaultFormValues({ adminBusinessId, withDefaultDateRange })),
          ),
        )
      }
    />
  );
}
