import { useCallback, useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useNavigate, useSearchParams } from 'react-router';
import { formatTimelessDate } from '../../../../helpers/dates.js';
import { t } from '../../../../i18n/index.js';
import { FiltersContext } from '../../../../providers/filters-context.js';
import { UserContext } from '../../../../providers/user-context.js';
import type { BalanceReportQuery } from '../../../../relay/__generated__/BalanceReportQuery.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../../relay/section-query.js';
import { rememberedUserContext } from '../../../../router/loaders/root-loader.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';
import { Card, CardContent } from '../../../ui/card.js';
import { LoadingOverlay } from '../../../ui/overlay.js';
import { RangeDetails } from './balance-report-details.js';
import { BalanceReportFilters } from './balance-report-filters.js';
import { useYearBefore } from './balance-report-year-before.js';
import { BalanceTotals } from './balance-totals.js';
import { BankBalanceTile } from './bank-balance.js';
import { FilterChips } from './filter-chips.js';
import { periodRowId, PeriodsTable } from './periods-table.js';
import { bankAccountsOf } from './series.js';
import { useCharts } from './use-charts.js';
import { usePrefetchPeriod } from './use-prefetch-period.js';
import {
  balanceReportHref,
  balanceReportVariables,
  narrowReport,
  OPEN_PERIOD_PARAM,
  readBalanceReportFilter,
  type BalanceReportFilter,
  type ReportNarrowing,
} from './utils.js';

/**
 * The page's query: the report's figures, already summed by the server. Each part of the page
 * declares what it reads in a fragment of its own; the route loader starts this query with the same
 * variables (`balanceReportVariables`). A period's transactions are fetched when it opens.
 */
const balanceReportQuery = graphql`
  query BalanceReportQuery($filters: BalanceReportFilters!) {
    balanceReport(filters: $filters) {
      periods {
        key
        fromDate
        toDate
        bankBalance {
          accounts {
            account {
              id
              name
            }
          }
          ...bankBalance_balance
        }
      }
      total {
        transactionsCount
        ...BalanceTotals_totals
      }
      ...BalanceChart_report
      ...bankAccountsChart_report
      ...PeriodsTable_report
    }
  }
`;

export const BalanceReport = (): ReactElement => (
  <RelayProvider>
    <BalanceReportContent />
  </RelayProvider>
);

