import type { IGetSwiftMergeCandidatesResult } from '../types.js';
import type { MergeChargePlan } from './merge-charges-by-reference.helper.js';

/**
 * Pairs each SWIFT-fee-only charge with the charge of the transfer it belongs to, to merge it in.
 *
 * The transfer is the one charge with a transaction of the SWIFT's amount (before or after the
 * fee). When several charges have one, those whose description also names the payee are kept, and of
 * those, the one with no SWIFT fee yet: of two equal transfers, the other has its own. A charge left
 * with no single transfer is not merged: a name alone is not enough. Nor are two fees left with the
 * same transfer.
 */
export function buildSwiftMergePlans(
  candidates: readonly IGetSwiftMergeCandidatesResult[],
): MergeChargePlan[] {
  const bySwiftCharge = new Map<string, IGetSwiftMergeCandidatesResult[]>();
  for (const candidate of candidates) {
    const list = bySwiftCharge.get(candidate.charge_id) ?? [];
    list.push(candidate);
    bySwiftCharge.set(candidate.charge_id, list);
  }

  const plans: MergeChargePlan[] = [];
  const feesPerOpenTransfer = new Map<string, number>();
  for (const [swiftChargeId, swiftCandidates] of bySwiftCharge) {
    const byAmount = swiftCandidates.filter(candidate => candidate.amount_match);
    const byAmountAndName = byAmount.filter(candidate => candidate.name_match);
    const withoutFee = byAmountAndName.filter(candidate => !candidate.transfer_has_swift_fee);
    const transferChargeId =
      singleCharge(byAmount) ?? singleCharge(byAmountAndName) ?? singleCharge(withoutFee);
    if (!transferChargeId) {
      continue;
    }
    if (!singleCharge(byAmount) && !singleCharge(byAmountAndName)) {
      feesPerOpenTransfer.set(
        transferChargeId,
        (feesPerOpenTransfer.get(transferChargeId) ?? 0) + 1,
      );
    }
    plans.push({
      reference: swiftCandidates[0].swift_reference,
      baseChargeId: transferChargeId,
      chargeIdsToMerge: [swiftChargeId],
    });
  }
  return plans.filter(plan => (feesPerOpenTransfer.get(plan.baseChargeId) ?? 0) <= 1);
}

/** The one transfer charge the candidates agree on, if they do. */
function singleCharge(candidates: readonly IGetSwiftMergeCandidatesResult[]): string | undefined {
  const chargeIds = new Set(candidates.map(candidate => candidate.transfer_charge_id));
  return chargeIds.size === 1 ? [...chargeIds][0] : undefined;
}
