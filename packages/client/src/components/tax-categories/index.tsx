import { Fragment, useCallback, useContext, useEffect, useMemo, type ReactElement } from 'react';
import { ArrowUpDown, ChevronDown, ChevronRight } from 'lucide-react';
import { useSearchParams } from 'react-router';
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
import { t } from '../../i18n/index.js';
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
import {
  parseTaxCategoriesTableState,
  parseUsedInYear,
  TAX_CATEGORIES_TABLE_PARAM_KEYS,
  TAX_CATEGORIES_USED_IN_YEAR_PARAM,
  taxCategoriesTableStateToSearchParams,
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
              ? t('Hide businesses of {name}', { name: row.original.name })
              : t('Show businesses of {name}', { name: row.original.name })
          }
        >
          {row.getIsExpanded() ? <ChevronDown /> : <ChevronRight className="rtl:rotate-180" />}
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
          {t('Name')}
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
          {t('Sort Code')}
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
          {t('IRS Code')}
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
          {t('Tax Excluded')}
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
          title={t('Revalued to the year-end exchange rate by the exchange revaluation charge')}
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          {t('Year-end Revaluation')}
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
    data: taxCategories,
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
      <div className="flex items-center justify-end gap-10 space-x-2 py-4">
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">{t('Used in')}</span>
          <UsedInYearSelect value={usedInYear} onChange={handleUsedInYearChange} className="w-32" />
        </div>
        <div className="flex items-center justify-between px-2">
          <DataTablePagination table={table} />
        </div>
      </div>,
    );
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `table` is a fresh object on every render (see above)
  }, [setFiltersContext, pageIndex, pageSize, pageCount, usedInYear, handleUsedInYearChange]);

  useEffect(() => {
    if (error) {
      toast.error(t('Error'), {
        description: t('Error fetching tax categories'),
      });
    }
  }, [error]);

  return (
    <PageLayout
      title={t('Tax Categories ({count})', { count: taxCategories.length })}
      description={
        usedInYear == null
          ? t('All tax categories')
          : t('Tax categories in the ledger of {year}, by invoice date', { year: usedInYear })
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
                    {usedInYear == null
                      ? t('No tax categories found')
                      : t('No tax categories used in {year}', { year: usedInYear })}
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
