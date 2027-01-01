import { sortCodeItemId } from './sort-code-items.js';
import type { ClassificationEntity, EntityPlacement } from './types.js';

/** The entities of one IRS code node, split into the node's own rows and the sort code branches. */
export type NestedEntities = {
  /** The rows directly under the node, in the order given: sort codes and directly set entities. */
  items: ClassificationEntity[];
  /** The entities that reach the node through a sort code, keyed by the sort code item's id. */
  children: Map<string, ClassificationEntity[]>;
};

/**
 * Moves the entities that only inherit their IRS code under the sort code they inherit it from, so
 * that a sort code with such entities is a branch of the IRS code. An entity with an IRS code of
 * its own stays directly under the node, as does a sort code nothing inherits from. An inheriting
 * entity whose sort code is not in the list stays where it is too.
 */
export function nestUnderSortCodes(
  entities: readonly ClassificationEntity[],
  placements: ReadonlyMap<string, EntityPlacement>,
): NestedEntities {
  const sortCodeIds = new Set(
    entities.flatMap(entity => (entity.kind === 'sort-code' ? [entity.id] : [])),
  );
  const items: ClassificationEntity[] = [];
  const children = new Map<string, ClassificationEntity[]>();
  for (const entity of entities) {
    const parentId =
      entity.kind !== 'sort-code' && entity.sortCode != null && placements.get(entity.id)?.inherited
        ? sortCodeItemId(entity.sortCode)
        : null;
    if (parentId === null || !sortCodeIds.has(parentId)) {
      items.push(entity);
      continue;
    }
    const list = children.get(parentId) ?? [];
    list.push(entity);
    children.set(parentId, list);
  }
  return { items, children };
}
