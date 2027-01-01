import type { IGetAllDocumentsResult } from '../types.js';

/**
 * Possible duplicates among the documents of one business: the same paper stored twice.
 *
 * A supplier invoice that is booked twice has its input VAT claimed twice, so such a pair is worth
 * a warning. Nothing here deletes, merges or skips a document: the rules only say which pairs to
 * show a person, and why.
 *
 * Two documents of the same owner are a possible duplicate when one of these holds:
 *
 * 1. `SAME_FILE`: they were stored from the same file (the same `file_hash`). The file is the
 *    evidence, so this holds for every type, UNPROCESSED and OTHER included, and whatever else is
 *    filled in. The hash is 32 bits of the file's text, so two different files can share one, rarely.
 * 2. `SAME_SERIAL_NUMBER`: they are comparable (below) and carry the same serial number. Serial
 *    numbers are compared by their Latin letters and digits, ignoring case and the zeros the whole
 *    number starts with: OCR and an issuer's API write the same number differently ("INV-0042" and
 *    "inv 0042", "0042" and "42"). Zeros after a prefix are kept: "INV-0042" is not "INV-42".
 * 3. `SAME_AMOUNT_AND_DATE`: they are comparable, at least one of them has no serial number, and
 *    they have the same total amount, currency and date. Two documents that each have a serial
 *    number, and not the same one, are two documents, however alike the rest is.
 *
 * Comparable means the same issuer, recipients that do not contradict, and the same kind:
 *
 * - The issuer is the creditor, except on a credit invoice, where the sides are reversed and it is
 *   the debtor. A document whose issuer is unknown has too little to compare, and only rule 1
 *   applies to it. A recipient that is known on both must be the same.
 * - The kinds are a tax invoice (INVOICE or INVOICE_RECEIPT: both carry the VAT, and OCR can read
 *   the same paper as either), a RECEIPT, a CREDIT_INVOICE and a PROFORMA. Rules 2 and 3 never
 *   match documents of different kinds. So a receipt is not a duplicate of the invoice it pays, a
 *   credit invoice is not a duplicate of the invoice it cancels, and a proforma is not a duplicate
 *   of the tax invoice that follows it, even when number, amount and date are all the same.
 *   UNPROCESSED and OTHER documents have no kind.
 */
export type DocumentDuplicateReason = 'SAME_FILE' | 'SAME_SERIAL_NUMBER' | 'SAME_AMOUNT_AND_DATE';

/** What the rules read of a document. */
export type DuplicateComparableDocument = Pick<
  IGetAllDocumentsResult,
  | 'id'
  | 'owner_id'
  | 'type'
  | 'file_hash'
  | 'creditor_id'
  | 'debtor_id'
  | 'serial_number'
  | 'total_amount'
  | 'currency_code'
  | 'date'
>;

export type PossibleDuplicate<T> = {
  /** The other document */
  document: T;
  /** Why the two look like the same paper, in the order of the rules; never empty */
  reasons: DocumentDuplicateReason[];
};

type ComparisonKind = 'TAX_INVOICE' | 'RECEIPT' | 'CREDIT_INVOICE' | 'PROFORMA';

/** The kind a document is compared within; null for a type that has none. */
export function comparisonKind(type: DuplicateComparableDocument['type']): ComparisonKind | null {
  switch (type) {
    case 'INVOICE':
    case 'INVOICE_RECEIPT':
      return 'TAX_INVOICE';
    case 'RECEIPT':
      return 'RECEIPT';
    case 'CREDIT_INVOICE':
      return 'CREDIT_INVOICE';
    case 'PROFORMA':
      return 'PROFORMA';
    default:
      return null;
  }
}

/** The issuer and the recipient of a document of a known kind. */
function sidesOf(document: DuplicateComparableDocument, kind: ComparisonKind) {
  return kind === 'CREDIT_INVOICE'
    ? { issuer: document.debtor_id, recipient: document.creditor_id }
    : { issuer: document.creditor_id, recipient: document.debtor_id };
}

function areComparable(a: DuplicateComparableDocument, b: DuplicateComparableDocument): boolean {
  const kind = comparisonKind(a.type);
  if (!kind || kind !== comparisonKind(b.type)) {
    return false;
  }
  const [sidesA, sidesB] = [sidesOf(a, kind), sidesOf(b, kind)];
  if (!sidesA.issuer || sidesA.issuer !== sidesB.issuer) {
    return false;
  }
  return !sidesA.recipient || !sidesB.recipient || sidesA.recipient === sidesB.recipient;
}

/**
 * What two serial numbers are compared by: the Latin letters and digits, upper-cased, without
 * leading zeros. Null when nothing is left, which counts as no serial number.
 *
 * The candidates query of `DocumentsProvider` and the index behind it
 * (`idx_documents_owner_serial_key`) compute the same key in SQL. Change the three together.
 */
export function serialNumberKey(serialNumber: string | null | undefined): string | null {
  const key = (serialNumber ?? '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .replace(/^0+/, '');
  return key || null;
}

function sameAmountAndDate(
  a: DuplicateComparableDocument,
  b: DuplicateComparableDocument,
): boolean {
  if (a.total_amount == null || b.total_amount == null) {
    return false;
  }
  if (!a.currency_code || a.currency_code !== b.currency_code) {
    return false;
  }
  if (!a.date || a.date !== b.date) {
    return false;
  }
  // to the cent: totals are stored as floats
  return Math.round(a.total_amount * 100) === Math.round(b.total_amount * 100);
}

/** Why two documents of one owner look like the same paper; empty when they do not. */
export function duplicateReasons(
  a: DuplicateComparableDocument,
  b: DuplicateComparableDocument,
): DocumentDuplicateReason[] {
  const reasons: DocumentDuplicateReason[] = [];
  if (a.file_hash && a.file_hash === b.file_hash) {
    reasons.push('SAME_FILE');
  }
  if (areComparable(a, b)) {
    const [serialA, serialB] = [serialNumberKey(a.serial_number), serialNumberKey(b.serial_number)];
    if (serialA && serialB) {
      if (serialA === serialB) {
        reasons.push('SAME_SERIAL_NUMBER');
      }
    } else if (sameAmountAndDate(a, b)) {
      reasons.push('SAME_AMOUNT_AND_DATE');
    }
  }
  return reasons;
}

/**
 * The candidates that are a possible duplicate of the document, each with its reasons, in the
 * candidates' order. The document itself, a candidate of another owner and a repeated candidate
 * are left out.
 */
export function findPossibleDuplicates<T extends DuplicateComparableDocument>(
  document: DuplicateComparableDocument,
  candidates: readonly T[],
): PossibleDuplicate<T>[] {
  const seen = new Set<string>([document.id]);
  const duplicates: PossibleDuplicate<T>[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.id) || candidate.owner_id !== document.owner_id) {
      continue;
    }
    seen.add(candidate.id);
    const reasons = duplicateReasons(document, candidate);
    if (reasons.length > 0) {
      duplicates.push({ document: candidate, reasons });
    }
  }
  return duplicates;
}
