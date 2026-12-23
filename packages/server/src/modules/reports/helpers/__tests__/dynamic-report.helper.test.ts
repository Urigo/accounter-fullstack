import { describe, expect, it } from 'vitest';
import {
  isLegacyTemplate,
  migrateLegacyTemplate,
  parseSnapshotTree,
  parseTemplate,
  recordToSnapshotFingerprints,
  recordToSnapshotValues,
  snapshotFingerprintsToRecord,
  snapshotValuesToRecord,
  templateLeafIds,
  validateSnapshotInput,
  validateTemplate,
} from '../dynamic-report.helper.js';

describe('parseTemplate', () => {
  it('succeeds with a valid new-format JSON string', () => {
    const nodes = [
      {
        id: '1',
        parent: '0',
        text: 'Root',
        droppable: true,
        data: { nodeType: 'synthetic-branch', isOpen: false },
      },
      {
        id: 'uuid-abc',
        parent: '1',
        text: 'Entity A',
        droppable: false,
        data: { nodeType: 'financial-entity', isOpen: false },
      },
    ];
    const result = parseTemplate(JSON.stringify(nodes));
    expect(result).toHaveLength(2);
    expect(result[0].data.nodeType).toBe('synthetic-branch');
    expect(result[1].data.nodeType).toBe('financial-entity');
  });

  it('throws on a JSON string missing nodeType', () => {
    const nodes = [
      {
        id: '1',
        parent: '0',
        text: 'Root',
        droppable: true,
        data: { isOpen: false },
      },
    ];
    expect(() => parseTemplate(JSON.stringify(nodes))).toThrow();
  });

  it('succeeds with a sort-code-branch node carrying a sortCode field', () => {
    const nodes = [
      {
        id: 'sc-branch-1',
        parent: '0',
        text: 'Sort Code 100',
        droppable: true,
        data: { nodeType: 'sort-code-branch', isOpen: false, sortCode: 100 },
      },
    ];
    const result = parseTemplate(JSON.stringify(nodes));
    expect(result).toHaveLength(1);
    expect(result[0].data.nodeType).toBe('sort-code-branch');
    expect(result[0].data.sortCode).toBe(100);
  });

  it('succeeds with an explicit sortCode: null', () => {
    const nodes = [
      {
        id: 'synth-1',
        parent: '0',
        text: 'Synthetic Category',
        droppable: true,
        data: { nodeType: 'synthetic-branch', isOpen: false, sortCode: null },
      },
    ];
    const result = parseTemplate(JSON.stringify(nodes));
    expect(result[0].data.sortCode).toBeNull();
  });
});

describe('parseTemplate: a branch splitting its accounts by side', () => {
  const branches = (oppositeSide: unknown) => [
    {
      id: 'suppliers',
      parent: '0',
      text: 'Suppliers',
      droppable: true,
      data: { nodeType: 'synthetic-branch', isOpen: true, oppositeSide },
    },
    {
      id: 'advances',
      parent: '0',
      text: 'Advances to suppliers',
      droppable: true,
      data: { nodeType: 'synthetic-branch', isOpen: true },
    },
  ];

  it('keeps the side and the branch the accounts move to', () => {
    const result = parseTemplate(
      JSON.stringify(branches({ side: 'debit', branchId: 'advances' })),
    );
    expect(result[0].data.oppositeSide).toEqual({ side: 'debit', branchId: 'advances' });
  });

  it('rejects a side other than debit or credit', () => {
    expect(() =>
      parseTemplate(JSON.stringify(branches({ side: 'both', branchId: 'advances' }))),
    ).toThrow();
  });

  it('rejects unknown keys in the rule', () => {
    expect(() =>
      parseTemplate(
        JSON.stringify(branches({ side: 'credit', branchId: 'advances', threshold: 10 })),
      ),
    ).toThrow();
  });
});

describe('validateTemplate', () => {
  it('does not throw for a sort-code-branch node carrying a sortCode field', () => {
    const nodes = [
      {
        id: 'sc-branch-1',
        parent: '0',
        text: 'Sort Code 100',
        droppable: true,
        data: { nodeType: 'sort-code-branch', isOpen: false, sortCode: 100 },
      },
    ];
    expect(() => validateTemplate(JSON.stringify(nodes))).not.toThrow();
  });
});

