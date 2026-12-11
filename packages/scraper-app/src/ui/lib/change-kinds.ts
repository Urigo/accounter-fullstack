import type { ChangedTransaction } from './ws.js';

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
  const moved = `Value date moved from ${r.oldValueDate ?? 'none'} to ${r.newValueDate ?? 'none'}`;
  const reasons = [
    r.ledgerBuilt ? 'the ledger was built with the old date' : null,
    r.inLockedPeriod ? 'the period is locked' : null,
  ].filter(Boolean);
  return reasons.length > 0 ? `${moved}; ${reasons.join(' and ')}.` : `${moved}.`;
}

/** A transfer's change of status, or null when its status did not change. */
export function swiftStatusChange(
  row: ChangedTransaction,
): { from: string; to: string; cancelled: boolean } | null {
  const field = row.changedFields.find(f => f.field === 'swift_status_code');
  if (!field) return null;
  return {
    from: swiftStatusLabel(field.oldValue),
    to: swiftStatusLabel(field.newValue),
    cancelled: field.newValue === '1C',
  };
}

export type ChangeKindCounts = { valueDate: number; transferStatus: number; other: number };

/** How many changed rows restate a value date, change a transfer's status, or change anything else. */
export function changeKindCounts(rows: readonly ChangedTransaction[]): ChangeKindCounts {
  const counts: ChangeKindCounts = { valueDate: 0, transferStatus: 0, other: 0 };
  for (const row of rows) {
    if (row.changedFields.some(f => f.field === 'value_date')) counts.valueDate += 1;
    else if (swiftStatusChange(row)) counts.transferStatus += 1;
    else counts.other += 1;
  }
  return counts;
}
