import { useCallback, useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { format } from 'date-fns';
import { graphql } from 'react-relay';
import type { RowSelectionState } from '@tanstack/react-table';
import { ChargeFilterType, type VatReportFilter } from '../../../gql/graphql.js';
import { useUrlQuery } from '../../../hooks/use-url-query.js';
import { FiltersContext } from '../../../providers/filters-context.js';
import { UserContext } from '../../../providers/user-provider.js';
import type { VatMonthlyReportQuery } from '../../../relay/__generated__/VatMonthlyReportQuery.graphql.js';
import { RelayChargeHooksProvider } from '../../../relay/mutations/relay-charge-hooks.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { MergeChargesButton } from '../../common/index.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { LoadingOverlay } from '../../ui/overlay.js';
import { BusinessTripsTable } from './business-trips-table.js';
import { ExpensesTable } from './expenses-section/expenses-table.js';
import { IncomeTable } from './income-section/income-table.js';
import { MiscTable } from './misc-table.js';
import { MissingInfoTable } from './missing-info-table.js';
import { PCNGenerator } from './pcn-generator.js';
import { ReportSummary } from './report-summary.js';
import { readVatReportFilter, VAT_REPORT_FILTER_PARAM, vatReportVariables } from './utils.js';
import { VatMonthlyReportFilter } from './vat-monthly-report-filters.js';

/**
 * The page's one query. Each part of the page declares what it reads in a fragment of its own; the
 * route loader starts this query with the same variables (`vatReportVariables`).
 */
export const vatMonthlyReportQuery = graphql`
  query VatMonthlyReportQuery($filters: VatReportFilter!) {
    vatReport(filters: $filters) {
      ...ReportSummary_report
      ...IncomeTable_report
      ...ExpensesTable_report
      ...MissingInfoTable_report
      ...BusinessTripsTable_report
      ...MiscTable_report
    }
  }
`;

/**
 * The VAT monthly report. It reads and saves through Relay alone: the report and its lists from the
 * store, and every edit its rows, its header and its batch actions make through the Relay charge
 * hooks (`RelayChargeHooksProvider`), whose payloads update the store.
 */
export const VatMonthlyReport = (): ReactElement => (
  <RelayChargeHooksProvider>
    <VatMonthlyReportScreen />
  </RelayChargeHooksProvider>
);

const VatMonthlyReportScreen = (): ReactElement => {
  const { get } = useUrlQuery();
  const { setFiltersContext } = useContext(FiltersContext);
  const { userContext } = useContext(UserContext);
  const [filter, setFilter] = useState<VatReportFilter>(() =>
    readVatReportFilter(get(VAT_REPORT_FILTER_PARAM), userContext?.context.adminBusinessId),
  );
  // Single selection source of truth, shared by every table so charges picked in one take part in
  // actions across them (merge). Keyed by charge id.
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});

  // The admin business, once the user context is in, when the filter has none.
  useEffect(() => {
    if (!filter.financialEntityId && userContext?.context.adminBusinessId) {
      setFilter({ ...filter, financialEntityId: userContext.context.adminBusinessId });
    }
  }, [filter, userContext?.context.adminBusinessId]);

  const variables = useMemo(() => vatReportVariables(filter), [filter]);
  // The report on screen stays while another month or business loads.
  const [{ data, fetching }, refetch] = useSectionQuery<VatMonthlyReportQuery>(
    vatMonthlyReportQuery,
    variables,
    { pause: !filter.financialEntityId, keepPreviousData: true },
  );
  const refetchReport = useCallback(() => void refetch(), [refetch]);

  const selectedChargeIds = useMemo(
    () => Object.entries(rowSelection).flatMap(([id, selected]) => (selected ? [id] : [])),
    [rowSelection],
  );

  // The selection as a set, for the income and expenses tables' merge toggles.
  const mergeSelectedChargesSet = useMemo(() => new Set(selectedChargeIds), [selectedChargeIds]);

  const toggleMergeCharge = useCallback((chargeId: string) => {
    setRowSelection(old => {
      const next = { ...old };
      if (next[chargeId]) {
        delete next[chargeId];
      } else {
        next[chargeId] = true;
      }
      return next;
    });
  }, []);

  // After a merge the charges merged away are gone, and the report's lists change: read it again.
  const onResetMerge = useCallback((): void => {
    setRowSelection({});
    refetchReport();
  }, [refetchReport]);

  useEffect(() => {
    // The header renders outside the page, so it gets the store and the Relay hooks of its own.
    setFiltersContext(
      <RelayChargeHooksProvider>
        <div className="flex flex-row gap-2">
          <PCNGenerator filter={filter} isLoading={fetching} />
          <VatMonthlyReportFilter filter={{ ...filter }} setFilter={setFilter} />
          <MergeChargesButton
            selected={selectedChargeIds.map(id => ({
              id,
              onChange: (): void => {
                return;
              },
            }))}
            resetMergeList={onResetMerge}
          />
        </div>
      </RelayChargeHooksProvider>,
    );
  }, [filter, fetching, setFiltersContext, setFilter, selectedChargeIds, onResetMerge]);

  const report = data?.vatReport;
  const sectionProps = {
    rowSelection,
    onRowSelectionChange: setRowSelection,
    onReportChanged: refetchReport,
  };

  return (
    <PageLayout
      title={`VAT Monthly Report${filter.monthDate ? `, ${format(new Date(filter.monthDate), 'MMMM yyyy')}` : ''}`}
    >
      {report ? (
        <div className="relative min-h-screen">
          <LoadingOverlay visible={fetching} blur={1} />
          <div className="space-y-4">
            <ReportSummary data={report} />

            {filter.chargesType !== ChargeFilterType.Expense && (
              <IncomeTable
                data={report}
                toggleMergeCharge={toggleMergeCharge}
                mergeSelectedCharges={mergeSelectedChargesSet}
                onReportChanged={refetchReport}
              />
            )}

            {filter.chargesType !== ChargeFilterType.Income && (
              <ExpensesTable
                data={report}
                toggleMergeCharge={toggleMergeCharge}
                mergeSelectedCharges={mergeSelectedChargesSet}
                onReportChanged={refetchReport}
              />
            )}

            <MissingInfoTable data={report} {...sectionProps} />

            <BusinessTripsTable data={report} {...sectionProps} />

            <MiscTable data={report} {...sectionProps} />
          </div>
        </div>
      ) : (
        fetching && <AccounterBarSpinner className="self-center" />
      )}
    </PageLayout>
  );
};