const BalanceReportContent = (): ReactElement => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { setFiltersContext } = useContext(FiltersContext);
  const { userContext } = useContext(UserContext);
  // The business the route loader used: the remembered one until the user context is read.
  const adminBusinessId =
    userContext?.context.adminBusinessId ?? rememberedUserContext()?.adminBusinessId;

  const filter = useMemo(() => readBalanceReportFilter(searchParams), [searchParams]);
  const openPeriod = searchParams.get(OPEN_PERIOD_PARAM);
  const { filters } = useMemo(
    () => balanceReportVariables(filter, adminBusinessId),
    [filter, adminBusinessId],
  );
  const [{ data, fetching, error }, refetch] = useSectionQuery<BalanceReportQuery>(
    balanceReportQuery,
    { filters },
    { pause: !filters.ownerId, keepPreviousData: true },
  );
  const report = data?.balanceReport;

  const setFilter = useCallback(
    (next: BalanceReportFilter) => {
      // The same periods: an open one stays open, and the page stays where it is.
      const samePeriods =
        next.fromDate === filter.fromDate &&
        next.toDate === filter.toDate &&
        next.period === filter.period;
      void navigate(balanceReportHref(next, samePeriods ? openPeriod : null), {
        preventScrollReset: samePeriods,
      });
    },
    [navigate, filter, openPeriod],
  );
  const prefetchReport = useCallback(
    (next: BalanceReportFilter) => {
      const variables = balanceReportVariables(next, adminBusinessId);
      if (variables.filters.ownerId) {
        void prefetchSectionQuery<BalanceReportQuery>(balanceReportQuery, variables);
      }
    },
    [adminBusinessId],
  );
  useEffect(() => {
    setFiltersContext(
      <BalanceReportFilters
        filter={filter}
        setFilter={setFilter}
        prefetchReport={prefetchReport}
      />,
    );
  }, [filter, setFilter, prefetchReport, setFiltersContext]);

  // The open period is in the address, so a link or a reload opens it again. It replaces the entry:
  // Back leaves the report instead of closing periods one by one.
  const togglePeriod = useCallback(
    (key: string) =>
      void navigate(balanceReportHref(filter, key === openPeriod ? null : key), {
        replace: true,
        preventScrollReset: true,
      }),
    [navigate, filter, openPeriod],
  );
  const periods = report?.periods;
  // A period of another length, or outside the dates, is open in the address only.
  const shownPeriod = periods?.some(({ key }) => key === openPeriod) ? openPeriod : null;
  const selectInChart = useCallback(
    (key: string) => {
      if (key !== openPeriod) {
        togglePeriod(key);
      }
      requestAnimationFrame(() =>
        document.getElementById(periodRowId(key))?.scrollIntoView({ block: 'start' }),
      );
    },
    [openPeriod, togglePeriod],
  );

  const aimPeriod = usePrefetchPeriod(periods, filters);
  const charts = useCharts();
  const yearBefore = useYearBefore(filters, filter.compareYearBefore);
  const narrow = useCallback(
    (narrowing: ReportNarrowing) => setFilter(narrowReport(filter, narrowing)),
    [filter, setFilter],
  );
  const showDailyBalance = useCallback(
    (dailyBankBalance: boolean) => setFilter({ ...filter, dailyBankBalance }),
    [filter, setFilter],
  );
  // After an edit the figures are read again behind the open charge, with nothing drawn over it.
  const [isRefreshing, setIsRefreshing] = useState(false);
  const refresh = useCallback(() => {
    setIsRefreshing(true);
    void refetch().finally(() => setIsRefreshing(false));
  }, [refetch]);

  const bankAccounts = useMemo(
    () => bankAccountsOf(periods?.map(({ bankBalance }) => bankBalance) ?? []),
    [periods],
  );
  // The newest one: a period that has not begun has none.
  const closingBalance = periods?.findLast(({ bankBalance }) => bankBalance)?.bankBalance;

  return (
    <PageLayout
      title={t('Balance Report')}
      description={t('Money in and out of the accounts, in USD, by the date it moved')}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span dir="ltr">
          {formatTimelessDate(filter.fromDate, 'dd/MM/yyyy')} –{' '}
          {formatTimelessDate(filter.toDate, 'dd/MM/yyyy')}
        </span>
        <FilterChips filter={filter} setFilter={setFilter} />
      </div>
      {report ? (
        <div className="relative space-y-5">
          <LoadingOverlay visible={fetching && !isRefreshing} blur={1} />
          <BalanceTotals
            totals={report.total}
            average={{ count: report.periods.length, length: filter.period }}
            before={yearBefore?.total}
          >
            {closingBalance && (
              <BankBalanceTile balance={closingBalance} bankAccounts={bankAccounts} />
            )}
          </BalanceTotals>
          <Card>
            <CardContent className="pt-6">
              {charts ? (
                <charts.BalanceChart
                  report={report}
                  period={filter.period}
                  yearBefore={yearBefore}
                  openPeriod={shownPeriod}
                  onSelectPeriod={selectInChart}
                  onAimPeriod={aimPeriod}
                />
              ) : (
                <div className="h-90" />
              )}
            </CardContent>
          </Card>
          {bankAccounts.length > 0 && (
            <Card>
              <CardContent className="pt-6">
                {charts ? (
                  <charts.BankAccountsChart
                    report={report}
                    filters={filters}
                    bankAccounts={bankAccounts}
                    period={filter.period}
                    daily={filter.dailyBankBalance}
                    onDailyChange={showDailyBalance}
                    openPeriod={shownPeriod}
                    onSelectPeriod={selectInChart}
                    onAimPeriod={aimPeriod}
                  />
                ) : (
                  <div className="h-73" />
                )}
              </CardContent>
            </Card>
          )}
          <Card>
            <CardContent className="pt-6">
              <PeriodsTable
                report={report}
                filters={filters}
                period={filter.period}
                openPeriod={shownPeriod}
                onTogglePeriod={togglePeriod}
                onAimPeriod={aimPeriod}
                bankAccounts={bankAccounts}
                yearBefore={yearBefore}
                onNarrow={narrow}
                onChange={refresh}
              />
            </CardContent>
          </Card>
          <RangeDetails filters={filters} yearBefore={yearBefore} onNarrow={narrow} />
          {closingBalance && (
            <p className="text-xs text-muted-foreground">
              {t(
                'The bank balance is what the banks reported by the end of each period, in USD at the rate of that day. It covers bank accounts only: no cards, wallets, deposits or securities.',
              )}
            </p>
          )}
        </div>
      ) : error && !fetching ? (
        <Alert variant="destructive">
          <AlertTitle>{t('Could not load the report')}</AlertTitle>
          <AlertDescription>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <AccounterBarSpinner className="self-center" />
      )}
    </PageLayout>
  );
};
