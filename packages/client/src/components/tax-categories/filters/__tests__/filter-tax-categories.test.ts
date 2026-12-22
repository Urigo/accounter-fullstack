import { describe, expect, it } from 'vitest';
import { effectiveIrsCode, filterTaxCategories } from '../filter-tax-categories.js';
import {
  countActiveFilters,
  filterToFormValues,
  formValuesToFilters,
  hasActiveFilters,
} from '../schema.js';

const rows = [
  {
    name: 'Sales',
    sortCode: { key: 10, name: 'Income', defaultIrsCode: 100 },
    irsCode: null,
    taxExcluded: false,
    businesses: [{}],
  },
  {
    name: 'Office',
    sortCode: { key: 20, name: 'Expenses', defaultIrsCode: 200 },
    irsCode: 300,
    taxExcluded: true,
    businesses: [],
  },
  {
    name: 'Misc',
    sortCode: null,
    irsCode: null,
    taxExcluded: null,
    businesses: [],
  },
];

const names = (filters: Parameters<typeof filterTaxCategories>[1]) =>
  filterTaxCategories(rows, filters).map(row => row.name);

describe('filterTaxCategories', () => {
  it('matches the name search against name, sort code and effective IRS code', () => {
    expect(names({ name: 'sales' })).toEqual(['Sales']);
    expect(names({ name: 'income' })).toEqual(['Sales']);
    expect(names({ name: '20' })).toEqual(['Office']);
    expect(names({ name: '100' })).toEqual(['Sales']);
    expect(names({ name: '300' })).toEqual(['Office']);
  });

  it('uses the sort code default IRS code when the category has none of its own', () => {
    expect(effectiveIrsCode(rows[0])).toBe(100);
    expect(effectiveIrsCode(rows[1])).toBe(300);
    expect(effectiveIrsCode(rows[2])).toBeNull();
  });

  it('matches selected sort codes OR the absence of a sort code', () => {
    expect(names({ sortCodes: [10] })).toEqual(['Sales']);
    expect(names({ sortCodes: [10, 20] })).toEqual(['Sales', 'Office']);
    expect(names({ withoutSortCode: true })).toEqual(['Misc']);
    expect(names({ sortCodes: [10], withoutSortCode: true })).toEqual(['Sales', 'Misc']);
  });

  it('matches selected IRS codes OR the absence of an IRS code', () => {
    expect(names({ irsCodes: [300] })).toEqual(['Office']);
    expect(names({ withoutIrsCode: true })).toEqual(['Misc']);
    expect(names({ irsCodes: [100], withoutIrsCode: true })).toEqual(['Sales', 'Misc']);
  });

  it('filters by taxExcluded and business usage as tri-states', () => {
    expect(names({ taxExcluded: true })).toEqual(['Office']);
    expect(names({ taxExcluded: false })).toEqual(['Sales', 'Misc']);
    expect(names({ usedByBusinesses: true })).toEqual(['Sales']);
    expect(names({ usedByBusinesses: false })).toEqual(['Office', 'Misc']);
  });

  it('combines filters with AND', () => {
    expect(names({ sortCodes: [10, 20], taxExcluded: false })).toEqual(['Sales']);
    expect(names({ name: 'mis', usedByBusinesses: false, withoutIrsCode: true })).toEqual(['Misc']);
    expect(names({ name: 'sales', sortCodes: [20] })).toEqual([]);
  });
});

describe('tax category filter form helpers', () => {
  it('round-trips filters through the form values', () => {
    const filters = {
      sortCodes: [20, 10],
      withoutSortCode: true,
      irsCodes: [300],
      withoutIrsCode: true,
      taxExcluded: false,
      usedByBusinesses: true,
    };
    const values = filterToFormValues(filters);
    expect(values.sortCodes).toEqual(['__none__', '20', '10']);
    expect(formValuesToFilters(values)).toEqual({
      sortCodes: [10, 20],
      withoutSortCode: true,
      irsCodes: [300],
      withoutIrsCode: true,
      taxExcluded: false,
      usedByBusinesses: true,
    });
  });

  it('counts dialog filters and treats the inline name as an active filter', () => {
    expect(countActiveFilters({ name: 'sales' })).toBe(0);
    expect(hasActiveFilters({ name: 'sales' })).toBe(true);
    expect(countActiveFilters({ sortCodes: [10, 20], taxExcluded: false })).toBe(3);
    expect(hasActiveFilters({ taxExcluded: false })).toBe(true);
    expect(hasActiveFilters({})).toBe(false);
  });
});
