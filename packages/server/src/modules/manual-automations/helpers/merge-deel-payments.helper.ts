import {
  addDaysToTimelessDate,
  compareTimelessDates,
  differenceInTimelessDays,
  minTimelessDate,
  utcDateToTimelessDate,
} from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { IGetInvoicesByIssueDatesResult } from '../../deel/types.js';
import type { IGetDocumentsByChargeIdResult } from '../../documents/types.js';
import type { IGetTransactionsByChargeIdsResult } from '../../transactions/types.js';
import type { MergeChargePlan } from './merge-charges-by-reference.helper.js';

/**
 * When the bank transfer that paid a Deel receipt may be dated, in days after the receipt's paid
 * date (both ends included). A negative `minDaysAfter` accepts transfers dated before it.
 */
export type DeelPaymentMatchWindow = {
  minDaysAfter: number;
  maxDaysAfter: number;
};

/**
 * A week either side of the day the receipt was paid. A wire leaves the bank before Deel marks the
 * receipt paid, so most transfers are dated before it. The same-currency, exact-amount and
 * one-to-one rules keep a window this wide from pairing the wrong transfer.
 */
export const DEEL_PAYMENT_MATCH_WINDOW: DeelPaymentMatchWindow = {
  minDaysAfter: -7,
  maxDaysAfter: 7,
};

/** The document types the Deel sync creates for a receipt's invoices. */
const DEEL_INVOICE_DOCUMENT_TYPES: readonly IGetDocumentsByChargeIdResult['type'][] = [
  'INVOICE',
  'CREDIT_INVOICE',
  'OTHER',
];

/** A charge that holds the invoices of one Deel payment receipt, and no transactions. */
export type DeelReceiptCandidate = {
  chargeId: string;
  /** The Deel payment (receipt) ID */
  paymentId: string;
  currency: string;
  /** The receipt total in its payment currency, in cents */
  totalCents: number;
  /** The UTC day the receipt was paid */
  date: TimelessDateString;
};

/** A charge with no documents whose one (non-fee) transaction is an outgoing transfer to Deel. */
export type DeelTransferCandidate = {
  chargeId: string;
  transactionId: string;
  currency: string;
  /** The transaction amount in cents. Negative: the transfer is outgoing */
  amountCents: number;
  date: TimelessDateString;
};

type ReceiptDocument = Pick<
  IGetDocumentsByChargeIdResult,
  'id' | 'type' | 'creditor_id' | 'debtor_id'
>;

type ReceiptRecord = Pick<
  IGetInvoicesByIssueDatesResult,
  | 'document_id'
  | 'payment_id'
  | 'payment_currency'
  | 'total_payment_currency'
  | 'paid_at'
  | 'status'
>;

type TransferTransaction = Pick<
  IGetTransactionsByChargeIdsResult,
  'id' | 'charge_id' | 'currency' | 'amount' | 'event_date'
>;

