import type { TaxCategoriesFilters } from '../table-state.js';

export type TaxCategoryFilterRow = {
  name: string;
  sortCode?: {
    key: number;
    name?: string | null;
    defaultIrsCode?: number | null;
  } | null;
  irsCode?: number | null;
  taxExcluded?: boolean | null;
  businesses: readonly unknown[];
};

/** The IRS code the row reports under: its own, or else its sort code's default. */
export function effectiveIrsCode(
  row: Pick<TaxCategoryFilterRow, 'irsCode' | 'sortCode'>,
): number | null {
  return row.irsCode ?? row.sortCode?.defaultIrsCode ?? null;
}

/**
 * Apply the tax-categories filters client-side (the screen already loads the whole list).
 * Filters combine with AND; options inside a multi-select are OR-ed, and a selected "No ..." option
 * ORs the absence of the value with the selected values.
 */
export function filterTaxCategories<T extends TaxCategoryFilterRow>(
  rows: readonly T[],
  filters: TaxCategoriesFilters,
): T[] {
  const query = filters.name?.trim().toLowerCase();

  return rows.filter(row => {
    if (query) {
      const irsCode = effectiveIrsCode(row);
      const haystack = [row.name, row.sortCode?.key, row.sortCode?.name, irsCode]
        .filter(value => value != null)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }

    if (filters.sortCodes?.length || filters.withoutSortCode) {
      const key = row.sortCode?.key ?? null;
      const matchesSelected = key != null && (filters.sortCodes?.includes(key) ?? false);
      const matchesNone = !!filters.withoutSortCode && key == null;
      if (!matchesSelected && !matchesNone) {
        return false;
      }
    }

    if (filters.irsCodes?.length || filters.withoutIrsCode) {
      const irsCode = effectiveIrsCode(row);
      const matchesSelected = irsCode != null && (filters.irsCodes?.includes(irsCode) ?? false);
      const matchesNone = !!filters.withoutIrsCode && irsCode == null;
      if (!matchesSelected && !matchesNone) {
        return false;
      }
    }

    if (filters.taxExcluded !== undefined && Boolean(row.taxExcluded) !== filters.taxExcluded) {
      return false;
    }

    if (
      filters.usedByBusinesses !== undefined &&
      row.businesses.length > 0 !== filters.usedByBusinesses
    ) {
      return false;
    }

    return true;
  });
}
