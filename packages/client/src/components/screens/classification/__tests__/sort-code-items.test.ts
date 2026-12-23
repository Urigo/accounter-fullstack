import { describe, expect, it } from 'vitest';
import {
  applySortCodeOverrides,
  isSortCodeItemId,
  sortCodeItemId,
  sortCodeItemKey,
  toSortCodeItems,
} from '../utils/sort-code-items.js';
import type { ClassificationSortCode } from '../utils/types.js';

const sortCodes: ClassificationSortCode[] = [
  { key: 420, name: null, defaultIrsCode: null },
  { key: 410, name: 'Suppliers', defaultIrsCode: 7110 },
];

describe('sort code items', () => {
  it('maps sort codes to items ordered by key', () => {
    expect(toSortCodeItems(sortCodes)).toEqual([
      {
        id: 'sort-code:410',
        name: '410 — Suppliers',
        kind: 'sort-code',
        isActive: true,
        irsCode: 7110,
        sortCode: 410,
      },
      {
        id: 'sort-code:420',
        name: '420',
        kind: 'sort-code',
        isActive: true,
        irsCode: null,
        sortCode: 420,
      },
    ]);
  });

  it('recognises item ids and reads their key', () => {
    expect(sortCodeItemId(410)).toBe('sort-code:410');
    expect(isSortCodeItemId('sort-code:410')).toBe(true);
    expect(sortCodeItemKey('sort-code:410')).toBe(410);
    expect(isSortCodeItemId('b1')).toBe(false);
    expect(sortCodeItemKey('sort-code:x')).toBeNull();
  });

  it('applies the irsCode override of an item to its sort code default', () => {
    const result = applySortCodeOverrides(
      sortCodes,
      new Map([
        ['sort-code:420', { irsCode: 1010 }],
        ['other', { irsCode: 5 }],
      ]),
    );
    expect(result).toEqual([
      { key: 420, name: null, defaultIrsCode: 1010 },
      { key: 410, name: 'Suppliers', defaultIrsCode: 7110 },
    ]);
    expect(result[1]).toBe(sortCodes[1]);
  });
});
