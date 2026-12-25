import { ChevronDown, ChevronUp } from 'lucide-react';
import type { ColumnDef } from '@tanstack/react-table';
import type { TableFeaturesConfig } from '@/lib/table-features.js';
import type { TableDocumentsRowFieldsFragment } from '../../gql/graphql.js';
import { t } from '../../i18n/index.js';
import {
  DiscussionCounter,
  type DiscussionCounts,
} from '../charges/discussions/discussion-counter.js';
import { Button } from '../ui/button.js';
import { Checkbox } from '../ui/checkbox.js';
import {
  Amount,
  Creditor,
  DateCell,
  Debtor,
  Description,
  Files,
  Preview,
  Remarks,
  Serial,
  TypeCell,
  Vat,
} from './cells/index.js';
import { DocumentActionsMenu } from './document-actions-menu.js';
import { DocumentsBatchActionsMenu } from './documents-batch-actions-menu.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment TableDocumentsRowFields on Document {
    id
    documentType
    image
    file
    description
    remarks
    charge {
      id
    }
    possibleDuplicates {
      reasons
      document {
        id
        documentType
        charge {
          id
        }
        ... on FinancialDocument {
          serialNumber
          date
          amount {
            formatted
          }
        }
      }
    }
    ... on FinancialDocument {
      amount {
        raw
        formatted
        currency
      }
      missingInfoSuggestions {
        amount {
          raw
          formatted
          currency
        }
        isIncome
        vat {
          raw
          formatted
          currency
        }
        counterparty {
          __typename
          id
          name
        }
        owner {
          __typename
          id
          name
        }
      }
      date
      vat {
        raw
        formatted
        currency
      }
      serialNumber
      allocationNumber
      creditor {
        __typename
        id
        name
        ... on LtdFinancialEntity {
          country {
            id
            code
          }
        }
      }
      debtor {
        __typename
        id
        name
        ... on LtdFinancialEntity {
          country {
            id
            code
          }
        }
      }
      issuedDocumentInfo {
        id
        status
        originalDocument {
          income {
            description
          }
        }
      }
    }
  }
