import type { ClassificationEntity, ClassificationSortCode, EntityOverrides } from './types.js';

const PREFIX = 'sort-code:';

/** The id of the entity item that stands for the sort code `key`. */
export function sortCodeItemId(key: number): string {
  return `${PREFIX}${key}`;
}

export function isSortCodeItemId(id: string): boolean {
  return sortCodeItemKey(id) !== null;
}

/** The key of a sort code item's id; null when `id` is not one. */
export function sortCodeItemKey(id: string): number | null {
  if (!id.startsWith(PREFIX)) return null;
  const key = Number(id.slice(PREFIX.length));
  return Number.isInteger(key) ? key : null;
}

/** The sort codes as draggable items of the IRS codes tab, ordered by key. */
export function toSortCodeItems(
  sortCodes: readonly ClassificationSortCode[],
): ClassificationEntity[] {
  return [...sortCodes]
    .sort((a, b) => a.key - b.key)
    .map(sortCode => ({
      id: sortCodeItemId(sortCode.key),
      name: sortCode.name ? `${sortCode.key} — ${sortCode.name}` : String(sortCode.key),
      kind: 'sort-code',
      isActive: true,
      irsCode: sortCode.defaultIrsCode,
      sortCode: sortCode.key,
    }));
}

/** The sort codes, their default IRS code replaced by the in-flight move of their item, if any. */
export function applySortCodeOverrides(
  sortCodes: readonly ClassificationSortCode[],
  overrides: EntityOverrides,
): ClassificationSortCode[] {
  return sortCodes.map(sortCode => {
    const irsCode = overrides.get(sortCodeItemId(sortCode.key))?.irsCode;
    return irsCode === undefined ? sortCode : { ...sortCode, defaultIrsCode: irsCode };
  });
}
