import type { DynamicReportNodeType } from './dynamic-report.helper.js';

/*
 * The split of a dynamic report's counterparty groups by the sign of each account's balance, on the
 * server. The client presents the report through the same rule (`splitBySign` in the client's
 * `components/reports/dynamic-report/utils/sign-split.ts`): a change to one is a change to both.
 */

export type BalanceSide = 'debit' | 'credit';

/**
 * Below this a balance is rounding residue, not a side: it would move to the other branch and show
 * there as zero.
 */
const SIDE_THRESHOLD = 0.005;

/** The side of a debit-positive balance, or null for none. */
export function balanceSide(debitPositive: number | null | undefined): BalanceSide | null {
  if (debitPositive == null || Math.abs(debitPositive) < SIDE_THRESHOLD) {
    return null;
  }
  return debitPositive > 0 ? 'debit' : 'credit';
}

/** Where a leaf the split moved is placed in the template, and why it moved. */
export type ShownFrom = {
  /** The branch the template places the account under */
  branchId: string;
  branchText: string;
  /** The side of its balance, the side its branch's rule sends elsewhere */
  side: BalanceSide;
};

export type SplitReportNode = DynamicReportNodeType & { shownFrom?: ShownFrom };

/**
 * The report as it is presented: each account under a branch with an `oppositeSide` rule whose
 * balance is on that rule's side is shown, and summed, under the rule's branch instead. Audited
 * statements split a group of counterparties this way: suppliers the company paid ahead are an
 * asset, the suppliers it owes a liability; customers who paid ahead are a liability.
 *
 * - The rule that applies to a leaf is the one of its nearest ancestor branch that has one, so a
 *   rule on a heading covers every account below it, and a branch below can set its own.
 * - A leaf moves once: the branch it lands in does not move it again, even if that branch has a rule
 *   of its own. Two branches can therefore point at each other.
 * - A rule whose branch is missing, is not a branch, or is the rule's own branch moves nothing.
 *   Zero balances never move.
 * - The moved leaves come after the template's other nodes, in their original order, and each
 *   carries `shownFrom`.
 *
 * `debitPositiveBalance` gives each leaf's balance for the period, debit positive, as the report
 * shows it. A leaf's id is its account's id. Ids are compared as text: older templates keep numbers.
 * Returns the template itself when nothing moves.
 */
export function splitReportBySign(
  template: readonly DynamicReportNodeType[],
  debitPositiveBalance: (accountId: string) => number | undefined,
): readonly SplitReportNode[] {
  if (!template.some(node => node.droppable && node.data.oppositeSide)) {
    return template;
  }

  const byId = new Map(template.map(node => [String(node.id), node]));

  // The nearest ancestor branch (or the branch itself) with a rule, memoised per branch id.
  const ruleOwnerCache = new Map<string, DynamicReportNodeType | null>();
  const ruleOwnerOf = (branchId: string): DynamicReportNodeType | null => {
    const visited: string[] = [];
    let id: string | undefined = branchId;
    let owner: DynamicReportNodeType | null = null;
    while (id !== undefined) {
      if (ruleOwnerCache.has(id)) {
        owner = ruleOwnerCache.get(id) ?? null;
        break;
      }
      const node = byId.get(id);
      // The root, a missing parent, or a cycle in a malformed template: no rule.
      if (!node || visited.includes(id)) {
        break;
      }
      visited.push(id);
      if (node.droppable && node.data.oppositeSide) {
        owner = node;
        break;
      }
      id = String(node.parent);
    }
    for (const visitedId of visited) {
      ruleOwnerCache.set(visitedId, owner);
    }
    return owner;
  };

  const kept: SplitReportNode[] = [];
  const moved: SplitReportNode[] = [];
  for (const node of template) {
    if (node.droppable) {
      kept.push(node);
      continue;
    }
    const parentId = String(node.parent);
    const side = balanceSide(debitPositiveBalance(String(node.id)));
    const owner = side ? ruleOwnerOf(parentId) : null;
    const rule = owner?.data.oppositeSide;
    const target = rule && rule.side === side ? byId.get(String(rule.branchId)) : undefined;
    if (!side || !owner || !target?.droppable || String(target.id) === String(owner.id)) {
      kept.push(node);
      continue;
    }
    moved.push({
      ...node,
      parent: target.id,
      shownFrom: { branchId: parentId, branchText: byId.get(parentId)?.text ?? parentId, side },
    });
  }

  return moved.length === 0 ? template : [...kept, ...moved];
}
