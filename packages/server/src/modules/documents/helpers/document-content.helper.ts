import { createHash } from 'node:crypto';
import type { DocumentIssueInput } from '../../../__generated__/types.js';
import { DocumentType } from '../../../shared/enums.js';
import { todayTimelessDate } from '../../../shared/helpers/index.js';
import { normalizeDocumentType } from '../resolvers/common.js';
import type { IGetIssuedDocumentsByClientIdsResult } from '../types.js';

/*
 * What a document bills, and whether two documents are the same one.
 */

type IssuedDocument = IGetIssuedDocumentsByClientIdsResult;

/** Amounts are floats: those closer than this are one amount. */
export const isSameAmount = (a: number, b: number): boolean => Math.abs(a - b) < 0.01;

/** Text as it is compared: without case, and with a single space for any other. */
export const comparedText = (text: string | null | undefined): string =>
  (text ?? '').trim().toLowerCase().replaceAll(/\s+/g, ' ');

export const sumOfLines = (lines: DocumentIssueInput['income']): number =>
  (lines ?? []).reduce((sum, { price, quantity }) => sum + price * quantity, 0);

export const sumOfPayments = (payments: DocumentIssueInput['payment']): number =>
  (payments ?? []).reduce((sum, { price }) => sum + price, 0);

/** What the document is for: its lines before VAT, less the discount, or the payments of a receipt. */
export function billedAmount({
  type,
  income,
  payment,
  discount,
}: Pick<DocumentIssueInput, 'type' | 'income' | 'payment' | 'discount'>): number {
  if (type === DocumentType.Receipt) {
    return sumOfPayments(payment);
  }
  const lines = sumOfLines(income);
  if (!discount) {
    return lines;
  }
  return discount.type === 'PERCENTAGE'
    ? lines * (1 - discount.amount / 100)
    : lines - discount.amount;
}

/** The day the document is dated: Green Invoice dates one with no date when it issues it. */
export const dateOf = ({ date }: Pick<DocumentIssueInput, 'date'>): string =>
  date || todayTimelessDate();

/**
 * Two documents with one key are the same document, sent twice. The date is the one asked for, not
 * `dateOf`: one with no date is still the same when it is sent again after midnight.
 */
export function contentKey(input: DocumentIssueInput): string {
  const content = [
    input.client?.id,
    input.type,
    input.date || null,
    input.currency,
    comparedText(input.description),
    comparedText(input.remarks),
    billedAmount(input).toFixed(2),
    sumOfPayments(input.payment).toFixed(2),
  ];
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

/** Whether an issued document is for this sum, before VAT or with it. */
export function isForAmount(
  { total_amount, vat_amount }: Pick<IssuedDocument, 'total_amount' | 'vat_amount'>,
  amount: number,
): boolean {
  const total = Number(total_amount ?? 0);
  return isSameAmount(total, amount) || isSameAmount(total - Number(vat_amount ?? 0), amount);
}

/** Whether the client was issued this kind of document for this sum already, whatever it says. */
export function isAlike(input: DocumentIssueInput, document: IssuedDocument): boolean {
  return (
    !!input.client &&
    [document.debtor_id, document.creditor_id].includes(input.client.id) &&
    normalizeDocumentType(document.type) === input.type &&
    document.currency_code === input.currency &&
    isForAmount(document, billedAmount(input))
  );
}

/** Whether issuing `input` would issue this document once more. */
export const isTwin = (input: DocumentIssueInput, document: IssuedDocument): boolean =>
  isAlike(input, document) &&
  document.date === dateOf(input) &&
  comparedText(document.description) === comparedText(input.description) &&
  comparedText(document.remarks) === comparedText(input.remarks);
