import type { IGetSwiftMergeCandidatesResult } from '../types.js';
import type { MergeChargePlan } from './merge-charges-by-reference.helper.js';

/**
 * Pairs each SWIFT-fee-only charge with the charge of the transfer it belongs to, to merge it in.
 *
 * The transfer is the one charge with a transaction of the SWIFT's amount (before or after the
 * fee). When several charges have one, those whose description also names the payee are kept. A
 * charge left with no single transfer is not merged: a name alone is not enough.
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
  for (const [swiftChargeId, swiftCandidates] of bySwiftCharge) {
    const byAmount = chargesOf(swiftCandidates.filter(candidate => candidate.amount_match));
    const byAmountAndName = chargesOf(
      swiftCandidates.filter(candidate => candidate.amount_match && candidate.name_match),
    );
    const transferChargeId =
      byAmount.length === 1
        ? byAmount[0]
        : byAmountAndName.length === 1
          ? byAmountAndName[0]
          : undefined;
    if (!transferChargeId) {
      continue;
    }
    plans.push({
      reference: swiftCandidates[0].swift_reference,
      baseChargeId: transferChargeId,
      chargeIdsToMerge: [swiftChargeId],
    });
  }
  return plans;
}

function chargesOf(candidates: readonly IGetSwiftMergeCandidatesResult[]): string[] {
  return [...new Set(candidates.map(candidate => candidate.transfer_charge_id))];
}
