import { describe, expect, it } from 'vitest';
import { depreciationCategoryOptions } from '../depreciation-category-options.js';

/* All ids and names are made up. */

const official = (id: string, name: string, percentage: number, assetClass: string) => ({
  id,
  name,
  percentage,
  assetClass,
  nameHe: `עברית ${id}`,
  inUse: false,
});

describe('depreciationCategoryOptions', () => {
  it('puts the categories in use first, then user-added ones, then the list by class and name', () => {
    const options = depreciationCategoryOptions([
      official('vehicle', 'Vehicles: private car', 15, 'VEHICLES'),
      official('goodwill', 'Purchased goodwill', 10, 'GOODWILL'),
      official('servers', 'Electronics: other computers', 25, 'COMPUTERS'),
      official('laptops', 'Electronics: personal computers', 33, 'COMPUTERS'),
      { id: 'own', name: 'Customer lists', percentage: 12.5, assetClass: null, inUse: false },
      { ...official('chairs', 'Furniture: general', 6, 'FURNITURE'), inUse: true },
      { id: 'brands', name: 'Brand names', percentage: 0, assetClass: null, inUse: true },
      official('future', 'A class added later', 5, 'SOMETHING_NEW'),
    ]);

    expect(options.map(option => option.value)).toEqual([
      'brands',
      'chairs',
      'own',
      'servers',
      'laptops',
      'vehicle',
      'goodwill',
      'future',
    ]);
  });

  it('labels an option with its name and rate, and carries the Hebrew name for the search', () => {
    const [own, laptops] = depreciationCategoryOptions([
      official('laptops', 'Personal computers', 33, 'COMPUTERS'),
      { id: 'own', name: 'Customer lists', percentage: 12.5 },
    ]);

    expect(laptops).toEqual({
      value: 'laptops',
      label: 'Personal computers (33%)',
      description: 'עברית laptops',
    });
    expect(own).toEqual({ value: 'own', label: 'Customer lists (12.5%)' });
  });

  it('shows a rate with more than two decimals rounded to two', () => {
    const [carobs] = depreciationCategoryOptions([
      official('carobs', 'Plantations: carobs', 6.6667, 'OTHER_FIXED'),
    ]);
    expect(carobs?.label).toBe('Plantations: carobs (6.67%)');
  });

  it('does not reorder the list it was given', () => {
    const given = [official('b', 'B', 7, 'VEHICLES'), official('a', 'A', 7, 'COMPUTERS')];
    depreciationCategoryOptions(given);
    expect(given.map(category => category.id)).toEqual(['b', 'a']);
  });
});
