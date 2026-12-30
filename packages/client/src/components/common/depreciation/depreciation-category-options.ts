import { depreciationCategoryLabel } from './depreciation-category-label.js';

export type DepreciationCategoryOptionSource = {
  id: string;
  name: string;
  percentage: number;
  nameHe?: string | null;
  assetClass?: string | null;
  inUse?: boolean | null;
};

/**
 * The order of the asset classes in the category picker: what an office meets first. A class that
 * is not listed (one the server adds later) goes after these.
 */
const ASSET_CLASS_ORDER = [
  'COMPUTERS',
  'FURNITURE',
  'MACHINERY_AND_EQUIPMENT',
  'VEHICLES',
  'LEASEHOLD_IMPROVEMENTS',
  'BUILDINGS',
  'OTHER_FIXED',
  'GOODWILL',
  'PATENTS_AND_COPYRIGHTS',
  'OTHER_INTANGIBLE',
];

/** Categories a user added (no class) come before the statutory list */
function classRank(assetClass: string | null | undefined): number {
  if (!assetClass) return -1;
  const index = ASSET_CLASS_ORDER.indexOf(assetClass);
  return index === -1 ? ASSET_CLASS_ORDER.length : index;
}

/**
 * The depreciation categories as a picker's options. The statutory list is long, so the order
 * does the work: first the categories the business already has assets in, then the ones users
 * added, then the statutory list by asset class; by name within each. The Hebrew name is the
 * option's second line, which the picker's search also reads.
 */
export function depreciationCategoryOptions(
  categories: readonly DepreciationCategoryOptionSource[],
): { value: string; label: string; description?: string }[] {
  return [...categories]
    .sort(
      (a, b) =>
        Number(!!b.inUse) - Number(!!a.inUse) ||
        classRank(a.assetClass) - classRank(b.assetClass) ||
        a.name.localeCompare(b.name, 'en') ||
        a.id.localeCompare(b.id),
    )
    .map(category => ({
      value: category.id,
      label: depreciationCategoryLabel(category),
      ...(category.nameHe ? { description: category.nameHe } : {}),
    }));
}
