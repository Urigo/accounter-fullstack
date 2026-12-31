import { MasavValidationError } from './errors.js';
import { TEXT_FORMATS, type TextFormat } from './text.js';
import type { MasavCreditFile, MasavCreditFileInput } from './types.js';
import {
  normalizeInput,
  WIDTHS,
  type NormalizedInput,
  type NormalizedPayment,
} from './validate.js';

export const RECORD_LENGTH = 128;
export const LINE_ENDING = '\r\n';

/** Movement type 006, "זיכוי רגיל" (regular credit). */
const TRANSACTION_TYPE_REGULAR_CREDIT = '006';
/** Currency 00 (shekels): the only value the spec lists. */
const CURRENCY = '00';

const zeros = (length: number) => '0'.repeat(length);
const blanks = (length: number) => ' '.repeat(length);

function amountField(agorot: number, width: number): string {
  return String(agorot).padStart(width, '0');
}

function record(fields: string[]): string {
  const line = fields.join('');
  if (line.length !== RECORD_LENGTH) {
    throw new Error(`Internal error: record "${line}" is ${line.length} characters, not 128`);
  }
  return line;
}

/** Header record "K" (spec 3.1). */
function headerRecord(input: NormalizedInput, text: TextFormat): string {
  return record([
    'K',
    input.institutionCode,
    CURRENCY,
    input.paymentDate,
    '0',
    input.serialNumber,
    '0',
    input.creationDate,
    input.senderCode,
    zeros(6),
    // Right-aligned ("צמוד לימין").
    text.arrange(input.institutionName).padStart(WIDTHS.institutionName, ' '),
    blanks(56),
    'KOT',
  ]);
}

/** Movement record "1" (spec 3.2). */
function movementRecord(
  input: NormalizedInput,
  payment: NormalizedPayment,
  text: TextFormat,
): string {
  return record([
    '1',
    input.institutionCode,
    CURRENCY,
    zeros(6),
    payment.bankCode,
    payment.branchCode,
    zeros(4), // account type: zeros for a credit
    payment.accountNumber,
    '0',
    payment.beneficiaryId,
    text.padPayee(text.arrange(payment.name), WIDTHS.beneficiaryName),
    amountField(payment.amountAgorot, WIDTHS.amount),
    payment.reference,
    payment.period,
    zeros(3), // text code
    TRANSACTION_TYPE_REGULAR_CREDIT,
    zeros(18),
    blanks(2),
  ]);
}

/** Total record "5" (spec 3.3). */
function totalRecord(input: NormalizedInput): string {
  return record([
    '5',
    input.institutionCode,
    CURRENCY,
    input.paymentDate,
    '0',
    input.serialNumber,
    amountField(input.totalAgorot, WIDTHS.total),
    zeros(15),
    String(input.payments.length).padStart(WIDTHS.paymentCount, '0'),
    zeros(7),
    blanks(63),
  ]);
}

/** The record of nines that closes the file (spec 2.4.2). */
const END_RECORD = '9'.repeat(RECORD_LENGTH);

/**
 * Builds a MASAV credit-transfer file ("קובץ זיכויים") for one institution: a header, one movement
 * record per payment (sorted as the spec requires), the total record, and the closing record of
 * nines.
 *
 * Pure: the same input always gives the same bytes. Throws `MasavValidationError` with every
 * problem found when the input cannot be written.
 */
export function generateMasavCreditFile(input: MasavCreditFileInput): MasavCreditFile {
  const { normalized, issues } = normalizeInput(input);
  if (issues.length > 0) {
    throw new MasavValidationError(issues);
  }

  const text = TEXT_FORMATS[input.textEncoding ?? 'CP862'];
  const records = [
    headerRecord(normalized, text),
    ...normalized.payments.map(payment => movementRecord(normalized, payment, text)),
    totalRecord(normalized),
    END_RECORD,
  ];

  return {
    bytes: text.encode(records.map(line => line + LINE_ENDING).join('')),
    records,
    paymentCount: normalized.payments.length,
    totalAgorot: normalized.totalAgorot,
    warnings: normalized.warnings,
  };
}
