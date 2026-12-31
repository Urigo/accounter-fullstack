import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { PensionDepositSource } from '../../../gql/schema-types.js';
import { formatIls, formatMonth, monthsOfYear } from '../../../helpers/payroll.js';
import { t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import type { DepositsTable_worker$key } from '../../../relay/__generated__/DepositsTable_worker.graphql.js';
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

const workerFragment = graphql`
  fragment DepositsTable_worker on PensionOverviewWorker {
    months {
      month
      source
      pensionEmployee
      pensionEmployer
      severance
      trainingFundEmployee
      trainingFundEmployer
      total
    }
    totals {
      pensionEmployee
      pensionEmployer
      severance
      trainingFundEmployee
      trainingFundEmployer
      total
    }
    missingMonths
  }
`;

type Props = {
  year: number;
  worker: DepositsTable_worker$key;
};

const AMOUNT_COLUMNS = [
  ['pensionEmployee', t('Pension (employee)')],
  ['pensionEmployer', t('Pension (employer)')],
  ['severance', t('Severance')],
  ['trainingFundEmployee', t('Training fund (employee)')],
  ['trainingFundEmployer', t('Training fund (employer)')],
  ['total', t('Total')],
] as const;

/** One worker's deposits month by month; a month with no deposit is highlighted. */
export function DepositsTable({ year, worker: workerKey }: Props): ReactElement {
  const worker = useFragment(workerFragment, workerKey);
  const byMonth = new Map(worker.months.map(month => [month.month, month]));
  const missing = new Set(worker.missingMonths);
  // Every month of the year that has a deposit or should have one.
  const months = monthsOfYear(year).filter(month => byMonth.has(month) || missing.has(month));

  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('Month')}</TableHead>
            {AMOUNT_COLUMNS.map(([key, label]) => (
              <TableHead key={key} className="text-end rtl:text-start">
                {label}
              </TableHead>
            ))}
            <TableHead>{t('Source')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {months.length === 0 ? (
            <TableRow>
              <TableCell colSpan={AMOUNT_COLUMNS.length + 2} className="text-center text-gray-500">
                {t('No deposits in {year}', { year })}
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
                      <Badge variant="outline" className="ms-2 border-red-300 text-red-800">
                        {t('Missing')}
                      </Badge>
                    )}
                  </TableCell>
                  {AMOUNT_COLUMNS.map(([key]) => (
                    <TableCell
                      key={key}
                      className={cn(
                        'text-end rtl:text-start tabular-nums',
                        key === 'total' && 'font-medium',
                      )}
                    >
                      <bdi dir="ltr">{deposit ? formatIls(deposit[key]) : '—'}</bdi>
                    </TableCell>
                  ))}
                  <TableCell className="text-xs text-gray-500">
                    {deposit
                      ? deposit.source === PensionDepositSource.PayrollRun
                        ? t('Payroll run')
                        : t('Salary record')
                      : ''}
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>{t('Total')}</TableCell>
            {AMOUNT_COLUMNS.map(([key]) => (
              <TableCell key={key} className="text-end rtl:text-start tabular-nums">
                <bdi dir="ltr">{formatIls(worker.totals[key])}</bdi>
              </TableCell>
            ))}
            <TableCell />
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}
