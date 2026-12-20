import type { PaginationState, SortingState } from '@tanstack/react-table';

/**
 * Tax categories table state, mirrored into the URL query string so a shared
 * link reproduces the page, page size and sort order the sender was looking at.
 */
export type TaxCategoriesTableState = {
  pagination: PaginationState;
  sorting: SortingState;
};

/** Page sizes the pagination bar offers; anything else would leave its `Select` blank. */
export const PAGE_SIZE_OPTIONS = [10, 20, 30, 40, 50, 100] as const;

export const DEFAULT_PAGE_SIZE = 30;

export const DEFAULT_TAX_CATEGORIES_TABLE_STATE: TaxCategoriesTableState = {
  pagination: { pageIndex: 0, pageSize: DEFAULT_PAGE_SIZE },
  sorting: [],
};

/** Column ids that can be sorted — the table's own sortable columns. */
const SORTABLE_COLUMN_IDS = new Set([
  'name',
  'sortCode',
  'irsCode',
  'taxExcluded',
  'revalueAtYearEnd',
]);

/**
 * URL query param holding the "used in year" filter: only the tax categories in a ledger record of
 * that year. The annual audit links here with it set.
 */
export {
  USED_IN_YEAR_PARAM as TAX_CATEGORIES_USED_IN_YEAR_PARAM,
  parseUsedInYear,
} from '../../helpers/used-in-year.js';

/**
 * Client-side filters for the tax categories table. The full list is loaded at once, so the
 * filters are applied in the browser; they live in the URL next to the table state so a filtered
 * view can be shared.
 */
export type TaxCategoriesFilters = {
  /** Case-insensitive text matched against name, sort code name/key and effective IRS code. */
  name?: string;
  /** Sort-code keys (OR-ed). */
  sortCodes?: number[];
  /** Also match categories with no sort code. */
  withoutSortCode?: boolean;
  /** Effective IRS codes (own, or the sort code's default) (OR-ed). */
  irsCodes?: number[];
  /** Also match categories with no effective IRS code. */
  withoutIrsCode?: boolean;
  /** Tri-state: `undefined` is any, `true` excluded, `false` included. */
  taxExcluded?: boolean;
  /** Tri-state: whether any business uses the category as its default. */
  usedByBusinesses?: boolean;
};

/** URL query-param keys owned by the tax categories filters. */
export const TAX_CATEGORIES_FILTER_PARAM_KEYS = [
  'name',
  'sortCodes',
  'withoutSortCode',
  'irsCodes',
  'withoutIrsCode',
  'taxExcluded',
  'usedByBusinesses',
] as const;

/** URL query-param keys owned by the tax categories table (state + filters). */
export const TAX_CATEGORIES_TABLE_PARAM_KEYS = [
  'page',
  'pageSize',
  'sort',
  ...TAX_CATEGORIES_FILTER_PARAM_KEYS,
] as const;

/**
 * Read the table state from URL query params. Anything missing, malformed or
 * out of range falls back to the default rather than rendering a broken table:
 * these values arrive from a pasted link and cannot be trusted.
 *
 * `page` is 1-based in the URL (what the pagination bar shows) and 0-based in
 * table state. `sort` is `columnId:asc|desc`, comma-separated for multi-sort.
 */
export function parseTaxCategoriesTableState(params: URLSearchParams): TaxCategoriesTableState {
  const pageParam = Number(params.get('page'));
  const pageIndex =
    Number.isInteger(pageParam) && pageParam >= 1
      ? pageParam - 1
      : DEFAULT_TAX_CATEGORIES_TABLE_STATE.pagination.pageIndex;

  const pageSizeParam = Number(params.get('pageSize'));
  const pageSize = (PAGE_SIZE_OPTIONS as readonly number[]).includes(pageSizeParam)
    ? pageSizeParam
    : DEFAULT_PAGE_SIZE;

  const sorting = (params.get('sort') ?? '')
    .split(',')
    .flatMap<SortingState[number]>(entry => {
      const [id, direction] = entry.split(':');
      if (!SORTABLE_COLUMN_IDS.has(id) || (direction !== 'asc' && direction !== 'desc')) {
        return [];
      }
      return [{ id, desc: direction === 'desc' }];
    })
    // A repeated column would put the table in a state its headers cannot produce.
    .filter((entry, index, entries) => entries.findIndex(other => other.id === entry.id) === index);

  return { pagination: { pageIndex, pageSize }, sorting };
}

