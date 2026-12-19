import { format } from 'date-fns';
import { Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  type ColumnDef,
  type ColumnVisibilityState,
  type Row,
  type Table,
} from '@tanstack/react-table';
import type { PaginatedTableFeaturesConfig } from '@/lib/table-features.js';
import { t } from '../../i18n/index.js';
import { ROUTES } from '../../router/routes.js';
import { DataTableColumnHeader } from '../common/data-table-column-header.js';
import { IrsCodeWithSource } from '../common/irs-code-with-source.js';
import { Badge } from '../ui/badge.js';
import { Checkbox } from '../ui/checkbox.js';
import { BusinessRowActions } from './business-row-actions.js';
import { formatLocality, type BusinessTableMeta, type BusinessTableRow } from './business-rows.js';

function formatDate(value: Date | null): string {
  // A failed `new Date(...)` parse yields an Invalid Date (truthy), which makes date-fns `format`
  // throw a RangeError and crash the row — guard on the timestamp being a real number.
  return value && !Number.isNaN(value.getTime()) ? format(value, 'dd/MM/yyyy') : '—';
}

/** Null-safe date sort comparator (missing dates sort first ascending). */
function sortByDate(field: 'createdAt' | 'updatedAt') {
  return (
    a: Row<PaginatedTableFeaturesConfig, BusinessTableRow>,
    b: Row<PaginatedTableFeaturesConfig, BusinessTableRow>,
  ) => (a.original[field]?.getTime() ?? 0) - (b.original[field]?.getTime() ?? 0);
}

/** Usage cells show the count, a spinner while the lazy usage query is in flight, or a dash. */
function usageCell(
  value: number | null,
  table: Table<PaginatedTableFeaturesConfig, BusinessTableRow>,
) {
  if (value != null) {
    return value;
  }
  const meta = table.options.meta as BusinessTableMeta | undefined;
  return meta?.usageFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : '—';
}

export const columns: ColumnDef<PaginatedTableFeaturesConfig, BusinessTableRow>[] = [
  {
    id: 'select',
    header: ({ table }) => (
      <Checkbox
        checked={
          table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() && 'indeterminate')
        }
        onCheckedChange={value => table.toggleAllPageRowsSelected(!!value)}
        aria-label={t('Select all')}
      />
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
  {
    accessorKey: 'name',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Name')} />,
    cell: ({ row }) => {
      const { id, name, hebrewName } = row.original;
      return (
        <Link
          to={ROUTES.BUSINESSES.DETAIL(id)}
          state={{ from: ROUTES.BUSINESSES.ALL }}
          className="font-medium text-blue-600 hover:underline"
        >
          {name}
          {hebrewName ? (
            <span className="block text-xs text-muted-foreground">{hebrewName}</span>
          ) : null}
        </Link>
      );
    },
  },
  {
    id: 'locality',
    accessorFn: row => formatLocality(row),
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Locality')} />,
    cell: ({ row }) => formatLocality(row.original) || '—',
  },
  {
    accessorKey: 'governmentId',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('VAT number')} />,
    cell: ({ row }) => row.original.governmentId ?? '—',
  },
  {
    accessorKey: 'createdAt',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Created')} />,
    sortFn: sortByDate('createdAt'),
    cell: ({ row }) => formatDate(row.original.createdAt),
  },
  {
    accessorKey: 'updatedAt',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Updated')} />,
    sortFn: sortByDate('updatedAt'),
    cell: ({ row }) => formatDate(row.original.updatedAt),
  },
  // Categorization
  {
    id: 'sortCode',
    accessorFn: row => row.sortCodeKey,
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Sort code')} />,
    cell: ({ row }) => {
      const { sortCodeKey, sortCodeName } = row.original;
      if (sortCodeKey == null && !sortCodeName) {
        return '—';
      }
      return (
        <div className="flex flex-col leading-tight">
          {sortCodeKey != null && <span className="font-medium">{sortCodeKey}</span>}
          {sortCodeName && <span className="text-xs text-muted-foreground">{sortCodeName}</span>}
        </div>
      );
    },
  },
  {
    id: 'taxCategory',
    header: t('Tax category'),
    cell: ({ row }) => row.original.taxCategoryName ?? '—',
  },
  {
    id: 'irsCode',
    // The IRS code the business reports under: its own, or else its sort code's default
    accessorFn: row => row.irsCode ?? row.sortCodeDefaultIrsCode,
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('IRS code')} />,
    cell: ({ row }) => (
      <IrsCodeWithSource
        irsCode={row.original.irsCode}
        defaultIrsCode={row.original.sortCodeDefaultIrsCode}
      />
    ),
  },
  {
    id: 'pcn874RecordType',
    header: t('PCN874 type'),
    cell: ({ row }) => row.original.pcn874RecordType ?? '—',
  },
  // Extension tags
  {
    id: 'isClient',
    header: t('Client'),
    cell: ({ row }) =>
      row.original.isClient ? <Badge variant="outline">{t('Client')}</Badge> : '—',
  },
  {
    id: 'isAdmin',
    header: t('Admin'),
    cell: ({ row }) => (row.original.isAdmin ? <Badge variant="outline">{t('Admin')}</Badge> : '—'),
  },
  {
    id: 'status',
    header: t('Status'),
    cell: ({ row }) =>
      row.original.isActive ? (
        <Badge variant="secondary">{t('Active')}</Badge>
      ) : (
        <Badge variant="destructive">{t('Inactive')}</Badge>
      ),
  },
  // Suggestion defaults
  {
    id: 'description',
    header: t('Description'),
    cell: ({ row }) => row.original.suggestionDescription ?? '—',
  },
  {
    id: 'tags',
    header: t('Tags'),
    cell: ({ row }) =>
      row.original.suggestionTags.length ? (
        <div className="flex flex-wrap gap-1">
          {row.original.suggestionTags.map(tag => (
            <Badge key={tag} variant="outline">
              {tag}
            </Badge>
          ))}
        </div>
      ) : (
        '—'
      ),
  },
  // Usage (lazy)
  {
    accessorKey: 'totalTransactions',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Transactions')} />,
    cell: ({ row, table }) => usageCell(row.original.totalTransactions, table),
  },
  {
    accessorKey: 'totalDocuments',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Documents')} />,
    cell: ({ row, table }) => usageCell(row.original.totalDocuments, table),
  },
  {
    accessorKey: 'totalMiscExpenses',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Misc expenses')} />,
    cell: ({ row, table }) => usageCell(row.original.totalMiscExpenses, table),
  },
  {
    accessorKey: 'totalLedgerRecords',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Ledger records')} />,
    cell: ({ row, table }) => usageCell(row.original.totalLedgerRecords, table),
  },
  {
    id: 'actions',
    enableHiding: false,
    enableSorting: false,
    cell: ({ row, table }) => <BusinessRowActions row={row.original} table={table} />,
  },
];

