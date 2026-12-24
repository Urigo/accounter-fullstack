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
import { BalanceTotals } from './balance-totals.js';
import { BankAccountsTable, BankBalanceChange, BankBalanceTile } from './bank-balance.js';
import { PeriodPanel } from './period-panel.js';
import { SERIES, SERIES_KEYS, SeriesMark, usd, type BankAccount } from './series.js';
import { balancePeriodLabel, partialPeriodDates, type BalanceReportPeriodLength } from './utils.js';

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

const Amount = ({ value, muted }: { value?: number; muted?: boolean }): ReactElement => (
  <TableCell className={cn('text-end tabular-nums', muted && 'text-muted-foreground')}>
    {value == null ? '–' : <span dir="ltr">{usd.format(value)}</span>}
  </TableCell>
);

type Props = {
  report: PeriodsTable_report$key;
  filters: BalanceReportFilters;
  period: BalanceReportPeriodLength;
  openPeriod: string | null;
  onTogglePeriod: (key: string) => void;
  onAimPeriod: (key: string | null) => void;
  /**
   * Whether the net counts every counterparty and tag. Under a filter of those it is a part of the
   * money that moved, and cannot explain how the bank balance changed.
   */
  explainsBankBalance: boolean;
  bankAccounts: readonly BankAccount[];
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
  explainsBankBalance,
  bankAccounts,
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
          <TableHead className="w-10">
            <span className="sr-only">{t('Details')}</span>
          </TableHead>
          <TableHead>{t('Period')}</TableHead>
          {columns.map(series => (
            <TableHead key={series} className="text-end">
              <span className="inline-flex items-center gap-2">
                <SeriesMark series={series} />
                {SERIES[series].label}
              </span>
            </TableHead>
          ))}
          <TableHead className="text-end">{t('Transactions')}</TableHead>
          <TableHead className="w-12 text-end">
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
                <TableCell>
                  {!isEmpty && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      aria-expanded={isOpen}
                      aria-label={t('Transactions of {period}', { period: label })}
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
                    <span className="ms-2 text-xs font-normal text-muted-foreground" dir="ltr">
                      {partial}
                    </span>
                  )}
                </TableCell>
                <Amount value={totals.income.raw} muted={isEmpty} />
                <Amount value={totals.expense.raw} muted={isEmpty} />
                <Amount value={totals.net.raw} muted={isEmpty} />
                <Amount
                  value={hasBankBalance ? bankBalance?.total.raw : cumulativeNet.raw}
                  muted={isEmpty}
                />
                <TableCell className="text-end tabular-nums">{totals.transactionsCount}</TableCell>
                <TableCell />
              </TableRow>
              {isOpen && !isEmpty && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={8} className="whitespace-normal p-4">
                    {/* The transactions scroll in here: their width must not stretch the periods. */}
                    <div className="space-y-4 contain-inline-size">
                      <BalanceTotals totals={totals}>
                        {bankBalance && (
                          <BankBalanceTile balance={bankBalance} bankAccounts={bankAccounts} />
                        )}
                      </BalanceTotals>
                      {explainsBankBalance && opening && bankBalance && (
                        <BankBalanceChange
                          opening={opening.total.raw}
                          net={totals.net.raw}
                          closing={bankBalance.total.raw}
                        />
                      )}
                      {bankBalance && bankAccounts.length > 1 && (
                        <BankAccountsTable
                          opening={opening}
                          closing={bankBalance}
                          bankAccounts={bankAccounts}
                        />
                      )}
                      <PeriodPanel filters={{ ...filters, fromDate, toDate }} label={label} />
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
          <TableCell>{t('Total')}</TableCell>
          <Amount value={total.income.raw} />
          <Amount value={total.expense.raw} />
          <Amount value={total.net.raw} />
          <TableCell />
          <TableCell className="text-end tabular-nums">{total.transactionsCount}</TableCell>
          <TableCell />
        </TableRow>
      </TableFooter>
    </Table>
  );
}
