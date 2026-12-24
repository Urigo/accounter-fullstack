/**
 * Reference Match
 *
 * A payer often writes the number of the invoice they are paying in the transfer's free text. For
 * a SWIFT transfer that text is the remittance information, which the bank's SWIFT details carry
 * and the transfer's fee transaction keeps in its description. Finding a document's serial number
 * there is strong evidence that the document belongs to the transaction.
 */

/** A serial number shorter than this is too likely to appear in a description by chance. */
const MIN_SERIAL_LENGTH = 4;

/** How much of the gap between a score and 1.0 a matching reference closes. */
const REFERENCE_MATCH_GAP_SHARE = 0.5;

/** Dates in a description (26/12/22, 26.12.2022, 2022-12-26) are not serial numbers. */
const DATE_PATTERN = /\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2})\b/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The pattern a serial number is looked up with; null when the serial number is too weak to look
 * for.
 *
 * - Digits only ("10010", "0010010"): leading zeros are optional, and the number must not be part
 *   of a longer number. Letters may touch it, so "INV10010" and "#10010" both match.
 * - Anything else ("INV-2026-07"): matched as written, case-insensitively, and not as part of a
 *   longer word or number.
 */
function serialNumberPattern(serialNumber: string): RegExp | null {
  const serial = serialNumber.trim();

  if (/^\d+$/.test(serial)) {
    const significant = serial.replace(/^0+/, '');
    if (significant.length < MIN_SERIAL_LENGTH) {
      return null;
    }
    return new RegExp(`(?<!\\d)0*${significant}(?!\\d)`);
  }

  if (serial.length < MIN_SERIAL_LENGTH || !/\d/.test(serial)) {
    return null;
  }
  return new RegExp(`(?<![\\p{L}\\d])${escapeRegExp(serial)}(?![\\p{L}\\d])`, 'iu');
}

/**
 * Find a document serial number in a transaction's reference text
 *
 * @param referenceText - Free text of the transactions (descriptions, SWIFT remittance information)
 * @param serialNumbers - Serial numbers of the candidate documents
 * @returns The first serial number the text mentions, or null
 */
export function findReferencedSerialNumber(
  referenceText: string | null | undefined,
  serialNumbers: readonly string[],
): string | null {
  if (!referenceText || serialNumbers.length === 0) {
    return null;
  }

  const text = referenceText.replace(DATE_PATTERN, ' ');

  for (const serialNumber of serialNumbers) {
    const pattern = serialNumberPattern(serialNumber);
    if (pattern?.test(text)) {
      return serialNumber;
    }
  }

  return null;
}

/**
 * Raise a confidence score for a transaction that names the document
 *
 * Closes half the gap to 1.0, so the lift is large for a weak score and never passes 1.0: a
 * document that is named but otherwise far off (a partial payment, another business) moves up the
 * list without looking certain.
 *
 * @param confidenceScore - Overall confidence score (0.0 to 1.0)
 * @returns The raised score, rounded to 2 decimals
 */
export function applyReferenceMatch(confidenceScore: number): number {
  const raised = confidenceScore + (1 - confidenceScore) * REFERENCE_MATCH_GAP_SHARE;
  return Math.round(raised * 100) / 100;
}
