import type { BalanceSide, CustomData, FlatNode, OppositeSide } from './types.js';

/**
 * Below this a balance is rounding residue, not a side: it would move to the other branch and show
 * there as ₪0.
 */
const SIDE_THRESHOLD = 0.005;

/** The side of a leaf's balance (leaf values are debit positive), or null for none. */
export function balanceSide(value: number | null | undefined): BalanceSide | null {
  if (value == null || Math.abs(value) < SIDE_THRESHOLD) return null;
  return value > 0 ? 'debit' : 'credit';
}

/**
 * The report as it is presented: each account under a branch with an `oppositeSide` rule whose
 * balance is on that rule's side is shown, and summed, under the rule's branch instead. Audited
 * statements split a group of counterparties this way: suppliers the company paid ahead are an
 * asset, the suppliers it owes a liability; customers who paid ahead are a liability.
 *
 * - The rule that applies to a leaf is the one of its nearest ancestor branch that has one, so a
 *   rule on a heading covers every account below it, and a branch below can set its own.
 * - A leaf moves once: the branch it lands in does not move it again, even if that branch has a rule
 *   of its own. Two branches can therefore point at each other (suppliers with a debit balance to
 *   advances, advances with a credit balance back to suppliers).
 * - A rule whose branch is missing, is not a branch, or is the rule's own branch moves nothing.
 *   Hidden leaves and zero balances never move.
 * - The moved leaves come after the branch's own children, in their original order, and each
 *   carries `shownFrom`: the branch it is placed under and the side of its balance.
 *
 * Only the presentation changes: the tree that is saved, dragged and edited keeps every leaf where
 * it was placed. Returns the tree itself when nothing moves.
 *
 * The server's Excel export applies the same rule (`splitReportBySign`, in the server's
 * `modules/reports/helpers/dynamic-report-sign-split.helper.ts`): a change to one is a change to both.
 */
export function splitBySign(tree: FlatNode<CustomData>[]): FlatNode<CustomData>[] {
  if (!tree.some(node => node.droppable && node.data.oppositeSide)) return tree;

  const byId = new Map(tree.map(node => [node.id, node]));

  // The nearest ancestor branch (or the branch itself) with a rule, memoised per branch id.
  const ruleOwnerCache = new Map<string, FlatNode<CustomData> | null>();
  const ruleOwnerOf = (branchId: string): FlatNode<CustomData> | null => {
    const visited: string[] = [];
    let id: string | undefined = branchId;
    let owner: FlatNode<CustomData> | null = null;
    while (id !== undefined) {
      if (ruleOwnerCache.has(id)) {
        owner = ruleOwnerCache.get(id) ?? null;
        break;
      }
      const node = byId.get(id);
      // The root, a missing parent, or a cycle in a malformed tree: no rule.
      if (!node || visited.includes(id)) break;
      visited.push(id);
      if (node.droppable && node.data.oppositeSide) {
        owner = node;
        break;
      }
      id = node.parent;
    }
    for (const visitedId of visited) ruleOwnerCache.set(visitedId, owner);
    return owner;
  };

  const targetOf = (owner: FlatNode<CustomData>, rule: OppositeSide) => {
    const target = byId.get(rule.branchId);
    return target && target.droppable && target.id !== owner.id ? target : null;
  };

  const kept: FlatNode<CustomData>[] = [];
  const moved: FlatNode<CustomData>[] = [];
  for (const node of tree) {
    if (node.droppable || node.data.isHidden) {
      kept.push(node);
      continue;
    }
    const side = balanceSide(node.data.value);
    const owner = side ? ruleOwnerOf(node.parent) : null;
    const rule = owner?.data.oppositeSide;
    const target = owner && rule && rule.side === side ? targetOf(owner, rule) : null;
    if (!side || !target) {
      kept.push(node);
      continue;
    }
    const placedUnder = byId.get(node.parent);
    moved.push({
      ...node,
      parent: target.id,
      data: {
        ...node.data,
        shownFrom: { branchId: node.parent, branchText: placedUnder?.text ?? node.parent, side },
      },
    });
  }

  return moved.length === 0 ? tree : [...kept, ...moved];
}

/**
 * The branches a branch's rule may send accounts to: every other branch of the report, apart from
 * the branch's own descendants, which already sum into it.
 */
export function oppositeSideTargets(
  tree: FlatNode<CustomData>[],
  branchId: string,
): FlatNode<CustomData>[] {
  const childrenOf = new Map<string, string[]>();
  for (const node of tree) {
    const siblings = childrenOf.get(node.parent);
    if (siblings) siblings.push(node.id);
    else childrenOf.set(node.parent, [node.id]);
  }
  const excluded = new Set<string>([branchId]);
  const queue = [branchId];
  while (queue.length > 0) {
    for (const childId of childrenOf.get(queue.pop()!) ?? []) {
      if (!excluded.has(childId)) {
        excluded.add(childId);
        queue.push(childId);
      }
    }
  }
  return tree.filter(node => node.droppable && !excluded.has(node.id));
}

/** Sets (or, with null, removes) a branch's rule, leaving every other node as it is. */
export function setOppositeSide(
  tree: FlatNode<CustomData>[],
  branchId: string,
  rule: OppositeSide | null,
): FlatNode<CustomData>[] {
  return tree.map(node => {
    if (node.id !== branchId || !node.droppable) return node;
    const data: CustomData = { ...node.data };
    if (rule) data.oppositeSide = { side: rule.side, branchId: rule.branchId };
    else delete data.oppositeSide;
    return { ...node, data };
  });
}
