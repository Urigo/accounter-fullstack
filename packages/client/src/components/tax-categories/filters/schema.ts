import { z } from 'zod';
import { NONE_OPTION_VALUE } from '../../common/filters/constants.js';
import type { TaxCategoriesFilters } from '../table-state.js';

export const taxCategoriesFiltersFormSchema = z.object({
  /** Sort-code keys as strings, plus {@link NONE_OPTION_VALUE} for "no sort code". */
  sortCodes: z.array(z.string()).optional(),
  /** Effective IRS codes as strings, plus {@link NONE_OPTION_VALUE} for "no IRS code". */
  irsCodes: z.array(z.string()).optional(),
  /** Tri-state: `undefined` is "any". */
  taxExcluded: z.boolean().optional(),
  usedByBusinesses: z.boolean().optional(),
});

export type TaxCategoriesFilterFormValues = z.infer<typeof taxCategoriesFiltersFormSchema>;

const listOrUndefined = <T>(values: T[]): T[] | undefined =>
  values.length > 0 ? values : undefined;

/** Seeds the dialog form from the applied filters. */
export function filterToFormValues(filters: TaxCategoriesFilters): TaxCategoriesFilterFormValues {
  return {
    sortCodes: listOrUndefined([
      ...(filters.withoutSortCode ? [NONE_OPTION_VALUE] : []),
      ...(filters.sortCodes ?? []).map(String),
    ]),
    irsCodes: listOrUndefined([
      ...(filters.withoutIrsCode ? [NONE_OPTION_VALUE] : []),
      ...(filters.irsCodes ?? []).map(String),
    ]),
    taxExcluded: filters.taxExcluded,
    usedByBusinesses: filters.usedByBusinesses,
  };
}

function numberList(values: string[]): number[] | undefined {
  const numbers = [
    ...new Set(
      values
        .filter(value => value !== NONE_OPTION_VALUE)
        .map(Number)
        .filter(Number.isInteger),
    ),
  ].sort((a, b) => a - b);
  return numbers.length ? numbers : undefined;
}

/**
 * Maps the dialog form back to filters, leaving out the name search (owned by the toolbar). Every
 * unset state collapses to `undefined`; a tri-state `false` is kept because "not excluded" /
 * "unused" are real constraints.
 */
export function formValuesToFilters(
  values: TaxCategoriesFilterFormValues,
): Omit<TaxCategoriesFilters, 'name'> {
  const sortCodes = values.sortCodes ?? [];
  const irsCodes = values.irsCodes ?? [];
  return {
    sortCodes: numberList(sortCodes),
    withoutSortCode: sortCodes.includes(NONE_OPTION_VALUE) || undefined,
    irsCodes: numberList(irsCodes),
    withoutIrsCode: irsCodes.includes(NONE_OPTION_VALUE) || undefined,
    taxExcluded: values.taxExcluded,
    usedByBusinesses: values.usedByBusinesses,
  };
}

/**
 * Number of active filters behind the dialog trigger, counting each selected option. The name
 * search lives in the toolbar, in plain sight, so it is not counted here.
 */
export function countActiveFilters(filters: TaxCategoriesFilters): number {
  return (
    (filters.sortCodes?.length ?? 0) +
    (filters.withoutSortCode ? 1 : 0) +
    (filters.irsCodes?.length ?? 0) +
    (filters.withoutIrsCode ? 1 : 0) +
    (filters.taxExcluded == null ? 0 : 1) +
    (filters.usedByBusinesses == null ? 0 : 1)
  );
}

/** True when anything narrows the list, the name search included. */
export function hasActiveFilters(filters: TaxCategoriesFilters): boolean {
  return !!filters.name?.trim() || countActiveFilters(filters) > 0;
}
