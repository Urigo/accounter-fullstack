import { Fragment, useCallback, useContext, useEffect, useMemo, type ReactElement } from 'react';
import { ArrowUpDown, ChevronDown, ChevronRight } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useQuery } from 'urql';
import {
  flexRender,
  useTable,
  type ColumnDef,
  type OnChangeFn,
  type PaginationState,
  type SortingState,
} from '@tanstack/react-table';
import {
  paginatedTableFeaturesConfig,
  type PaginatedTableFeaturesConfig,
} from '@/lib/table-features.js';
import {
  AllTaxCategoriesForScreenDocument,
  type AllTaxCategoriesForScreenQuery,
} from '../../gql/graphql.js';
import { FiltersContext } from '../../providers/filters-context.js';
import { DataTablePagination, InsertTaxCategory } from '../common/index.js';
import { UsedInYearSelect } from '../common/inputs/used-in-year-select.js';
import { EditTaxCategory } from '../common/modals/edit-tax-category.js';
import { PageLayout } from '../layout/page-layout.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { Button } from '../ui/button.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.js';
import { IrsCode } from './cells/irs-code.js';
import { Name } from './cells/name.js';
import { RevalueAtYearEnd } from './cells/revalue-at-year-end.js';
import { SortCode } from './cells/sort-code.js';
import { TaxExcluded } from './cells/tax-excluded.js';
import { effectiveIrsCode, filterTaxCategories } from './filters/filter-tax-categories.js';
import { TaxCategoriesToolbarFilters } from './filters/index.js';
import { hasActiveFilters } from './filters/schema.js';
import {
  parseTaxCategoriesFilters,
  parseTaxCategoriesTableState,
  parseUsedInYear,
  TAX_CATEGORIES_FILTER_PARAM_KEYS,
  TAX_CATEGORIES_TABLE_PARAM_KEYS,
  TAX_CATEGORIES_USED_IN_YEAR_PARAM,
  taxCategoriesFiltersToSearchParams,
  taxCategoriesTableStateToSearchParams,
  type TaxCategoriesFilters,
  type TaxCategoriesTableState,
} from './table-state.js';
import { TaxCategoryBusinesses } from './tax-category-businesses.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AllTaxCategoriesForScreen($usedInYear: Int) {
    taxCategories(usedInYear: $usedInYear) {
      id
      name
      sortCode {
        id
        key
        name
        defaultIrsCode
      }
      irsCode
      taxExcluded
      revalueAtYearEnd
      businesses {
        id
        name
      }
    }
  }
