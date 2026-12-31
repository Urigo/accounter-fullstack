import type { ReactElement } from 'react';
import { ArrowUpDown, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import type { TableFeaturesConfig } from '@/lib/table-features.js';
import { formatTimelessDate, type TimelessDateString } from '../../../helpers/dates.js';
import { t } from '../../../i18n/index.js';
import type { ExpensesQuery } from '../../../relay/__generated__/ExpensesQuery.graphql.js';
import { ROUTES } from '../../../router/routes.js';
import { NetSuiteState } from '../../netsuite/netsuite-parts.js';
import { Button } from '../../ui/button.js';
import { Checkbox } from '../../ui/checkbox.js';
import { ExpenseStatusBadge, ReceiptThumbnail } from '../expense-parts.js';

export type ExpenseRow = ExpensesQuery['response']['employeeExpenses'][number];

type ExpenseColumn = ColumnDef<TableFeaturesConfig, ExpenseRow>;

function sortableHeader(label: string) {
  return function Header({
    column,
  }: {
    column: { toggleSorting: (desc?: boolean) => void; getIsSorted: () => false | 'asc' | 'desc' };
  }): ReactElement {
    return (
      <Button
        variant="ghost"
        className="-ms-3"
        onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
      >
        {label}
        <ArrowUpDown className="size-3.5" />
      </Button>
    );
  };
}

/** What stands for a missing value, for the eye and for a screen reader. */
const none = <span className="text-hc-fg-2">–</span>;

/** Laid out like the expense lines of NetSuite, which the bookkeeper compares them with. */
export function expenseColumns({
  netSuite,
  onOpen,
}: {
  /** Whether a NetSuite account is connected, with account numbers and tax codes of its own */
  netSuite: boolean;
  onOpen: (expense: ExpenseRow) => void;
}): ExpenseColumn[] {
  return [
    {
      id: 'select',
      enableSorting: false,
      header: ({ table }) => (
        <Checkbox
          checked={
            table.getIsAllRowsSelected() || (table.getIsSomeRowsSelected() && 'indeterminate')
          }
          onCheckedChange={value => table.toggleAllRowsSelected(!!value)}
          aria-label={t('Select all')}
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={value => row.toggleSelected(!!value)}
          onClick={event => event.stopPropagation()}
          aria-label={t('Select row')}
        />
      ),
    },
    {
      id: 'receipt',
      enableSorting: false,
      header: t('Receipt'),
      cell: ({ row }) => <ReceiptThumbnail expense={row.original} className="size-9" />,
    },
    {
      accessorKey: 'date',
      header: sortableHeader(t('Date')),
      cell: ({ row }) => (
        <span className="whitespace-nowrap">
          {formatTimelessDate(row.original.date as TimelessDateString)}
        </span>
      ),
    },
    { accessorKey: 'employeeName', header: sortableHeader(t('Employee')) },
    {
      id: 'trip',
      accessorFn: expense => expense.businessTripName ?? '',
      header: sortableHeader(t('Trip')),
      cell: ({ row: { original: expense } }) =>
        expense.businessTripId ? (
          <Link
            to={ROUTES.BUSINESS_TRIPS.DETAIL(expense.businessTripId)}
            className="text-blue-700 hover:underline"
            onClick={event => event.stopPropagation()}
          >
            <bdi>{expense.businessTripName}</bdi>
          </Link>
        ) : (
          <span className="text-hc-fg-2">{t('Office')}</span>
        ),
    },
    {
      id: 'type',
      accessorFn: expense => expense.type.name,
      header: sortableHeader(t('Type')),
      cell: ({ row: { original: expense } }) => (
        <div className="min-w-40 max-w-60">
          <button
            type="button"
            className="text-start font-medium hover:underline"
            onClick={event => {
              event.stopPropagation();
              onOpen(expense);
            }}
          >
            {expense.type.name}
          </button>
          <p className="truncate text-hc-fg-2 rtl:text-right" dir="auto">
            {[expense.merchant, expense.description].filter(Boolean).join(' · ')}
          </p>
          {expense.possibleDuplicate && (
            <p className="flex items-center gap-1 text-amber-800">
              <TriangleAlert className="size-3.5" aria-hidden="true" />
              {t('Maybe entered twice')}
            </p>
          )}
        </div>
      ),
    },
    ...(netSuite
      ? ([
          {
            id: 'account',
            accessorFn: expense => expense.netSuiteBooking?.accountNumber ?? '',
            header: sortableHeader(t('Account')),
            cell: ({ row: { original: expense } }) => {
              const booking = expense.netSuiteBooking;
              return booking ? (
                <div className="min-w-24 max-w-44">
                  <bdi className="tabular-nums">{booking.accountNumber}</bdi>
                  <p
                    className="truncate text-hc-fg-2 rtl:text-right"
                    dir="auto"
                    title={booking.accountName ?? undefined}
                  >
                    {booking.accountName}
                  </p>
                </div>
              ) : (
                <span className="text-amber-800">{t('Not chosen')}</span>
              );
            },
          },
        ] satisfies ExpenseColumn[])
      : []),
    {
      id: 'amount',
      accessorFn: expense => expense.amount.raw,
      header: sortableHeader(t('Amount')),
      cell: ({ row }) => (
        <bdi dir="ltr" className="whitespace-nowrap font-medium tabular-nums">
          {row.original.amount.formatted}
        </bdi>
      ),
    },
    {
      id: 'vat',
      accessorFn: expense => expense.vat?.raw ?? 0,
      header: sortableHeader(t('VAT')),
      cell: ({ row: { original: expense } }) => {
        const taxCode = netSuite ? expense.netSuiteBooking?.taxCode : null;
        return (
          <>
            {expense.vat ? (
              <bdi dir="ltr" className="whitespace-nowrap tabular-nums">
                {expense.vat.formatted}
              </bdi>
            ) : (
              !taxCode && none
            )}
            {/* the tax code it goes to NetSuite with */}
            {taxCode && (
              <p
                className="max-w-32 truncate text-hc-fg-2 rtl:text-right"
                dir="auto"
                title={taxCode}
              >
                {taxCode}
              </p>
            )}
          </>
        );
      },
    },
    {
      accessorKey: 'status',
      header: sortableHeader(t('Status')),
      cell: ({ row }) => <ExpenseStatusBadge expense={row.original} />,
    },
    ...(netSuite
      ? ([
          {
            id: 'netSuite',
            accessorFn: expense => expense.netSuiteDocument?.number ?? '',
            header: 'NetSuite',
            cell: ({ row: { original: expense } }) =>
              expense.netSuiteDocument ? (
                <NetSuiteState document={expense.netSuiteDocument} />
              ) : (
                none
              ),
          },
        ] satisfies ExpenseColumn[])
      : []),
  ];
}
