import { ChevronDown, ChevronUp } from 'lucide-react';
import type { ColumnDef } from '@tanstack/react-table';
import type { ChargeType } from '@/helpers/charges.js';
import type { PaginatedTableFeaturesConfig } from '@/lib/table-features.js';
import type { TransactionForTransactionsTableFieldsFragment } from '../../gql/graphql.js';
import { t } from '../../i18n/index.js';
import {
  DiscussionCounter,
  type DiscussionCounts,
} from '../charges/discussions/discussion-counter.js';
import { ChargeNavigateButton, EditMiniButton, InsertMiscExpenseModal } from '../common/index.js';
import { Button } from '../ui/button.js';
import {
  Account,
  Amount,
  Counterparty,
  DebitDate,
  Description,
  EventDate,
  SourceID,
} from './cells/index.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment TransactionForTransactionsTableFields on Transaction {
    id
    isFee
    swiftStatus {
      state
      description
    }
    chargeId
    eventDate
    effectiveDate
    sourceEffectiveDate
    amount {
      raw
      formatted
    }
    cryptoExchangeRate {
      rate
    }
    account {
      id
      name
      type
    }
    sourceDescription
    referenceKey
    counterparty {
      __typename
      name
      id
    }
    missingInfoSuggestions {
      business {
        id
      }
    }
  }
`;

export type TransactionsTableRowType = TransactionForTransactionsTableFieldsFragment & {
  onUpdate: () => void;
  editTransaction: (id: string) => void;
  enableEdit?: boolean;
  enableChargeLink?: boolean;
  /**
   * The type of the charge these transactions belong to, when the table is rendered inside
   * one. Lets a cell narrow its behaviour to a charge kind — the counterparty picker offers
   * securities only, on a foreign-securities trade.
   */
  chargeType?: ChargeType;
  /** Set where the table sits in a charge's details: the counter and what it opens. */
  discussions?: { summary: DiscussionCounts | undefined; onOpen: () => void };
};

export const columns: ColumnDef<PaginatedTableFeaturesConfig, TransactionsTableRowType>[] = [
  {
    accessorKey: 'counterparty.name',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Counterparty')}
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
      return <Counterparty transaction={row.original} onChange={row.original.onUpdate} />;
    },
  },
  {
    accessorKey: 'eventDate',
    sortFn: row => {
      return 'eventDate' in row.original && row.original.eventDate
        ? new Date(row.original.eventDate).getTime()
        : 0;
    },
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Event Date')}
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
      return <EventDate transaction={row.original} />;
    },
  },
  {
    accessorKey: 'effectiveDate',
    sortFn: row => {
      return 'effectiveDate' in row.original && row.original.effectiveDate
        ? new Date(row.original.effectiveDate).getTime()
        : 0;
    },
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Debit Date')}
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
      return <DebitDate transaction={row.original} />;
    },
  },
  {
    accessorKey: 'amount.raw',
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
      return <Amount transaction={row.original} />;
    },
  },
  {
    accessorKey: 'account.name',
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
      return <Account transaction={row.original} />;
    },
  },
  {
    accessorKey: 'sourceDescription',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Description')}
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
      return <Description transaction={row.original} />;
    },
  },
  {
    accessorKey: 'referenceKey',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Reference#')}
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
      return <SourceID transaction={row.original} />;
    },
  },
];

/** The counter of a row's discussions, for the table inside a charge's details. */
export const discussionsColumn: ColumnDef<PaginatedTableFeaturesConfig, TransactionsTableRowType> =
  {
    id: 'discussions',
    header: () => <span className="sr-only">{t('Discussions')}</span>,
    enableSorting: false,
    cell: ({ row }) => (
      <DiscussionCounter
        summary={row.original.discussions?.summary}
        onOpen={row.original.discussions?.onOpen}
      />
    ),
  };

export const actionsColumn: ColumnDef<PaginatedTableFeaturesConfig, TransactionsTableRowType> = {
  accessorKey: 'id',
  header: t('Actions'),
  cell: ({ row }) => {
    if (row.original.enableEdit) {
      return (
        <>
          <EditMiniButton
            onClick={() => row.original.editTransaction(row.original.id)}
            tooltip={t('Edit Transaction')}
          />
          <InsertMiscExpenseModal
            chargeId={row.original.chargeId}
            transactionId={row.original.id}
            onDone={row.original.onUpdate}
          />
        </>
      );
    }
    if (row.original.enableChargeLink) {
      return <ChargeNavigateButton chargeId={row.original.chargeId} />;
    }
    return null;
  },
};
