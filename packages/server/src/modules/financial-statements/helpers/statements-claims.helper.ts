import type { DynamicReportNodeType } from '../../reports/helpers/dynamic-report.helper.js';
import type { StatementItemRow, StatementRow } from './settings.helper.js';

/**
 * Which row of a statement each account of its template belongs to
 * (`docs/financial-statements/spec.md`, "How an amount is computed", step 2).
 *
 * A template is a flat list of nodes: a heading (`droppable`) or an account, whose id is the
 * financial entity's. Ids are compared as text, since a template may hold numbers; the parent of a
 * top node is `'report'`, `0` in older templates, or any id that is not a node.
 */

/** A row accounts can be linked to: an item or a row of an item's note table. */
export type ClaimingRow = {
  key: string;
  kind: 'item' | 'noteRow';
  label: string;
  /** the side its amount is positive on: its own for an item, its item's for a note row */
  side: StatementItemRow['side'];
  /** the item itself, or the item a note row details */
  itemKey: string;
  nodeIds: readonly string[];
  splitBySignTo?: string;
  /** how `splitBySignTo` decides: each account on its own (the default), or the row's net */
  splitBy?: 'account' | 'net';
};

/** The items and note rows of a statement, in the order of the settings. */
export function claimingRowsOf(rows: readonly StatementRow[]): ClaimingRow[] {
  return rows.flatMap(row => {
    if (row.kind !== 'item') {
      return [];
    }
    const { key, label, side, nodeIds, splitBySignTo, splitBy } = row;
    return [
      { key, kind: 'item' as const, label, side, itemKey: key, nodeIds, splitBySignTo, splitBy },
      ...(row.noteRows ?? []).map(noteRow => ({
        key: noteRow.key,
        kind: 'noteRow' as const,
        label: noteRow.label,
        side,
        itemKey: key,
        nodeIds: noteRow.nodeIds,
        splitBySignTo: noteRow.splitBySignTo,
        splitBy: noteRow.splitBy,
      })),
    ];
  });
}

/** A template as the statements read it. */
export type TemplateIndex = {
  /** every node id */
  nodeIds: ReadonlySet<string>;
  /** the accounts, each once, in the order of the template */
  accountIds: readonly string[];
  /** the accounts a node holds: itself when it is an account, else the ones anywhere under it */
  accountsUnder: (nodeId: string) => string[];
  /** the ids from an account's parent up to the top, once per place the account is in */
  ancestorsOf: (accountId: string) => string[][];
};

export function indexTemplate(nodes: readonly DynamicReportNodeType[]): TemplateIndex {
  const nodeIds = new Set<string>();
  const headingParent = new Map<string, string>();
  const childrenOf = new Map<string, DynamicReportNodeType[]>();
  const accountParents = new Map<string, string[]>();

  for (const node of nodes) {
    const id = String(node.id);
    const parent = String(node.parent);
    nodeIds.add(id);
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), node]);
    if (node.droppable) {
      headingParent.set(id, parent);
    } else {
      accountParents.set(id, [...(accountParents.get(id) ?? []), parent]);
    }
  }

  const pathUp = (start: string): string[] => {
    const path: string[] = [];
    const seen = new Set<string>();
    let current: string | undefined = start;
    // A parent that is not a heading is the top ('report', 0); `seen` ends a malformed loop.
    while (current !== undefined && headingParent.has(current) && !seen.has(current)) {
      path.push(current);
      seen.add(current);
      current = headingParent.get(current);
    }
    return path;
  };

  const accountsUnder = (nodeId: string): string[] => {
    if (accountParents.has(nodeId) && !headingParent.has(nodeId)) {
      return [nodeId];
    }
    const found = new Set<string>();
    const seen = new Set<string>();
    const pending = [nodeId];
    while (pending.length > 0) {
      const current = pending.pop()!;
      if (seen.has(current)) {
        continue;
      }
      seen.add(current);
      for (const child of childrenOf.get(current) ?? []) {
        if (child.droppable) {
          pending.push(String(child.id));
        } else {
          found.add(String(child.id));
        }
      }
    }
    return [...found];
  };

  return {
    nodeIds,
    accountIds: [...accountParents.keys()],
    accountsUnder,
    ancestorsOf: accountId => (accountParents.get(accountId) ?? []).map(pathUp),
  };
}

