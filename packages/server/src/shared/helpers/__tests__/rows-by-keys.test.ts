import { describe, expect, it } from 'vitest';
import { rowsByKeys } from '../rows-by-keys.js';

describe('rowsByKeys', () => {
  const rows = [
    { id: 'b', name: 'second' },
    { id: 'a', name: 'first' },
    { id: 'b', name: 'duplicate' },
  ];

  it('returns the rows in the order of the keys, undefined for a missing key', () => {
    expect(rowsByKeys(['a', 'missing', 'b'], rows, row => row.id)).toEqual([
      { id: 'a', name: 'first' },
      undefined,
      { id: 'b', name: 'second' },
    ]);
  });

  it('gives each key its first matching row, as Array.find does', () => {
    const keys = ['b', 'a'];
    expect(rowsByKeys(keys, rows, row => row.id)).toEqual(
      keys.map(key => rows.find(row => row.id === key)),
    );
  });

  it('answers a repeated key with the same row', () => {
    const [first, second] = rowsByKeys(['a', 'a'], rows, row => row.id);
    expect(first).toBe(second);
  });

  it('handles empty input', () => {
    expect(rowsByKeys([], rows, row => row.id)).toEqual([]);
    expect(rowsByKeys(['a'], [], (row: { id: string }) => row.id)).toEqual([undefined]);
  });
});
