import { LedgerLockError } from '../../../shared/errors.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { isLedgerDateLocked } from '../../ledger/helpers/ledger-lock-date.helper.js';

export type EntityLedgerLockRow = {
  locked?: boolean | null;
  invoice_date?: TimelessDateString | null;
  value_date?: TimelessDateString | null;
};

/**
 * Refuses a business/entity merge when any ledger record naming the entities to fold is locked
 * (flagged or dated on or before the owner's ledger lock). Merging rewrites those records'
 * debit/credit entities, which would change a locked year's trial balance and form 6111.
 */
export function assertEntitiesMergeUnlocked(
  ledgerLock: TimelessDateString | null | undefined,
  records: readonly EntityLedgerLockRow[],
): void {
  if (!ledgerLock) {
    return;
  }
  const blocked = records.find(record =>
    record.locked
      ? true
      : isLedgerDateLocked(ledgerLock, record.invoice_date ?? null, record.value_date ?? null),
  );
  if (blocked) {
    throw new LedgerLockError(
      'Cannot merge businesses that have ledger records dated on or before the ledger lock date',
    );
  }
}
