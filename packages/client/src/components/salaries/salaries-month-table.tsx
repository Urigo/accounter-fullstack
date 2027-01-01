import { useMemo, useState, type ReactElement } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { flexRender, useTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { tableFeaturesConfig, type TableFeaturesConfig } from '@/lib/table-features.js';
import { formatStringifyAmount } from '../../helpers/numbers.js';
import { formatMonth } from '../../helpers/payroll.js';
import { ltr, t } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import type { SalariesQuery } from '../../relay/__generated__/SalariesQuery.graphql.js';
import { ROUTES } from '../../router/routes.js';
import { Button } from '../ui/button.js';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table.js';

export type SalaryRecord = SalariesQuery['response']['salaryRecordsByDates'][number];

const raw = (amount: { raw: number } | null | undefined): number => amount?.raw ?? 0;

/** The figures of one salary record, derived the same way for rows and totals. */
export function salaryFigures(record: SalaryRecord): {
  base: number;
  overtime: number;
  otherPay: number;
  gross: number;
  incomeTax: number;
  nationalInsurance: number;
  health: number;
  pensionEmployee: number;
  pensionEmployer: number;
  severance: number;
  trainingFundEmployee: number;
  trainingFundEmployer: number;
  net: number;
  employerCost: number;
} {
  const base = raw(record.baseAmount);
  const overtime = raw(record.globalAdditionalHoursAmount);
  const otherPay =
    raw(record.bonus) +
    raw(record.gift) +
    raw(record.recovery) +
    raw(record.vacationTakeout) +
    raw(record.reserveDutyPay) +
    raw(record.travelAndSubsistence);
  const gross = base + overtime + otherPay;
  const pensionEmployer = raw(record.pensionEmployerAmount);
  const severance = raw(record.compensationsAmount);
  const trainingFundEmployer = raw(record.trainingFundEmployerAmount);
  const nationalInsuranceEmployer = raw(record.socialSecurityEmployerAmount);
  return {
    base,
    overtime,
    otherPay,
    gross,
    incomeTax: raw(record.incomeTaxAmount),
    nationalInsurance: raw(record.socialSecurityEmployeeAmount),
    health: raw(record.healthInsuranceAmount),
    pensionEmployee: raw(record.pensionEmployeeAmount),
    pensionEmployer,
    severance,
    trainingFundEmployee: raw(record.trainingFundEmployeeAmount),
    trainingFundEmployer,
    net: record.directAmount.raw,
    employerCost:
      gross + nationalInsuranceEmployer + pensionEmployer + severance + trainingFundEmployer,
  };
}

type Figures = ReturnType<typeof salaryFigures>;
type Row = SalaryRecord & { figures: Figures };

const SUMMED: (keyof Figures)[] = [
  'base',
  'overtime',
  'otherPay',
  'gross',
  'incomeTax',
  'nationalInsurance',
  'health',
  'pensionEmployee',
  'pensionEmployer',
  'severance',
  'trainingFundEmployee',
  'trainingFundEmployer',
  'net',
  'employerCost',
];

export function sumFigures(records: readonly SalaryRecord[]): Figures {
  const total = Object.fromEntries(SUMMED.map(key => [key, 0])) as Figures;
  for (const record of records) {
    const figures = salaryFigures(record);
    for (const key of SUMMED) {
      total[key] += figures[key];
    }
  }
  return total;
}

/** Without the ₪, which the table's corner has: sixteen columns of them do not fit a laptop. */
function Money({ value, muted }: { value: number; muted?: boolean }): ReactElement {
  return (
    <span className={cn('tabular-nums', muted && value === 0 && 'text-gray-300')}>
      <bdi dir="ltr">{formatStringifyAmount(value)}</bdi>
    </span>
  );
}

/**
 * Where the table is wider than its screen, the name and the edit button stay in view. A pixel past
 * the edge: at 0, a zoomed browser shows a sliver of the scrolled amounts beside them.
 */
const PINNED: Record<string, string> = {
  employee: 'sticky -start-px z-10 bg-card group-hover:bg-hc-hover',
  actions: 'sticky -end-px z-10 bg-card group-hover:bg-hc-hover',
};

/** A column group's header, e.g. "Deductions", over the columns' own headers. */
const GROUPS: { label: string; columns: number; className?: string }[] = [
  { label: '₪', columns: 1, className: PINNED.employee },
  { label: t('Pay'), columns: 4, className: 'bg-gray-50' },
  { label: t('Deductions'), columns: 3 },
  { label: t('Pension'), columns: 3, className: 'bg-gray-50' },
  { label: t('Training fund'), columns: 2 },
  { label: '', columns: 3 },
];

const money = (
  key: keyof Figures,
  header: string,
  options: { strong?: boolean; title?: (row: Row) => string } = {},
): ColumnDef<TableFeaturesConfig, Row> => ({
  id: key,
  accessorFn: row => row.figures[key],
  header,
  cell: ({ row }) => (
    <span title={options.title?.(row.original)} className={cn(options.strong && 'font-medium')}>
      <Money value={row.original.figures[key]} muted />
    </span>
  ),
});

type Props = {
  month: string;
  records: SalaryRecord[];
  onEdit: (employeeId: string) => void;
  onInsert: () => void;
};

/** One month's salary records, one row per employee, with the month's totals. */
export function SalariesMonthTable({ month, records, onEdit, onInsert }: Props): ReactElement {
  const [sorting, setSorting] = useState<SortingState>([{ id: 'employee', desc: false }]);
  const rows = useMemo<Row[]>(
    () => records.map(record => ({ ...record, figures: salaryFigures(record) })),
    [records],
  );
  const totals = useMemo(() => sumFigures(records), [records]);
  const payrollMonth = month.slice(0, 7);

  const columns = useMemo<ColumnDef<TableFeaturesConfig, Row>[]>(
    () => [
      {
        id: 'employee',
        accessorFn: row => row.employee?.name ?? '',
        header: t('Employee'),
        cell: ({ row }) =>
          row.original.employee ? (
            <Link
              to={ROUTES.WORKERS.DETAIL(row.original.employee.id)}
              className="font-medium text-blue-700 hover:underline"
            >
              {row.original.employee.name}
            </Link>
          ) : (
            <span className="text-gray-500">{t('Unknown')}</span>
          ),
      },
      money('base', t('Base')),
      money('overtime', t('Global OT')),
      money('otherPay', t('Other'), {
        title: row => {
          const parts: [string, SalaryRecord['bonus']][] = [
            [t('Bonus'), row.bonus],
            [t('Gift'), row.gift],
            [t('Recovery'), row.recovery],
            [t('Vacation pay-out'), row.vacationTakeout],
            [t('Reserve duty'), row.reserveDutyPay],
            [t('Travel'), row.travelAndSubsistence],
          ];
          return parts
            .flatMap(([label, amount]) => (amount?.raw ? `${label}: ${ltr(amount.formatted)}` : []))
            .join('\n');
        },
      }),
      money('gross', t('Gross'), { strong: true }),
      money('incomeTax', t('Income tax')),
      money('nationalInsurance', t('NI')),
      money('health', t('Health')),
      money('pensionEmployee', t('Employee'), {
        title: row =>
          row.pensionFund
            ? `${row.pensionFund.name}${row.pensionEmployeePercentage ? ` (${row.pensionEmployeePercentage}%)` : ''}`
            : '',
      }),
      money('pensionEmployer', t('Employer'), {
        title: row => (row.pensionEmployerPercentage ? `${row.pensionEmployerPercentage}%` : ''),
      }),
      money('severance', t('Severance')),
      money('trainingFundEmployee', t('Employee'), { title: row => row.trainingFund?.name ?? '' }),
      money('trainingFundEmployer', t('Employer')),
      money('net', t('Net'), {
        strong: true,
        title: row =>
          row.voluntaryDeductions?.raw
            ? t('Transferred less voluntary deductions of {amount}', {
                amount: ltr(row.voluntaryDeductions.formatted),
              })
            : '',
      }),
      money('employerCost', t('Employer cost'), { strong: true }),
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        cell: ({ row }) => {
          const { employee } = row.original;
          return employee ? (
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={t('Edit the record of {name}', { name: employee.name })}
              onClick={() => onEdit(employee.id)}
            >
              <Pencil className="size-4" />
            </Button>
          ) : null;
        },
      },
    ],
    [onEdit],
  );

  const table = useTable({
    features: tableFeaturesConfig,
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
  });

  return (
    <section className="flex flex-col gap-2" data-testid="salaries-month">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">
          {formatMonth(payrollMonth)}
          {/* A block of its own: in Hebrew the count would join the year before it */}
          <span className="ms-2 inline-block text-sm font-normal text-gray-500">
            {records.length === 1
              ? t('1 employee')
              : t('{count} employees', { count: records.length })}
          </span>
        </h3>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={ROUTES.PAYROLL.MONTH(payrollMonth)}>{t('Payroll run')}</Link>
          </Button>
          <Button variant="outline" size="sm" onClick={onInsert}>
            <Plus className="size-4" />
            {t('Add record')}
          </Button>
        </div>
      </div>
      <div className="overflow-x-auto rounded-md border">
        {/* The lines belong to the cells: a pinned cell would hide those of its row. */}
        <Table className="border-separate border-spacing-0 [&_tbody_td]:border-b [&_td]:px-1.5 [&_th]:border-b [&_th]:px-1.5 [&_th]:whitespace-normal">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {GROUPS.map((group, index) => (
                <TableHead
                  // Groups are positional.
                  key={index}
                  colSpan={group.columns}
                  className={cn('h-7 text-center text-xs text-gray-500', group.className)}
                >
                  {group.label}
                </TableHead>
              ))}
            </TableRow>
            {table.getHeaderGroups().map(headerGroup => (
              <TableRow key={headerGroup.id} className="group">
                {headerGroup.headers.map(header => (
                  <TableHead
                    key={header.id}
                    className={cn(
                      header.column.id !== 'employee' && 'text-end rtl:text-start',
                      header.column.getCanSort() && 'cursor-pointer select-none',
                      PINNED[header.column.id],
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
            {table.getRowModel().rows.map(row => (
              <TableRow key={row.id} className="group" data-testid="salary-row">
                {row.getVisibleCells().map(cell => (
                  <TableCell
                    key={cell.id}
                    className={cn(
                      cell.column.id !== 'employee' && 'text-end rtl:text-start',
                      PINNED[cell.column.id],
                    )}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow className="group" data-testid="salaries-month-total">
              <TableCell className={cn(PINNED.employee, 'bg-hc-inset')}>{t('Total')}</TableCell>
              {SUMMED.map(key => (
                <TableCell key={key} className="text-end rtl:text-start">
                  <Money value={totals[key]} />
                </TableCell>
              ))}
              <TableCell />
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </section>
  );
}
