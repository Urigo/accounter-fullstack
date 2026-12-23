import { describe, expect, it } from 'vitest';
import { REPORT_ROOT } from '../utils/report-tree.js';
import {
  balanceSide,
  oppositeSideTargets,
  setOppositeSide,
  splitBySign,
} from '../utils/sign-split.js';
import { buildNodeStats, type CustomData, type FlatNode, type OppositeSide } from '../utils/types.js';

function branch(
  id: string,
  parent: string,
  oppositeSide?: OppositeSide,
): FlatNode<CustomData> {
  return {
    id,
    parent,
    text: `Branch ${id}`,
    droppable: true,
    data: { nodeType: 'synthetic-branch', isOpen: true, ...(oppositeSide ? { oppositeSide } : {}) },
  };
}

/** A leaf with a debit-positive value: suppliers owed are negative, suppliers paid ahead positive. */
function leaf(id: string, parent: string, value: number, isHidden = false): FlatNode<CustomData> {
  return {
    id,
    parent,
    text: `Entity ${id}`,
    droppable: false,
    data: { nodeType: 'financial-entity', isOpen: false, value, ...(isHidden ? { isHidden } : {}) },
  };
}

function parentOf(tree: FlatNode<CustomData>[], id: string): string | undefined {
  return tree.find(node => node.id === id)?.parent;
}

// Suppliers (a liability): the ones owed have a credit balance; the ones paid ahead a debit
const suppliersTree = [
  branch('assets', REPORT_ROOT),
  branch('advances', 'assets'),
  leaf('deposit', 'advances', 50),
  branch('liabilities', REPORT_ROOT),
  branch('suppliers', 'liabilities', { side: 'debit', branchId: 'advances' }),
  leaf('owed-a', 'suppliers', -300),
  leaf('paid-ahead', 'suppliers', 200),
  leaf('owed-b', 'suppliers', -100),
];

describe('balanceSide', () => {
  it('reads debit-positive values', () => {
    expect(balanceSide(10)).toBe('debit');
    expect(balanceSide(-10)).toBe('credit');
  });

  it('gives no side to a zero or rounding residue', () => {
    expect(balanceSide(0)).toBeNull();
    expect(balanceSide(0.004)).toBeNull();
    expect(balanceSide(-0.004)).toBeNull();
    expect(balanceSide(undefined)).toBeNull();
  });
});