describe('isLegacyTemplate', () => {
  it('returns true when at least one node data has descendantSortCodes', () => {
    const nodes = [
      {
        id: '1',
        parent: '0',
        text: 'Branch',
        droppable: true,
        data: { descendantSortCodes: [100], isOpen: false },
      },
    ];
    expect(isLegacyTemplate(nodes)).toBe(true);
  });

  it('returns false when no node has descendantSortCodes', () => {
    const nodes = [
      {
        id: '1',
        parent: '0',
        text: 'Branch',
        droppable: true,
        data: { nodeType: 'synthetic-branch', isOpen: false },
      },
    ];
    expect(isLegacyTemplate(nodes)).toBe(false);
  });
});

describe('migrateLegacyTemplate', () => {
  const ENTITY_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const ENTITY_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

  const legacyTree = [
    {
      id: 'branch-1',
      parent: '0',
      text: 'Sort Code 100',
      droppable: true,
      data: {
        sortCode: 100,
        descendantSortCodes: [100],
        descendantFinancialEntities: [ENTITY_A, ENTITY_B],
        mergedSortCodes: null,
        isOpen: false,
      },
    },
  ];

  it('migrates the branch node with nodeType sort-code-branch', () => {
    const result = migrateLegacyTemplate(legacyTree, new Map());
    const branch = result.find(n => n.id === 'branch-1');
    expect(branch).toBeDefined();
    expect(branch!.data.nodeType).toBe('sort-code-branch');
    expect(branch!.droppable).toBe(true);
  });

  it('creates explicit leaf nodes for each entity in descendantFinancialEntities', () => {
    const result = migrateLegacyTemplate(legacyTree, new Map());
    const leafA = result.find(n => n.id === ENTITY_A);
    const leafB = result.find(n => n.id === ENTITY_B);
    expect(leafA).toBeDefined();
    expect(leafA!.data.nodeType).toBe('financial-entity');
    expect(leafA!.parent).toBe('branch-1');
    expect(leafB).toBeDefined();
    expect(leafB!.data.nodeType).toBe('financial-entity');
    expect(leafB!.parent).toBe('branch-1');
  });

  it('migrates a branch without sortCode to nodeType synthetic-branch', () => {
    const syntheticTree = [
      {
        id: 'synth-1',
        parent: '0',
        text: 'Synthetic Category',
        droppable: true,
        data: {
          descendantSortCodes: null,
          descendantFinancialEntities: [ENTITY_A],
          mergedSortCodes: null,
          isOpen: true,
        },
      },
    ];
    const result = migrateLegacyTemplate(syntheticTree, new Map());
    const branch = result.find(n => n.id === 'synth-1');
    expect(branch).toBeDefined();
    expect(branch!.data.nodeType).toBe('synthetic-branch');
  });

  it('injects leaves from entityBySortCode for a sort code with no explicit branch node', () => {
    const ENTITY_C = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
    // Branch has descendantSortCodes: [200] but no sortCode and no descendantFinancialEntities.
    // Sort code 200 has no explicit branch node in the template, so its entities must come
    // from entityBySortCode.
    const tree = [
      {
        id: 'synth-2',
        parent: '0',
        text: 'Synthetic',
        droppable: true,
        data: {
          descendantSortCodes: [200],
          descendantFinancialEntities: null,
          mergedSortCodes: null,
          isOpen: false,
        },
      },
    ];
    const entityBySortCode = new Map([[200, [ENTITY_C]]]);
    const result = migrateLegacyTemplate(tree, entityBySortCode);

    const branch = result.find(n => n.id === 'synth-2');
    expect(branch?.data.nodeType).toBe('synthetic-branch');

    const leaf = result.find(n => n.id === ENTITY_C);
    expect(leaf).toBeDefined();
    expect(leaf!.data.nodeType).toBe('financial-entity');
    expect(leaf!.parent).toBe('synth-2');
  });

  it('skips entityBySortCode lookup for a sort code that has an explicit branch node', () => {
    const ENTITY_C = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
    const ENTITY_D = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
    // Parent synthetic branch groups two sort codes: 100 (explicit branch node) and 300 (no node).
    // Sort code 100's entities should come from its own branch's descendantFinancialEntities.
    // Sort code 300's entities should come from entityBySortCode because it has no branch node.
    const tree = [
      {
        id: 'parent',
        parent: '0',
        text: 'Parent',
        droppable: true,
        data: {
          descendantSortCodes: [100, 300],
          descendantFinancialEntities: null,
          mergedSortCodes: null,
          isOpen: false,
        },
      },
      {
        id: 'sc-branch',
        parent: 'parent',
        text: 'Sort Code 100',
        droppable: true,
        data: {
          sortCode: 100,
          descendantSortCodes: [100],
          descendantFinancialEntities: [ENTITY_A],
          mergedSortCodes: null,
          isOpen: false,
        },
      },
    ];
    const entityBySortCode = new Map([
      [100, [ENTITY_C]], // should be ignored — sort code 100 has an explicit branch node
      [300, [ENTITY_D]], // should be injected under 'parent' — sort code 300 has no node
    ]);
    const result = migrateLegacyTemplate(tree, entityBySortCode);

    // ENTITY_A comes from sc-branch's descendantFinancialEntities, parented to sc-branch
    const leafA = result.find(n => n.id === ENTITY_A);
    expect(leafA).toBeDefined();
    expect(leafA!.parent).toBe('sc-branch');

    // ENTITY_C must NOT appear — sort code 100 is covered by its own branch node
    expect(result.find(n => n.id === ENTITY_C)).toBeUndefined();

    // ENTITY_D must appear, parented to 'parent' (the branch that listed sort code 300)
    const leafD = result.find(n => n.id === ENTITY_D);
    expect(leafD).toBeDefined();
    expect(leafD!.parent).toBe('parent');
  });

  it('does not duplicate a leaf that already exists explicitly', () => {
    const treeWithExplicitLeaf = [
      ...legacyTree,
      {
        id: ENTITY_A,
        parent: 'branch-1',
        text: 'Existing Leaf',
        droppable: false,
        data: {
          descendantSortCodes: undefined,
          descendantFinancialEntities: undefined,
          mergedSortCodes: undefined,
          isOpen: false,
        },
      },
    ];

    const result = migrateLegacyTemplate(treeWithExplicitLeaf, new Map());
    const leafAEntries = result.filter(n => n.id === ENTITY_A);
    expect(leafAEntries).toHaveLength(1);
  });
});

