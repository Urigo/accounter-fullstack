import { describe, expect, it } from 'vitest';
import { buildIrsCodeTree } from '../utils/irs-code-tree.js';
import {
  applyOverrides,
  countUnderNodes,
  effectiveIrsCode,
  entitiesToMove,
  filterPool,
  groupEntitiesByNode,
  placeEntity,
  visibleNodeIds,
} from '../utils/placement.js';
import { buildSortCodeTree } from '../utils/sort-code-tree.js';
import type { ClassificationEntity, ClassificationSortCode } from '../utils/types.js';

const sortCodes: ClassificationSortCode[] = [
  { key: 410, name: 'Suppliers', defaultIrsCode: 7110 },
  { key: 420, name: 'Other', defaultIrsCode: null },
];
const scByKey = new Map(sortCodes.map(s => [s.key, s]));
const irsNodes = buildIrsCodeTree();
const irsIds = new Set(irsNodes.map(n => n.id));
const sortNodes = buildSortCodeTree(sortCodes);
const sortIds = new Set(sortNodes.map(n => n.id));

function ent(id: string, over: Partial<ClassificationEntity> = {}): ClassificationEntity {
  return {
    id,
    name: id,
    kind: 'business',
    isActive: true,
    irsCode: null,
    sortCode: null,
    ...over,
  };
}

describe('effectiveIrsCode', () => {
  it('prefers own, then inherits, else null', () => {
    expect(effectiveIrsCode(ent('a', { irsCode: 1010, sortCode: 410 }), scByKey)).toEqual({
      code: 1010,
      inherited: false,
    });
    expect(effectiveIrsCode(ent('a', { sortCode: 410 }), scByKey)).toEqual({
      code: 7110,
      inherited: true,
    });
    expect(effectiveIrsCode(ent('a', { sortCode: 420 }), scByKey)).toEqual({
      code: null,
      inherited: false,
    });
    expect(effectiveIrsCode(ent('a', { sortCode: 999 }), scByKey).code).toBeNull();
  });
});

describe('applyOverrides', () => {
  it('overrides values and keeps untouched objects', () => {
    const a = ent('a', { irsCode: 1010, sortCode: 410 });
    const b = ent('b');
    const [a2, b2] = applyOverrides([a, b], new Map([['a', { irsCode: 1020 }]]));
    expect(a2).toMatchObject({ irsCode: 1020, sortCode: 410 });
    expect(b2).toBe(b);
    const [a3] = applyOverrides([a], new Map([['a', { sortCode: 420 }]]));
    expect(a3).toMatchObject({ irsCode: 1010, sortCode: 420 });
  });
});

describe('placeEntity', () => {
  it('IRS: own, inherited, invalid, unclassified', () => {
    expect(placeEntity(ent('a', { irsCode: 7110 }), 'irs', scByKey, irsIds)).toEqual({
      nodeId: 'irs:7110',
      code: 7110,
      inherited: false,
    });
    expect(placeEntity(ent('a', { sortCode: 410 }), 'irs', scByKey, irsIds)).toEqual({
      nodeId: 'irs:7110',
      code: 7110,
      inherited: true,
    });
    expect(placeEntity(ent('a', { irsCode: 7100 }), 'irs', scByKey, irsIds).nodeId).toBe(
      'irs-invalid',
    );
    expect(placeEntity(ent('a', { irsCode: 1234567 }), 'irs', scByKey, irsIds).nodeId).toBe(
      'irs-invalid',
    );
    expect(placeEntity(ent('a'), 'irs', scByKey, irsIds)).toEqual({
      nodeId: null,
      code: null,
      inherited: false,
    });
  });

  it('sort: known, unknown, unclassified', () => {
    expect(placeEntity(ent('a', { sortCode: 410 }), 'sort', scByKey, sortIds).nodeId).toBe(
      'sort:410',
    );
    expect(placeEntity(ent('a', { sortCode: 999 }), 'sort', scByKey, sortIds).nodeId).toBe(
      'sort-unknown',
    );
    expect(placeEntity(ent('a'), 'sort', scByKey, sortIds).nodeId).toBeNull();
  });
});

