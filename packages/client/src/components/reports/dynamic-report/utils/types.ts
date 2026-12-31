import type { FinancialEntityTypename } from '../../../../router/routes.js';
import { rollup } from './rollup.js';

export type NodeType = 'sort-code-branch' | 'synthetic-branch' | 'financial-entity';

/** The side of an account's balance. Leaf values are debit positive: above zero is a debit. */
export type BalanceSide = 'debit' | 'credit';

/**
 * A branch's rule for the accounts under it whose balance is on `side`: they are shown, and summed,
 * under the branch `branchId` instead, as audited statements split a group of counterparties
 * (suppliers paid ahead are an asset, the suppliers owed a liability). See `splitBySign`.
 */
export type OppositeSide = { side: BalanceSide; branchId: string };

/** Where a leaf the split moved is placed, for its row to say so. */
export type ShownFrom = { branchId: string; branchText: string; side: BalanceSide };

export type CustomData = {
  nodeType: NodeType;
  hebrewText?: string;
  value?: number | null;
  sortCode?: number | null;
  isOpen: boolean;
  /** On a branch: where its accounts with a balance on the other side are shown. Persisted. */
  oppositeSide?: OppositeSide;
  /**
   * On a leaf `splitBySign` moved: the branch it is placed under, which it is shown apart from
   * because of the side of its balance. Runtime-only — never serialized.
   */
  shownFrom?: ShownFrom;
  entityType?: 'business' | 'person';
  /**
   * The entity's GraphQL type, read with its value, so its name can link to the right page (a tax
   * category has its own). Absent on branches and on hidden leaves. Runtime-only — never serialized.
   */
  entityTypename?: FinancialEntityTypename;
  /**
   * Entity leaf kept in the tree but not rendered, because the entity has no ledger activity in
   * the selected period. Carrying it means a save can't silently prune it from the template.
   * Runtime-only — never serialized.
   */
  isHidden?: boolean;
  /**
   * The entity's ledger fingerprint for the selected period, from the same read as `value`. Absent
   * on branches and on hidden leaves, which have no records in the period. Compared against the
   * baseline's fingerprint to spot records that changed while the total didn't.
   * Runtime-only — never serialized.
   */
  fingerprint?: string;
};

export type FlatNode<T = CustomData> = {
  id: string;
  /** Parent node id, or the tree root id ('bank' | 'report') for top-level nodes. */
  parent: string;
  text: string;
  droppable: boolean;
  data: T;
};

export interface LedgerRecord {
  id: string;
  business: string;
  date: string;
  localAmount: number;
  localAmountBalance: number;
  reference: string;
  details: string;
  counterAccount: string;
}

export interface Template {
  id: string;
  name: string;
  lastUpdated: Date;
  isLocked: boolean;
  isLegacy?: boolean;
  /**
   * The period this draft was last saved for. Absent on a draft saved before periods were
   * recorded — such a draft owns no period, so the pickers stay editable for it.
   */
  fromDate?: string | null;
  toDate?: string | null;
}

export interface Owner {
  id: string;
  name: string;
}

export function isFinancialEntityNode(node: FlatNode<CustomData>): boolean {
  return node.data.nodeType === 'financial-entity';
}

export function isSortCodeBranchNode(node: FlatNode<CustomData>): boolean {
  return node.data.nodeType === 'sort-code-branch';
}

export function isSyntheticBranchNode(node: FlatNode<CustomData>): boolean {
  return node.data.nodeType === 'synthetic-branch';
}

export function isBranchNode(node: FlatNode<CustomData>): boolean {
  return node.droppable === true;
}

/** Returns the ids of all descendants of rootId in a flat node array. */
export function getDescendantIds(nodes: FlatNode[], rootId: string): string[] {
  const childrenMap = new Map<string, string[]>();
  for (const node of nodes) {
    const children = childrenMap.get(node.parent) ?? [];
    children.push(node.id);
    childrenMap.set(node.parent, children);
  }

  const result: string[] = [];
  const queue = [rootId];
  while (queue.length) {
    const id = queue.pop()!;
    const children = childrenMap.get(id) ?? [];
    for (const childId of children) {
      result.push(childId);
      queue.push(childId);
    }
  }
  return result;
}

export type NodeStats = Map<string, { sum: number; leafCount: number }>;

/**
 * Pre-computes sum and leaf-count for every node in O(N) with one post-order `rollup`, so callers
 * don't have to recurse per-node. Hidden leaves are counted like any other: they carry a zero value.
 */
export function buildNodeStats(nodes: FlatNode<CustomData>[]): NodeStats {
  return rollup<{ sum: number; leafCount: number }>(
    nodes,
    node => ({ sum: node.data.value ?? 0, leafCount: 1 }),
    (acc, child) => {
      acc.sum += child.sum;
      acc.leafCount += child.leafCount;
      return acc;
    },
    () => ({ sum: 0, leafCount: 0 }),
  );
}

const currencyFormatter = new Intl.NumberFormat('he-IL', {
  style: 'currency',
  currency: 'ILS',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function formatCurrency(value: number): string {
  return currencyFormatter.format(value);
}