`;

type RowType = AllTaxCategoriesForScreenQuery['taxCategories'][number];

const createColumns = (
  onTaxCategoryEdited: () => void,
): ColumnDef<PaginatedTableFeaturesConfig, RowType>[] => [
  {
    id: 'expander',
    header: () => null,
    cell: ({ row }) =>
      row.getCanExpand() ? (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => row.toggleExpanded()}
          aria-label={
            row.getIsExpanded()
              ? `Hide businesses of ${row.original.name}`
              : `Show businesses of ${row.original.name}`
          }
        >
          {row.getIsExpanded() ? <ChevronDown /> : <ChevronRight />}
        </Button>
      ) : null,
    enableSorting: false,
  },
  {
    id: 'name',
    accessorKey: 'name',
    cell: ({ row }) => <Name data={row.original} />,
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          Name
          <ArrowUpDown />
        </Button>
      );
    },
  },
  {
    id: 'sortCode',
    accessorKey: 'sortCode.key',
    cell: ({ row }) => <SortCode data={row.original} />,
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          Sort Code
          <ArrowUpDown />
        </Button>
      );
    },
  },
  {
    id: 'irsCode',
    // The IRS code the category reports under: its own, or else its sort code's default
    accessorFn: row => row.irsCode ?? row.sortCode?.defaultIrsCode ?? null,
    cell: ({ row }) => <IrsCode data={row.original} />,
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          IRS Code
          <ArrowUpDown />
        </Button>
      );
    },
  },
  {
    id: 'taxExcluded',
    accessorKey: 'taxExcluded',
    cell: ({ row }) => <TaxExcluded data={row.original} />,
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          Tax Excluded
          <ArrowUpDown />
        </Button>
      );
    },
  },
  {
    id: 'revalueAtYearEnd',
    accessorKey: 'revalueAtYearEnd',
    cell: ({ row }) => <RevalueAtYearEnd data={row.original} />,
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          title="Revalued to the year-end exchange rate by the exchange revaluation charge"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          Year-end Revaluation
          <ArrowUpDown />
        </Button>
      );
    },
  },
  {
    id: 'edit',
    cell: ({ row }) => (
      <EditTaxCategory taxCategoryId={row.original.id} onAdd={onTaxCategoryEdited} />
    ),
  },
];

export const TaxCategories = (): ReactElement => {
  // Page, page size, sort order and the year filter live in the URL query string, so a shared
  // link reproduces exactly what the sender was looking at.
  const [searchParams, setSearchParams] = useSearchParams();
  const usedInYear = useMemo(() => parseUsedInYear(searchParams), [searchParams]);
  const filters = useMemo(() => parseTaxCategoriesFilters(searchParams), [searchParams]);

  const [{ data, fetching, error }, refetchTaxCategories] = useQuery({
    query: AllTaxCategoriesForScreenDocument,
    variables: { usedInYear },
  });
  const { setFiltersContext } = useContext(FiltersContext);

  const columns = useMemo(
    () => createColumns(() => refetchTaxCategories()),
    [refetchTaxCategories],
  );

  const taxCategories = useMemo(() => data?.taxCategories ?? [], [data?.taxCategories]);
  const filteredTaxCategories = useMemo(
    () => filterTaxCategories(taxCategories, filters),
    [taxCategories, filters],
  );
  const sortCodeOptions = useMemo(() => {
    const byKey = new Map<number, string>();
    for (const row of taxCategories) {
      if (row.sortCode?.key != null && !byKey.has(row.sortCode.key)) {
        const { key, name } = row.sortCode;
        byKey.set(key, name ? `${key} · ${name}` : String(key));
      }
    }
    return [...byKey.entries()]
      .sort(([a], [b]) => a - b)
      .map(([key, label]) => ({ value: String(key), label }));
  }, [taxCategories]);
  const irsCodeOptions = useMemo(() => {
    const codes = new Set<number>();
    for (const row of taxCategories) {
      const irsCode = effectiveIrsCode(row);
      if (irsCode != null) codes.add(irsCode);
    }
    return [...codes]
      .sort((a, b) => a - b)
      .map(code => ({ value: String(code), label: String(code) }));
  }, [taxCategories]);

  const { pagination, sorting } = useMemo(
    () => parseTaxCategoriesTableState(searchParams),
    [searchParams],
  );

  const writeTableState = useCallback(
    (next: TaxCategoriesTableState): void => {
      setSearchParams(
        prev => {
          // Merge into the existing params so unrelated ones are preserved;
          // only the keys this table owns are set or cleared.
          const merged = new URLSearchParams(prev);
          const nextParams = taxCategoriesTableStateToSearchParams(next);
          for (const key of TAX_CATEGORIES_TABLE_PARAM_KEYS) {
            const value = nextParams[key];
            if (value == null) {
              merged.delete(key);
            } else {
              merged.set(key, value);
            }
          }
          return merged;
        },
        // replace: paging and sorting shouldn't stack history entries, so Back
        // still leaves the screen rather than replaying every click.
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const writeFilters = useCallback(
    (next: TaxCategoriesFilters): void => {
      setSearchParams(
        prev => {
          const merged = new URLSearchParams(prev);
          const nextParams = taxCategoriesFiltersToSearchParams(next);
          for (const key of TAX_CATEGORIES_FILTER_PARAM_KEYS) {
            const value = nextParams[key];
            if (value == null) {
              merged.delete(key);
            } else {
              merged.set(key, value);
            }
          }
          // A changed filter is a different list to page through: go back to page 1.
          merged.delete('page');
          return merged;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const handleUsedInYearChange = useCallback(
    (year: number | undefined): void => {
      // A new history entry, unlike paging: a different year is a different list to go back from.
      setSearchParams(prev => {
        const next = new URLSearchParams(prev);
        if (year == null) {
          next.delete(TAX_CATEGORIES_USED_IN_YEAR_PARAM);
        } else {
          next.set(TAX_CATEGORIES_USED_IN_YEAR_PARAM, String(year));
        }
        // The old page number means nothing in a different list
        next.delete('page');
        return next;
      });
    },
    [setSearchParams],
  );

  const handlePaginationChange = useCallback<OnChangeFn<PaginationState>>(
    updater => {
      const next = typeof updater === 'function' ? updater(pagination) : updater;
      writeTableState({ pagination: next, sorting });
    },
    [pagination, sorting, writeTableState],
  );

  const handleSortingChange = useCallback<OnChangeFn<SortingState>>(
    updater => {
      const next = typeof updater === 'function' ? updater(sorting) : updater;
      // Re-sorting reorders the whole set, so the rows under the current page
      // number are unrelated to the ones the user was just looking at.
      writeTableState({ pagination: { ...pagination, pageIndex: 0 }, sorting: next });
    },
    [pagination, sorting, writeTableState],
  );

  const table = useTable({
    features: paginatedTableFeaturesConfig,
    data: filteredTaxCategories,
    columns,
    // Only categories that are some business's default have anything to show.
    getRowCanExpand: row => row.original.businesses.length > 0,
    state: { pagination, sorting },
    onPaginationChange: handlePaginationChange,
    onSortingChange: handleSortingChange,
    // The page index lives in the URL, so the table must not reset it on its
    // own. Its default is to jump back to page 1 whenever a row model
    // recomputes — which a fresh `data` identity from urql does on its own —
    // and that would silently rewrite the page out of a shared link. The one
    // reset worth having is explicit, in `handleSortingChange`.
    autoResetPageIndex: false,
  });

  // `useTable` hands back a fresh object on every render and `getPageOptions()` a fresh array, so
  // neither can be an effect dependency: the effect would re-run on every render, and setting the
  // filters context re-renders this screen, looping forever ("Maximum update depth exceeded").
  // The pagination bar only reads these primitives, so depend on them instead.
  const { pageIndex, pageSize } = table.state.pagination;
  const pageCount = table.getPageCount();

  // A link can outlive the rows it pointed at (a category deleted, a smaller
  // page size). Land on the last real page instead of rendering an empty table.
  useEffect(() => {
    if (pageCount > 0 && pageIndex >= pageCount) {
      writeTableState({ pagination: { pageIndex: pageCount - 1, pageSize }, sorting });
    }
  }, [pageCount, pageIndex, pageSize, sorting, writeTableState]);

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-wrap items-center justify-between gap-4 py-4">
        <TaxCategoriesToolbarFilters
          filter={filters}
          setFilter={writeFilters}
          sortCodeOptions={sortCodeOptions}
          irsCodeOptions={irsCodeOptions}
        />
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Used in</span>
            <UsedInYearSelect
              value={usedInYear}
              onChange={handleUsedInYearChange}
              className="w-32"
            />
          </div>
          <div className="flex items-center justify-between px-2">
            <DataTablePagination table={table} />
          </div>
        </div>
      </div>,
    );
  }, [
    setFiltersContext,
    pageIndex,
    pageSize,
    pageCount,
    usedInYear,
    handleUsedInYearChange,
    filters,
    writeFilters,
    sortCodeOptions,
    irsCodeOptions,
  ]);

  useEffect(() => {
    if (error) {
      toast.error('Error', {
        description: 'Error fetching tax categories',
      });
    }
  }, [error]);

  return (
    <PageLayout
      title={`Tax Categories (${filteredTaxCategories.length})`}
      description={
        usedInYear == null
          ? 'All tax categories'
          : `Tax categories in the ledger of ${usedInYear}, by invoice date`
      }
      headerActions={<InsertTaxCategory onAdd={() => refetchTaxCategories()} />}
    >
      {fetching ? (
        <div className="flex flex-row justify-center">
          <AccounterBarSpinner />
        </div>
      ) : (
        <div className="flex flex-col gap-4 rounded-md border">
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map(headerGroup => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map(header => (
                    <TableHead key={header.id}>
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={columns.length} className="text-center py-8">
                    <div className="flex flex-col items-center gap-2">
                      <span>
                        {usedInYear == null
                          ? 'No tax categories found'
                          : `No tax categories used in ${usedInYear}`}
                        {hasActiveFilters(filters) ? ' matching the current filters' : ''}
                      </span>
                      {hasActiveFilters(filters) && (
                        <Button variant="outline" size="sm" onClick={() => writeFilters({})}>
                          Clear filters
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                table.getRowModel().rows.map(row => (
                  <Fragment key={row.id}>
                    <TableRow>
                      {row.getVisibleCells().map(cell => (
                        <TableCell key={cell.id}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </TableCell>
                      ))}
                    </TableRow>
                    {row.getIsExpanded() && (
                      <TableRow>
                        <TableCell colSpan={columns.length}>
                          <TaxCategoryBusinesses businesses={row.original.businesses} />
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </PageLayout>
  );
};
