import { t } from '../../../i18n/index.js';

/** A depreciation category's name and rate; a 0% category is labelled "not depreciated" */
export function depreciationCategoryLabel(category: { name: string; percentage: number }): string {
  return category.percentage === 0
    ? t('{name} (not depreciated)', { name: category.name })
    : t('{name} ({percentage}%)', { name: category.name, percentage: category.percentage });
}
