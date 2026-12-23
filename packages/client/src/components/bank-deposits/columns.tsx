import { ChevronDown, ChevronUp } from 'lucide-react';
import type { ColumnDef } from '@tanstack/react-table';
import type { TableFeaturesConfig } from '@/lib/table-features.js';
import type { Currency, DepositTransactionFieldsFragment } from '../../gql/graphql.js';
import { t } from '../../i18n/index.js';
import { Button } from '../ui/button.js';
import {
  Amount,
  CumulativeBalance,
  DateCell,
  DepositIndicator,
  Interest,
  LocalAmount,
  LocalCumulativeBalance,
} from './cells/index.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment DepositTransactionFields on Transaction {
    id
    eventDate
    effectiveDate
    referenceKey
    chargeId
    amount {
      raw
      formatted
      currency
    }
    debitExchangeRates {
      aud
      cad
      eur
      gbp
      jpy
      sek
      usd
      date
    }
    eventExchangeRates {
      aud
      cad
      eur
      gbp
      jpy
      sek
      usd
      date
    }
  }
`;

export { DepositTransactionFieldsFragmentDoc } from '../../gql/graphql.js';

/**
 * A row of the deposit table: a bank transaction, or one of the amounts the bank realized on a
 * deposit event without a transaction of its own (see the deposit timeline).
 */
export type DepositRowKind = 'transaction' | 'capitalizedInterest' | 'tax' | 'revaluation';

export type DepositTransactionRowType = Omit<
  DepositTransactionFieldsFragment,
  // read only to tell interest lines from principal movements; realized rows have neither
  'effectiveDate' | 'referenceKey'
> & {
  kind: DepositRowKind;
  /** For realized rows: where the figure comes from (bank report, allocated, inferred) */
  source?: string | null;
  cumulativeBalance: number;
  localCumulativeBalance: number;
  localAmount: number;
  localCurrency: Currency;
  totalInterest: number;
  isInterest: boolean;
};

export const columns: ColumnDef<TableFeaturesConfig, DepositTransactionRowType>[] = [
  {
    id: 'date',
    accessorKey: 'eventDate',
    sortFn: row => {
      return row.original.eventDate ? new Date(row.original.eventDate).getTime() : 0;
    },
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Date')}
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
      return <DateCell transaction={row.original} />;
    },
  },
  {
    id: 'indicator',
    accessorKey: 'amount.raw',
    header: t('Type'),
    cell: ({ row }) => {
      return <DepositIndicator transaction={row.original} />;
    },
  },
  {
    id: 'amount',
    accessorKey: 'amount.raw',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Origin Amount')}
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
      return <Amount transaction={row.original} />;
    },
  },
  {
    id: 'cumulativeBalance',
    accessorKey: 'cumulativeBalance',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Origin Balance')}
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
      return <CumulativeBalance transaction={row.original} />;
    },
  },
  {
    id: 'totalInterest',
    accessorKey: 'totalInterest',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Interest')}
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
      return <Interest transaction={row.original} />;
    },
  },
  {
    id: 'localAmount',
    accessorKey: 'localAmount',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Local Amount')}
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
      return <LocalAmount transaction={row.original} />;
    },
  },
  {
    id: 'localCumulativeBalance',
    accessorKey: 'localCumulativeBalance',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Local Balance')}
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
      return <LocalCumulativeBalance transaction={row.original} />;
    },
  },
];
