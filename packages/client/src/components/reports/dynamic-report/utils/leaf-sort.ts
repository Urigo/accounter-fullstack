import type { CustomData, FlatNode } from './types.js';

/**
 * How the leaves of every branch are ordered on screen. A render-time overlay like the Needs review
 * filter: it never reorders the nodes themselves, so the template keeps its saved order and a save
 * writes that order back unchanged.
 */
export type LeafSort = {
  key: 'name' | 'amount';
  direction: 'asc' | 'desc';
};

/** The URL values of the sort param, in the order the toolbar offers them. */
export const LEAF_SORT_OPTIONS = ['name-asc', 'name-desc', 'amount-asc', 'amount-desc'] as const;
export type LeafSortParam = (typeof LEAF_SORT_OPTIONS)[number];

/** Reads the `sort` search param; anything else, absent included, is the saved order (`null`). */
export function parseLeafSort(param: string | null | undefined): LeafSort | null {
  if (!param || !(LEAF_SORT_OPTIONS as readonly string[]).includes(param)) return null;
  const [key, direction] = param.split('-') as [LeafSort['key'], LeafSort['direction']];
  return { key, direction };
}

export function formatLeafSort(sort: LeafSort | null): LeafSortParam | null {
  return sort ? `${sort.key}-${sort.direction}` : null;
}

const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function compareLeaves(a: FlatNode<CustomData>, b: FlatNode<CustomData>, sort: LeafSort): number {
  const sign = sort.direction === 'asc' ? 1 : -1;
  if (sort.key === 'amount') {
    const byAmount = (a.data.value ?? 0) - (b.data.value ?? 0);
    // Equal amounts fall back to name A→Z whatever the direction, so ties read alphabetically.
    if (byAmount !== 0) return sign * byAmount;
    return nameCollator.compare(a.text, b.text);
  }
  return sign * nameCollator.compare(a.text, b.text);
}

/**
 * Returns the nodes with the leaves (financial entities) of every branch, and of the tree root,
 * sorted. Branches don't move: under each parent they keep the positions they hold among its
 * children, and the leaves fill the remaining positions in sorted order. Leaves with equal keys
 * keep their saved order (the sort is stable).
 *
 * Only the relative order of siblings changes, and that is all the tree renders from, so parents,
 * ids and every other field are untouched. With no sort the input array is returned as it is.
 */
export function sortBranchLeaves(
  nodes: FlatNode<CustomData>[],
  sort: LeafSort | null,
): FlatNode<CustomData>[] {
  if (!sort) return nodes;

  const leavesByParent = new Map<string, FlatNode<CustomData>[]>();
  for (const node of nodes) {
    if (node.droppable) continue;
    const siblings = leavesByParent.get(node.parent);
    if (siblings) siblings.push(node);
    else leavesByParent.set(node.parent, [node]);
  }

  // A branch's leaves are dealt back out, in sorted order, to the array slots its leaves held.
  const sortedByParent = new Map<string, FlatNode<CustomData>[]>();
  for (const [parent, leaves] of leavesByParent) {
    sortedByParent.set(
      parent,
      leaves.toSorted((a, b) => compareLeaves(a, b, sort)),
    );
  }
  const dealt = new Map<string, number>();

  return nodes.map(node => {
    if (node.droppable) return node;
    const index = dealt.get(node.parent) ?? 0;
    dealt.set(node.parent, index + 1);
    // Every leaf was grouped above under its own parent, so its group has a slot for it.
    return sortedByParent.get(node.parent)![index];
  });
}
