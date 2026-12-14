import { describe, expect, it } from 'vitest';
import { buildReportCsv } from '../utils/csv.js';
import {
  formatLeafSort,
  LEAF_SORT_OPTIONS,
  parseLeafSort,
  sortBranchLeaves,
} from '../utils/leaf-sort.js';
import { buildNodeStats, type CustomData, type FlatNode } from '../utils/types.js';

function leaf(id: string, parent: string, value: number | null, text = id): FlatNode<CustomData> {
  return {
    id,
    parent,
    text,
    droppable: false,
    data: { nodeType: 'financial-entity', isOpen: false, value },
  };
}

function branch(id: string, parent: string, text = id): FlatNode<CustomData> {
  return { id, parent, text, droppable: true, data: { nodeType: 'synthetic-branch', isOpen: true } };
}

/** The ids of a parent's children, in the order the tree renders them. */
function childrenOf(nodes: FlatNode<CustomData>[], parent: string): string[] {
  return nodes.filter(n => n.parent === parent).map(n => n.id);
}

const tree: FlatNode<CustomData>[] = [
  branch('income', 'report'),
  leaf('b', 'income', 300, 'Beta'),
  leaf('a', 'income', -50, 'alpha'),
  branch('sub', 'income'),
  leaf('c', 'income', 10, 'Gamma'),
  leaf('s2', 'sub', 5, 'Item 10'),
  leaf('s1', 'sub', 7, 'Item 2'),
  leaf('root-z', 'report', 1, 'Zed'),
  branch('costs', 'report'),
  leaf('root-a', 'report', 2, 'Able'),
];

describe('parseLeafSort / formatLeafSort', () => {
  it('round-trips every option', () => {
    for (const option of LEAF_SORT_OPTIONS) {
      expect(formatLeafSort(parseLeafSort(option))).toBe(option);
    }
  });

  it('reads anything else as the saved order', () => {
    for (const value of [null, undefined, '', 'saved', 'name', 'amount-up', 'name-asc-x']) {
      expect(parseLeafSort(value)).toBeNull();
    }
    expect(formatLeafSort(null)).toBeNull();
  });
});

describe('sortBranchLeaves', () => {
  it('returns the same array with no sort', () => {
    expect(sortBranchLeaves(tree, null)).toBe(tree);
  });

  it('sorts leaves by name, case-insensitive and numeric-aware, in both directions', () => {
    const asc = sortBranchLeaves(tree, { key: 'name', direction: 'asc' });
    expect(childrenOf(asc, 'income')).toEqual(['a', 'b', 'sub', 'c']);
    expect(childrenOf(asc, 'sub')).toEqual(['s1', 's2']);

    const desc = sortBranchLeaves(tree, { key: 'name', direction: 'desc' });
    expect(childrenOf(desc, 'income')).toEqual(['c', 'b', 'sub', 'a']);
    expect(childrenOf(desc, 'sub')).toEqual(['s2', 's1']);
  });

  it('sorts leaves by signed amount in both directions', () => {
    const asc = sortBranchLeaves(tree, { key: 'amount', direction: 'asc' });
    expect(childrenOf(asc, 'income')).toEqual(['a', 'c', 'sub', 'b']);

    const desc = sortBranchLeaves(tree, { key: 'amount', direction: 'desc' });
    expect(childrenOf(desc, 'income')).toEqual(['b', 'c', 'sub', 'a']);
    expect(childrenOf(desc, 'sub')).toEqual(['s1', 's2']);
  });

  it('keeps branches where they were and sorts root-level leaves too', () => {
    const sorted = sortBranchLeaves(tree, { key: 'name', direction: 'asc' });
    expect(childrenOf(sorted, 'report')).toEqual(['income', 'root-a', 'costs', 'root-z']);
  });

  it('breaks amount ties by name, and treats a missing value as zero', () => {
    const nodes = [leaf('y', 'report', 0, 'Yod'), leaf('n', 'report', null, 'Nun'), leaf('m', 'report', -1, 'Mem')];
    expect(childrenOf(sortBranchLeaves(nodes, { key: 'amount', direction: 'desc' }), 'report')).toEqual([
      'n',
      'y',
      'm',
    ]);
  });

  it('changes neither the input nor any node', () => {
    const before = structuredClone(tree);
    const sorted = sortBranchLeaves(tree, { key: 'amount', direction: 'desc' });
    expect(tree).toEqual(before);
    expect(sorted).toHaveLength(tree.length);
    expect(new Set(sorted)).toEqual(new Set(tree));
  });
});

describe('buildReportCsv with a leaf sort', () => {
  it('writes each branch’s leaves in the sorted order', () => {
    const csv = buildReportCsv(
      tree,
      buildNodeStats(tree),
      () => null,
      () => null,
      { key: 'amount', direction: 'desc' },
    );
    const names = csv
      .split('\n')
      .slice(1)
      .map(row => row.split(',')[0].replaceAll('"', ''));
    expect(names).toEqual(['income', 'Beta', 'Gamma', 'sub', 'Item 2', 'Item 10',
      'alpha',
      'Able',
      'costs',
      'Zed',
    ]);
  });
});