describe('groupEntitiesByNode and countUnderNodes', () => {
  const entities = [
    ent('alpha', { sortCode: 410 }),
    ent('beta', { irsCode: 7100 }),
    ent('delta', { irsCode: 1010 }),
    ent('gamma'),
    ent('zeta', { irsCode: 7110 }),
  ];

  it('groups, keeps the order it was given and collects unclassified', () => {
    const { byNode, placements, unclassified } = groupEntitiesByNode(
      entities,
      'irs',
      scByKey,
      irsNodes,
    );
    expect(byNode.get('irs:7110')?.map(e => e.id)).toEqual(['alpha', 'zeta']);
    expect(byNode.get('irs-invalid')?.map(e => e.id)).toEqual(['beta']);
    expect(unclassified.map(e => e.id)).toEqual(['gamma']);
    expect(placements.get('alpha')?.inherited).toBe(true);
  });

  it('rolls counts up through ancestors', () => {
    const { byNode } = groupEntitiesByNode(entities, 'irs', scByKey, irsNodes);
    const counts = countUnderNodes(irsNodes, byNode);
    expect(counts.get('irs:7110')).toBe(2);
    expect(counts.get('irs-group:7100')).toBe(2);
    expect(counts.get('irs-group:7000')).toBe(2);
    expect(counts.get('irs-group:8888')).toBe(2);
    expect(counts.get('irs-section:bs')).toBe(2);
    expect(counts.get('irs-section:pl')).toBe(1);
    expect(counts.get('irs-section:tax')).toBe(0);
    expect(counts.get('irs-invalid')).toBe(1);
  });
});

describe('filterPool', () => {
  const entities = [
    ent('alice', { kind: 'tax-category' }),
    ent('Bob', { irsCode: 7110 }),
    ent('Carl', { kind: 'personal', sortCode: 410 }),
  ];
  const { placements } = groupEntitiesByNode(entities, 'irs', scByKey, irsNodes);
  const base = { search: '', kind: 'all' as const, unclassifiedOnly: false };

  it('keeps the order and filters', () => {
    expect(filterPool(entities, placements, base).map(e => e.id)).toEqual(['alice', 'Bob', 'Carl']);
    expect(filterPool(entities, placements, { ...base, search: ' BO ' }).map(e => e.id)).toEqual([
      'Bob',
    ]);
    expect(filterPool(entities, placements, { ...base, search: '71' }).map(e => e.id)).toEqual([
      'Bob',
      'Carl',
    ]);
    expect(filterPool(entities, placements, { ...base, kind: 'business' }).map(e => e.id)).toEqual(
      ['Bob', 'Carl'],
    );
    expect(
      filterPool(entities, placements, { ...base, kind: 'tax-category' }).map(e => e.id),
    ).toEqual(['alice']);
    expect(
      filterPool(entities, placements, { ...base, unclassifiedOnly: true }).map(e => e.id),
    ).toEqual(['alice']);
  });
});

describe('visibleNodeIds', () => {
  const entities = [ent('Bob', { irsCode: 7110 }), ent('Dana', { irsCode: 1010 })];
  const { byNode } = groupEntitiesByNode(entities, 'irs', scByKey, irsNodes);
  const counts = countUnderNodes(irsNodes, byNode);
  const opts = { onlyInUse: true, search: '', isDragging: false, byNode };

  it('only-in-use shows used nodes and ancestors', () => {
    const v = visibleNodeIds(irsNodes, counts, opts);
    expect(v.has('irs:7110')).toBe(true);
    expect(v.has('irs-group:8888')).toBe(true);
    expect(v.has('irs-section:bs')).toBe(true);
    expect(v.has('irs:7120')).toBe(false);
    expect(v.has('irs-section:tax')).toBe(false);
    expect(v.has('irs-invalid')).toBe(false);
  });

  it('search keeps a matching code visible even when nothing is classified under it', () => {
    const v = visibleNodeIds(irsNodes, counts, { ...opts, search: '7120' });
    expect(v.has('irs:7120')).toBe(true);
    expect(v.has('irs-group:7100')).toBe(true);
    expect(v.has('irs-section:bs')).toBe(true);
    expect(v.has('irs:7110')).toBe(false);
    expect(v.has('irs:1010')).toBe(false);
  });

  it('dragging shows everything except an empty invalid node', () => {
    const v = visibleNodeIds(irsNodes, counts, { ...opts, isDragging: true });
    expect(v.has('irs:7120')).toBe(true);
    expect(v.has('irs-section:tax')).toBe(true);
    expect(v.has('irs-invalid')).toBe(false);
  });

  it('onlyInUse off shows all non-invalid nodes', () => {
    const v = visibleNodeIds(irsNodes, counts, { ...opts, onlyInUse: false });
    expect(v.size).toBe(irsNodes.length - 1);
  });

  it('search matches labels and entity names with ancestors and descendants', () => {
    const v = visibleNodeIds(irsNodes, counts, {
      ...opts,
      onlyInUse: false,
      search: 'bob',
    });
    expect([...v].sort()).toEqual(
      ['irs:7110', 'irs-group:7100', 'irs-group:7000', 'irs-group:8888', 'irs-section:bs'].sort(),
    );
    const v2 = visibleNodeIds(irsNodes, counts, { ...opts, onlyInUse: false, search: '7100' });
    expect(v2.has('irs-group:7100')).toBe(true);
    expect(v2.has('irs:7110')).toBe(true);
    expect(v2.has('irs:7120')).toBe(true);
    expect(v2.has('irs-group:7200')).toBe(false);
    expect(v2.has('irs-section:bs')).toBe(true);
  });
});

