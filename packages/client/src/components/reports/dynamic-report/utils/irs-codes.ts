import type { FinancialEntityTypename } from '../../../../router/routes.js';
import { rollup } from './rollup.js';
import type { CustomData, FlatNode } from './types.js';

/**
 * Each entity's IRS code, keyed by entity id: a number, or null when the entity has none. An entity
 * missing from the map is one the report has no figures for (a hidden leaf), so its code is unknown.
 */
export type IrsCodesById = ReadonlyMap<string, number | null>;

/**
 * Whether the report can change this entity's IRS code: a business goes through updateBusiness and a
 * tax category through updateTaxCategory. A personal entity has no business record to update, and an
 * entity of unknown type can't be routed to either mutation, so both stay read-only.
 */
export function isIrsCodeEditable(
  typename: FinancialEntityTypename | undefined,
): typename is 'LtdFinancialEntity' | 'TaxCategory' {
  return typename === 'LtdFinancialEntity' || typename === 'TaxCategory';
}

/**
 * The distinct IRS codes of the leaves under every branch, sorted ascending. A leaf with no IRS code
 * contributes nothing; `missing` counts those leaves, so a branch can say some of its leaves lack
 * one. Leaves whose code is unknown (hidden leaves, entities without figures) are skipped.
 */
export type BranchIrsCodes = { codes: number[]; missing: number };

export function buildBranchIrsCodes(
  nodes: readonly FlatNode<CustomData>[],
  irsCodes: IrsCodesById,
): Map<string, BranchIrsCodes> {
  const sets = rollup<{ codes: Set<number>; missing: number }>(
    nodes,
    node => {
      if (node.data.isHidden || !irsCodes.has(node.id)) return null;
      const code = irsCodes.get(node.id) ?? null;
      return code === null
        ? { codes: new Set(), missing: 1 }
        : { codes: new Set([code]), missing: 0 };
    },
    (acc, child) => {
      for (const code of child.codes) acc.codes.add(code);
      acc.missing += child.missing;
      return acc;
    },
    () => ({ codes: new Set(), missing: 0 }),
  );

  const result = new Map<string, BranchIrsCodes>();
  for (const node of nodes) {
    if (node.data.nodeType === 'financial-entity') continue;
    const entry = sets.get(node.id);
    if (!entry) continue;
    result.set(node.id, {
      codes: [...entry.codes].sort((a, b) => a - b),
      missing: entry.missing,
    });
  }
  return result;
}