// ── Snapshots ────────────────────────────────────────────────────────────────

const OWNER = '11111111-1111-1111-1111-111111111111';
const ENTITY = '22222222-2222-2222-2222-222222222222';

function snapshotInput(overrides: Record<string, unknown> = {}) {
  return {
    fromDate: '2026-01-01',
    toDate: '2026-03-31',
    scopeOwnerId: OWNER,
    values: [{ entityId: ENTITY, value: -1234.5, fingerprint: 'abc123' }],
    ...overrides,
  };
}

describe('validateSnapshotInput', () => {
  it('accepts a well-formed snapshot', () => {
    expect(validateSnapshotInput(snapshotInput())).toMatchObject({ scopeOwnerId: OWNER });
  });

  it('accepts an empty value list — a report with no placed entities is legitimate', () => {
    expect(validateSnapshotInput(snapshotInput({ values: [] })).values).toEqual([]);
  });

  it('accepts fromDate equal to toDate', () => {
    expect(() =>
      validateSnapshotInput(snapshotInput({ fromDate: '2026-01-01', toDate: '2026-01-01' })),
    ).not.toThrow();
  });

  it('rejects an inverted period', () => {
    expect(() =>
      validateSnapshotInput(snapshotInput({ fromDate: '2026-03-31', toDate: '2026-01-01' })),
    ).toThrow(/toDate/);
  });

  it('rejects a non-UUID entity id', () => {
    expect(() =>
      validateSnapshotInput(snapshotInput({ values: [{ entityId: 'nope', value: 1, fingerprint: 'f' }] })),
    ).toThrow();
  });

  it('rejects a non-finite value, which would round-trip through JSON as null', () => {
    expect(() =>
      validateSnapshotInput(snapshotInput({
          values: [{ entityId: ENTITY, value: Number.NaN, fingerprint: 'f' }],
        }),
      ),
    ).toThrow();
  });

  it('rejects a value with no fingerprint', () => {
    expect(() =>
      validateSnapshotInput(snapshotInput({ values: [{ entityId: ENTITY, value: 1 }] })),
    ).toThrow(/fingerprint/);
  });

  it('rejects a value with an empty fingerprint', () => {
    expect(() =>
      validateSnapshotInput(
        snapshotInput({ values: [{ entityId: ENTITY, value: 1, fingerprint: '' }] }),
      ),
    ).toThrow(/fingerprint/);
  });

  it('keeps the fingerprint on each validated value', () => {
    expect(validateSnapshotInput(snapshotInput()).values).toEqual([
      { entityId: ENTITY, value: -1234.5, fingerprint: 'abc123' },
    ]);
  });

  it('rejects unknown fields', () => {
    expect(() => validateSnapshotInput(snapshotInput({ surprise: true }))).toThrow();
  });

  // Entities seeded by this codebase carry ids like 00000000-0000-0000-0000-0000000005a1, whose
  // version and variant nibbles are not RFC-4122 conformant. Rejecting those would make saving a
  // report containing them fail.
  it('accepts a hex-shaped id that is not RFC-4122 conformant', () => {
    const seeded = '00000000-0000-0000-0000-0000000005a1';
    expect(() =>
      validateSnapshotInput(
        snapshotInput({
          scopeOwnerId: seeded,
          values: [{ entityId: seeded, value: 1, fingerprint: 'f' }],
        }),
      ),
    ).not.toThrow();
  });

  it('still rejects an id of the wrong shape', () => {
    expect(() => validateSnapshotInput(snapshotInput({ scopeOwnerId: '123-abc' }))).toThrow();
  });

  it('accepts a snapshot with no approvals — the field is optional', () => {
    expect(validateSnapshotInput(snapshotInput()).approvals).toBeUndefined();
  });

  it('accepts and keeps approvals', () => {
    const approvals = [
      { entityId: ENTITY, status: 'APPROVED' },
      { entityId: OWNER, status: 'UNAPPROVED' },
    ];
    expect(validateSnapshotInput(snapshotInput({ approvals })).approvals).toEqual(approvals);
  });

  it('accepts an explicit null approvals list, as GraphQL sends for an omitted nullable', () => {
    expect(() => validateSnapshotInput(snapshotInput({ approvals: null }))).not.toThrow();
  });

  it('rejects an approval with an unknown status', () => {
    expect(() =>
      validateSnapshotInput(snapshotInput({ approvals: [{ entityId: ENTITY, status: 'MAYBE' }] })),
    ).toThrow();
  });

  it('rejects an approval with a non-UUID entity id', () => {
    expect(() =>
      validateSnapshotInput(snapshotInput({ approvals: [{ entityId: 'nope', status: 'PENDING' }] })),
    ).toThrow();
  });

  it('rejects duplicate approval entity ids', () => {
    expect(() =>
      validateSnapshotInput(
        snapshotInput({
          approvals: [
            { entityId: ENTITY, status: 'APPROVED' },
            { entityId: ENTITY, status: 'PENDING' },
          ],
        }),
      ),
    ).toThrow(/[Dd]uplicate/);
  });

  it.each(['2026-1-1', '20260101', '01-01-2026', 'yesterday', ''])(
    'rejects %p, which is not a yyyy-mm-dd date',
    fromDate => {
      expect(() => validateSnapshotInput(snapshotInput({ fromDate }))).toThrow();
    },
  );

  // The shared regex validates real calendar dates, not just the shape — so the period a snapshot
  // claims to cover is one that actually exists.
  it('rejects a date that never happened', () => {
    expect(() =>
      validateSnapshotInput(snapshotInput({ fromDate: '2026-02-29', toDate: '2026-03-31' })),
    ).toThrow();
    expect(() =>
      validateSnapshotInput(snapshotInput({ fromDate: '2024-02-29', toDate: '2024-03-31' })),
    ).not.toThrow();
  });
});

