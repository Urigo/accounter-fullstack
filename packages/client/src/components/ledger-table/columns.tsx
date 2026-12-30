import { ChevronDown, ChevronUp } from 'lucide-react';
import type { ColumnDef } from '@tanstack/react-table';
import type { PaginatedTableFeaturesConfig } from '@/lib/table-features.js';
import { t } from '../../i18n/index.js';
import { Badge } from '../ui/badge.js';
import { Button } from '../ui/button.js';
import { AmountCell } from './amount-cell.js';
import { CounterpartyCell } from './counterparty-cell.js';
import { DateCell } from './date-cell.js';
import type { LedgerRecordRow } from './index.js';

const shouldHideCellForAccount = (
  row: { original: LedgerRecordRow },
  accountKey: 'debitAccount1' | 'creditAccount1' | 'debitAccount2' | 'creditAccount2',
) => {
  const account = row.original[accountKey];
  const diffAccount = row.original.diff?.[accountKey];
  return !account && !diffAccount;
};

export const columns: ColumnDef<PaginatedTableFeaturesConfig, LedgerRecordRow>[] = [
  {
    accessorKey: 'invoiceDate',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Invoice Date')}
          {column.getIsSorted() &&
            (column.getIsSorted() === 'asc' ? (
              <ChevronUp className="ms-2 h-4 w-4" />
            ) : (
              <ChevronDown className="ms-2 h-4 w-4" />
            ))}
        </Button>
      );
    },
    cell: ({ row }) => {
      return <DateCell date={row.original.invoiceDate} diff={row.original.diff?.invoiceDate} />;
    },
  },
  {
    accessorKey: 'valueDate',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Value Date')}
          {column.getIsSorted() &&
            (column.getIsSorted() === 'asc' ? (
              <ChevronUp className="ms-2 h-4 w-4" />
            ) : (
              <ChevronDown className="ms-2 h-4 w-4" />
            ))}
        </Button>
      );
    },
    cell: ({ row }) => {
      return <DateCell date={row.original.valueDate} diff={row.original.diff?.valueDate} />;
    },
  },
  {
    header: t('Debit Account (Main)'),
    columns: [
      {
        accessorKey: 'debitAccount1.name',
        header: ({ column }) => {
          return (
            <Button
              variant="ghost"
              onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            >
              {t('Account')}
              {column.getIsSorted() &&
                (column.getIsSorted() === 'asc' ? (
                  <ChevronUp className="ms-2 h-4 w-4" />
                ) : (
                  <ChevronDown className="ms-2 h-4 w-4" />
                ))}
            </Button>
          );
        },
        cell: ({ row }) => {
          return (
            <CounterpartyCell
              account={row.original.debitAccount1}
              hasDiff={!!row.original.diff}
              diffAccount={row.original.diff?.debitAccount1}
            />
          );
        },
      },
      {
        accessorKey: 'localCurrencyDebitAmount1.raw',
        header: ({ column }) => {
          return (
            <Button
              variant="ghost"
              onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            >
              {t('Amount')}
              {column.getIsSorted() &&
                (column.getIsSorted() === 'asc' ? (
                  <ChevronUp className="ms-2 h-4 w-4" />
                ) : (
                  <ChevronDown className="ms-2 h-4 w-4" />
                ))}
            </Button>
          );
        },
        cell: ({ row }) => {
          if (shouldHideCellForAccount(row, 'debitAccount1')) {
            return null;
          }
          return (
            <AmountCell
              foreignAmount={row.original.debitAmount1}
              localAmount={row.original.localCurrencyDebitAmount1}
              diff={
                row.original.diff
                  ? {
                      foreignAmount: row.original.diff.debitAmount1,
                      localAmount: row.original.diff.localCurrencyDebitAmount1,
                    }
                  : undefined
              }
            />
          );
        },
      },
    ],
  },
  {
    header: t('Credit Account (Main)'),
    columns: [
      {
        accessorKey: 'creditAccount1.name',
        header: ({ column }) => {
          return (
            <Button
              variant="ghost"
              onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            >
              {t('Account')}
              {column.getIsSorted() &&
                (column.getIsSorted() === 'asc' ? (
                  <ChevronUp className="ms-2 h-4 w-4" />
                ) : (
                  <ChevronDown className="ms-2 h-4 w-4" />
                ))}
            </Button>
          );
        },
        cell: ({ row }) => {
          return (
            <CounterpartyCell
              account={row.original.creditAccount1}
              hasDiff={!!row.original.diff}
              diffAccount={row.original.diff?.creditAccount1}
            />
          );
        },
      },
      {
        accessorKey: 'localCurrencyCreditAmount1.raw',
        header: ({ column }) => {
          return (
            <Button
              variant="ghost"
              onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            >
              {t('Amount')}
              {column.getIsSorted() &&
                (column.getIsSorted() === 'asc' ? (
                  <ChevronUp className="ms-2 h-4 w-4" />
                ) : (
                  <ChevronDown className="ms-2 h-4 w-4" />
                ))}
            </Button>
          );
        },
        cell: ({ row }) => {
          if (shouldHideCellForAccount(row, 'creditAccount1')) {
            return null;
          }
          return (
            <AmountCell
              foreignAmount={row.original.creditAmount1}
              localAmount={row.original.localCurrencyCreditAmount1}
              diff={
                row.original.diff
                  ? {
                      foreignAmount: row.original.diff.creditAmount1,
                      localAmount: row.original.diff.localCurrencyCreditAmount1,
                    }
                  : undefined
              }
            />
          );
        },
      },
    ],
  },
  {
    header: t('Debit Account (Secondary)'),
    columns: [
      {
        accessorKey: 'debitAccount2.name',
        header: ({ column }) => {
          return (
            <Button
              variant="ghost"
              onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            >
              {t('Account')}
              {column.getIsSorted() &&
                (column.getIsSorted() === 'asc' ? (
                  <ChevronUp className="ms-2 h-4 w-4" />
                ) : (
                  <ChevronDown className="ms-2 h-4 w-4" />
                ))}
            </Button>
          );
        },
        cell: ({ row }) => {
          return (
            <CounterpartyCell
              account={row.original.debitAccount2}
              hasDiff={!!row.original.diff}
              diffAccount={row.original.diff?.debitAccount2}
            />
          );
        },
      },
      {
        accessorKey: 'localCurrencyDebitAmount2.raw',
        header: ({ column }) => {
          return (
            <Button
              variant="ghost"
              onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            >
              {t('Amount')}
              {column.getIsSorted() &&
                (column.getIsSorted() === 'asc' ? (
                  <ChevronUp className="ms-2 h-4 w-4" />
                ) : (
                  <ChevronDown className="ms-2 h-4 w-4" />
                ))}
            </Button>
          );
        },
        cell: ({ row }) => {
          if (shouldHideCellForAccount(row, 'debitAccount2')) {
            return null;
          }
          return (
            <AmountCell
              foreignAmount={row.original.debitAmount2}
              localAmount={row.original.localCurrencyDebitAmount2}
              diff={
                row.original.diff
                  ? {
                      foreignAmount: row.original.diff.debitAmount2,
                      localAmount: row.original.diff.localCurrencyDebitAmount2,
                    }
                  : undefined
              }
            />
          );
        },
      },
    ],
  },
  {
    header: t('Credit Account (Secondary)'),
    columns: [
      {
        accessorKey: 'creditAccount2.name',
        header: ({ column }) => {
          return (
            <Button
              variant="ghost"
              onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            >
              {t('Account')}
              {column.getIsSorted() &&
                (column.getIsSorted() === 'asc' ? (
                  <ChevronUp className="ms-2 h-4 w-4" />
                ) : (
                  <ChevronDown className="ms-2 h-4 w-4" />
                ))}
            </Button>
          );
        },
        cell: ({ row }) => {
          return (
            <CounterpartyCell
              account={row.original.creditAccount2}
              hasDiff={!!row.original.diff}
              diffAccount={row.original.diff?.creditAccount2}
            />
          );
        },
      },
      {
        accessorKey: 'localCurrencyCreditAmount2.raw',
        header: ({ column }) => {
          return (
            <Button
              variant="ghost"
              onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            >
              {t('Amount')}
              {column.getIsSorted() &&
                (column.getIsSorted() === 'asc' ? (
                  <ChevronUp className="ms-2 h-4 w-4" />
                ) : (
                  <ChevronDown className="ms-2 h-4 w-4" />
                ))}
            </Button>
          );
        },
        cell: ({ row }) => {
          if (shouldHideCellForAccount(row, 'creditAccount2')) {
            return null;
          }
          return (
            <AmountCell
              foreignAmount={row.original.creditAmount2}
              localAmount={row.original.localCurrencyCreditAmount2}
              diff={
                row.original.diff
                  ? {
                      foreignAmount: row.original.diff.creditAmount2,
                      localAmount: row.original.diff.localCurrencyCreditAmount2,
                    }
                  : undefined
              }
            />
          );
        },
      },
    ],
  },
  {
    accessorKey: 'description',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Details')}
          {column.getIsSorted() &&
            (column.getIsSorted() === 'asc' ? (
              <ChevronUp className="ms-2 h-4 w-4" />
            ) : (
              <ChevronDown className="ms-2 h-4 w-4" />
            ))}
        </Button>
      );
    },
    cell: ({ row: { original } }) => {
      const isDiff = original.diff && original.diff.description !== original.description;
      return (
        <div className="flex flex-col whitespace-normal">
          <p className={isDiff ? 'line-through' : ''}>{original.description}</p>
          {isDiff && (
            <div className="border-2 border-yellow-500 rounded-md">
              {original.diff?.description}
            </div>
          )}
        </div>
      );
    },
  },
  {
    accessorKey: 'reference',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Reference')}
          {column.getIsSorted() &&
            (column.getIsSorted() === 'asc' ? (
              <ChevronUp className="ms-2 h-4 w-4" />
            ) : (
              <ChevronDown className="ms-2 h-4 w-4" />
            ))}
        </Button>
      );
    },
    cell: ({ row: { original } }) => {
      const isDiff = original.diff && original.diff.reference !== original.reference;
      return (
        <div className="flex flex-col whitespace-normal">
          <p className={isDiff ? 'line-through' : ''}>{original.reference}</p>
          {isDiff && (
            <div className="border-2 border-yellow-500 rounded-md">{original.diff?.reference}</div>
          )}
        </div>
      );
    },
  },
  {
    accessorKey: 'matchingStatus',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Status')}
          {column.getIsSorted() &&
            (column.getIsSorted() === 'asc' ? (
              <ChevronUp className="ms-2 h-4 w-4" />
            ) : (
              <ChevronDown className="ms-2 h-4 w-4" />
            ))}
        </Button>
      );
    },
    cell: ({
      row: {
        original: { matchingStatus },
      },
    }) => {
      if (matchingStatus) {
        const color =
          matchingStatus === 'Deleted'
            ? 'bg-red-500'
            : matchingStatus === 'Diff'
              ? 'bg-yellow-500'
              : 'bg-green-500';
        return (
          <Badge variant="default" className={color}>
            {matchingStatus === 'Deleted'
              ? t('Deleted')
              : matchingStatus === 'Diff'
                ? t('Diff')
                : t('New')}
          </Badge>
        );
      }
      return null;
    },
  },
];
