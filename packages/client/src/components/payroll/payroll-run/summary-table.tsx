import { Fragment, useMemo, useState, type ReactElement } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, FileDown } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { Link } from 'react-router';
import { flexRender, useTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { tableFeaturesConfig, type TableFeaturesConfig } from '@/lib/table-features.js';
import { PayrollFormKind } from '../../../gql/schema-types.js';
import { formatStringifyAmount } from '../../../helpers/numbers.js';
import { formatIls, NOTABLE_CHANGE, relativeChange, splitMonth } from '../../../helpers/payroll.js';
import { useDownloadPayrollForm } from '../../../hooks/use-download-payroll-form.js';
import { ltr, t } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
import { cn } from '../../../lib/utils.js';
import type {
  SummaryTable_payslips$data,
  SummaryTable_payslips$key,
} from '../../../relay/__generated__/SummaryTable_payslips.graphql.js';
import type { SummaryTable_previousMonth$key } from '../../../relay/__generated__/SummaryTable_previousMonth.graphql.js';
import type { SummaryTable_totals$key } from '../../../relay/__generated__/SummaryTable_totals.graphql.js';
import { ROUTES } from '../../../router/routes.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../../ui/table.js';
import { PayslipView } from '../payslip-view.js';

const payslipsFragment = graphql`
  fragment SummaryTable_payslips on Payslip @relay(plural: true) {
    id
    workerId
    gross
    taxableIncome
    incomeTax
    nationalInsuranceEmployee
    healthInsurance
    pensionEmployee
    trainingFundEmployee
    net
    netToPay
    employerCost
    warnings
    worker {
      id
      name
      controllingShareholder
    }
    ...PayslipView_payslip
  }
`;

const totalsFragment = graphql`
  fragment SummaryTable_totals on PayrollTotals {
    workerCount
    gross
    net
    netToPay
    employerCost
    incomeTax
    nationalInsuranceEmployee
    healthInsurance
    pensionEmployee
    trainingFundEmployee
  }
`;

const previousMonthFragment = graphql`
  fragment SummaryTable_previousMonth on PayrollWorkerDiff @relay(plural: true) {
    workerId
    previousGross
  }
`;

type SummaryRow = SummaryTable_payslips$data[number] & {
  /** last month's gross; missing for a worker who had no payslip then */
  previousGross: number | null | undefined;
};

type Props = {
  month: string;
  payslips: SummaryTable_payslips$key;
  totals: SummaryTable_totals$key;
  /** the previous month's figures of each worker */
  previousMonth: SummaryTable_previousMonth$key;
};

/** Without the ₪, which the table's corner has: twelve columns of them do not fit a laptop. */
function Money({ value }: { value: number }): ReactElement {
  return (
    <span className="tabular-nums">
      <bdi dir="ltr">{formatStringifyAmount(value)}</bdi>
    </span>
  );
}

/** The change in gross against the previous month; new workers and big changes stand out. */
function GrossChange({ row }: { row: SummaryRow }): ReactElement {
  if (row.previousGross == null) {
    return (
      <Badge variant="outline" className="border-blue-200 text-blue-800">
        {t('New')}
      </Badge>
    );
  }
  const change = relativeChange(row.gross, row.previousGross);
  if (change == null || Math.abs(change) < 0.0005) {
    return <span className="text-gray-400">—</span>;
  }
  const notable = Math.abs(change) >= NOTABLE_CHANGE;
  return (
    <span
      title={t('Previous month: {amount}', { amount: ltr(formatIls(row.previousGross)) })}
      className={cn(
        'tabular-nums',
        notable ? 'rounded bg-amber-100 px-1 font-medium text-amber-900' : 'text-gray-600',
      )}
      data-testid={notable ? 'notable-change' : undefined}
    >
      <bdi dir="ltr">
        {change > 0 ? '+' : ''}
        {(change * 100).toFixed(1)}%
      </bdi>
    </span>
  );
}

const money = (
  key: keyof Pick<
    SummaryRow,
    | 'gross'
    | 'taxableIncome'
    | 'incomeTax'
    | 'nationalInsuranceEmployee'
    | 'healthInsurance'
    | 'pensionEmployee'
    | 'trainingFundEmployee'
    | 'net'
    | 'netToPay'
    | 'employerCost'
  >,
  header: string,
): ColumnDef<TableFeaturesConfig, SummaryRow> => ({
  id: key,
  accessorKey: key,
  header,
  cell: ({ row }) => <Money value={row.original[key]} />,
  meta: { numeric: true },
});

const columns: ColumnDef<TableFeaturesConfig, SummaryRow>[] = [
  {
    id: 'worker',
    accessorFn: row => row.worker.name,
    header: t('Employee'),
    cell: ({ row }) => (
      <div className="flex items-center gap-2">
        <Link
          to={ROUTES.WORKERS.DETAIL(row.original.workerId, 'payslips')}
          className="font-medium text-blue-700 hover:underline"
        >
          {row.original.worker.name}
        </Link>
        {row.original.worker.controllingShareholder && (
          <Badge variant="outline" title={t('Controlling shareholder')}>
            CS
          </Badge>
        )}
        {row.original.warnings.length > 0 && (
          <Badge
            variant="outline"
            className="border-amber-300 bg-amber-50 text-amber-900"
            title={row.original.warnings.map(serverText).join('\n')}
          >
            <AlertTriangle className="size-3" />
            {row.original.warnings.length}
          </Badge>
        )}
      </div>
    ),
  },
  money('gross', t('Gross')),
  money('taxableIncome', t('Taxable')),
  money('incomeTax', t('Income tax')),
  money('nationalInsuranceEmployee', t('National insurance')),
  money('healthInsurance', t('Health')),
  money('pensionEmployee', t('Pension')),
  money('trainingFundEmployee', t('Training fund')),
  money('net', t('Net')),
  money('netToPay', t('Net to pay')),
  money('employerCost', t('Employer cost')),
  {
    id: 'change',
    accessorFn: row => relativeChange(row.gross, row.previousGross) ?? 0,
    header: t('vs last month'),
    cell: ({ row }) => <GrossChange row={row.original} />,
    meta: { numeric: true },
  },
];

/** Per-employee figures of a month's payroll, each row opening to the full payslip. */
export function PayrollSummaryTable({
  month,
  payslips: payslipsKey,
  totals: totalsKey,
  previousMonth: previousMonthKey,
}: Props): ReactElement {
  const payslips = useFragment(payslipsFragment, payslipsKey);
  const totals = useFragment(totalsFragment, totalsKey);
  const previousMonth = useFragment(previousMonthFragment, previousMonthKey);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const { downloading, downloadForm } = useDownloadPayrollForm();
  const rows = useMemo<SummaryRow[]>(() => {
    const previousGross = new Map(previousMonth.map(diff => [diff.workerId, diff.previousGross]));
    return payslips.map(payslip => ({
      ...payslip,
      previousGross: previousGross.get(payslip.workerId),
    }));
  }, [payslips, previousMonth]);

  const table = useTable({
    features: tableFeaturesConfig,
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
  });

  const footer: Record<string, number> = {
    gross: totals.gross,
    incomeTax: totals.incomeTax,
    nationalInsuranceEmployee: totals.nationalInsuranceEmployee,
    healthInsurance: totals.healthInsurance,
    pensionEmployee: totals.pensionEmployee,
    trainingFundEmployee: totals.trainingFundEmployee,
    net: totals.net,
    netToPay: totals.netToPay,
    employerCost: totals.employerCost,
    taxableIncome: rows.reduce((total, row) => total + row.taxableIncome, 0),
  };
  const [year, monthNumber] = splitMonth(month);

  return (
    <div className="@container rounded-md border">
      {/* Only this table's own cells, not those of a payslip opened in it */}
      <Table className="[&>*>tr>*]:px-1.5 [&>thead>tr>th]:whitespace-normal">
        <TableHeader>
          {table.getHeaderGroups().map(headerGroup => (
            <TableRow key={headerGroup.id}>
              <TableHead className="w-8 text-center">₪</TableHead>
              {headerGroup.headers.map(header => (
                <TableHead
                  key={header.id}
                  className={cn(
                    'cursor-pointer select-none',
                    (header.column.columnDef.meta as { numeric?: boolean } | undefined)?.numeric &&
                      'text-end rtl:text-start',
                  )}
                  onClick={header.column.getToggleSortingHandler()}
                >
                  {flexRender(header.column.columnDef.header, header.getContext())}
                  {{ asc: ' ↑', desc: ' ↓' }[header.column.getIsSorted() as string] ?? ''}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={columns.length + 1} className="py-8 text-center text-gray-500">
                {t('No employees in this month’s payroll')}
              </TableCell>
            </TableRow>
          ) : (
            table.getRowModel().rows.map(row => {
              const isOpen = expanded.has(row.original.id);
              return (
                <Fragment key={row.id}>
                  <TableRow data-testid="payroll-row" data-state={isOpen ? 'selected' : undefined}>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        aria-expanded={isOpen}
                        aria-label={
                          isOpen
                            ? t('Hide the payslip of {month}', { month: row.original.worker.name })
                            : t('Show the payslip of {month}', { month: row.original.worker.name })
                        }
                        onClick={() =>
                          setExpanded(previous => {
                            const next = new Set(previous);
                            if (isOpen) {
                              next.delete(row.original.id);
                            } else {
                              next.add(row.original.id);
                            }
                            return next;
                          })
                        }
                      >
                        {isOpen ? <ChevronDown /> : <ChevronRight className="rtl:rotate-180" />}
                      </Button>
                    </TableCell>
                    {row.getVisibleCells().map(cell => (
                      <TableCell
                        key={cell.id}
                        className={cn(
                          (cell.column.columnDef.meta as { numeric?: boolean } | undefined)
                            ?.numeric && 'text-end rtl:text-start',
                          cell.column.id === 'netToPay' && 'font-medium',
                        )}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                  {isOpen && (
                    <TableRow>
                      <TableCell colSpan={columns.length + 1} className="whitespace-normal">
                        {/* As wide as what is in view, also where the table is wider */}
                        <div className="sticky start-1.5 w-[calc(100cqw-0.75rem)]">
                          <PayslipView
                            payslip={row.original}
                            actions={
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={downloading}
                                onClick={() =>
                                  downloadForm({
                                    workerId: row.original.workerId,
                                    form: PayrollFormKind.Payslip,
                                    year,
                                    month: monthNumber,
                                  })
                                }
                              >
                                <FileDown className="size-4" />
                                {t('Payslip PDF')}
                              </Button>
                            }
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })
          )}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell />
            <TableCell>{t('Total ({count})', { count: totals.workerCount })}</TableCell>
            {columns.slice(1).map(column => (
              <TableCell key={column.id} className="text-end rtl:text-start tabular-nums">
                {column.id && column.id in footer && <Money value={footer[column.id]} />}
              </TableCell>
            ))}
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}
