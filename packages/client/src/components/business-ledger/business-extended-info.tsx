import { lazy, Suspense, useEffect, useMemo, useState, type ReactElement } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { graphql } from 'react-relay';
import {
  flexRender,
  useTable,
  type ColumnFiltersState,
  type ColumnVisibilityState,
  type PaginationState,
  type SortingState,
} from '@tanstack/react-table';
import { paginatedTableFeaturesConfig } from '@/lib/table-features.js';
import { Currency, type BusinessTransactionsFilter } from '../../gql/graphql.js';
import { formatTimelessDate } from '../../helpers/dates.js';
import { ltr, t } from '../../i18n/index.js';
import type { BusinessExtendedInfoQuery } from '../../relay/__generated__/BusinessExtendedInfoQuery.graphql.js';
import { prefetchSectionQuery, useSectionQuery } from '../../relay/section-query.js';
import { Pagination } from '../common/index.js';
import { useOwnerScopeIds } from '../financial-entity/use-owner-scope-ids.js';
import { Button } from '../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';
import { Input } from '../ui/input.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.js';
import { Skeleton } from '../ui/skeleton.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.js';
import { getAllColumns, getInitialColumnVisibility } from './business-extended-info-columns.js';
import { BusinessExtendedInfoRow } from './business-extended-info-row.js';
import { DownloadCSV } from './download-csv.js';
import { withRunningBalances } from './running-balances.js';

// The chart library is large, and most of the tables that use this card have no chart.
const BusinessBalanceChart = lazy(() =>
  import('./balance-chart.js').then(module => ({ default: module.BusinessBalanceChart })),
);

const businessExtendedInfoQuery = graphql`
  query BusinessExtendedInfoQuery($filters: BusinessTransactionsFilter, $withOpening: Boolean!) {
    businessTransactionsFromLedgerRecords(filters: $filters) {
      ... on BusinessTransactionsFromLedgerRecordsSuccessfulResult {
        __typename
        openingBalance @include(if: $withOpening) {
          formatted
          raw
        }
        businessTransactions {
          amount {
            formatted
            raw
          }
          business {
            __typename
            id
            name
          }
          foreignAmount {
            formatted
            raw
            currency
          }
          invoiceDate
          reference
          details
          counterAccount {
            __typename
            id
            name
          }
          chargeId
        }
      }
      ... on CommonError {
        __typename
        message
      }
    }
  }
`;

export type ExtendedLedger = Extract<
  BusinessExtendedInfoQuery['response']['businessTransactionsFromLedgerRecords'],
  { __typename?: 'BusinessTransactionsFromLedgerRecordsSuccessfulResult' }
>['businessTransactions'][number] & {
  ilsBalance: number;
  [currencyBalance: string]: number;
};

type ExtendedInfoFilter = Pick<BusinessTransactionsFilter, 'fromDate' | 'ownerIds' | 'toDate'>;

interface Props {
  businessID: string;
  filter?: ExtendedInfoFilter;
  /**
   * Whether the card starts from the account's opening balance. The caller decides, so the card
   * agrees with the row or screen it belongs to: a report row without an opening balance expands to
   * a card without one. On by default, for a card shown on its own.
   */
  showOpeningBalance?: boolean;
  /** A line above the table, for what the caller has to say about the card's numbers. */
  note?: string;
  /**
   * Draws the movements over time above the table. For the card of a business: the chart says what
   * is owed, which means nothing for a tax category.
   */
  showChart?: boolean;
}

/** The table's query variables. Its prefetch builds the same ones. */
export function businessExtendedInfoVariables(
  businessID: string,
  filter: ExtendedInfoFilter | undefined,
  showOpeningBalance = true,
): BusinessExtendedInfoQuery['variables'] {
  const { fromDate, ownerIds, toDate } = filter ?? {};
  return {
    filters: { fromDate, ownerIds, toDate, businessIDs: [businessID] },
    // The server computes the opening balance only when it is selected.
    withOpening: showOpeningBalance,
  };
}

/** Fetches the table's ledger records before it is shown (see `prefetchSectionQuery`). */
export function prefetchBusinessExtendedInfo(
  businessID: string,
  filter: ExtendedInfoFilter | undefined,
  showOpeningBalance = true,
): Promise<void> | null {
  return prefetchSectionQuery<BusinessExtendedInfoQuery>(
    businessExtendedInfoQuery,
    businessExtendedInfoVariables(businessID, filter, showOpeningBalance),
  );
}

const STORAGE_KEY_PREFIX = 'businessLedger';
const STORAGE_KEYS = {
  SORTING: `${STORAGE_KEY_PREFIX}_sorting`,
  COLUMN_VISIBILITY: `${STORAGE_KEY_PREFIX}_columnVisibility`,
} as const;

