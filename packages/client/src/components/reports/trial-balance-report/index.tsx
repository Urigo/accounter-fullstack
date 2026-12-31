import { useContext, useEffect, useState, type ReactElement } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { graphql } from 'react-relay';
import { useUrlQuery } from '../../../hooks/use-url-query.js';
import { t } from '../../../i18n/index.js';
import { FiltersContext } from '../../../providers/filters-context.js';
import type { TrialBalanceReportQuery } from '../../../relay/__generated__/TrialBalanceReportQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { Tooltip } from '../../common/index.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import { useFilterWithOwners } from './report-owners.js';
import { isYearStart } from './trial-balance-groups.js';
import { TrialBalanceReportFilters } from './trial-balance-report-filters.js';
import { TrialBalanceTable } from './trial-balance-table.js';

const trialBalanceReportQuery = graphql`
  query TrialBalanceReportQuery($filters: BusinessTransactionsFilter) {
    businessTransactionsSumFromLedgerRecords(filters: $filters) {
      ...TrialBalanceTable_sums @alias(as: "sums")
    }
  }
`;

export const TrialBalanceReport = (): ReactElement => (
  <RelayProvider>
    <TrialBalanceReportScreen />
  </RelayProvider>
);

const TrialBalanceReportScreen = (): ReactElement => {
  const [isAllOpened, setIsAllOpened] = useState(false);
  const { get } = useUrlQuery();
  const { setFiltersContext } = useContext(FiltersContext);
  const [filter, setFilter] = useState<TrialBalanceReportFilters>(
    get('trialBalanceReportFilters')
      ? (JSON.parse(
          decodeURIComponent(get('trialBalanceReportFilters') as string),
        ) as TrialBalanceReportFilters)
      : {},
  );
  const reportFilter = useFilterWithOwners(filter);
  const [{ data, fetching }] = useSectionQuery<TrialBalanceReportQuery>(
    trialBalanceReportQuery,
    {
      filters: {
        fromDate: reportFilter.fromDate,
        toDate: reportFilter.toDate,
        ownerIds: reportFilter.ownerIds,
        businessIDs: reportFilter.businessIDs,
        includeOpeningBalances: isYearStart(reportFilter.fromDate),
        afterIncomeTransfer: !!reportFilter.afterIncomeTransfer,
      },
    },
    { keepPreviousData: true },
  );
  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-2">
        <Tooltip content={t('Expand all accounts')}>
          <Button
            variant="outline"
            size="icon"
            className="size-7.5"
            onClick={(): void => setIsAllOpened(i => !i)}
          >
            {isAllOpened ? <ChevronUp className="size-5" /> : <ChevronDown className="size-5" />}
          </Button>
        </Tooltip>
        <TrialBalanceReportFilters filter={filter} setFilter={setFilter} />
      </div>,
    );
  }, [filter, isAllOpened, setFiltersContext]);

  // Null when the server answered with an error of its own.
  const sums = data?.businessTransactionsSumFromLedgerRecords.sums;

  return (
    <PageLayout
      title={t('Trial Balance Report')}
      description={t('Trial balance report for all businesses')}
    >
      {fetching || !sums ? (
        <AccounterBarSpinner className="self-center" />
      ) : (
        <TrialBalanceTable data={sums} filter={reportFilter} isAllOpened={isAllOpened} />
      )}
    </PageLayout>
  );
};
