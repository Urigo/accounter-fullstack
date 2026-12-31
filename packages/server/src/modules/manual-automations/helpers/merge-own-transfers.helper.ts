import type { OwnTransfer } from '../../transactions/helpers/own-transfer.helper.js';
import type {
  MergeChargePlan,
  TransactionCounterparty,
} from './merge-charges-by-reference.helper.js';
import { toCents } from './merge-deel-payments.helper.js';
import {
  pairEqualTransfers,
  type EqualTransferGroup,
  type FeeMove,
  type TransferCharge,
} from './pair-equal-transfers.helper.js';

/** Equal transfers that are merged in the order of their references */
export type EqualTransferPlans = {
  /** Fees to move before the merges: without them, the plans must not run */
  feeMoves: FeeMove[];
  plans: MergeChargePlan[];
  /** Say in the run's report how they were paired */
  notes: string[];
};

type OwnTransferPlans = {
  /** One plan per transfer whose two sides fit each other only */
  plans: MergeChargePlan[];
  /** Transfers that fit each other equally, where any pairing gives the same books */
  equalTransfers: EqualTransferPlans[];
  /** Counterparties of transactions that are not in a plan: merged already, or with several fits */
  counterparties: TransactionCounterparty[];
  /** Transfers left for a person to pair, described for the run's report */
  skipped: string[];
};

/**
 * Plans what is certain about the transfers between the owner's own accounts. A merge cannot be
 * undone, so this asks for more than the suggestions do:
 *
 * - the amounts agree to the cent: what arrived is what was withdrawn, or that less the fees on the
 *   deposit's charge. A deposit whose fee has not come in yet, or landed elsewhere, waits
 * - neither charge has a document
 * - to be merged, each side fits the other only, or the transfers are equal in everything the books
 *   record, so that it does not matter which is which (see `pairEqualTransfers`). When several fit
 *   otherwise (two withdrawals of one amount on two days of a week), every one of them still gets
 *   its counterparty, which is the same whichever it is
 *
 * Two sides that are in one charge already only get the counterparties they lack.
 *
 * A charge with a frozen ledger record cannot be merged into another one, so it is the one that is
 * kept, and two such charges are not merged. They still count as fits, so that they do not make
 * another transfer look like the only one. No counterparty is set in such a charge on its own, and
 * no fee is moved out of it or into it. When the charge that would be merged away has a description
 * or tags, which the merge deletes with it, the transfer is left for a person.
 */
export function buildOwnTransferPlans(
  transfers: readonly OwnTransfer[],
  /** What the charges of the transfers hold. Equal transfers are only paired when it is known */
  chargeById: ReadonlyMap<string, TransferCharge> = new Map(),
  frozenChargeIds: ReadonlySet<string> = new Set(),
): OwnTransferPlans {
  const merged = transfers.filter(transfer => isMerged(transfer));
  const certain = transfers.filter(
    transfer => !isMerged(transfer) && !transfer.candidate.has_documents && amountsAgree(transfer),
  );
  const depositsByWithdrawal = countBy(certain, transfer => transfer.withdrawalId);
  const withdrawalsByDeposit = countBy(certain, transfer => transfer.depositId);

  const fitsOnlyEachOther = (transfer: OwnTransfer) =>
    depositsByWithdrawal.get(transfer.withdrawalId) === 1 &&
    withdrawalsByDeposit.get(transfer.depositId) === 1;
  const single = certain.filter(fitsOnlyEachOther);
  const isFrozen = (chargeId: string) => frozenChargeIds.has(chargeId);
  const canMerge = (transfer: OwnTransfer) =>
    !isFrozen(transfer.withdrawalChargeId) || !isFrozen(transfer.depositChargeId);
  // a frozen charge must be kept, so what a person gave the other one would be deleted with it
  const losesDetails = ({ withdrawalChargeId, depositChargeId }: OwnTransfer) => {
    const hasDetails = (chargeId: string) => {
      const charge = chargeById.get(chargeId);
      return !!charge && (charge.isDescribed || charge.isTagged);
    };
    return (
      (isFrozen(withdrawalChargeId) && hasDetails(depositChargeId)) ||
      (isFrozen(depositChargeId) && hasDetails(withdrawalChargeId))
    );
  };
  const toPlan = (transfer: OwnTransfer) =>
    toMergePlan(transfer, isFrozen(transfer.depositChargeId));

  const planned = transactionIdsOf(single);
  const lockReasonOf = ({ pairs, feeMoves }: EqualTransferGroup): string | null => {
    if (!pairs.every(canMerge)) {
      return BOTH_LOCKED;
    }
    if (pairs.some(losesDetails)) {
      return LOSES_DETAILS;
    }
    return feeMoves.some(move => isFrozen(move.fromChargeId) || isFrozen(move.toChargeId))
      ? MOVES_LOCKED_FEE
      : null;
  };
  const equalGroups: EqualTransferGroup[] = [];
  const skippedByLock = new Map<string, string>();
  for (const group of pairEqualTransfers(
    transfers.filter(transfer => !isMerged(transfer) && !involves(transfer, planned)),
    chargeById,
  )) {
    const reason = lockReasonOf(group);
    if (!reason) {
      equalGroups.push(group);
    } else if (group.pairs.some(canMerge)) {
      for (const pair of group.pairs) {
        skippedByLock.set(pair.withdrawalId, describeSkipped(pair, reason));
      }
    }
  }
  const paired = transactionIdsOf(equalGroups.flatMap(group => group.pairs));

  const ambiguous = certain.filter(
    transfer => !fitsOnlyEachOther(transfer) && !involves(transfer, paired),
  );
  const mergeable = single.filter(canMerge);
  const skipped = new Map([
    ...ambiguous
      .filter(canMerge)
      .map(transfer => [transfer.withdrawalId, describeSkipped(transfer, SEVERAL_FIT)] as const),
    // the lock is what stopped these, not that several fit
    ...skippedByLock,
    ...mergeable
      .filter(losesDetails)
      .map(transfer => [transfer.withdrawalId, describeSkipped(transfer, LOSES_DETAILS)] as const),
  ]);

  return {
    plans: mergeable.filter(transfer => !losesDetails(transfer)).map(toPlan),
    equalTransfers: equalGroups.map(({ pairs, feeMoves }) => ({
      feeMoves,
      plans: pairs.map(toPlan),
      notes: [describePairing(pairs), ...(feeMoves.length > 0 ? [describeSpreadFees(pairs)] : [])],
    })),
    counterparties: missingCounterparties([...merged, ...ambiguous], isFrozen),
    skipped: [...skipped.values()],
  };
}

