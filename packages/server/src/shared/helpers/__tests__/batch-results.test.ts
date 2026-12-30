import { describe, expect, it } from 'vitest';
import { filterByKeys, findByKeys } from '../batch-results.js';

type Row = { id: string; charge_id: string | null; n: number };

const rows: Row[] = [
  { id: 'a', charge_id: 'c1', n: 1 },
  { id: 'b', charge_id: 'c2', n: 2 },
  { id: 'c', charge_id: 'c1', n: 3 },
  { id: 'a', charge_id: null, n: 4 },
];

// The helpers replace `keys.map(key => rows.find(...))` and `keys.map(key => rows.filter(...))`.
// Each case is checked against that original, so they return exactly what it did.
const viaFind = (keys: readonly unknown[], key: (row: Row) => unknown) =>
  keys.map(k => rows.find(row => key(row) === k));
const viaFilter = (keys: readonly unknown[], key: (row: Row) => unknown) =>
  keys.map(k => rows.filter(row => key(row) === k));

describe('findByKeys', () => {
  it('answers one result per key, in the order of the keys', () => {
    const keys = ['b', 'a', 'c'];
    const result = findByKeys(keys, rows, row => row.id);
    expect(result.map(row => row?.n)).toEqual([2, 1, 3]);
    expect(result).toEqual(viaFind(keys, row => row.id));
  });

  it('keeps the first row of a key that several rows share, as find does', () => {
    expect(findByKeys(['a'], rows, row => row.id)[0]).toBe(rows[0]);
  });

  it('answers undefined for a key no row has', () => {
    expect(findByKeys(['x', 'a'], rows, row => row.id)).toEqual([undefined, rows[0]]);
  });

  it('answers each occurrence of a repeated key', () => {
    const keys = ['b', 'b'];
    expect(findByKeys(keys, rows, row => row.id)).toEqual(viaFind(keys, row => row.id));
  });

  it('returns the rows themselves, not copies', () => {
    expect(findByKeys(['b'], rows, row => row.id)[0]).toBe(rows[1]);
  });

  it('compares like ===: a number key does not match a string row key', () => {
    expect(findByKeys([1], rows, row => String(row.n))).toEqual([undefined]);
  });

  it('handles no keys and no rows', () => {
    expect(findByKeys([], rows, row => row.id)).toEqual([]);
    expect(findByKeys(['a'], [], (row: Row) => row.id)).toEqual([undefined]);
  });
});

describe('filterByKeys', () => {
  it('answers the matching rows per key, in the order of the rows', () => {
    const keys = ['c2', 'c1'];
    const result = filterByKeys(keys, rows, row => row.charge_id);
    expect(result.map(group => group.map(row => row.n))).toEqual([[2], [1, 3]]);
    expect(result).toEqual(viaFilter(keys, row => row.charge_id));
  });

  it('answers an empty array for a key no row has', () => {
    expect(filterByKeys(['x'], rows, row => row.charge_id)).toEqual([[]]);
  });

  it('does not match a null row key to any key it was not asked for', () => {
    expect(filterByKeys(['c1'], rows, row => row.charge_id)[0].map(row => row.n)).toEqual([1, 3]);
  });

  it('gives every key an array of its own, also a repeated key', () => {
    const [first, second] = filterByKeys(['c1', 'c1'], rows, row => row.charge_id);
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    const [emptyA, emptyB] = filterByKeys(['x', 'x'], rows, row => row.charge_id);
    expect(emptyA).not.toBe(emptyB);
  });

  it('keeps the rows themselves in the arrays, not copies', () => {
    expect(filterByKeys(['c2'], rows, row => row.charge_id)[0][0]).toBe(rows[1]);
  });

  it('stays linear on a batch of thousands of keys', () => {
    const many = Array.from({ length: 20_000 }, (_, i) => ({ id: `id-${i}`, charge_id: `c-${i % 5000}`, n: i }));
    const keys = Array.from({ length: 5000 }, (_, i) => `c-${4999 - i}`);
    const started = performance.now();
    const result = filterByKeys(keys, many, row => row.charge_id);
    const found = findByKeys(keys, many, row => row.charge_id);
    // The find/filter versions take seconds here; the indexed ones a few milliseconds.
    expect(performance.now() - started).toBeLessThan(500);
    expect(result[0].map(row => row.n)).toEqual([4999, 9999, 14_999, 19_999]);
    expect(found[0]?.n).toBe(4999);
  });
});
