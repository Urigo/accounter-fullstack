import { Link } from 'react-router';
import type { ColumnDef, Row } from '@tanstack/react-table';
import type { PaginatedTableFeaturesConfig } from '@/lib/table-features.js';
import type { SecurityHoldingsScreenQuery } from '../../../gql/graphql.js';
import { t } from '../../../i18n/index.js';
import { ROUTES } from '../../../router/routes.js';
import { DataTableColumnHeader } from '../../common/data-table-column-header.js';
import { SecurityDescriptorBadges } from '../../securities/security-descriptor-badges.js';
import {
  formatCostOfHolding,
  formatSecurityDate,
  formatSecurityDecimal,
} from '../../securities/security-executions-table.js';

export type SecurityHoldingRow = SecurityHoldingsScreenQuery['securityHoldings'][number];

type HoldingRow = Row<PaginatedTableFeaturesConfig, SecurityHoldingRow>;

/** Everything the search box matches on, for one holding. */
export function holdingSearchFields(holding: SecurityHoldingRow): (string | null | undefined)[] {
  const { security } = holding;
  return [
    security.engName,
    security.hebName,
    security.symbol,
    security.isin,
    security.exchange,
    security.currencyCode,
    ...security.identifiers.map(identifier => identifier.value),
  ];
}

/** What a row is called: the English name where there is one, the ISIN otherwise. */
const displayName = (holding: SecurityHoldingRow): string =>
  holding.security.engName ?? holding.security.isin;

/**
 * Money columns sort on the raw number, with missing amounts last ascending. Deliberately
 * currency-blind: rows can be quoted in different trade currencies, so this orders magnitudes
 * rather than value. The currency badge is what lets a reader compare like with like.
 *
 * `?.raw` and not `.raw`: the amount is nullable — a security with no ingested executions has no
 * currency to report one in — while `FinancialAmount.raw` itself is non-null.
 */
const sortByAmount =
  (field: 'averageCost' | 'totalBought' | 'totalSold') => (a: HoldingRow, b: HoldingRow) =>
    (a.original.position[field]?.raw ?? -Infinity) - (b.original.position[field]?.raw ?? -Infinity);

/** The cost of the units held sorts like the other money columns, missing last ascending. */
const sortByCostBasis = (a: HoldingRow, b: HoldingRow) =>
  (a.original.position.costBasis?.amount.raw ?? -Infinity) -
  (b.original.position.costBasis?.amount.raw ?? -Infinity);

/** TimelessDate is an ISO `YYYY-MM-DD` string, so lexical order is chronological. */
const sortByDate =
  (field: 'historyStartDate' | 'lastExecutionDate') => (a: HoldingRow, b: HoldingRow) =>
    (a.original.position[field] ?? '').localeCompare(b.original.position[field] ?? '');

export const columns: ColumnDef<PaginatedTableFeaturesConfig, SecurityHoldingRow>[] = [
  {
    id: 'security',
    accessorFn: displayName,
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Security')} />,
    cell: ({ row }) => {
      const { security } = row.original;
      return (
        // The security's business id is its own id, so this lands on its page — which is where
        // the full execution history lives.
        <Link
          to={ROUTES.BUSINESSES.DETAIL(security.id)}
          state={{ from: ROUTES.SECURITIES }}
          className="font-medium text-blue-600 hover:underline"
        >
          {displayName(row.original)}
          {security.symbol && <span className="text-gray-500"> ({security.symbol})</span>}
          {security.hebName && (
            <span className="block text-xs text-muted-foreground">{security.hebName}</span>
          )}
        </Link>
      );
    },
  },
  {
    id: 'isin',
    accessorFn: row => row.security.isin,
    header: ({ column }) => <DataTableColumnHeader column={column} title="ISIN" />,
    cell: ({ row }) => <span className="font-mono text-xs">{row.original.security.isin}</span>,
  },
  {
    id: 'descriptors',
    header: t('Details'),
    enableSorting: false,
    cell: ({ row }) => (
      <SecurityDescriptorBadges security={row.original.security} withIsin={false} />
    ),
  },
  {
    id: 'quantity',
    accessorFn: row => row.position.quantity,
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Current hold')} />,
    // Quantities can be fractional for ETFs and mutual funds.
    cell: ({ row }) => (
      <span className="tabular-nums">{formatSecurityDecimal(row.original.position.quantity)}</span>
    ),
  },
  {
    id: 'averageCost',
    accessorFn: row => row.position.averageCost?.raw ?? null,
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Average cost')} />,
    sortFn: sortByAmount('averageCost'),
    cell: ({ row }) => (
      <span className="whitespace-nowrap tabular-nums">
        <bdi dir="ltr">{row.original.position.averageCost?.formatted ?? '—'}</bdi>
      </span>
    ),
  },
  {
    id: 'totalBought',
    accessorFn: row => row.position.totalBought?.raw ?? null,
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Total bought')} />,
    sortFn: sortByAmount('totalBought'),
    cell: ({ row }) => (
      <span className="whitespace-nowrap tabular-nums">
        <bdi dir="ltr">{row.original.position.totalBought?.formatted ?? '—'}</bdi>
      </span>
    ),
  },
  {
    id: 'totalSold',
    accessorFn: row => row.position.totalSold?.raw ?? null,
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Total sold')} />,
    sortFn: sortByAmount('totalSold'),
    cell: ({ row }) => (
      <span className="whitespace-nowrap tabular-nums">
        <bdi dir="ltr">{row.original.position.totalSold?.formatted ?? '—'}</bdi>
      </span>
    ),
  },
  {
    // What the units still held cost, first in, first out (a dividend in kind at its gross
    // value): unlike the paid-for columns before it, the figure the books carry.
    id: 'costBasis',
    accessorFn: row => row.position.costBasis?.amount.raw ?? null,
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Cost of holding')} />,
    sortFn: sortByCostBasis,
    cell: ({ row }) => (
      <span className="whitespace-nowrap tabular-nums">
        {formatCostOfHolding(row.original.position.costBasis)}
      </span>
    ),
  },
  {
    id: 'lastExecutionDate',
    accessorFn: row => row.position.lastExecutionDate,
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Last execution')} />,
    sortFn: sortByDate('lastExecutionDate'),
    cell: ({ row }) => (
      <span className="whitespace-nowrap">
        {formatSecurityDate(row.original.position.lastExecutionDate) || '—'}
      </span>
    ),
  },
  {
    id: 'historyStartDate',
    accessorFn: row => row.position.historyStartDate,
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('History since')} />,
    sortFn: sortByDate('historyStartDate'),
    cell: ({ row }) => (
      <span className="whitespace-nowrap">
        {formatSecurityDate(row.original.position.historyStartDate) || '—'}
      </span>
    ),
  },
];
