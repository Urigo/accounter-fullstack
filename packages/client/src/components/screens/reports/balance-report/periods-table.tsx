import { Fragment, useCallback, type ReactElement } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import type { BalanceReportFilters } from '../../../../relay/__generated__/BalanceReportQuery.graphql.js';
import type {
  PeriodsTable_report$data,
  PeriodsTable_report$key,
} from '../../../../relay/__generated__/PeriodsTable_report.graphql.js';
import { isRowToggleClick } from '../../../charges/row-toggle-click.js';
import { DownloadCSVButton } from '../../../common/buttons/download-csv-button.js';
import { Button } from '../../../ui/button.js';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import { PeriodDetails } from './balance-report-details.js';
import { yearBeforeKey, type YearBefore } from './balance-report-year-before.js';
import { BalanceTotals } from './balance-totals.js';
import { BankAccountsTable, BankBalanceTile } from './bank-balance.js';
import { SERIES, SERIES_KEYS, SeriesMark, usd, wholeUsd, type BankAccount } from './series.js';
import {
  balancePeriodLabel,
  partialPeriodDates,
  type BalanceReportPeriodLength,
  type ReportNarrowing,
} from './utils.js';

export const periodRowId = (key: string): string => `balance-period-${key}`;

type Period = PeriodsTable_report$data['periods'][number];

export function periodsCsv(periods: readonly Period[]): string {
  const header = [
    'Period',
    'From',
    'To',
    'Income USD',
    'Expense USD',
    'Net USD',
    'Running net USD',
    'Bank balance USD',
  ];
  return [
    [...header, 'Transactions'],
    ...periods.map(({ key, fromDate, toDate, totals, cumulativeNet, bankBalance }) => [
      key,
      fromDate,
      toDate,
      totals.income.raw.toFixed(2),
      totals.expense.raw.toFixed(2),
      totals.net.raw.toFixed(2),
      cumulativeNet.raw.toFixed(2),
      bankBalance?.total.raw.toFixed(2) ?? '',
      totals.transactionsCount,
    ]),
  ]
    .map(row => row.join(','))
    .join('\n');
}

/** What a phone has no room for as columns. The open period and the file have all of it. */
const WIDE_ONLY = 'hidden sm:table-cell';

const Amount = ({
  value,
  before,
  muted,
  className,
}: {
  value?: number;
  /** The same figure a year earlier, when the two are compared. */
  before?: number;
  muted?: boolean;
  className?: string;
}): ReactElement => (
  <TableCell
    className={cn(
      'text-end rtl:text-start tabular-nums',
      muted && 'text-muted-foreground',
      className,
    )}
  >
    {value == null ? (
      '–'
    ) : (
      <span dir="ltr">
        <span className="sm:hidden">{wholeUsd.format(value)}</span>
        <span className="hidden sm:inline">{usd.format(value)}</span>
      </span>
    )}
    {before != null && (
      <span className="block text-xs font-normal text-muted-foreground">
        <span dir="ltr">{wholeUsd.format(before)}</span>
      </span>
    )}
  </TableCell>
);

type Props = {
  report: PeriodsTable_report$key;
  filters: BalanceReportFilters;
  period: BalanceReportPeriodLength;
  openPeriod: string | null;
  onTogglePeriod: (key: string) => void;
  onAimPeriod: (key: string | null) => void;
  bankAccounts: readonly BankAccount[];
  yearBefore: YearBefore | null;
  onNarrow: (narrowing: ReportNarrowing) => void;
  /** Something under an open period was edited. */
  onChange: () => void;
};

/**
 * The chart's figures as rows, one a period, and the total. A row opens under itself, like a charge
 * on All Charges: the period's figures by currency, and its transactions.
 */
