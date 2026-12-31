import { describe, expect, it } from 'vitest';
import { buildSortCodeTree } from '../utils/sort-code-tree.js';

describe('buildSortCodeTree', () => {
  it('returns only the synthetic node for no sort codes', () => {
    expect(buildSortCodeTree([])).toEqual([
      { id: 'sort-unknown', parentId: null, label: 'Unknown sort codes', kind: 'invalid' },
    ]);
  });

  it('sorts by key, labels and hints', () => {
    const nodes = buildSortCodeTree([
      { key: 500, name: null, defaultIrsCode: null },
      { key: 410, name: 'Suppliers', defaultIrsCode: 7110 },
      { key: 420, name: 'Odd', defaultIrsCode: 99999 },
    ]);
    expect(nodes.map(n => n.id)).toEqual(['sort-unknown', 'sort:410', 'sort:420', 'sort:500']);
    expect(nodes[0].kind).toBe('invalid');
    expect(nodes[1]).toMatchObject({
      kind: 'target',
      parentId: null,
      code: 410,
      assignCode: 410,
      label: '410 — Suppliers',
    });
    expect(nodes[1].hint).toMatch(/^IRS 7110 · /);
    expect(nodes[2].hint).toBe('IRS 99999');
    expect(nodes[3].label).toBe('500');
    expect(nodes[3].hint).toBeUndefined();
  });
});