describe('splitBySign', () => {
  it('returns the tree itself when no branch has a rule', () => {
    const tree = [branch('suppliers', REPORT_ROOT), leaf('a', 'suppliers', 100)];
    expect(splitBySign(tree)).toBe(tree);
  });

  it('shows the accounts on the rule side under the rule branch, and sums them there', () => {
    const shown = splitBySign(suppliersTree);
    expect(parentOf(shown, 'paid-ahead')).toBe('advances');
    expect(parentOf(shown, 'owed-a')).toBe('suppliers');
    expect(parentOf(shown, 'owed-b')).toBe('suppliers');

    const stats = buildNodeStats(shown);
    expect(stats.get('suppliers')?.sum).toBe(-400);
    expect(stats.get('advances')?.sum).toBe(250);
    expect(stats.get('assets')?.sum).toBe(250);
    expect(stats.get('liabilities')?.sum).toBe(-400);
  });

  it('keeps the total of the whole report', () => {
    const total = (tree: FlatNode<CustomData>[]) =>
      [...buildNodeStats(tree).entries()]
        .filter(([id]) => ['assets', 'liabilities'].includes(id))
        .reduce((sum, [, stat]) => sum + stat.sum, 0);
    expect(total(splitBySign(suppliersTree))).toBe(total(suppliersTree));
  });

  it('marks a moved account with where it is placed and why', () => {
    const moved = splitBySign(suppliersTree).find(node => node.id === 'paid-ahead');
    expect(moved?.data.shownFrom).toEqual({
      branchId: 'suppliers',
      branchText: 'Branch suppliers',
      side: 'debit',
    });
    expect(splitBySign(suppliersTree).find(node => node.id === 'owed-a')?.data.shownFrom).toBe(
      undefined,
    );
  });

  it('lists the moved accounts after the branch own children', () => {
    const shown = splitBySign(suppliersTree);
    const advancesChildren = shown.filter(node => node.parent === 'advances').map(node => node.id);
    expect(advancesChildren).toEqual(['deposit', 'paid-ahead']);
  });

  it('applies a rule to every account below the branch that has it', () => {
    const tree = [
      branch('advances', REPORT_ROOT),
      branch('suppliers', REPORT_ROOT, { side: 'debit', branchId: 'advances' }),
      branch('foreign', 'suppliers'),
      leaf('abroad', 'foreign', 70),
    ];
    expect(parentOf(splitBySign(tree), 'abroad')).toBe('advances');
  });

  it('lets a branch below set its own rule', () => {
    const tree = [
      branch('advances', REPORT_ROOT),
      branch('other', REPORT_ROOT),
      branch('suppliers', REPORT_ROOT, { side: 'debit', branchId: 'advances' }),
      branch('foreign', 'suppliers', { side: 'debit', branchId: 'other' }),
      leaf('abroad', 'foreign', 70),
      leaf('local', 'suppliers', 30),
    ];
    const shown = splitBySign(tree);
    expect(parentOf(shown, 'abroad')).toBe('other');
    expect(parentOf(shown, 'local')).toBe('advances');
  });

  it('moves an account once, so two branches can point at each other', () => {
    const tree = [
      branch('customers', REPORT_ROOT, { side: 'credit', branchId: 'from-customers' }),
      branch('from-customers', REPORT_ROOT, { side: 'debit', branchId: 'customers' }),
      leaf('owes-us', 'customers', 500),
      leaf('paid-ahead', 'customers', -80),
      leaf('advance-used-up', 'from-customers', 20),
    ];
    const shown = splitBySign(tree);
    expect(parentOf(shown, 'owes-us')).toBe('customers');
    expect(parentOf(shown, 'paid-ahead')).toBe('from-customers');
    expect(parentOf(shown, 'advance-used-up')).toBe('customers');
  });

  it('ignores a rule whose branch is missing, a leaf, or the branch itself', () => {
    for (const branchId of ['gone', 'owed', 'suppliers']) {
      const tree = [
        branch('suppliers', REPORT_ROOT, { side: 'debit', branchId }),
        leaf('owed', 'suppliers', -10),
        leaf('ahead', 'suppliers', 10),
      ];
      expect(splitBySign(tree)).toBe(tree);
    }
  });

  it('never moves a hidden account or one with no balance', () => {
    const tree = [
      branch('advances', REPORT_ROOT),
      branch('suppliers', REPORT_ROOT, { side: 'debit', branchId: 'advances' }),
      leaf('hidden', 'suppliers', 0, true),
      leaf('settled', 'suppliers', 0),
    ];
    expect(splitBySign(tree)).toBe(tree);
  });

  it('does not loop on a malformed tree with a cycle', () => {
    const tree = [
      branch('x', 'y'),
      branch('y', 'x'),
      branch('advances', REPORT_ROOT),
      leaf('a', 'x', 10),
    ];
    expect(splitBySign(tree)).toBe(tree);
  });
});

describe('oppositeSideTargets', () => {
  it('offers every other branch, but not the branch itself or its descendants', () => {
    const tree = [
      ...suppliersTree,
      branch('foreign', 'suppliers'),
      branch('foreign-eu', 'foreign'),
    ];
    expect(oppositeSideTargets(tree, 'suppliers').map(node => node.id)).toEqual([
      'assets',
      'advances',
      'liabilities',
    ]);
  });
});

describe('setOppositeSide', () => {
  it('sets and removes a branch rule without touching other nodes', () => {
    const tree = [branch('a', REPORT_ROOT), branch('b', REPORT_ROOT), leaf('x', 'a', 5)];
    const withRule = setOppositeSide(tree, 'a', { side: 'credit', branchId: 'b' });
    expect(withRule[0].data.oppositeSide).toEqual({ side: 'credit', branchId: 'b' });
    expect(withRule[1]).toBe(tree[1]);
    expect(withRule[2]).toBe(tree[2]);

    const cleared = setOppositeSide(withRule, 'a', null);
    expect(cleared[0].data.oppositeSide).toBeUndefined();
  });

  it('does not put a rule on a leaf', () => {
    const tree = [branch('a', REPORT_ROOT), leaf('x', 'a', 5)];
    expect(setOppositeSide(tree, 'x', { side: 'debit', branchId: 'a' })[1]).toBe(tree[1]);
  });
});
