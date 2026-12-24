import { EMPTY_UUID } from '../../../shared/constants.js';
import { addDaysToTimelessDate } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../types.js';
import { isLedgerDateLocked } from './ledger-lock-date.helper.js';
import {
  isExactMatch,
  ledgerRecordsGenerationFullMatchComparison,
} from './ledgrer-storage.helper.js';

type LedgerRecord = IGetLedgerRecordsByChargesIdsResult;

/** The first day a ledger record can be dated on: the day after the lock date. */
export function firstOpenLedgerDate(lockDate: TimelessDateString): TimelessDateString {
  return addDaysToTimelessDate(lockDate, 1);
}

/**
 * Whether a stored record is frozen by the ledger lock: it carries the per-record flag, or it is
 * dated on or before the lock date. A frozen record is never changed or deleted.
 */
export function isLedgerRecordFrozen(
  record: Pick<LedgerRecord, 'locked' | 'invoice_date' | 'value_date'>,
  lockDate: TimelessDateString | null | undefined,
): boolean {
  return !!record.locked || isLedgerDateLocked(lockDate, record.invoice_date, record.value_date);
}

/** The record with any date in the locked period moved to the first open day. */
function moveToOpenPeriod(
  record: LedgerRecord,
  lockDate: TimelessDateString | null | undefined,
): LedgerRecord {
  if (!lockDate || !isLedgerDateLocked(lockDate, record.invoice_date, record.value_date)) {
    return record;
  }
  const firstOpenDate = firstOpenLedgerDate(lockDate);
  return {
    ...record,
    invoice_date: record.invoice_date > lockDate ? record.invoice_date : firstOpenDate,
    value_date: record.value_date > lockDate ? record.value_date : firstOpenDate,
  };
}

/** The record that cancels `record`: the same entry with its debit and credit sides swapped. */
function reverseLedgerRecord(record: LedgerRecord): LedgerRecord {
  return {
    ...record,
    credit_entity1: record.debit_entity1,
    credit_entity2: record.debit_entity2,
    credit_foreign_amount1: record.debit_foreign_amount1,
    credit_foreign_amount2: record.debit_foreign_amount2,
    credit_local_amount1: record.debit_local_amount1,
    credit_local_amount2: record.debit_local_amount2,
    debit_entity1: record.credit_entity1,
    debit_entity2: record.credit_entity2,
    debit_foreign_amount1: record.credit_foreign_amount1,
    debit_foreign_amount2: record.credit_foreign_amount2,
    debit_local_amount1: record.credit_local_amount1,
    debit_local_amount2: record.credit_local_amount2,
  };
}

/** Drops every pair of records in which one is the reversal of the other. */
function dropReversalPairs(records: LedgerRecord[]): LedgerRecord[] {
  const remaining = [...records];
  for (let i = 0; i < remaining.length; i++) {
    const reversal = reverseLedgerRecord(remaining[i]);
    const pairIndex = remaining.findIndex(
      (candidate, index) => index > i && isExactMatch(candidate, reversal),
    );
    if (pairIndex !== -1) {
      remaining.splice(pairIndex, 1);
      remaining.splice(i, 1);
      i--;
    }
  }
  return remaining;
}

/**
 * What a charge's ledger should hold, given a fresh generation and the ledger lock.
 *
 * The lock has two parts. Frozen records (flagged `locked`, or dated on or before the lock date)
 * never change. And nothing new is dated on or before the lock date. So a charge with frozen
 * records is not closed: whatever the fresh generation changes about them is posted as new records
 * in the open period, and the frozen ones stay as they are.
 *
 * - A generated record that a frozen record already books (the same entry; dates in the locked
 *   period are not compared) needs nothing.
 * - A frozen record the generation no longer produces is cancelled by a reversal (debit and credit
 *   swapped) dated on the first open day.
 * - A generated record no frozen record books is posted as is, with a date in the locked period
 *   moved to the first open day.
 *
 * Frozen records that cancel each other (an earlier correction and what it corrected) are left out
 * of the comparison, so the result is the same after the lock date moves past earlier corrections.
 *
 * `openRecords` are the stored records that may still change, and `target` is what they should be:
 * compare the two as stored against generated. Without frozen records and with nothing generated
 * in the locked period, `target` is the generation itself.
 */
export function reconcileLedgerWithLock(
  storedRecords: readonly LedgerRecord[],
  generatedRecords: readonly LedgerRecord[],
  lockDate: TimelessDateString | null | undefined,
): {
  frozenRecords: LedgerRecord[];
  openRecords: LedgerRecord[];
  target: LedgerRecord[];
} {
  const frozenRecords = storedRecords.filter(record => isLedgerRecordFrozen(record, lockDate));
  const openRecords = storedRecords.filter(record => !isLedgerRecordFrozen(record, lockDate));

  const matching = ledgerRecordsGenerationFullMatchComparison(
    frozenRecords.map(record => moveToOpenPeriod(record, lockDate)),
    generatedRecords.map(record => moveToOpenPeriod(record, lockDate)),
  );

  const reversals = dropReversalPairs(matching.unmatchedStorageRecords).map(record => ({
    ...reverseLedgerRecord(record),
    id: EMPTY_UUID,
    locked: false,
  }));

  return {
    frozenRecords,
    openRecords,
    target: [...reversals, ...matching.unmatchedNewRecords],
  };
}