describe('snapshot value encoding', () => {
  it('round-trips values through the stored record shape', () => {
    const values = [
      { entityId: ENTITY, value: -1234.5, fingerprint: 'fp-entity' },
      { entityId: OWNER, value: 0, fingerprint: 'fp-owner' },
    ];
    expect(recordToSnapshotValues(snapshotValuesToRecord(values))).toEqual(
      expect.arrayContaining(values.map(({ entityId, value }) => ({ entityId, value }))),
    );
  });

  it('last write wins on a duplicated entity id', () => {
    const record = snapshotValuesToRecord([
      { entityId: ENTITY, value: 1, fingerprint: 'fp-1' },
      { entityId: ENTITY, value: 2, fingerprint: 'fp-2' },
    ]);
    expect(record).toEqual({ [ENTITY]: 2 });
  });

  it('tolerates a malformed stored record rather than throwing on read', () => {
    expect(recordToSnapshotValues(null)).toEqual([]);
    expect(recordToSnapshotValues('not an object')).toEqual([]);
    expect(recordToSnapshotValues([1, 2])).toEqual([]);
    expect(recordToSnapshotValues({ a: 'x', b: 3 })).toEqual([{ entityId: 'b', value: 3 }]);
  });
});

describe('snapshot fingerprint encoding', () => {
  it('collapses values into an { entityId: fingerprint } record', () => {
    expect(
      snapshotFingerprintsToRecord([
        { entityId: ENTITY, value: -1234.5, fingerprint: 'fp-entity' },
        { entityId: OWNER, value: 0, fingerprint: 'fp-owner' },
      ]),
    ).toEqual({ [ENTITY]: 'fp-entity', [OWNER]: 'fp-owner' });
  });

  it('round-trips fingerprints through the stored record shape', () => {
    const fingerprints = recordToSnapshotFingerprints(
      snapshotFingerprintsToRecord([{ entityId: ENTITY, value: 1, fingerprint: 'fp-entity' }]),
    );
    expect(fingerprints).toBeInstanceOf(Map);
    expect([...fingerprints]).toEqual([[ENTITY, 'fp-entity']]);
  });

  it('returns an empty map for legacy rows and malformed input rather than throwing', () => {
    expect(recordToSnapshotFingerprints(null).size).toBe(0);
    expect(recordToSnapshotFingerprints(undefined).size).toBe(0);
    expect(recordToSnapshotFingerprints('not an object').size).toBe(0);
    expect(recordToSnapshotFingerprints(['a', 'b']).size).toBe(0);
  });

  it('skips entries whose fingerprint is not a non-empty string', () => {
    const fingerprints = recordToSnapshotFingerprints({ a: 3, b: '', c: null, d: 'fp-d' });
    expect([...fingerprints]).toEqual([['d', 'fp-d']]);
  });
});

