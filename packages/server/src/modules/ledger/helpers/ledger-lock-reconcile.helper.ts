import { EMPTY_UUID } from '../../../shared/constants.js';
import { addDaysToTimelessDate } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../types.js';
import { isLedgerDateLocked } from './ledger-lock-date.helper.js';
import {
  isExactMatch,
  ledgerRecordsGenerationFullMatchComparison,
} from './ledgrer-storage.helper.js';
import {
  STORNO_CORRECTION_DESCRIPTION_PREFIX,
  STORNO_REVERSAL_DESCRIPTION_PREFIX,
  stripStornoMark,
  withStornoMark,
} from './storno-description.helper.js';
import { hasEstimateMark, stripEstimateMark } from './year-end-estimate.helper.js';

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

/**
 * The last day of the period that is, or was, closed for this charge: the lock date, or, after the
 * period was reopened, the latest day a record that kept its `locked` flag proves was locked.
 */
function closedThrough(
  frozenRecords: readonly LedgerRecord[],
  lockDate: TimelessDateString | null | undefined,
): TimelessDateString | null {
  let latest = lockDate ?? null;
  for (const record of frozenRecords) {
    if (!record.locked) {
      continue;
    }
    const lockedDate =
      record.invoice_date < record.value_date ? record.invoice_date : record.value_date;
    if (!latest || lockedDate > latest) {
      latest = lockedDate;
    }
  }
  return latest;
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
 * Both kinds of new record say so in their description, so a reader of an account card can tell
 * them from the period's own entries: a reversal starts with "Storno", and a record generated for
 * a closed period (dated on or before the lock date, or, after a reopening, on or before the
 * latest frozen record of the charge) starts with "Storno correction". The mark is not part of the
 * comparison with frozen records: a correction that is frozen later still books what was generated.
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

  const closedDate = closedThrough(frozenRecords, lockDate);
  // The generated records that belong to a closed period. They are compared as generated, and
  // marked afterwards, so that a frozen record still books the generated one it was stored for.
  const forClosedPeriod = new Set<LedgerRecord>();
  // An estimate that was locked as it is: once its period ends the generation has no mark, which
  // alone is nothing to correct. Only what the amounts or accounts differ in is.
  const isStillEstimate = generatedRecords.some(record => hasEstimateMark(record.description));
  const matching = ledgerRecordsGenerationFullMatchComparison(
    frozenRecords.map(record => {
      const description = stripStornoMark(record.description);
      return {
        ...moveToOpenPeriod(record, lockDate),
        description: isStillEstimate ? description : stripEstimateMark(description),
      };
    }),
    generatedRecords.map(record => {
      const moved = moveToOpenPeriod(record, lockDate);
      if (isLedgerDateLocked(closedDate, record.invoice_date, record.value_date)) {
        forClosedPeriod.add(moved);
      }
      return moved;
    }),
  );

  const reversals = dropReversalPairs(matching.unmatchedStorageRecords).map(record => ({
    ...reverseLedgerRecord(record),
    description: withStornoMark(record.description, STORNO_REVERSAL_DESCRIPTION_PREFIX),
    id: EMPTY_UUID,
    locked: false,
  }));
  const postings = matching.unmatchedNewRecords.map(record =>
    forClosedPeriod.has(record)
      ? {
          ...record,
          description: withStornoMark(record.description, STORNO_CORRECTION_DESCRIPTION_PREFIX),
        }
      : record,
  );

  return {
    frozenRecords,
    openRecords,
    target: [...reversals, ...postings],
  };
}