export type StatementClaims = {
  /** the key of the row each claimed account belongs to, in the order of the template */
  rowOf: Map<string, string>;
  /** the accounts of the template that sit under no linked node */
  unclaimed: string[];
  /** links to a node the template does not have */
  missingNodes: { rowKey: string; nodeId: string }[];
  /** accounts that several rows claim; `rowOf` keeps the first of them */
  doubleClaims: { accountId: string; rowKeys: string[] }[];
};

/**
 * Gives every account of the template to the row linked nearest above it: the row linked to the
 * account itself, else to its parent heading, and so on up. An item linked to a heading and a note
 * row linked to a heading under it are nested, and each account goes to the nearer one. Two rows
 * linked to the same node are not, and the accounts under it are reported as claimed twice.
 */
export function claimAccounts(
  rows: readonly ClaimingRow[],
  template: TemplateIndex,
): StatementClaims {
  const rowsOfNode = new Map<string, string[]>();
  const missingNodes: StatementClaims['missingNodes'] = [];
  for (const row of rows) {
    for (const nodeId of new Set(row.nodeIds)) {
      if (template.nodeIds.has(nodeId)) {
        rowsOfNode.set(nodeId, [...(rowsOfNode.get(nodeId) ?? []), row.key]);
      } else {
        missingNodes.push({ rowKey: row.key, nodeId });
      }
    }
  }

  const rowOf = new Map<string, string>();
  const unclaimed: string[] = [];
  const doubleClaims: StatementClaims['doubleClaims'] = [];
  for (const accountId of template.accountIds) {
    const claimers = new Set<string>();
    for (const ancestors of template.ancestorsOf(accountId)) {
      const nearest = [accountId, ...ancestors].find(nodeId => rowsOfNode.has(nodeId));
      for (const rowKey of nearest === undefined ? [] : rowsOfNode.get(nearest)!) {
        claimers.add(rowKey);
      }
    }
    const [first, ...others] = claimers;
    if (first === undefined) {
      unclaimed.push(accountId);
      continue;
    }
    rowOf.set(accountId, first);
    if (others.length > 0) {
      doubleClaims.push({ accountId, rowKeys: [first, ...others] });
    }
  }
  return { rowOf, unclaimed, missingNodes, doubleClaims };
}

/**
 * The links that can never add anything: to a heading of the template that has no account anywhere
 * under it, in any year. A heading that a branch's `oppositeSide` rule sends balances to, or one
 * above such a heading, is not empty: which accounts it holds depends on the year's balances.
 * Links to nodes the template does not have are `StatementClaims.missingNodes`, not these.
 */
export function emptyLinks(
  rows: readonly ClaimingRow[],
  nodes: readonly DynamicReportNodeType[],
): { rowKey: string; nodeId: string }[] {
  // Each heading a rule sends balances to counts as holding an account.
  const receiving = nodes.flatMap(node =>
    node.droppable && node.data.oppositeSide
      ? [
          {
            ...node,
            id: `\0received-${String(node.id)}`,
            parent: node.data.oppositeSide.branchId,
            droppable: false,
          },
        ]
      : [],
  );
  const template = indexTemplate([...nodes, ...receiving]);
  return rows.flatMap(row =>
    [...new Set(row.nodeIds)]
      .filter(nodeId => template.nodeIds.has(nodeId) && template.accountsUnder(nodeId).length === 0)
      .map(nodeId => ({ rowKey: row.key, nodeId })),
  );
}