describe('templateLeafIds', () => {
  it('collects the financial-entity leaves of a tree and ignores branches', () => {
    const tree = JSON.stringify([
      { id: 1, parent: 0, text: 'Assets', droppable: true, data: { nodeType: 'synthetic-branch', isOpen: true } },
      { id: 2, parent: 1, text: 'Cash', droppable: true, data: { nodeType: 'sort-code-branch', isOpen: true, sortCode: 100 } },
      { id: ENTITY, parent: 2, text: 'Bank', droppable: false, data: { nodeType: 'financial-entity', isOpen: false } },
      { id: OWNER, parent: 1, text: 'Other', droppable: false, data: { nodeType: 'financial-entity', isOpen: false } },
    ]);
    expect(templateLeafIds(tree)).toEqual(new Set([ENTITY, OWNER]));
  });

  it('follows droppable, as the client does, when nodeType disagrees with it', () => {
    const tree = JSON.stringify([
      // The client renders a droppable node as a branch whatever its nodeType says...
      { id: ENTITY, parent: 0, text: 'Branch', droppable: true, data: { nodeType: 'financial-entity', isOpen: true } },
      // ...and a non-droppable one as an entity leaf.
      { id: OWNER, parent: ENTITY, text: 'Leaf', droppable: false, data: { nodeType: 'synthetic-branch', isOpen: false } },
    ]);
    expect(templateLeafIds(tree)).toEqual(new Set([OWNER]));
  });

  it('returns an empty set for an empty tree', () => {
    expect(templateLeafIds('[]')).toEqual(new Set());
  });
});

describe('parseSnapshotTree', () => {
  it('validates an already-parsed tree, since the column is jsonb', () => {
    const nodes = [
      {
        id: 'br-1',
        parent: 'report',
        text: 'Branch',
        droppable: true,
        data: { nodeType: 'synthetic-branch', isOpen: true },
      },
    ];
    expect(parseSnapshotTree(nodes)).toHaveLength(1);
  });

  it('rejects a tree that is not an array', () => {
    expect(() => parseSnapshotTree({ nope: true })).toThrow();
  });
});
