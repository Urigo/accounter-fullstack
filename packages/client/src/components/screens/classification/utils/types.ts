/**
 * Shared types of the Classification screen: sorting businesses and tax categories into the IRS
 * code tree and the sort code tree. See docs/financial-entity-classification/spec.md.
 */

/** Which classification the screen is working on. */
export type ClassificationTab = 'irs' | 'sort';

export type EntityKind = 'business' | 'tax-category' | 'personal' | 'sort-code';

/** A sort code of the books, as loaded for the screen. */
export type ClassificationSortCode = {
  key: number;
  name: string | null;
  defaultIrsCode: number | null;
};

/**
 * A business or tax category, as loaded for the screen.
 *
 * On the IRS codes tab a sort code is listed as an entity of kind `'sort-code'` too, so that it can
 * be dragged onto an IRS code: `id` is `sort-code:<key>`, `name` is `key — name`, `irsCode` is the
 * sort code's default IRS code, `sortCode` is its own key and `isActive` is always true. A sort code
 * never inherits an IRS code.
 */
export type ClassificationEntity = {
  id: string;
  name: string;
  kind: EntityKind;
  isActive: boolean;
  /** The entity's own IRS code, null when it has none (it may still inherit one). */
  irsCode: number | null;
  /** The key of the entity's sort code, null when it has none. */
  sortCode: number | null;
};

/** Personal entities cannot be written to by the screen, so they are read-only. */
export function isEditableEntity(entity: ClassificationEntity): boolean {
  return entity.kind !== 'personal';
}

/**
 * A node of a classification tree. A tree is a flat list of nodes linked by `parentId` (null for a
 * root), ordered so that a parent comes before its children and siblings are in display order.
 */
export type ClassificationNode = {
  /** Stable id, unique within one tree: `irs:7110`, `irs-group:7100`, `sort:410`, … */
  id: string;
  parentId: string | null;
  /** The code the node stands for; absent on section roots and synthetic branches. */
  code?: number;
  /** Display label, e.g. `7110 · שקלים` or `410 — Suppliers`. */
  label: string;
  /** Secondary text, e.g. a sort code's default IRS code. */
  hint?: string;
  /**
   * The code given to an entity dropped on this node. Present only on drop targets: assignable IRS
   * codes and sort codes. Branches (sections, summary codes, synthetic groups) have none.
   */
  assignCode?: number;
  /** Synthetic branch that collects entities with an invalid / unknown code. */
  kind: 'section' | 'group' | 'target' | 'invalid';
};

/** Where an entity sits in the tree of one tab. */
export type EntityPlacement = {
  /** Id of the node the entity sits under; null when it is unclassified for this tab. */
  nodeId: string | null;
  /** The entity's effective code for this tab (IRS: own ?? inherited), null when none. */
  code: number | null;
  /** IRS tab only: the code is not the entity's own but its sort code's default. */
  inherited: boolean;
};

/**
 * Local values that override the loaded ones while a write is in flight or until the refetch lands.
 * Keyed by entity id.
 */
export type EntityOverrides = ReadonlyMap<string, { irsCode?: number; sortCode?: number }>;

/** The filters of the entities panel. */
export type PoolFilters = {
  search: string;
  kind: 'all' | 'business' | 'tax-category' | 'sort-code';
  unclassifiedOnly: boolean;
};

/** Drag payload, set on the source element with pragmatic-drag-and-drop. */
export type ClassificationDragData = {
  type: 'classification-entities';
  entityIds: string[];
};

export function isClassificationDragData(
  data: Record<string | symbol, unknown>,
): data is ClassificationDragData {
  return data.type === 'classification-entities' && Array.isArray(data.entityIds);
}

/** Drop target payload, set on a tree node that has an `assignCode`. */
export type ClassificationDropData = {
  type: 'classification-node';
  nodeId: string;
  assignCode: number;
};

export function isClassificationDropData(
  data: Record<string | symbol, unknown>,
): data is ClassificationDropData {
  return (
    data.type === 'classification-node' &&
    typeof data.nodeId === 'string' &&
    typeof data.assignCode === 'number'
  );
}
