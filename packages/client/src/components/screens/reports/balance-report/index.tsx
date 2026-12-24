import { useCallback, useContext, useEffect, useMemo, useRef, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useNavigate, useSearchParams } from 'react-router';
import { formatTimelessDate } from '../../../../helpers/dates.js';
import { t } from '../../../../i18n/index.js';
import { FiltersContext } from '../../../../providers/filters-context.js';
import { UserContext } from '../../../../providers/user-provider.js';
import type { BalanceReportQuery } from '../../../../relay/__generated__/BalanceReportQuery.graphql.js';
import { RelayProvider } from '../../../../relay/environment.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../../relay/section-query.js';
import { rememberedUserContext } from '../../../../router/loaders/root-loader.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import { Card, CardContent } from '../../../ui/card.js';
import { LoadingOverlay } from '../../../ui/overlay.js';
import { BalanceChart } from './balance-chart.js';
import { BalanceReportFilters } from './balance-report-filters.js';
import { BalanceTotals } from './balance-totals.js';
import { BankAccountsChart } from './bank-accounts-chart.js';
import { BankBalanceTile } from './bank-balance.js';
import { prefetchPeriodPanel } from './period-panel.js';
import { periodRowId, PeriodsTable } from './periods-table.js';
import { bankAccountsOf } from './series.js';
import {
  balanceReportHref,
  balanceReportVariables,
  describeBalanceReportFilter,
  hasPartyFilter,
  OPEN_PERIOD_PARAM,
  readBalanceReportFilter,
  type BalanceReportFilter,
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

/** How long the pointer rests on a period before its transactions are fetched. */
const AIM_REST_MS = 80;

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
    (next: BalanceReportFilter) => void navigate(balanceReportHref(next)),
    [navigate],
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

  const aimTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const aimed = useRef<string | null>(null);
  const aimPeriod = useCallback(
    (key: string | null) => {
      if (key === aimed.current) {
        return;
      }
      aimed.current = key;
      clearTimeout(aimTimer.current);
      const period = periods?.find(candidate => candidate.key === key);
      if (period) {
        aimTimer.current = setTimeout(
          () =>
            prefetchPeriodPanel({ ...filters, fromDate: period.fromDate, toDate: period.toDate }),
          AIM_REST_MS,
        );
      }
    },
    [periods, filters],
  );
  useEffect(() => () => clearTimeout(aimTimer.current), []);

  const conditions = describeBalanceReportFilter(filter);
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
        {conditions.map(condition => (
          <Badge key={condition} variant="outline">
            {condition}
          </Badge>
        ))}
      </div>
      {report ? (
        <div className="relative space-y-5">
          <LoadingOverlay visible={fetching} blur={1} />
          <BalanceTotals
            totals={report.total}
            average={{ count: report.periods.length, length: filter.period }}
          >
            {closingBalance && (
              <BankBalanceTile balance={closingBalance} bankAccounts={bankAccounts} />
            )}
          </BalanceTotals>
          <Card>
            <CardContent className="pt-6">
              <BalanceChart
                report={report}
                period={filter.period}
                openPeriod={openPeriod}
                onSelectPeriod={selectInChart}
                onAimPeriod={aimPeriod}
              />
            </CardContent>
          </Card>
          {bankAccounts.length > 1 && (
            <Card>
              <CardContent className="pt-6">
                <BankAccountsChart
                  report={report}
                  bankAccounts={bankAccounts}
                  period={filter.period}
                  openPeriod={openPeriod}
                  onSelectPeriod={selectInChart}
                  onAimPeriod={aimPeriod}
                />
              </CardContent>
            </Card>
          )}
          <Card>
            <CardContent className="pt-6">
              <PeriodsTable
                report={report}
                filters={filters}
                period={filter.period}
                openPeriod={openPeriod}
                onTogglePeriod={togglePeriod}
                onAimPeriod={aimPeriod}
                explainsBankBalance={!hasPartyFilter(filter)}
                bankAccounts={bankAccounts}
              />
            </CardContent>
          </Card>
          <p className="text-xs text-muted-foreground">
            {closingBalance &&
              `${t('The bank balance is what the banks reported by the end of each period, in USD at the rate of that day. It covers bank accounts only: no cards, wallets, deposits or securities.')} `}
            {t(
              'The running net starts from zero at the first day shown. It is the sum of the nets so far, not the balance of the accounts.',
            )}
          </p>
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
