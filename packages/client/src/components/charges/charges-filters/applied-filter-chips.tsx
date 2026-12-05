import { useContext, useMemo, type ReactElement } from 'react';
import { normalizeFilter } from '@/router/routes.js';
import type { ChargeFilter } from '../../../gql/graphql.js';
import { UserContext } from '../../../providers/user-provider.js';
import { accountantApprovalOptions } from '../../common/inputs/update-accountant-status.js';
import { buildChips, FilterChipList, type ChipLabelSources } from './active-filter-chips.js';
import {
  buildDefaultFormValues,
  buildEmptyFormValues,
  chargeTypeNameOptions,
} from './constants.js';
import { filterToFormValues, formValuesToFilter } from './schema.js';
import { useEntitiesData } from './sections/entities-section.js';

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
  const data = useEntitiesData();
  const sources = useMemo<ChipLabelSources>(
    () => ({
      owners: data.owners,
      businesses: data.financialEntities,
      financialAccounts: data.financialAccounts,
      tags: data.tags,
      businessTrips: data.businessTrips,
      chargeTypes: chargeTypeNameOptions,
      accountantStatus: Object.values(accountantApprovalOptions),
    }),
    [data],
  );

  const chips = useMemo(() => {
    const values = filterToFormValues(filter, buildEmptyFormValues());
    return buildChips(values, sources, (field, value) =>
      setFilter(normalizeFilter(formValuesToFilter({ ...values, [field]: value }))),
    );
  }, [filter, sources, setFilter]);

  const adminBusinessId = userContext?.context.adminBusinessId;
  return (
    <FilterChipList
      chips={chips}
      clearLabel="Reset"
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
