import type { IGetAllDepreciationCategoriesResult } from '../modules/depreciation/types.js';

/**
 * A `depreciation_categories` row as a user-added category: the columns of the statutory list are
 * empty. Pass any of them to make an official row.
 */
export function depreciationCategoryRow(
  row: Pick<IGetAllDepreciationCategoriesResult, 'id' | 'name' | 'percentage'> &
    Partial<IGetAllDepreciationCategoriesResult>,
): IGetAllDepreciationCategoriesResult {
  return {
    key: null,
    name_he: null,
    legal_reference: null,
    asset_class: null,
    notes: null,
    is_system: false,
    ...row,
  };
}
