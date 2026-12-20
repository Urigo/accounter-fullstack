import {
  ChargeFilterType,
  ChargeSortByField,
  ChargeType,
  type ChargeFilter,
} from '../../../gql/graphql.js';
import { dayAfter, yearBefore, type TimelessDateString } from '../../../helpers/dates.js';

/**
 * The charge types whose income can need a receipt: all of them but bank deposits and foreign
 * securities, which move the owner's own money.
 */
export const RECEIPT_CHARGE_TYPES: ChargeType[] = [
  ChargeType.BusinessTrip,
  ChargeType.Common,
  ChargeType.Conversion,
  ChargeType.CreditcardBank,
  ChargeType.Dividend,
  ChargeType.Financial,
  ChargeType.Internal,
  ChargeType.Vat,
  ChargeType.Payroll,
];

/**
 * The income charges still waiting for a receipt, oldest payment first: the order they have to be
 * issued in, since receipts are numbered in the order they are issued and each is dated by the day
 * its payment arrived. It goes back a year, and never into the period the ledger lock closed.
 */
export function receiptsToIssueFilter(
  ledgerLock: string | null | undefined,
  today: TimelessDateString,
): ChargeFilter {
  const yearAgo = yearBefore(today);
  const afterLock = ledgerLock ? dayAfter(ledgerLock) : null;
  return {
    chargesType: ChargeFilterType.Income,
    withoutReceipt: true,
    byChargeTypes: RECEIPT_CHARGE_TYPES,
    fromAnyDate: afterLock && afterLock > yearAgo ? afterLock : yearAgo,
    sortBy: { field: ChargeSortByField.Date, asc: true },
  };
}

type QueueTransaction = { effectiveDate?: TimelessDateString | null; isFee?: boolean | null };

/**
 * The day a charge's payment arrived: the earliest debit date of its lines other than fees (a SWIFT
 * fee is booked on the day the transfer started), or of the fees when there is nothing else. The
 * server sorts the list by the same date.
 */
export function paidOn(transactions: readonly QueueTransaction[]): TimelessDateString | null {
  const main = transactions.filter(transaction => !transaction.isFee);
  const dates = (main.length > 0 ? main : transactions)
    .map(transaction => transaction.effectiveDate)
    .filter((date): date is TimelessDateString => !!date)
    .sort();
  return dates[0] ?? null;
}

/**
 * The charges to issue a receipt for next: the first in the list of each business, as every
 * business numbers its receipts on its own. The charges must come oldest first.
 */
export function nextChargeIds(charges: readonly { id: string; ownerId: string }[]): Set<string> {
  const seenOwners = new Set<string>();
  const next = new Set<string>();
  for (const charge of charges) {
    if (!seenOwners.has(charge.ownerId)) {
      seenOwners.add(charge.ownerId);
      next.add(charge.id);
    }
  }
  return next;
}
