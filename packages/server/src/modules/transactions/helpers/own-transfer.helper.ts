import type { TimelessDateString } from '../../../shared/types/index.js';
import type { currency } from '../types.js';

/** A withdrawal and a bank deposit that look like two sides of one transfer, as the query pairs them. */
export type OwnTransferCandidate = {
  withdrawal_id: string;
  withdrawal_charge_id: string;
  withdrawal_business_id: string | null;
  withdrawal_origin: string;
  withdrawal_reference: string | null;
  withdrawal_description: string | null;
  withdrawal_date: TimelessDateString;
  /** Negative: the money left this account */
  withdrawal_amount: string;
  currency: currency;
  /** Transactions other than fees on the withdrawal's charge */
  withdrawal_charge_main_transactions: number;
  deposit_id: string;
  deposit_charge_id: string;
  deposit_business_id: string | null;
  deposit_origin: string;
  deposit_description: string | null;
  deposit_date: TimelessDateString;
  deposit_amount: string;
  /** What the fees on the deposit's charge add up to, as a positive number */
  deposit_charge_fees: string;
  /** Transactions other than fees on the deposit's charge */
  deposit_charge_main_transactions: number;
  /** Whether either charge holds a document */
  has_documents: boolean;
};

export type OwnTransfer = {
  /** The two transactions, as the query pairs them */
  candidate: OwnTransferCandidate;
  withdrawalId: string;
  withdrawalChargeId: string;
  /** The business of the bank the money arrived at: the withdrawal's counterparty */
  withdrawalCounterpartyId: string;
  depositId: string;
  depositChargeId: string;
  /** The business of the wallet the money came from: the deposit's counterparty */
  depositCounterpartyId: string;
};

export type ChargeTransferMatch = {
  chargeId: string;
  confidenceScore: number;
};

/** One charge fits: the names, the dates and the amounts of the two sides agree. */
export const SINGLE_TRANSFER_MATCH_SCORE = 0.95;
/** Several charges fit equally, e.g. two withdrawals of one amount on one day. */
export const AMBIGUOUS_TRANSFER_MATCH_SCORE = 0.9;

/**
 * The candidates that can be a transfer between two accounts of the owner:
 *
 * - each side has a business in the books, by where its transaction came from, to be the other
 *   side's counterparty
 * - a counterparty already set on either side is that business
 * - the two sides are the only main transactions of one charge (a transfer already merged), or each
 *   is the only one of its own charge
 */
export function resolveOwnTransfers(
  candidates: readonly OwnTransferCandidate[],
  businessIdByOrigin: Readonly<Record<string, string | null | undefined>>,
): OwnTransfer[] {
  const transfers: OwnTransfer[] = [];
  for (const candidate of candidates) {
    const withdrawalCounterpartyId = businessIdByOrigin[candidate.deposit_origin];
    const depositCounterpartyId = businessIdByOrigin[candidate.withdrawal_origin];
    if (!withdrawalCounterpartyId || !depositCounterpartyId) {
      continue;
    }
    if (
      (candidate.withdrawal_business_id ?? withdrawalCounterpartyId) !== withdrawalCounterpartyId ||
      (candidate.deposit_business_id ?? depositCounterpartyId) !== depositCounterpartyId
    ) {
      continue;
    }
    const mainTransactions = candidate.withdrawal_charge_id === candidate.deposit_charge_id ? 2 : 1;
    if (
      candidate.withdrawal_charge_main_transactions !== mainTransactions ||
      candidate.deposit_charge_main_transactions !== mainTransactions
    ) {
      continue;
    }
    transfers.push({
      candidate,
      withdrawalId: candidate.withdrawal_id,
      withdrawalChargeId: candidate.withdrawal_charge_id,
      withdrawalCounterpartyId,
      depositId: candidate.deposit_id,
      depositChargeId: candidate.deposit_charge_id,
      depositCounterpartyId,
    });
  }
  return transfers;
}

/** The counterparty the transfers give a transaction: null when it has none, or they disagree. */
export function ownTransferCounterparty(
  transactionId: string,
  transfers: readonly OwnTransfer[],
): string | null {
  const businessIds = new Set<string>();
  for (const transfer of transfers) {
    if (transfer.withdrawalId === transactionId) {
      businessIds.add(transfer.withdrawalCounterpartyId);
    }
    if (transfer.depositId === transactionId) {
      businessIds.add(transfer.depositCounterpartyId);
    }
  }
  const [businessId] = businessIds;
  return businessIds.size === 1 && businessId ? businessId : null;
}

/** The charges that hold the other side of a charge's transfer. Empty once the two are merged. */
export function ownTransferMatches(
  chargeId: string,
  transfers: readonly OwnTransfer[],
): ChargeTransferMatch[] {
  const otherChargeIds = new Set<string>();
  for (const { withdrawalChargeId, depositChargeId } of transfers) {
    if (withdrawalChargeId === depositChargeId) {
      continue;
    }
    if (withdrawalChargeId === chargeId) {
      otherChargeIds.add(depositChargeId);
    } else if (depositChargeId === chargeId) {
      otherChargeIds.add(withdrawalChargeId);
    }
  }
  const confidenceScore =
    otherChargeIds.size === 1 ? SINGLE_TRANSFER_MATCH_SCORE : AMBIGUOUS_TRANSFER_MATCH_SCORE;
  return [...otherChargeIds].map(otherChargeId => ({ chargeId: otherChargeId, confidenceScore }));
}
