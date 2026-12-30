import type { ReactElement, ReactNode } from 'react';
import { graphql } from 'react-relay';
import { t } from '../../../../i18n/index.js';
import type {
  BalanceReportDetailsPeriodQuery,
  BalanceReportFilters,
} from '../../../../relay/__generated__/BalanceReportDetailsPeriodQuery.graphql.js';
import type { BalanceReportDetailsRangeQuery } from '../../../../relay/__generated__/BalanceReportDetailsRangeQuery.graphql.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../../relay/section-query.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Button } from '../../../ui/button.js';
import { Card, CardContent } from '../../../ui/card.js';
import type { YearBefore } from './balance-report-year-before.js';
import { BankBalanceChange } from './bank-balance.js';
import { Breakdown } from './breakdown.js';
import { PeriodTransactions } from './period-transactions.js';
import type { ReportNarrowing } from './utils.js';

/**
 * What is behind the figures. A period's details are the same report, narrowed to its dates, so
 * they always count what its row counts.
 */
const periodQuery = graphql`
  query BalanceReportDetailsPeriodQuery($filters: BalanceReportFilters!) {
    balanceReport(filters: $filters) {
      ...bankBalance_change
      ...breakdown_report
      ...periodTransactions_report
    }
  }
`;

/** The same for the whole report, without its transactions: there may be thousands. */
const rangeQuery = graphql`
  query BalanceReportDetailsRangeQuery($filters: BalanceReportFilters!) {
    balanceReport(filters: $filters) {
      ...bankBalance_change
      ...breakdown_report
    }
  }
`;

/** The length of a period changes nothing here: without it, another length asks for nothing new. */
const withoutPeriod = ({ period: _period, ...filters }: BalanceReportFilters) => filters;

/** Fetches a period's details before it opens (see `prefetchSectionQuery`). */
export function prefetchPeriodDetails(filters: BalanceReportFilters): void {
  void prefetchSectionQuery<BalanceReportDetailsPeriodQuery>(periodQuery, {
    filters: withoutPeriod(filters),
  });
}

function DetailsPending({
  failed,
  onRetry,
}: {
  failed: boolean;
  onRetry: () => void;
}): ReactElement {
  return failed ? (
    <div className="flex items-center justify-center gap-3 py-6 text-sm">
      {t('Could not load the details')}
      <Button variant="outline" size="sm" onClick={onRetry}>
        {t('Try again')}
      </Button>
    </div>
  ) : (
    <div className="flex justify-center py-6">
      <AccounterBarSpinner />
    </div>
  );
}

/** Under an open period: why its balance changed, who was paid, and the transactions. */
export function PeriodDetails({
  filters,
  label,
  accounts,
  onNarrow,
  onChange,
}: {
  /** The report's filters, narrowed to the period's dates. */
  filters: BalanceReportFilters;
  label: string;
  /** The balance by account: the report has it already, so it does not wait for the details. */
  accounts?: ReactNode;
  onNarrow: (narrowing: ReportNarrowing) => void;
  onChange: () => void;
}): ReactElement {
  const [{ data, fetching, error }, refetch] = useSectionQuery<BalanceReportDetailsPeriodQuery>(
    periodQuery,
    { filters: withoutPeriod(filters) },
  );
  const report = data?.balanceReport;
  if (!report) {
    return (
      <div className="space-y-6">
        {accounts}
        <DetailsPending failed={!!error && !fetching} onRetry={() => void refetch()} />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-x-10 gap-y-6 xl:grid-cols-2">
        <BankBalanceChange report={report} />
        {accounts}
      </div>
      <Breakdown report={report} onNarrow={onNarrow} />
      <PeriodTransactions
        report={report}
        label={label}
        fileName={`transactions_${filters.fromDate}_${filters.toDate}`}
        onChange={() => {
          void refetch();
          onChange();
        }}
      />
    </div>
  );
}

/** Under the charts: the same for the whole report. */
export function RangeDetails({
  filters,
  yearBefore,
  onNarrow,
}: {
  filters: BalanceReportFilters;
  yearBefore: YearBefore | null;
  onNarrow: (narrowing: ReportNarrowing) => void;
}): ReactElement {
  const [{ data, fetching, error }, refetch] = useSectionQuery<BalanceReportDetailsRangeQuery>(
    rangeQuery,
    { filters: withoutPeriod(filters) },
    { pause: !filters.ownerId, keepPreviousData: true },
  );
  const report = data?.balanceReport;
  return (
    <Card>
      <CardContent className="space-y-6 pt-6">
        {report ? (
          <>
            <Breakdown report={report} before={yearBefore?.report} onNarrow={onNarrow} />
            <BankBalanceChange report={report} />
          </>
        ) : (
          <DetailsPending failed={!!error && !fetching} onRetry={() => void refetch()} />
        )}
      </CardContent>
    </Card>
  );
}