export function PeriodsTable({
  report,
  filters,
  period,
  openPeriod,
  onTogglePeriod,
  onAimPeriod,
  bankAccounts,
  yearBefore,
  onNarrow,
  onChange,
}: Props): ReactElement {
  const { periods, total, openingBankBalance } = useFragment(
    graphql`
      fragment PeriodsTable_report on BalanceReport {
        periods {
          key
          fromDate
          toDate
          totals {
            income {
              raw
            }
            expense {
              raw
            }
            net {
              raw
            }
            transactionsCount
            ...BalanceTotals_totals
          }
          cumulativeNet {
            raw
          }
          bankBalance {
            total {
              raw
            }
            ...bankBalance_balance
            ...bankBalance_accounts
          }
        }
        openingBankBalance {
          total {
            raw
          }
          ...bankBalance_accounts
        }
        total {
          income {
            raw
          }
          expense {
            raw
          }
          net {
            raw
          }
          transactionsCount
        }
      }
    `,
    report,
  );
  // The last column: what the banks held, or the running net where no bank says.
  const hasBankBalance = periods.some(({ bankBalance }) => bankBalance);
  const columns = SERIES_KEYS.filter(
    series => series !== (hasBankBalance ? 'cumulativeNet' : 'bankBalance'),
  );
  const createCsv = useCallback(
    async () => ({
      fileContent: periodsCsv(periods),
      fileName: `balance_report_${filters.fromDate}_${filters.toDate}`,
    }),
    [periods, filters.fromDate, filters.toDate],
  );

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-7 px-0 sm:w-10 sm:px-2">
            <span className="sr-only">{t('Details')}</span>
          </TableHead>
          <TableHead>{t('Period')}</TableHead>
          {columns.map(series => (
            <TableHead
              key={series}
              className={cn('text-end rtl:text-start', series !== 'net' && WIDE_ONLY)}
            >
              <span className="inline-flex items-center gap-2 align-middle">
                <SeriesMark series={series} />
                {SERIES[series].label}
              </span>
            </TableHead>
          ))}
          <TableHead className={cn('text-end rtl:text-start', WIDE_ONLY)}>
            {t('Transactions')}
          </TableHead>
          <TableHead className={cn('w-12 text-end', WIDE_ONLY)}>
            <DownloadCSVButton
              createFileVariables={createCsv}
              label={t('Download the periods as CSV')}
              buttonProps={{ variant: 'ghost', size: 'icon', className: 'size-8' }}
            />
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {periods.map(({ key, fromDate, toDate, totals, cumulativeNet, bankBalance }, index) => {
          const isOpen = openPeriod === key;
          const isEmpty = totals.transactionsCount === 0;
          const label = balancePeriodLabel(key, period, 'long');
          const opening = index === 0 ? openingBankBalance : periods[index - 1].bankBalance;
          const before = yearBefore?.periods.get(key);
          const partial = partialPeriodDates({ key, fromDate, toDate }, period);
          return (
            <Fragment key={key}>
              <TableRow
                id={periodRowId(key)}
                data-state={isOpen ? 'selected' : undefined}
                className={cn('scroll-mt-20', !isEmpty && 'cursor-pointer')}
                onClick={event => {
                  if (!isEmpty && isRowToggleClick(event)) {
                    onTogglePeriod(key);
                  }
                }}
                onPointerEnter={() => onAimPeriod(isEmpty ? null : key)}
                onPointerLeave={() => onAimPeriod(null)}
              >
                <TableCell className="px-0 sm:px-2">
                  {!isEmpty && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      aria-expanded={isOpen}
                      aria-label={t('Details of {period}', { period: label })}
                      onClick={() => onTogglePeriod(key)}
                      onFocus={() => onAimPeriod(key)}
                    >
                      {isOpen ? (
                        <ChevronDown className="size-4" />
                      ) : (
                        <ChevronRight className="size-4 rtl:rotate-180" />
                      )}
                    </Button>
                  )}
                </TableCell>
                <TableCell className="font-medium">
                  {label}
                  {partial && (
                    <span className="block text-xs font-normal text-muted-foreground sm:ms-2 sm:inline">
                      <span dir="ltr">{partial}</span>
                    </span>
                  )}
                  {!isEmpty && (
                    <span className="block text-xs font-normal text-muted-foreground tabular-nums sm:hidden">
                      <span dir="ltr">{wholeUsd.format(totals.income.raw)}</span> /{' '}
                      <span dir="ltr">{wholeUsd.format(totals.expense.raw)}</span>
                    </span>
                  )}
                  {before && (
                    <span className="hidden text-xs font-normal text-muted-foreground sm:block">
                      {balancePeriodLabel(yearBeforeKey(key), period, 'long')}
                    </span>
                  )}
                </TableCell>
                <Amount
                  value={totals.income.raw}
                  before={before?.income}
                  muted={isEmpty}
                  className={WIDE_ONLY}
                />
                <Amount
                  value={totals.expense.raw}
                  before={before?.expense}
                  muted={isEmpty}
                  className={WIDE_ONLY}
                />
                <Amount value={totals.net.raw} before={before?.net} muted={isEmpty} />
                <Amount
                  value={hasBankBalance ? bankBalance?.total.raw : cumulativeNet.raw}
                  muted={isEmpty && !hasBankBalance}
                  className={WIDE_ONLY}
                />
                <TableCell className={cn('text-end rtl:text-start tabular-nums', WIDE_ONLY)}>
                  {totals.transactionsCount}
                </TableCell>
                <TableCell className={WIDE_ONLY} />
              </TableRow>
              {isOpen && !isEmpty && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={8} className="whitespace-normal px-0 py-4 sm:px-4">
                    {/* The transactions scroll in here: their width must not stretch the periods. */}
                    <div className="space-y-6 contain-inline-size">
                      <BalanceTotals totals={totals} before={before}>
                        {bankBalance && (
                          <BankBalanceTile balance={bankBalance} bankAccounts={bankAccounts} />
                        )}
                      </BalanceTotals>
                      <PeriodDetails
                        filters={{ ...filters, fromDate, toDate }}
                        label={label}
                        accounts={
                          bankBalance &&
                          bankAccounts.length > 1 && (
                            <BankAccountsTable
                              opening={opening}
                              closing={bankBalance}
                              bankAccounts={bankAccounts}
                            />
                          )
                        }
                        onNarrow={onNarrow}
                        onChange={onChange}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              )}
            </Fragment>
          );
        })}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell />
          <TableCell>
            {t('Total')}
            {yearBefore && (
              <span className="block text-xs font-normal text-muted-foreground">
                {t('The year before')}
              </span>
            )}
          </TableCell>
          <Amount
            value={total.income.raw}
            before={yearBefore?.total.income}
            className={WIDE_ONLY}
          />
          <Amount
            value={total.expense.raw}
            before={yearBefore?.total.expense}
            className={WIDE_ONLY}
          />
          <Amount value={total.net.raw} before={yearBefore?.total.net} />
          <TableCell className={WIDE_ONLY} />
          <TableCell className={cn('text-end rtl:text-start tabular-nums', WIDE_ONLY)}>
            {total.transactionsCount}
          </TableCell>
          <TableCell className={WIDE_ONLY} />
        </TableRow>
      </TableFooter>
    </Table>
  );
}
