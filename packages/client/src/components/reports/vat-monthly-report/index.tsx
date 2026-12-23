import { useCallback, useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import type { RowSelectionState } from '@tanstack/react-table';
import { ChargeFilterType } from '../../../gql/graphql.js';
import { formatMonthYear } from '../../../helpers/dates.js';
import { t } from '../../../i18n/index.js';
import { FiltersContext } from '../../../providers/filters-context.js';
import { UserContext } from '../../../providers/user-provider.js';
import type {
  VatMonthlyReportQuery,
  VatReportFilter,
} from '../../../relay/__generated__/VatMonthlyReportQuery.graphql.js';
import { RelayChargeHooksProvider } from '../../../relay/mutations/relay-charge-hooks.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../relay/section-query.js';
import { rememberedUserContext } from '../../../router/loaders/root-loader.js';
import { MergeChargesButton } from '../../common/index.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { LoadingOverlay } from '../../ui/overlay.js';
import { BusinessTripsTable } from './business-trips-table.js';
import { ChargeSidePanel } from './charge-side-panel.js';
import { FilingStatus } from './filing-status.js';
import { MiscTable } from './misc-table.js';
import { MissingInfoTable } from './missing-info-table.js';
import { MonthComparison } from './month-comparison.js';
import { MonthSwitcher } from './month-switcher.js';
import { RecordsTable } from './records-section/records-table.js';
import { ReportSummary } from './report-summary.js';
import { ReportToolbar } from './report-toolbar.js';
import {
  readVatReportFilterFromUrl,
  vatReportHref,
  vatReportVariables,
  type VatReportRowFilter,
} from './utils.js';
import { VatMonthlyReportFilter } from './vat-monthly-report-filters.js';

/**
 * The page's query: the summary, the records and the charges to fix. Each part of the page declares
 * what it reads in a fragment of its own; the route loader starts this query with the same
 * variables (`vatReportVariables`). Business trips and the other charges are left out: each is
 * fetched when its section opens.
 */
export const vatMonthlyReportQuery = graphql`
  query VatMonthlyReportQuery($filters: VatReportFilter!) {
    vatReport(filters: $filters) {
      missingInfo {
        id
      }
      ...ReportSummary_report
      ...MonthComparison_report
      income {
        ...RecordsTable_records
      }
      expenses {
        ...RecordsTable_records
      }
      ...MissingInfoTable_report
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

const NO_ROW_FILTER: VatReportRowFilter = { search: '', onlyNotApproved: false };

const prefetchReport = (filter: VatReportFilter): void => {
  void prefetchSectionQuery<VatMonthlyReportQuery>(
    vatMonthlyReportQuery,
    vatReportVariables(filter),
  );
};

const VatMonthlyReportScreen = (): ReactElement => {
  const { month } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { setFiltersContext } = useContext(FiltersContext);
  const { userContext } = useContext(UserContext);
  // The business the route loader used: the remembered one until the user context is read.
  const adminBusinessId =
    userContext?.context.adminBusinessId ?? rememberedUserContext()?.adminBusinessId;
  const filter = useMemo(
    () => readVatReportFilterFromUrl(month, searchParams, adminBusinessId),
    [month, searchParams, adminBusinessId],
  );
  const setFilter = useCallback(
    (next: VatReportFilter) => navigate(vatReportHref(next, adminBusinessId)),
    [navigate, adminBusinessId],
  );
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [rowFilter, setRowFilter] = useState<VatReportRowFilter>(NO_ROW_FILTER);

  const variables = useMemo(() => vatReportVariables(filter), [filter]);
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

  const onResetMerge = useCallback((): void => {
    setRowSelection({});
    refetchReport();
  }, [refetchReport]);

  useEffect(() => {
    setFiltersContext(
      <RelayChargeHooksProvider>
        <div className="flex flex-row items-center gap-2">
          <MonthSwitcher
            filter={filter}
            adminBusinessId={adminBusinessId}
            prefetchReport={prefetchReport}
          />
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
  }, [filter, adminBusinessId, setFiltersContext, setFilter, selectedChargeIds, onResetMerge]);

  const report = data?.vatReport;
  const sectionProps = {
    rowSelection,
    onRowSelectionChange: setRowSelection,
    onReportChanged: refetchReport,
    rowFilter,
  };

  return (
    <PageLayout
      title={
        filter.monthDate
          ? t('VAT Monthly Report, {month}', {
              month: formatMonthYear(new Date(filter.monthDate), 'long'),
            })
          : t('VAT Monthly Report')
      }
    >
      {report ? (
        <ChargeSidePanel onReportChanged={refetchReport}>
          <div className="relative min-h-screen">
            <LoadingOverlay visible={fetching} blur={1} />
            <div className="space-y-4">
              <FilingStatus
                toFix={report.missingInfo.length}
                filter={filter}
                isLoading={fetching}
              />

              <ReportSummary data={report} />

              <MonthComparison data={report} filter={filter} />

              <ReportToolbar value={rowFilter} onChange={setRowFilter} />

              <MissingInfoTable data={report} {...sectionProps} />

              {filter.chargesType !== ChargeFilterType.Expense && (
                <RecordsTable
                  side="income"
                  records={report.income}
                  toggleMergeCharge={toggleMergeCharge}
                  mergeSelectedCharges={mergeSelectedChargesSet}
                  rowFilter={rowFilter}
                  onReportChanged={refetchReport}
                />
              )}

              {filter.chargesType !== ChargeFilterType.Income && (
                <RecordsTable
                  side="expenses"
                  records={report.expenses}
                  toggleMergeCharge={toggleMergeCharge}
                  mergeSelectedCharges={mergeSelectedChargesSet}
                  rowFilter={rowFilter}
                  onReportChanged={refetchReport}
                />
              )}

              <BusinessTripsTable filter={filter} {...sectionProps} />

              <MiscTable filter={filter} {...sectionProps} />
            </div>
          </div>
        </ChargeSidePanel>
      ) : (
        fetching && <AccounterBarSpinner className="self-center" />
      )}
    </PageLayout>
  );
};
