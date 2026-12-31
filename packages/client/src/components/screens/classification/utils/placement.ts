import { IRS_INVALID_NODE_ID, irsNodeIdForCode } from './irs-code-tree.js';
import { SORT_UNKNOWN_NODE_ID } from './sort-code-tree.js';
import {
  isEditableEntity,
  type ClassificationEntity,
  type ClassificationNode,
  type ClassificationSortCode,
  type ClassificationTab,
  type EntityOverrides,
  type EntityPlacement,
  type PoolFilters,
} from './types.js';

/** own ?? the sort code's default IRS code. */
export function effectiveIrsCode(
  entity: ClassificationEntity,
  sortCodesByKey: ReadonlyMap<number, ClassificationSortCode>,
): { code: number | null; inherited: boolean } {
  if (entity.kind === 'sort-code') return { code: entity.irsCode, inherited: false };
  if (entity.irsCode != null) return { code: entity.irsCode, inherited: false };
  const inherited =
    entity.sortCode == null ? null : (sortCodesByKey.get(entity.sortCode)?.defaultIrsCode ?? null);
  return { code: inherited, inherited: inherited != null };
}

export function applyOverrides(
  entities: readonly ClassificationEntity[],
  overrides: EntityOverrides,
): ClassificationEntity[] {
  return entities.map(entity => {
    const o = overrides.get(entity.id);
    if (!o) return entity;
    return {
      ...entity,
      irsCode: o.irsCode ?? entity.irsCode,
      sortCode: o.sortCode ?? entity.sortCode,
    };
  });
}

export function placeEntity(
  entity: ClassificationEntity,
  tab: ClassificationTab,
  sortCodesByKey: ReadonlyMap<number, ClassificationSortCode>,
  nodeIds: ReadonlySet<string>,
): EntityPlacement {
  if (tab === 'irs') {
    const { code, inherited } = effectiveIrsCode(entity, sortCodesByKey);
    if (code == null) return { nodeId: null, code: null, inherited: false };
    return { nodeId: irsNodeIdForCode(code) ?? IRS_INVALID_NODE_ID, code, inherited };
  }
  // A sort code is not placed in the sort tree: it is the tree.
  if (entity.kind === 'sort-code' || entity.sortCode == null) {
    return { nodeId: null, code: null, inherited: false };
  }
  const id = `sort:${entity.sortCode}`;
  return {
    nodeId: nodeIds.has(id) ? id : SORT_UNKNOWN_NODE_ID,
    code: entity.sortCode,
    inherited: false,
  };
}

/** `entities` must already be in name order (see `toClassificationData`): lists keep that order. */
export function groupEntitiesByNode(
  entities: readonly ClassificationEntity[],
  tab: ClassificationTab,
  sortCodesByKey: ReadonlyMap<number, ClassificationSortCode>,
  nodes: readonly ClassificationNode[],
): {
  byNode: Map<string, ClassificationEntity[]>;
  placements: Map<string, EntityPlacement>;
  unclassified: ClassificationEntity[];
} {
  const nodeIds = new Set(nodes.map(n => n.id));
  const byNode = new Map<string, ClassificationEntity[]>();
  const placements = new Map<string, EntityPlacement>();
  const unclassified: ClassificationEntity[] = [];
  for (const entity of entities) {
    const placement = placeEntity(entity, tab, sortCodesByKey, nodeIds);
    placements.set(entity.id, placement);
    if (placement.nodeId === null) {
      unclassified.push(entity);
      continue;
    }
    const list = byNode.get(placement.nodeId) ?? [];
    list.push(entity);
    byNode.set(placement.nodeId, list);
  }
  return { byNode, placements, unclassified };
}

/** Entity count per node, including all descendants. */
export function countUnderNodes(
  nodes: readonly ClassificationNode[],
  byNode: Map<string, ClassificationEntity[]>,
): Map<string, number> {
  const counts = new Map<string, number>();
  const parentOf = new Map(nodes.map(n => [n.id, n.parentId]));
  for (const node of nodes) {
    const own = byNode.get(node.id)?.length ?? 0;
    if (own === 0) continue;
    let { id }: { id: string | null } = node;
    while (id !== null) {
      counts.set(id, (counts.get(id) ?? 0) + own);
      id = parentOf.get(id) ?? null;
    }
  }
  for (const node of nodes) if (!counts.has(node.id)) counts.set(node.id, 0);
  return counts;
}