/**
 * Serialize the table state into a flat query-param map. Defaults are omitted
 * so the URL stays clean until the user actually changes something; a key
 * mapped to `undefined` is deleted from the query string by the caller.
 */
export function taxCategoriesTableStateToSearchParams(
  state: TaxCategoriesTableState,
): Partial<Record<(typeof TAX_CATEGORIES_TABLE_PARAM_KEYS)[number], string>> {
  const params: Partial<Record<(typeof TAX_CATEGORIES_TABLE_PARAM_KEYS)[number], string>> = {};

  if (state.pagination.pageIndex > 0) {
    params.page = String(state.pagination.pageIndex + 1);
  }
  if (state.pagination.pageSize !== DEFAULT_PAGE_SIZE) {
    params.pageSize = String(state.pagination.pageSize);
  }
  if (state.sorting.length > 0) {
    params.sort = state.sorting.map(sort => `${sort.id}:${sort.desc ? 'desc' : 'asc'}`).join(',');
  }

  return params;
}

function parseNumberList(value: string | null): number[] | undefined {
  if (!value) {
    return undefined;
  }
  const numbers = [
    ...new Set(
      value
        .split(',')
        .map(entry => Number(entry))
        .filter(entry => Number.isInteger(entry) && entry >= 0),
    ),
  ].sort((a, b) => a - b);
  return numbers.length ? numbers : undefined;
}

function parseTriState(value: string | null): boolean | undefined {
  if (value === 'yes') {
    return true;
  }
  if (value === 'no') {
    return false;
  }
  return undefined;
}

/**
 * Read the tax-categories filters from URL query params. Malformed values fall back to "no filter"
 * instead of producing a broken list: these values come from pasted links.
 */
export function parseTaxCategoriesFilters(params: URLSearchParams): TaxCategoriesFilters {
  const name = params.get('name')?.trim() || undefined;
  const sortCodes = parseNumberList(params.get('sortCodes'));
  const irsCodes = parseNumberList(params.get('irsCodes'));
  const withoutSortCode = params.get('withoutSortCode') === '1' ? true : undefined;
  const withoutIrsCode = params.get('withoutIrsCode') === '1' ? true : undefined;
  const taxExcluded = parseTriState(params.get('taxExcluded'));
  const usedByBusinesses = parseTriState(params.get('usedByBusinesses'));

  return {
    ...(name ? { name } : {}),
    ...(sortCodes ? { sortCodes } : {}),
    ...(withoutSortCode ? { withoutSortCode } : {}),
    ...(irsCodes ? { irsCodes } : {}),
    ...(withoutIrsCode ? { withoutIrsCode } : {}),
    ...(taxExcluded !== undefined ? { taxExcluded } : {}),
    ...(usedByBusinesses !== undefined ? { usedByBusinesses } : {}),
  };
}

/** Serialize the filters into URL params; unset values are omitted so the URL stays clean. */
export function taxCategoriesFiltersToSearchParams(
  filters: TaxCategoriesFilters,
): Partial<Record<(typeof TAX_CATEGORIES_FILTER_PARAM_KEYS)[number], string>> {
  const params: Partial<Record<(typeof TAX_CATEGORIES_FILTER_PARAM_KEYS)[number], string>> = {};
  const name = filters.name?.trim();
  if (name) {
    params.name = name;
  }
  const numberList = (values: number[] | undefined): string | undefined => {
    if (!values?.length) {
      return undefined;
    }
    return [...new Set(values)].sort((a, b) => a - b).join(',');
  };
  const sortCodes = numberList(filters.sortCodes);
  if (sortCodes) {
    params.sortCodes = sortCodes;
  }
  if (filters.withoutSortCode) {
    params.withoutSortCode = '1';
  }
  const irsCodes = numberList(filters.irsCodes);
  if (irsCodes) {
    params.irsCodes = irsCodes;
  }
  if (filters.withoutIrsCode) {
    params.withoutIrsCode = '1';
  }
  if (filters.taxExcluded !== undefined) {
    params.taxExcluded = filters.taxExcluded ? 'yes' : 'no';
  }
  if (filters.usedByBusinesses !== undefined) {
    params.usedByBusinesses = filters.usedByBusinesses ? 'yes' : 'no';
  }
  return params;
}