describe('entitiesToMove with sort codes', () => {
  const sc = ent('sort-code:410', { kind: 'sort-code', irsCode: 1010, sortCode: 410 });
  it('moves them on the IRS tab only', () => {
    const byId = new Map([[sc.id, sc]]);
    expect(entitiesToMove([sc.id], byId, 'irs', 7110)).toEqual([sc]);
    expect(entitiesToMove([sc.id], byId, 'sort', 420)).toEqual([]);
  });
});

describe('entitiesToMove', () => {
  const entities = [
    ent('own', { irsCode: 1010, sortCode: 410 }),
    ent('same', { irsCode: 7110 }),
    ent('inherit', { sortCode: 410 }),
    ent('personal', { kind: 'personal', irsCode: 1010 }),
  ];
  const byId = new Map(entities.map(e => [e.id, e]));
  const ids = [...byId.keys(), 'missing'];

  it('IRS compares own code; inherited-only still moves; skips personal', () => {
    expect(entitiesToMove(ids, byId, 'irs', 7110).map(e => e.id)).toEqual(['own', 'inherit']);
  });

  it('sort compares sort code', () => {
    expect(entitiesToMove(ids, byId, 'sort', 410).map(e => e.id)).toEqual(['same']);
  });
});

describe('sort-code items', () => {
  const item = (key: number, irsCode: number | null): ClassificationEntity =>
    ent(`sort-code:${key}`, { kind: 'sort-code', irsCode, sortCode: key });

  it('never inherits: the code is its own default', () => {
    expect(effectiveIrsCode(item(410, null), scByKey)).toEqual({ code: null, inherited: false });
    expect(effectiveIrsCode(item(410, 7110), scByKey)).toEqual({ code: 7110, inherited: false });
  });

  it('is placed by its own default, invalid default or unclassified', () => {
    expect(placeEntity(item(410, 7110), 'irs', scByKey, irsIds).nodeId).toBe('irs:7110');
    expect(placeEntity(item(410, 1), 'irs', scByKey, irsIds).nodeId).toBe('irs-invalid');
    expect(placeEntity(item(420, null), 'irs', scByKey, irsIds).nodeId).toBeNull();
  });

  it('is never placed on the sort tab', () => {
    expect(placeEntity(item(410, 7110), 'sort', scByKey, sortIds).nodeId).toBeNull();
  });

  it('is filtered by kind', () => {
    const all = [
      item(410, null),
      ent('b'),
      ent('t', { kind: 'tax-category' }),
      ent('p', { kind: 'personal' }),
    ];
    const placements = new Map(all.map(e => [e.id, placeEntity(e, 'irs', scByKey, irsIds)]));
    const ids = (kind: 'all' | 'business' | 'tax-category' | 'sort-code'): string[] =>
      filterPool(all, placements, { search: '', kind, unclassifiedOnly: false }).map(e => e.id);
    expect(ids('all')).toEqual(['sort-code:410', 'b', 't', 'p']);
    expect(ids('business')).toEqual(['b', 'p']);
    expect(ids('tax-category')).toEqual(['t']);
    expect(ids('sort-code')).toEqual(['sort-code:410']);
  });
});
