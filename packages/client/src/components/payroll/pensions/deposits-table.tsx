import type { ReactElement } from 'react';
import { PensionDepositSource, type PayrollPensionOverviewQuery } from '../../../gql/graphql.js';
import { formatIls, formatMonth, monthsOfYear } from '../../../helpers/payroll.js';
import { cn } from '../../../lib/utils.js';
import { Badge } from '../../ui/badge.js';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../../ui/table.js';

export type PensionOverviewWorker =
  PayrollPensionOverviewQuery['pensionOverview']['workers'][number];

type Props = {
  year: number;
  worker: PensionOverviewWorker;
};

const AMOUNT_COLUMNS = [
  ['pensionEmployee', 'Pension (employee)'],
  ['pensionEmployer', 'Pension (employer)'],
  ['severance', 'Severance'],
  ['trainingFundEmployee', 'Training fund (employee)'],
  ['trainingFundEmployer', 'Training fund (employer)'],
  ['total', 'Total'],
] as const;

/** One worker's deposits month by month; a month with no deposit is highlighted. */
export function DepositsTable({ year, worker }: Props): ReactElement {
  const byMonth = new Map(worker.months.map(month => [month.month, month]));
  const missing = new Set(worker.missingMonths);
  // Every month of the year that has a deposit or should have one.
  const months = monthsOfYear(year).filter(month => byMonth.has(month) || missing.has(month));

  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Month</TableHead>
            {AMOUNT_COLUMNS.map(([key, label]) => (
              <TableHead key={key} className="text-right">
                {label}
              </TableHead>
            ))}
            <TableHead>Source</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {months.length === 0 ? (
            <TableRow>
              <TableCell colSpan={AMOUNT_COLUMNS.length + 2} className="text-center text-gray-500">
                No deposits in {year}
              </TableCell>
            </TableRow>
          ) : (
            months.map(month => {
              const deposit = byMonth.get(month);
              const isMissing = !deposit || missing.has(month);
              return (
                <TableRow
                  key={month}
                  className={cn(isMissing && 'bg-red-50 hover:bg-red-100')}
                  data-testid={isMissing ? 'missing-month' : 'deposit-month'}
                >
                  <TableCell>
                    {formatMonth(month, true)}
                    {isMissing && (
                      <Badge variant="outline" className="ml-2 border-red-300 text-red-800">
                        Missing
                      </Badge>
                    )}
                  </TableCell>
                  {AMOUNT_COLUMNS.map(([key]) => (
                    <TableCell
                      key={key}
                      className={cn('text-right tabular-nums', key === 'total' && 'font-medium')}
                    >
                      {deposit ? formatIls(deposit[key]) : '—'}
                    </TableCell>
                  ))}
                  <TableCell className="text-xs text-gray-500">
                    {deposit
                      ? deposit.source === PensionDepositSource.PayrollRun
                        ? 'Payroll run'
                        : 'Salary record'
                      : ''}
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>Total</TableCell>
            {AMOUNT_COLUMNS.map(([key]) => (
              <TableCell key={key} className="text-right tabular-nums">
                {formatIls(worker.totals[key])}
              </TableCell>
            ))}
            <TableCell />
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}