export function BusinessExtendedInfo({
  businessID,
  filter,
  showOpeningBalance = true,
  note,
  showChart = false,
}: Props): ReactElement {
  // Load initial state from localStorage
  const [sorting, setSorting] = useState<SortingState>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.SORTING);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 50,
  });

  // Persist sorting to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.SORTING, JSON.stringify(sorting));
    } catch (error) {
      console.warn('Failed to save sorting to localStorage:', error);
    }
  }, [sorting]);

  // Another period keeps the table in place until its rows are in.
  const [{ data, fetching }] = useSectionQuery<BusinessExtendedInfoQuery>(
    businessExtendedInfoQuery,
    businessExtendedInfoVariables(businessID, filter, showOpeningBalance),
    { keepPreviousData: true },
  );

  const ledgerRecords = useMemo(
    () =>
      data?.businessTransactionsFromLedgerRecords.__typename ===
      'BusinessTransactionsFromLedgerRecordsSuccessfulResult'
        ? // Copy before sorting: the array belongs to Relay's store. Records sharing a date keep
          // the server's order, so the running balances below are deterministic.
          [...data.businessTransactionsFromLedgerRecords.businessTransactions].sort((a, b) =>
            a.invoiceDate.localeCompare(b.invoiceDate),
          )
        : [],
    [data],
  );

  // Whose records the card shows: the owners in the filter, or everyone in scope without one.
  const ownerScopeIds = useOwnerScopeIds();
  const ownerCount = new Set(filter?.ownerIds?.length ? filter.ownerIds : ownerScopeIds).size;

  const answered =
    data?.businessTransactionsFromLedgerRecords.__typename ===
    'BusinessTransactionsFromLedgerRecordsSuccessfulResult';

  // Null when the card has none: the caller turned it off, no from date, records of several
  // businesses, or the server answered with an error.
  const openingBalance =
    data?.businessTransactionsFromLedgerRecords.__typename ===
    'BusinessTransactionsFromLedgerRecordsSuccessfulResult'
      ? (data.businessTransactionsFromLedgerRecords.openingBalance ?? null)
      : null;

  const extendedLedgerRecords: Array<ExtendedLedger> = useMemo(
    () =>
      withRunningBalances(
        ledgerRecords,
        openingBalance?.raw ?? 0,
        Object.values(Currency).filter(currency => currency !== Currency.Ils),
      ) as Array<ExtendedLedger>,
    [ledgerRecords, openingBalance?.raw],
  );

  const activeCurrencies = useMemo(
    () =>
      new Set(
        ledgerRecords.filter(t => t.foreignAmount?.currency).map(t => t.foreignAmount!.currency),
      ),
    [ledgerRecords],
  );

  const columns = getAllColumns();

  const initialColumnVisibility = useMemo(
    () => getInitialColumnVisibility(activeCurrencies),
    [activeCurrencies],
  );

  // Load column visibility from localStorage, merge with initial visibility
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.COLUMN_VISIBILITY);
      if (stored) {
        const savedVisibility = JSON.parse(stored);
        // Merge saved visibility with initial visibility (to handle new columns)
        return { ...initialColumnVisibility, ...savedVisibility };
      }
    } catch {
      // Fall through to default
    }
    return initialColumnVisibility;
  });

  // Persist column visibility to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.COLUMN_VISIBILITY, JSON.stringify(columnVisibility));
    } catch (error) {
      console.warn('Failed to save column visibility to localStorage:', error);
    }
  }, [columnVisibility]);

  // Update column visibility when initial visibility changes (e.g., new currencies appear)
  useEffect(() => {
    setColumnVisibility(prev => {
      const merged = { ...initialColumnVisibility, ...prev };
      return merged;
    });
  }, [initialColumnVisibility]);

  const table = useTable({
    features: paginatedTableFeaturesConfig,
    data: extendedLedgerRecords,
    columns,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onGlobalFilterChange: setGlobalFilter,
    onPaginationChange: setPagination,
    globalFilterFn: 'includesString',
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      globalFilter,
      pagination,
    },
  });

  const businessName = ledgerRecords[0]?.business.name ?? 'unknown';

  if (fetching) {
    return (
      <div className="flex flex-col gap-4 max-w-[90vw] m-2">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Skeleton className="h-10 w-64" />
            <Skeleton className="h-10 w-32" />
          </div>
          <Skeleton className="size-10" />
        </div>
        <div className="rounded-md border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {Array.from({ length: 8 }).map((_, i) => (
                  <TableHead key={i}>
                    <Skeleton className="h-4 w-24" />
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 8 }).map((_, j) => (
                    <TableCell key={j}>
                      <Skeleton className="h-4 w-full" />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 max-w-[90vw] m-2">
      {showChart && (ledgerRecords.length > 0 || !!openingBalance?.raw) && (
        // As tall as the chart with its caption, so the table does not jump when it arrives
        <Suspense fallback={<Skeleton className="h-80 w-full" />}>
          <BusinessBalanceChart
            movements={ledgerRecords}
            // From the first record on, an account starts at zero. Later, only the server knows.
            openingBalance={filter?.fromDate ? (openingBalance?.raw ?? null) : 0}
            fromDate={filter?.fromDate}
            toDate={filter?.toDate}
          />
        </Suspense>
      )}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-4 flex-wrap">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute start-2.5 top-2.5 h-4 w-4 text-gray-500" />
            <Input
              placeholder={t('Search reference, details, business...')}
              value={globalFilter ?? ''}
              onChange={e => setGlobalFilter(e.target.value)}
              className="ps-8"
            />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <ChevronDown className="me-2 h-4 w-4" />
                {t('Columns')}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-96 overflow-y-auto">
              {table
                .getAllColumns()
                .filter(column => column.getCanHide())
                .map(column => {
                  return (
                    <DropdownMenuCheckboxItem
                      key={column.id}
                      className="capitalize"
                      checked={column.getIsVisible()}
                      onCheckedChange={value => column.toggleVisibility(!!value)}
                    >
                      {column.id}
                    </DropdownMenuCheckboxItem>
                  );
                })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <DownloadCSV
          ledgerRecords={extendedLedgerRecords}
          openingBalance={openingBalance?.raw}
          businessName={businessName}
          fromDate={filter?.fromDate ?? undefined}
          toDate={filter?.toDate ?? undefined}
        />
      </div>
      {showOpeningBalance && filter?.fromDate && answered && !openingBalance && (
        <p className="text-sm text-gray-700" data-testid="no-opening-balance-note">
          {ownerCount > 1
            ? t(
                'This card covers several businesses, so it starts from zero and leaves out the balance from before {date}. To see the opening balance, choose one owner in the filter.',
                { date: formatTimelessDate(filter.fromDate, 'dd/MM/yyyy') },
              )
            : t(
                'The opening balance could not be calculated, so this card starts from zero and leaves out the balance from before {date}.',
                { date: formatTimelessDate(filter.fromDate, 'dd/MM/yyyy') },
              )}
        </p>
      )}
      {note && (
        <p className="text-sm text-gray-700" data-testid="account-card-note">
          {note}
        </p>
      )}
      <div className="rounded-md border overflow-x-auto">
        <Table>
          <TableHeader className="sticky top-0 z-20 bg-white border-b">
            {table.getHeaderGroups().map(headerGroup => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map(header => (
                  <TableHead key={header.id} colSpan={header.colSpan}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
            {/* In the header, not the body: it stays in place on every page and in every sort
                order, as the balance the running balances start from. */}
            {openingBalance && (
              <TableRow className="bg-gray-100 font-medium" data-testid="opening-balance-row">
                <TableHead colSpan={columns.length} className="text-foreground">
                  {t('Opening balance: {amount}', { amount: ltr(openingBalance.formatted) })}
                </TableHead>
              </TableRow>
            )}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows?.length ? (
              table
                .getRowModel()
                .rows.map(row => <BusinessExtendedInfoRow key={row.id} row={row} />)
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center">
                  {t('No transactions found.')}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-2">
          <p className="text-sm text-gray-700">
            {t('Showing {from} to {to} of {total} transactions', {
              from: table.state.pagination.pageIndex * table.state.pagination.pageSize + 1,
              to: Math.min(
                (table.state.pagination.pageIndex + 1) * table.state.pagination.pageSize,
                table.getFilteredRowModel().rows.length,
              ),
              total: table.getFilteredRowModel().rows.length,
            })}
          </p>
        </div>
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium">{t('Rows per page:')}</p>
            <Select
              value={String(table.state.pagination.pageSize)}
              onValueChange={value => {
                table.setPageSize(Number(value));
              }}
            >
              <SelectTrigger className="h-8 w-[70px]">
                <SelectValue placeholder={table.state.pagination.pageSize} />
              </SelectTrigger>
              <SelectContent side="top">
                {[25, 50, 100, 200, 500].map(pageSize => (
                  <SelectItem key={pageSize} value={String(pageSize)}>
                    {pageSize}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Pagination
            className="w-fit mx-0"
            currentPageIndex={table.state.pagination.pageIndex}
            totalPages={table.getPageCount()}
            onChange={page => table.setPageIndex(page)}
          />
        </div>
      </div>
    </div>
  );
}
