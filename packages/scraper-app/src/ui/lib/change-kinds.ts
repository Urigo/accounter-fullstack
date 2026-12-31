import type { ChangedTransaction } from '../../shared/ws-protocol.js';
import { formatBankDate } from './format.js';

/**
 * How the scraper app sorts the rows a bank sent again with different values: a value date that
 * reaches a ledger needs a person to look, a transfer that changed status is told in one line, and
 * the rest are listed field by field.
 */

/** Bank Hapoalim's SWIFT transfer statuses, in words. */
const SWIFT_STATUS_LABELS: Record<string, string> = {
  '0W': 'pending',
  '0B': 'awaiting the foreign bank',
  '0Y': 'done',
  '1C': 'cancelled by the sender',
};

export function swiftStatusLabel(code: string | null | undefined): string {
  if (!code || code === 'null') return 'unknown';
  return SWIFT_STATUS_LABELS[code] ?? code;
}

/** True when a restated value date reaches the charge's built ledger or the locked period. */
export function needsLedgerAttention(row: ChangedTransaction): boolean {
  const r = row.valueDateRestatement;
  return !!r && (r.ledgerBuilt || r.inLockedPeriod);
}

/** The restatement of a row that needs attention, in a sentence. */
export function describeValueDateRestatement(row: ChangedTransaction): string {
  const r = row.valueDateRestatement;
  if (!r) return '';
  const day = (date: string | null | undefined) => (date ? formatBankDate(date) : 'none');
  const moved = `Value date moved from ${day(r.oldValueDate)} to ${day(r.newValueDate)}`;
  const reasons = [
    r.ledgerBuilt ? 'the ledger was built with the old date' : null,
    r.inLockedPeriod ? 'the period is locked' : null,
  ].filter(Boolean);
  return reasons.length > 0 ? `${moved}; ${reasons.join(' and ')}.` : `${moved}.`;
}

/** A transfer's change of status, or null when its status did not change. */
export function swiftStatusChange(
  row: ChangedTransaction,
): { from: string; to: string; done: boolean; cancelled: boolean } | null {
  const field = row.changedFields.find(f => f.field === 'swift_status_code');
  if (!field) return null;
  return {
    from: swiftStatusLabel(field.oldValue),
    to: swiftStatusLabel(field.newValue),
    done: field.newValue === '0Y',
    cancelled: field.newValue === '1C',
  };
}