const SEVERAL_FIT = 'more than one transfer of this amount fits';
const LOSES_DETAILS =
  'the charge with locked ledger records must be kept, and the other one has a description or tags';
const BOTH_LOCKED =
  'an equal transfer is between two charges with locked ledger records, which cannot be merged';
const MOVES_LOCKED_FEE =
  'a bank fee would have to be moved into or out of a charge with locked ledger records';

/** The web app translates the sentence and the reason each on its own. */
function describeSkipped(transfer: OwnTransfer, reason: string): string {
  const { withdrawal_date, withdrawal_amount, currency } = transfer.candidate;
  return `Left the withdrawal "${referenceOf(transfer)}" of ${withdrawal_date} (${withdrawal_amount} ${currency}) for you to merge: ${reason}`;
}

function toMergePlan(transfer: OwnTransfer, intoDeposit: boolean): MergeChargePlan {
  const { withdrawalChargeId, depositChargeId } = transfer;
  return {
    reference: referenceOf(transfer),
    baseChargeId: intoDeposit ? depositChargeId : withdrawalChargeId,
    chargeIdsToMerge: [intoDeposit ? withdrawalChargeId : depositChargeId],
    counterparties: missingCounterparties([transfer]),
  };
}

function describePairing(pairs: readonly OwnTransfer[]): string {
  const { withdrawal_date, withdrawal_amount, currency } = pairs[0].candidate;
  return `Paired the withdrawals ${referencesOf(pairs)} of ${withdrawal_date} (${withdrawal_amount} ${currency} each) with their deposits in the order of their references: nothing tells them apart, and the books are the same whichever is which`;
}

function describeSpreadFees(pairs: readonly OwnTransfer[]): string {
  return `Spread out the bank fees of the withdrawals ${referencesOf(pairs)}, so that each deposit has one`;
}

function referencesOf(pairs: readonly OwnTransfer[]): string {
  return pairs.map(pair => `"${referenceOf(pair)}"`).join(', ');
}

function transactionIdsOf(transfers: readonly OwnTransfer[]): Set<string> {
  return new Set(transfers.flatMap(({ withdrawalId, depositId }) => [withdrawalId, depositId]));
}

function involves(transfer: OwnTransfer, transactionIds: ReadonlySet<string>): boolean {
  return transactionIds.has(transfer.withdrawalId) || transactionIds.has(transfer.depositId);
}

function isMerged(transfer: OwnTransfer): boolean {
  return transfer.withdrawalChargeId === transfer.depositChargeId;
}

function amountsAgree({ candidate }: OwnTransfer): boolean {
  const withdrawn = toCents(candidate.withdrawal_amount);
  const arrived = toCents(candidate.deposit_amount);
  const fees = toCents(candidate.deposit_charge_fees);
  if (withdrawn === null || arrived === null || fees === null) {
    return false;
  }
  return arrived === -withdrawn || arrived + fees === -withdrawn;
}

function referenceOf({ candidate }: OwnTransfer): string {
  return candidate.withdrawal_reference?.trim() || candidate.withdrawal_id;
}

function missingCounterparties(
  transfers: readonly OwnTransfer[],
  isLeftAlone: (chargeId: string) => boolean = () => false,
): TransactionCounterparty[] {
  const businessIds = new Map<string, string>();
  for (const transfer of transfers) {
    if (!transfer.candidate.withdrawal_business_id && !isLeftAlone(transfer.withdrawalChargeId)) {
      businessIds.set(transfer.withdrawalId, transfer.withdrawalCounterpartyId);
    }
    if (!transfer.candidate.deposit_business_id && !isLeftAlone(transfer.depositChargeId)) {
      businessIds.set(transfer.depositId, transfer.depositCounterpartyId);
    }
  }
  return [...businessIds].map(([transactionId, businessId]) => ({ transactionId, businessId }));
}

function countBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  }
  return counts;
}
