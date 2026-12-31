import { describe, expect, it } from 'vitest';
import { nestUnderSortCodes } from '../utils/sort-code-branches.js';
import type { ClassificationEntity, EntityPlacement } from '../utils/types.js';

const sortCode = (key: number): ClassificationEntity => ({
  id: `sort-code:${key}`,
  name: String(key),
  kind: 'sort-code',
  isActive: true,
  irsCode: 1234,
  sortCode: key,
});
const business = (id: string, sortCodeKey: number | null): ClassificationEntity => ({
  id,
  name: id,
  kind: 'business',
  isActive: true,
  irsCode: null,
  sortCode: sortCodeKey,
});
const placed = (inherited: boolean): EntityPlacement => ({
  nodeId: 'irs:1234',
  code: 1234,
  inherited,
});

describe('nestUnderSortCodes', () => {
  it('puts an entity that inherits its IRS code under its sort code', () => {
    const entities = [sortCode(100), business('a', 100)];
    const placements = new Map([
      ['sort-code:100', placed(false)],
      ['a', placed(true)],
    ]);
    const { items, children } = nestUnderSortCodes(entities, placements);
    expect(items.map(e => e.id)).toEqual(['sort-code:100']);
    expect(children.get('sort-code:100')?.map(e => e.id)).toEqual(['a']);
  });

  it('keeps an entity with an IRS code of its own next to its sort code', () => {
    const entities = [sortCode(100), business('a', 100)];
    const placements = new Map([
      ['sort-code:100', placed(false)],
      ['a', placed(false)],
    ]);
    const { items, children } = nestUnderSortCodes(entities, placements);
    expect(items.map(e => e.id)).toEqual(['sort-code:100', 'a']);
    expect(children.size).toBe(0);
  });

  it('splits the entities of one sort code by how they got the code, keeping their order', () => {
    const entities = [
      sortCode(100),
      sortCode(200),
      business('a', 100),
      business('b', 100),
      business('c', 200),
      business('d', null),
    ];
    const placements = new Map([
      ['sort-code:100', placed(false)],
      ['sort-code:200', placed(false)],
      ['a', placed(true)],
      ['b', placed(false)],
      ['c', placed(true)],
      ['d', placed(false)],
    ]);
    const { items, children } = nestUnderSortCodes(entities, placements);
    expect(items.map(e => e.id)).toEqual(['sort-code:100', 'sort-code:200', 'b', 'd']);
    expect(children.get('sort-code:100')?.map(e => e.id)).toEqual(['a']);
    expect(children.get('sort-code:200')?.map(e => e.id)).toEqual(['c']);
  });

  it('leaves an inheriting entity in place when its sort code is not in the list', () => {
    const entities = [business('a', 100)];
    const { items, children } = nestUnderSortCodes(entities, new Map([['a', placed(true)]]));
    expect(items.map(e => e.id)).toEqual(['a']);
    expect(children.size).toBe(0);
  });
});
