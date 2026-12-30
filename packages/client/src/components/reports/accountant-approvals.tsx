import { useContext, useEffect, useMemo, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { ChargeSortByField, type ChargeFilter } from '../../gql/graphql.js';
import { isObjectEmpty } from '../../helpers/form.js';
import { t } from '../../i18n/index.js';
import { FiltersContext } from '../../providers/filters-context.js';
import { UserContext } from '../../providers/user-context.js';
import type { AccountantApprovalsQuery } from '../../relay/__generated__/AccountantApprovalsQuery.graphql.js';
import { useSectionQuery } from '../../relay/section-query.js';
import { ChargesFilters, useChargesFilter } from '../charges/charges-filters/index.js';
import { PageLayout } from '../layout/page-layout.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { SegmentedProgress } from '../ui/segmented-progress.js';

const accountantApprovalsQuery = graphql`
  query AccountantApprovalsQuery($page: Int, $limit: Int, $filters: ChargeFilter) {
    allCharges(page: $page, limit: $limit, filters: $filters) {
      nodes {
        id
        accountantApproval
      }
    }
  }
`;

export const AccountantApprovals = (): ReactElement => {
  const { setFiltersContext } = useContext(FiltersContext);
  const { userContext } = useContext(UserContext);
  const [appliedFilter, setFilter] = useChargesFilter();
  const adminBusinessId = userContext?.context.adminBusinessId;
  // With no filter in the URL, show the admin business's charges. Kept out of the URL until the
  // user applies something, so opening the page doesn't add a history entry.
  const filter = useMemo<ChargeFilter>(
    () =>
      isObjectEmpty(appliedFilter)
        ? {
            ...(adminBusinessId ? { byOwners: [adminBusinessId] } : {}),
            sortBy: { field: ChargeSortByField.Date, asc: false },
          }
        : appliedFilter,
    [appliedFilter, adminBusinessId],
  );

  const [{ data, fetching }] = useSectionQuery<AccountantApprovalsQuery>(
    accountantApprovalsQuery,
    {
      filters: filter,
      page: 0,
      limit: 999_999,
    },
    { keepPreviousData: true },
  );

  const charges = data?.allCharges?.nodes.length ?? 0;
  let approved = 0;
  let pending = 0;
  let Unapproved = 0;
  data?.allCharges?.nodes.map(charge => {
    switch (charge.accountantApproval) {
      case 'APPROVED':
        approved += 1;
        break;
      case 'PENDING':
        pending += 1;
        break;
      case 'UNAPPROVED':
        Unapproved += 1;
        break;
    }
  });
  const approvalRate = (100 * approved) / charges;
  const pendingRate = (100 * pending) / charges;
  const UnapprovedRate = (100 * Unapproved) / charges;

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-x-5">
        <ChargesFilters
          filter={filter}
          setFilter={setFilter}
          activePage={0}
          setPage={() => {}}
          totalPages={1}
        />
      </div>,
    );
  }, [data, fetching, filter, setFiltersContext, setFilter]);

  return (
    <PageLayout title={t('Accountant Approvals Status')}>
      {fetching ? (
        <AccounterBarSpinner className="self-center" />
      ) : (
        <div className="mx-10 mt-5 flex flex-col gap-5">
          {t('Total charges: {count}', { count: charges })}
          <SegmentedProgress
            segments={[
              {
                id: 'approved',
                value: approvalRate,
                className: 'bg-green-500',
                label: `${approvalRate.toFixed(1)}% (${approved})`,
              },
              {
                id: 'pending',
                value: pendingRate,
                className: 'bg-orange-500',
                label: `${pendingRate.toFixed(1)}% (${pending})`,
              },
              {
                id: 'unapproved',
                value: UnapprovedRate,
                className: 'bg-red-500',
                label: `${UnapprovedRate.toFixed(1)}% (${Unapproved})`,
              },
            ]}
          />
        </div>
      )}
    </PageLayout>
  );
};
