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
 * The income charges with a payment still waiting for a receipt: those with no receipt, and those
 * paid in parts that have a receipt for some of the payments. Receipts are numbered in the order
 * they are issued and each is dated by the day its payment arrived, so they are issued oldest
 * payment first ({@link byPaymentAwaitingReceipt}). It goes back a year, and never into the period
 * the ledger lock closed.
 */
export function receiptsToIssueFilter(
  ledgerLock: string | null | undefined,
  today: TimelessDateString,
): ChargeFilter {
  const yearAgo = yearBefore(today);
  const afterLock = ledgerLock ? dayAfter(ledgerLock) : null;
  return {
    chargesType: ChargeFilterType.Income,
    withPaymentsAwaitingReceipt: true,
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

type QueueCharge = {
  transactions: readonly QueueTransaction[];
  metadata?: { paymentsAwaitingReceipt: readonly QueueTransaction[] } | null;
};

/**
 * The day the payment a charge's next receipt is for arrived: its oldest payment no receipt covers
 * yet, else (when that is not known) the day its payment arrived.
 */
export function awaitingSince(charge: QueueCharge): TimelessDateString | null {
  return paidOn(charge.metadata?.paymentsAwaitingReceipt ?? []) ?? paidOn(charge.transactions);
}

/**
 * The charges in the order their receipts are to be issued: by the oldest payment of each that no
 * receipt covers yet. The server sorts by the charge's first payment, which is later than that for
 * a charge paid in parts whose first payments have their receipts. Ties keep the server's order.
 */
export function byPaymentAwaitingReceipt<T extends QueueCharge>(charges: readonly T[]): T[] {
  return charges
    .map((charge, index) => ({ charge, index, date: awaitingSince(charge) }))
    .sort((a, b) => {
      if (a.date !== b.date) {
        if (!a.date) return 1;
        if (!b.date) return -1;
        return a.date.localeCompare(b.date);
      }
      return a.index - b.index;
    })
    .map(({ charge }) => charge);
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