/** The amount in whole cents, or null when it is not a number. */
export function toCents(amount: string | number): number | null {
  const value = Number(amount);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

/**
 * Describes a charge as the Deel receipt it holds, from its documents and the Deel invoice records
 * of those documents. The Deel sync stores no receipt total, so it is the sum of the receipt's
 * invoice records in the payment currency (`total_payment_currency`, from the payment breakdown),
 * which adds up to the receipt's `total`. That is what the bank paid unless Deel credits covered
 * part of it (`total_due`); such a receipt finds no transfer of its amount and is left alone.
 *
 * Null when the charge is not one receipt: no Deel invoice records, records of more than one
 * payment or currency, a refunded invoice, or a Deel invoice document without its record (a total
 * that leaves an invoice out would be wrong). A zero-amount record does not count towards the
 * currency: the sync gives those the invoice's currency when Deel sends no payment currency.
 */
export function buildDeelReceiptCandidate(
  chargeId: string,
  documents: readonly ReceiptDocument[],
  records: readonly ReceiptRecord[],
  deelBusinessId: string,
): DeelReceiptCandidate | null {
  if (records.length === 0) {
    return null;
  }

  const recordedDocumentIds = new Set(records.map(record => record.document_id));
  const hasUnrecordedDeelInvoice = documents.some(
    document =>
      (document.creditor_id === deelBusinessId || document.debtor_id === deelBusinessId) &&
      DEEL_INVOICE_DOCUMENT_TYPES.includes(document.type) &&
      !recordedDocumentIds.has(document.id),
  );
  if (hasUnrecordedDeelInvoice) {
    return null;
  }

  const paymentIds = new Set(records.map(record => record.payment_id));
  const [paymentId] = paymentIds;
  if (paymentIds.size !== 1 || !paymentId || records.some(record => record.status === 'refunded')) {
    return null;
  }

  let totalCents = 0;
  const currencies = new Set<string>();
  for (const record of records) {
    const cents = toCents(record.total_payment_currency);
    if (cents === null) {
      return null;
    }
    totalCents += cents;
    if (cents !== 0) {
      currencies.add(record.payment_currency);
    }
  }
  const [currency] = currencies;
  const date = minTimelessDate(...records.map(record => utcDateToTimelessDate(record.paid_at)));
  if (currencies.size !== 1 || totalCents <= 0 || !date) {
    return null;
  }

  return { chargeId, paymentId, currency, totalCents, date };
}

/** Describes an outgoing transaction as a possible transfer to Deel; null for incoming ones. */
export function toDeelTransferCandidate(
  transaction: TransferTransaction,
): DeelTransferCandidate | null {
  const amountCents = toCents(transaction.amount);
  if (amountCents === null || amountCents >= 0) {
    return null;
  }
  return {
    chargeId: transaction.charge_id,
    transactionId: transaction.id,
    currency: transaction.currency,
    amountCents,
    date: transaction.event_date,
  };
}

/**
 * Whether the transfer could have paid the receipt: the same currency, the same amount to the cent
 * (as absolute values), and dated within the window around the day the receipt was paid.
 */
export function isDeelPaymentMatch(
  receipt: DeelReceiptCandidate,
  transfer: DeelTransferCandidate,
  window: DeelPaymentMatchWindow = DEEL_PAYMENT_MATCH_WINDOW,
): boolean {
  if (receipt.currency !== transfer.currency) {
    return false;
  }
  if (Math.abs(receipt.totalCents) !== Math.abs(transfer.amountCents)) {
    return false;
  }
  const daysAfter = differenceInTimelessDays(transfer.date, receipt.date);
  return daysAfter >= window.minDaysAfter && daysAfter <= window.maxDaysAfter;
}

/**
 * The days a transfer that paid one of the receipts may be dated on, as date ranges (both ends
 * included), sorted, with overlapping and adjacent ranges joined.
 */
export function getDeelPaymentMatchRanges(
  receipts: readonly DeelReceiptCandidate[],
  window: DeelPaymentMatchWindow = DEEL_PAYMENT_MATCH_WINDOW,
): { from: TimelessDateString; to: TimelessDateString }[] {
  const ranges = receipts
    .map(receipt => ({
      from: addDaysToTimelessDate(receipt.date, window.minDaysAfter),
      to: addDaysToTimelessDate(receipt.date, window.maxDaysAfter),
    }))
    .sort((left, right) => compareTimelessDates(left.from, right.from));

  const joined: { from: TimelessDateString; to: TimelessDateString }[] = [];
  for (const range of ranges) {
    const last = joined.at(-1);
    if (last && compareTimelessDates(range.from, addDaysToTimelessDate(last.to, 1)) <= 0) {
      if (compareTimelessDates(range.to, last.to) > 0) {
        last.to = range.to;
      }
    } else {
      joined.push({ ...range });
    }
  }
  return joined;
}

/**
 * Pairs each Deel receipt charge with the charge of the bank transfer that paid it, to merge the
 * transfer into the receipt's charge. Only one-to-one matches are merged: a receipt that more than
 * one transfer matches, or whose transfer also matches another receipt, is skipped and reported.
 * A receipt that no transfer matches is left alone: its transfer may not have come in yet.
 */
export function buildDeelPaymentMergePlans(
  receipts: readonly DeelReceiptCandidate[],
  transfers: readonly DeelTransferCandidate[],
  window: DeelPaymentMatchWindow = DEEL_PAYMENT_MATCH_WINDOW,
): { plans: MergeChargePlan[]; skipped: string[] } {
  const transfersByReceipt = receipts.map(receipt =>
    transfers.filter(transfer => isDeelPaymentMatch(receipt, transfer, window)),
  );
  const receiptCountByTransferCharge = new Map<string, number>();
  for (const matches of transfersByReceipt) {
    for (const transfer of matches) {
      receiptCountByTransferCharge.set(
        transfer.chargeId,
        (receiptCountByTransferCharge.get(transfer.chargeId) ?? 0) + 1,
      );
    }
  }

  const plans: MergeChargePlan[] = [];
  const skipped: string[] = [];
  for (const [index, receipt] of receipts.entries()) {
    const matches = transfersByReceipt[index];
    if (matches.length === 0) {
      continue;
    }
    const receiptLabel = `Deel payment "${receipt.paymentId}" (charge ID=${receipt.chargeId})`;
    if (matches.length > 1) {
      skipped.push(
        `Skipping ${receiptLabel}: ${matches.length} bank transfers match it (charge IDs ${matches
          .map(transfer => transfer.chargeId)
          .join(', ')}); merge the right one by hand`,
      );
      continue;
    }
    const [transfer] = matches;
    const otherReceiptCount = (receiptCountByTransferCharge.get(transfer.chargeId) ?? 1) - 1;
    if (otherReceiptCount > 0) {
      skipped.push(
        `Skipping ${receiptLabel}: its bank transfer (charge ID=${transfer.chargeId}) also matches ${otherReceiptCount} other Deel ${
          otherReceiptCount === 1 ? 'payment' : 'payments'
        }; merge it by hand`,
      );
      continue;
    }
    plans.push({
      reference: receipt.paymentId,
      baseChargeId: receipt.chargeId,
      chargeIdsToMerge: [transfer.chargeId],
    });
  }

  return { plans, skipped };
}