/** Usage column ids — the lazy group that triggers the usage query when enabled. */
export const USAGE_COLUMN_IDS = [
  'totalTransactions',
  'totalDocuments',
  'totalMiscExpenses',
  'totalLedgerRecords',
];

/** Column groups, used by the column-visibility toggle. */
export const COLUMN_GROUPS: { label: string; columns: { id: string; label: string }[] }[] = [
  { label: t('Core'), columns: [{ id: 'name', label: t('Name') }] },
  {
    label: t('Main'),
    columns: [
      { id: 'locality', label: t('Locality') },
      { id: 'governmentId', label: t('VAT number') },
      { id: 'createdAt', label: t('Created') },
      { id: 'updatedAt', label: t('Updated') },
    ],
  },
  {
    label: t('Categorization'),
    columns: [
      { id: 'sortCode', label: t('Sort code') },
      { id: 'taxCategory', label: t('Tax category') },
      { id: 'irsCode', label: t('IRS code') },
      { id: 'pcn874RecordType', label: t('PCN874 type') },
    ],
  },
  {
    label: t('Extension tags'),
    columns: [
      { id: 'isClient', label: t('Client') },
      { id: 'isAdmin', label: t('Admin') },
      { id: 'status', label: t('Status') },
    ],
  },
  {
    label: t('Suggestion defaults'),
    columns: [
      { id: 'description', label: t('Description') },
      { id: 'tags', label: t('Tags') },
    ],
  },
  {
    label: t('Usage'),
    columns: [
      { id: 'totalTransactions', label: t('Transactions') },
      { id: 'totalDocuments', label: t('Documents') },
      { id: 'totalMiscExpenses', label: t('Misc expenses') },
      { id: 'totalLedgerRecords', label: t('Ledger records') },
    ],
  },
];

// Categorization, Suggestion-defaults and Usage columns are hidden by default; Core, Main
// and Extension tags are shown.
export const DEFAULT_COLUMN_VISIBILITY: ColumnVisibilityState = {
  sortCode: false,
  taxCategory: false,
  irsCode: false,
  pcn874RecordType: false,
  description: false,
  tags: false,
  totalTransactions: false,
  totalDocuments: false,
  totalMiscExpenses: false,
  totalLedgerRecords: false,
};