/** The entities that match the filters, in the order they were given (name order). */
export function filterPool(
  entities: readonly ClassificationEntity[],
  placements: ReadonlyMap<string, EntityPlacement>,
  filters: PoolFilters,
): ClassificationEntity[] {
  const search = filters.search.trim().toLowerCase();
  return entities.filter(entity => {
    const placement = placements.get(entity.id);
    if (filters.kind === 'business' && entity.kind !== 'business' && entity.kind !== 'personal') {
      return false;
    }
    if (filters.kind === 'tax-category' && entity.kind !== 'tax-category') return false;
    if (filters.kind === 'sort-code' && entity.kind !== 'sort-code') return false;
    if (filters.unclassifiedOnly && placement?.nodeId !== null) return false;
    if (search) {
      const nameMatch = entity.name.toLowerCase().includes(search);
      const codeMatch = placement?.code != null && String(placement.code).startsWith(search);
      if (!nameMatch && !codeMatch) return false;
    }
    return true;
  });
}

export function visibleNodeIds(
  nodes: readonly ClassificationNode[],
  counts: ReadonlyMap<string, number>,
  opts: {
    onlyInUse: boolean;
    search: string;
    isDragging: boolean;
    byNode: Map<string, ClassificationEntity[]>;
  },
): Set<string> {
  const parentOf = new Map(nodes.map(n => [n.id, n.parentId]));
  const search = opts.search.trim().toLowerCase();

  // Nodes whose own label matches the search, or an ancestor's does: they take part in the match.
  const labelMatching = new Set<string>();
  if (search) {
    for (const node of nodes) {
      if (
        node.label.toLowerCase().includes(search) ||
        (node.parentId !== null && labelMatching.has(node.parentId))
      ) {
        labelMatching.add(node.id);
      }
    }
  }
  // A node whose own label matches stays visible while searching even when nothing is classified
  // under it, so a code can be found as a drop target.
  const ownLabelMatches = (node: ClassificationNode): boolean =>
    search !== '' && node.label.toLowerCase().includes(search);

  const passes = (node: ClassificationNode): boolean => {
    const count = counts.get(node.id) ?? 0;
    if (node.kind === 'invalid') {
      if (count === 0) return false;
    } else if (opts.onlyInUse && !opts.isDragging && count === 0) {
      return ownLabelMatches(node);
    }
    return true;
  };

  let matching: Set<string> | null = null;
  if (search) {
    matching = new Set();
    const matchedRoots = new Set<string>();
    for (const node of nodes) {
      const entityMatch = (opts.byNode.get(node.id) ?? []).some(e =>
        e.name.toLowerCase().includes(search),
      );
      if (labelMatching.has(node.id) || entityMatch) matchedRoots.add(node.id);
    }
    // Matching node + its descendants (parents precede children in the list).
    for (const node of nodes) {
      if (matchedRoots.has(node.id) || (node.parentId !== null && matching.has(node.parentId))) {
        matching.add(node.id);
      }
    }
    // Ancestors of every matching node are added below with the visible set.
  }

  const visible = new Set<string>();
  for (const node of nodes) {
    if (!passes(node)) continue;
    if (matching && !matching.has(node.id)) continue;
    let { id }: { id: string | null } = node;
    while (id !== null && !visible.has(id)) {
      visible.add(id);
      id = parentOf.get(id) ?? null;
    }
  }
  return visible;
}

/**
 * The editable entities that a drop of `entityIds` on `targetCode` would change. IRS compares the
 * entity's own code, so an entity that only inherits the target code still moves.
 */
export function entitiesToMove(
  entityIds: readonly string[],
  entitiesById: ReadonlyMap<string, ClassificationEntity>,
  tab: ClassificationTab,
  targetCode: number,
): ClassificationEntity[] {
  const result: ClassificationEntity[] = [];
  for (const id of entityIds) {
    const entity = entitiesById.get(id);
    if (!entity || !isEditableEntity(entity)) continue;
    // A sort code has no sort code: a drag from the IRS tab dropped after a tab switch is a no-op.
    if (entity.kind === 'sort-code' && tab !== 'irs') continue;
    const own = tab === 'irs' ? entity.irsCode : entity.sortCode;
    if (own !== targetCode) result.push(entity);
  }
  return result;
}