`;

export type DocumentsTableRowType = TableDocumentsRowFieldsFragment & {
  onUpdate: () => void;
  editDocument: () => void;
  /** Called when removing the document emptied its charge and the server deleted the charge too. */
  onChargeDeleted?: (chargeId: string) => void;
  /** Set where the table sits in a charge's details: the counter and what it opens. */
  discussions?: { summary: DiscussionCounts | undefined; onOpen: () => void };
};

export interface DocumentsTableColumnsOptions {
  /** Include the menu items that navigate to the document's charge. */
  withChargeLink?: boolean;
  /**
   * Add the checkbox column and the batch-actions menu that operates on the selection. Off by
   * default so the tables embedded in a charge or a match — which show a handful of rows belonging
   * to one thing — do not grow a bulk-action affordance they have no use for.
   */
  withSelection?: boolean;
  /**
   * Add the discussions counter column. For the table inside a charge's details, which opens the
   * Discussions section there; elsewhere there is no section to open.
   */
  withDiscussions?: boolean;
}

/**
 * Build the shared documents-table columns. It is a factory rather than a constant because the
 * actions column takes per-host options; `columns` below is the default, option-less column set.
 *
 * Typed against the non-paginated feature set. `ColumnDef` is invariant in the feature set, so the
 * paginated all-documents screen casts this array in `usePaginatedDocumentsTable` — sound because these
 * definitions touch no pagination API.
 */
export function getDocumentsTableColumns({
  withChargeLink = false,
  withSelection = false,
  withDiscussions = false,
}: DocumentsTableColumnsOptions = {}): ColumnDef<TableFeaturesConfig, DocumentsTableRowType>[] {
  return [
    ...(withSelection
      ? ([
          {
            id: 'select',
            header: ({ table }) => (
              <div className="flex flex-row gap-1 items-center">
                <Checkbox
                  checked={
                    table.getIsAllPageRowsSelected() ||
                    (table.getIsSomePageRowsSelected() && 'indeterminate')
                  }
                  onCheckedChange={value => table.toggleAllPageRowsSelected(!!value)}
                  aria-label={t('Select all')}
                />
                <DocumentsBatchActionsMenu table={table} />
              </div>
            ),
            cell: ({ row }) => (
              <Checkbox
                checked={row.getIsSelected()}
                onCheckedChange={value => row.toggleSelected(!!value)}
                aria-label={t('Select row')}
              />
            ),
            enableSorting: false,
            enableHiding: false,
          },
        ] satisfies ColumnDef<TableFeaturesConfig, DocumentsTableRowType>[])
      : []),
    {
      id: 'preview',
      // No `accessorKey`: the thumbnail is rendered from `image`, but sorting documents by their
      // image URL would be meaningless.
      header: t('preview'),
      enableSorting: false,
      cell: ({ row }) => {
        return <Preview document={row.original} />;
      },
    },
    {
      id: 'date',
      accessorKey: 'date',
      sortFn: row => {
        return 'date' in row.original && row.original.date
          ? new Date(row.original.date).getTime()
          : 0;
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
        return <DateCell document={row.original} />;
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
        return <Amount document={row.original} />;
      },
    },
    {
      id: 'vat',
      accessorKey: 'vat.raw',
      header: ({ column }) => {
        return (
          <Button
            variant="ghost"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          >
            {t('VAT')}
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
        return <Vat document={row.original} />;
      },
    },
    {
      id: 'type',
      accessorKey: 'documentType',
      header: ({ column }) => {
        return (
          <Button
            variant="ghost"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          >
            {t('Type')}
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
          <TypeCell
            document={row.original}
            isOpen={
              'issuedDocumentInfo' in row.original &&
              row.original.issuedDocumentInfo?.status === 'OPEN'
            }
          />
        );
      },
    },
    {
      id: 'serial',
      accessorKey: 'serialNumber',
      header: ({ column }) => {
        return (
          <Button
            variant="ghost"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          >
            {t('Serial')}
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
        return <Serial document={row.original} />;
      },
    },
    {
      id: 'description',
      accessorKey: 'description',
      header: t('Description'),
      cell: ({ row }) => {
        return <Description document={row.original} />;
      },
    },
    {
      id: 'remarks',
      accessorKey: 'remarks',
      header: t('Remarks'),
      cell: ({ row }) => {
        return <Remarks document={row.original} />;
      },
    },
    {
      id: 'creditor',
      accessorKey: 'creditor.name',
      header: ({ column }) => {
        return (
          <Button
            variant="ghost"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          >
            {t('Creditor')}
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
        return <Creditor document={row.original} onChange={row.original.onUpdate} />;
      },
    },
    {
      id: 'debtor',
      accessorKey: 'debtor.name',
      header: ({ column }) => {
        return (
          <Button
            variant="ghost"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          >
            {t('Debtor')}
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
        return <Debtor document={row.original} onChange={row.original.onUpdate} />;
      },
    },
    {
      id: 'file',
      accessorKey: 'file',
      header: ({ column }) => {
        return (
          <Button
            variant="ghost"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          >
            {t('files')}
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
        return <Files document={row.original} />;
      },
    },
    ...(withDiscussions
      ? ([
          {
            id: 'discussions',
            header: () => <span className="sr-only">{t('Discussions')}</span>,
            enableSorting: false,
            enableHiding: false,
            cell: ({ row }) => (
              <DiscussionCounter
                summary={row.original.discussions?.summary}
                onOpen={row.original.discussions?.onOpen}
              />
            ),
          },
        ] satisfies ColumnDef<TableFeaturesConfig, DocumentsTableRowType>[])
      : []),
    {
      id: 'actions',
      enableHiding: false,
      enableSorting: false,
      cell: ({ row }) => {
        return <DocumentActionsMenu document={row.original} withChargeLink={withChargeLink} />;
      },
    },
  ];
}

/** The default column set, used by hosts that need no per-host options. */
export const columns = getDocumentsTableColumns();
