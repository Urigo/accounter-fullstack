import type { FinancialEntityTypename } from '../../../../router/routes.js';
import { rollup } from './rollup.js';
import type { CustomData, FlatNode } from './types.js';

/**
 * One code of each entity (its IRS code, or its sort code's key), keyed by entity id: a number, or
 * null when the entity has none. An entity missing from the map is one the report has no figures
 * for (a hidden leaf), so its code is unknown.
 */
export type EntityCodesById = ReadonlyMap<string, number | null>;

/**
 * Whether the report can change an entity's codes: a business goes through updateBusiness and a tax
 * category through updateTaxCategory, and both take an IRS code and a sort code. A personal entity
 * has no business record to update, and an entity of unknown type can't be routed to either
 * mutation, so both stay read-only.
 */
export function isEntityCodeEditable(
  typename: FinancialEntityTypename | undefined,
): typename is EditableEntityTypename {
  return typename === 'LtdFinancialEntity' || typename === 'TaxCategory';
}

export type EditableEntityTypename = 'LtdFinancialEntity' | 'TaxCategory';

/**
 * The distinct codes of the leaves under a branch, sorted ascending, and how many of those leaves
 * have no code at all.
 */
export type BranchCodes = { codes: number[]; missing: number };

/**
 * Every branch's BranchCodes. Leaves whose code is unknown (hidden leaves, entities without
 * figures) are skipped.
 */
export function buildBranchCodes(
  nodes: readonly FlatNode<CustomData>[],
  codesById: EntityCodesById,
): Map<string, BranchCodes> {
  const sets = rollup<{ codes: Set<number>; missing: number }>(
    nodes,
    node => {
      if (node.data.isHidden || !codesById.has(node.id)) return null;
      const code = codesById.get(node.id) ?? null;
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

  const result = new Map<string, BranchCodes>();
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
