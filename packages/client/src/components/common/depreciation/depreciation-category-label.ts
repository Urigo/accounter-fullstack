import { t } from '../../../i18n/index.js';

/** A depreciation category's name and rate; a 0% category is labelled "not depreciated" */
export function depreciationCategoryLabel(category: { name: string; percentage: number }): string {
  return category.percentage === 0
    ? t('{name} (not depreciated)', { name: category.name })
    : t('{name} ({percentage}%)', {
        name: category.name,
        // a rate such as 6.6667 (6 and two thirds) shows as 6.67; 33 and 12.5 show as they are
        percentage: Number(category.percentage.toFixed(2)),
      });
}
