import type { MergeChargePlan } from './merge-charges-by-reference.helper.js';

/** A bank transfer order linked to its transaction, whose charge has no documents yet. */
export type TransferOrderForDocumentMatch = {
  order_id: string;
  charge_id: string;
  /** The transaction's counterparty, when it has one */
  business_id: string | null;
  /** The amount sent, positive, in `currency` */
  amount: string | number;
  currency: string;
  /** The reference typed when the transfer was sent */
  reference: string | null;
  /** The payment details lines sent with the transfer */
  payment_details: string | null;
};

/** An accounting document the business received, in a charge that has no transactions yet. */
export type UnpaidDocumentForTransferMatch = {
  id: string;
  charge_id: string;
  serial_number: string;
  creditor_id: string | null;
  total_amount: number | null;
  currency_code: string | null;
};

/** Text the bank writes around a number, never part of an invoice number. */
const SEPARATORS = /[\s,;:()[\]{}"'|+]+/;

/** Upper case letters and digits only: "inv-0001" and "INV 0001" both become "INV0001". */
function normalize(value: string): string {
  return value.toUpperCase().replaceAll(/[^0-9A-Z]/g, '');
}

/**
 * The invoice numbers a transfer's reference and payment details could name: every word with a
 * digit in it, normalized. A bare number of four digits or more is also kept without its leading
 * zeros, so "invoice 0042" still matches the serial "42" of a document numbered by Green Invoice.
 */
export function extractInvoiceReferences(...texts: (string | null | undefined)[]): Set<string> {
  const references = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    for (const word of text.split(SEPARATORS)) {
      const normalized = normalize(word.replace(/^#+/, ''));
      if (normalized.length < 3 || !/\d/.test(normalized)) continue;
      references.add(normalized);
      if (/^\d{4,}$/.test(normalized)) {
        references.add(normalized.replace(/^0+/, ''));
      }
    }
  }
  return references;
}

/** Whether a document's serial number is one the transfer names. */
function serialMatches(serial: string, references: ReadonlySet<string>): boolean {
  const normalized = normalize(serial);
  if (normalized.length === 0) return false;
  if (references.has(normalized)) return true;
  // a serial of digits only can be named without its leading zeros, or with them
  return /^\d+$/.test(normalized) && references.has(normalized.replace(/^0+/, ''));
}

function toNumber(value: string | number | null): number {
  return value === null ? Number.NaN : Number(value);
}

export type TransferOrderDocumentMergePlans = {
  plans: MergeChargePlan[];
  /** Transfers that name documents but could not be matched to them, with the reason */
  skipped: string[];
};

/**
 * Pairs each transfer with the documents it paid, by the invoice numbers in its reference and
 * payment details, to merge their charges into the transfer's charge.
 *
 * A transfer is matched only when every condition holds, so a number that merely looks like a
 * serial merges nothing:
 * - each document's serial number is named by the transfer;
 * - when the transaction already has a counterparty, each document was issued by it;
 * - the documents are in the transfer's currency and add up to the amount sent;
 * - no other transfer names the same document.
 *
 * A document is counted once per serial number, so an invoice and its receipt in one charge are
 * not added up twice.
 */
export function buildTransferOrderDocumentMergePlans(
  orders: readonly TransferOrderForDocumentMatch[],
  documents: readonly UnpaidDocumentForTransferMatch[],
): TransferOrderDocumentMergePlans {
  const skipped: string[] = [];
  const matched: {
    order: TransferOrderForDocumentMatch;
    documents: UnpaidDocumentForTransferMatch[];
  }[] = [];

  for (const order of orders) {
    const references = extractInvoiceReferences(order.reference, order.payment_details);
    if (references.size === 0) continue;

    const named = documents.filter(
      document =>
        document.charge_id !== order.charge_id &&
        serialMatches(document.serial_number, references) &&
        (!order.business_id || document.creditor_id === order.business_id),
    );
    if (named.length === 0) continue;

    const bySerial = new Map<string, UnpaidDocumentForTransferMatch>();
    for (const document of named) {
      const serial = normalize(document.serial_number);
      if (!bySerial.has(serial)) bySerial.set(serial, document);
    }
    const counted = [...bySerial.values()];
    const serials = counted.map(document => document.serial_number).join(', ');

    if (counted.some(document => document.currency_code !== order.currency)) {
      skipped.push(
        `Transfer naming ${serials} was not matched: a document is not in ${order.currency}`,
      );
      continue;
    }
    const total = counted.reduce((sum, document) => sum + toNumber(document.total_amount), 0);
    const sent = Math.abs(toNumber(order.amount));
    if (!Number.isFinite(total) || Math.abs(total - sent) >= 0.01) {
      skipped.push(
        `Transfer naming ${serials} was not matched: the documents total ${total.toFixed(2)} ${order.currency}, the transfer sent ${sent.toFixed(2)}`,
      );
      continue;
    }
    matched.push({ order, documents: named });
  }

  // A document charge named by two transfers belongs to neither
  const claims = new Map<string, number>();
  for (const { documents: named } of matched) {
    for (const chargeId of new Set(named.map(document => document.charge_id))) {
      claims.set(chargeId, (claims.get(chargeId) ?? 0) + 1);
    }
  }

  const plans: MergeChargePlan[] = [];
  for (const { order, documents: named } of matched) {
    const chargeIds = [...new Set(named.map(document => document.charge_id))];
    const reference = [...new Set(named.map(document => document.serial_number))].join(', ');
    if (chargeIds.some(chargeId => (claims.get(chargeId) ?? 0) > 1)) {
      skipped.push(`Transfer naming ${reference} was not matched: another transfer names it too`);
      continue;
    }
    plans.push({ reference, baseChargeId: order.charge_id, chargeIdsToMerge: chargeIds });
  }

  return { plans, skipped };
}
