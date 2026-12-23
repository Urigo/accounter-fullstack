import type { OwnTransfer } from '../../transactions/helpers/own-transfer.helper.js';
import type {
  MergeChargePlan,
  TransactionCounterparty,
} from './merge-charges-by-reference.helper.js';
import { toCents } from './merge-deel-payments.helper.js';

type OwnTransferPlans = {
  /** One plan per transfer whose two sides fit each other only */
  plans: MergeChargePlan[];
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
 * - to be merged, each side fits the other only. When several fit (two withdrawals of one amount in
 *   one week), every one of them still gets its counterparty, which is the same whichever it is
 *
 * Two sides that are in one charge already only get the counterparties they lack.
 */
export function buildOwnTransferPlans(transfers: readonly OwnTransfer[]): OwnTransferPlans {
  const merged = transfers.filter(transfer => isMerged(transfer));
  const certain = transfers.filter(
    transfer => !isMerged(transfer) && !transfer.candidate.has_documents && amountsAgree(transfer),
  );
  const depositsByWithdrawal = countBy(certain, transfer => transfer.withdrawalId);
  const withdrawalsByDeposit = countBy(certain, transfer => transfer.depositId);

  const plans: MergeChargePlan[] = [];
  const unplanned = [...merged];
  const skippedWithdrawals = new Map<string, string>();
  for (const transfer of certain) {
    const deposits = depositsByWithdrawal.get(transfer.withdrawalId) ?? 0;
    const withdrawals = withdrawalsByDeposit.get(transfer.depositId) ?? 0;
    if (deposits === 1 && withdrawals === 1) {
      plans.push({
        reference: referenceOf(transfer),
        baseChargeId: transfer.withdrawalChargeId,
        chargeIdsToMerge: [transfer.depositChargeId],
        counterparties: missingCounterparties([transfer]),
      });
      continue;
    }
    unplanned.push(transfer);
    const { withdrawal_date, withdrawal_amount, currency } = transfer.candidate;
    skippedWithdrawals.set(
      transfer.withdrawalId,
      `Left the withdrawal "${referenceOf(transfer)}" of ${withdrawal_date} (${withdrawal_amount} ${currency}) for you to merge: more than one transfer of this amount fits`,
    );
  }

  return {
    plans,
    counterparties: missingCounterparties(unplanned),
    skipped: [...skippedWithdrawals.values()],
  };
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

function missingCounterparties(transfers: readonly OwnTransfer[]): TransactionCounterparty[] {
  const businessIds = new Map<string, string>();
  for (const transfer of transfers) {
    if (!transfer.candidate.withdrawal_business_id) {
      businessIds.set(transfer.withdrawalId, transfer.withdrawalCounterpartyId);
    }
    if (!transfer.candidate.deposit_business_id) {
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
