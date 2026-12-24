import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../types.js';
import { reconcileLedgerWithLock } from '../ledger-lock-reconcile.helper.js';
import { ledgerRecordsGenerationFullMatchComparison } from '../ledgrer-storage.helper.js';

type LedgerRecord = IGetLedgerRecordsByChargesIdsResult;

const BANK = 'bank';
const EXPENSE = 'expense';
const OTHER_EXPENSE = 'other-expense';

let nextId = 0;
function record(
  date: string,
  debit: string,
  credit: string,
  amount: number,
  extra: Partial<LedgerRecord> = {},
): LedgerRecord {
  return {
    id: `id-${++nextId}`,
    charge_id: 'charge',
    owner_id: 'owner',
    credit_entity1: credit,
    credit_entity2: null,
    credit_foreign_amount1: null,
    credit_foreign_amount2: null,
    credit_local_amount1: String(amount),
    credit_local_amount2: null,
    currency: 'ILS',
    debit_entity1: debit,
    debit_entity2: null,
    debit_foreign_amount1: null,
    debit_foreign_amount2: null,
    debit_local_amount1: String(amount),
    debit_local_amount2: null,
    description: null,
    invoice_date: date as TimelessDateString,
    value_date: date as TimelessDateString,
    reference1: null,
    locked: false,
    ...extra,
  } as LedgerRecord;
}

const LOCK = '2025-12-31' as TimelessDateString;

/** Stores what a regeneration would: the open records are replaced by the target. */
function regenerate(
  stored: LedgerRecord[],
  generated: LedgerRecord[],
  lockDate: TimelessDateString | null,
): LedgerRecord[] {
  const { frozenRecords, target } = reconcileLedgerWithLock(stored, generated, lockDate);
  return [...frozenRecords, ...target.map(r => ({ ...r, id: `id-${++nextId}` }))];
}

/** Marks records dated on or before `date`, as `lockLedgerRecords` does. */
function lock(stored: LedgerRecord[], date: string): LedgerRecord[] {
  return stored.map(r => (r.invoice_date <= date ? { ...r, locked: true } : r));
}

function isSettled(
  stored: LedgerRecord[],
  generated: LedgerRecord[],
  lockDate: TimelessDateString | null,
) {
  const { openRecords, target } = reconcileLedgerWithLock(stored, generated, lockDate);
  return ledgerRecordsGenerationFullMatchComparison(openRecords, target).isFullyMatched;
}

describe('reconcileLedgerWithLock', () => {
  it('is the generation itself when nothing is locked', () => {
    const stored = [record('2026-02-01', EXPENSE, BANK, 100)];
    const generated = [record('2026-02-01', EXPENSE, BANK, 120)];

    const result = reconcileLedgerWithLock(stored, generated, null);

    expect(result.frozenRecords).toEqual([]);
    expect(result.openRecords).toEqual(stored);
    expect(result.target).toEqual(generated);
  });

  it('needs nothing when the generation still produces the frozen records', () => {
    const stored = [record('2025-05-01', EXPENSE, BANK, 100, { locked: true })];
    const generated = [record('2025-05-01', EXPENSE, BANK, 100)];

    const result = reconcileLedgerWithLock(stored, generated, LOCK);

    expect(result.frozenRecords).toEqual(stored);
    expect(result.target).toEqual([]);
  });

  it('treats a record dated in the locked period as frozen even without the flag', () => {
    const stored = [record('2025-05-01', EXPENSE, BANK, 100)];

    const result = reconcileLedgerWithLock(stored, [], LOCK);

    expect(result.frozenRecords).toEqual(stored);
    expect(result.openRecords).toEqual([]);
  });

  it('adds new records of the charge beside the frozen ones', () => {
    const frozen = record('2025-05-01', EXPENSE, BANK, 100, { locked: true });
    const added = record('2026-03-01', EXPENSE, BANK, 40);

    const result = reconcileLedgerWithLock([frozen], [{ ...frozen, locked: false }, added], LOCK);

    expect(result.target).toEqual([added]);
  });

  it('dates a record generated in the locked period on the first open day', () => {
    const result = reconcileLedgerWithLock([], [record('2025-11-15', EXPENSE, BANK, 70)], LOCK);

    expect(result.target).toHaveLength(1);
    expect(result.target[0]).toMatchObject({
      invoice_date: '2026-01-01',
      value_date: '2026-01-01',
      debit_entity1: EXPENSE,
      debit_local_amount1: '70',
    });
  });

  it('moves only the date that is in the locked period', () => {
    const generated = record('2025-12-20', EXPENSE, BANK, 70, {
      value_date: '2026-01-10' as TimelessDateString,
    });

    const result = reconcileLedgerWithLock([], [generated], LOCK);

    expect(result.target[0]).toMatchObject({ invoice_date: '2026-01-01', value_date: '2026-01-10' });
  });

  it('reverses a changed frozen record and posts the new one, after the lock date', () => {
    const stored = [record('2025-05-01', EXPENSE, BANK, 100, { locked: true })];
    const generated = [record('2025-05-01', OTHER_EXPENSE, BANK, 100)];

    const { target } = reconcileLedgerWithLock(stored, generated, LOCK);

    expect(target).toHaveLength(2);
    expect(target[0]).toMatchObject({
      invoice_date: '2026-01-01',
      debit_entity1: BANK,
      credit_entity1: EXPENSE,
      locked: false,
    });
    expect(target[1]).toMatchObject({
      invoice_date: '2026-01-01',
      debit_entity1: OTHER_EXPENSE,
      credit_entity1: BANK,
    });
  });

  it('replaces an earlier correction that is still open', () => {
    const frozen = record('2025-05-01', EXPENSE, BANK, 100, { locked: true });
    const afterFirst = regenerate([frozen], [record('2025-05-01', OTHER_EXPENSE, BANK, 100)], LOCK);
    expect(afterFirst).toHaveLength(3);

    // The charge is put back as it was: the open correction goes, the frozen record stands.
    const original = [record('2025-05-01', EXPENSE, BANK, 100)];
    const { openRecords, target } = reconcileLedgerWithLock(afterFirst, original, LOCK);
    expect(openRecords).toHaveLength(2);
    expect(target).toEqual([]);
  });

  it('is settled after a regeneration, and stays settled when the lock moves on', () => {
    const generated = [record('2025-05-01', OTHER_EXPENSE, BANK, 100)];
    let stored = [record('2025-05-01', EXPENSE, BANK, 100, { locked: true })];
    expect(isSettled(stored, generated, LOCK)).toBe(false);

    stored = regenerate(stored, generated, LOCK);
    expect(isSettled(stored, generated, LOCK)).toBe(true);

    // The next year is locked too: the correction of 2026-01-01 is now frozen as well.
    const nextLock = '2026-12-31' as TimelessDateString;
    stored = lock(stored, nextLock);
    expect(isSettled(stored, generated, nextLock)).toBe(true);
    expect(reconcileLedgerWithLock(stored, generated, nextLock).target).toEqual([]);
  });

  it('undoes a frozen correction in the next open period', () => {
    const original = [record('2025-05-01', EXPENSE, BANK, 100)];
    let stored = regenerate(
      [record('2025-05-01', EXPENSE, BANK, 100, { locked: true })],
      [record('2025-05-01', OTHER_EXPENSE, BANK, 100)],
      LOCK,
    );
    const nextLock = '2026-12-31' as TimelessDateString;
    stored = lock(stored, nextLock);

    const { target } = reconcileLedgerWithLock(stored, original, nextLock);

    // reverses the reversal and the re-posting, both dated 2027-01-01
    expect(target).toHaveLength(2);
    expect(target.every(r => r.invoice_date === '2027-01-01')).toBe(true);
    expect(target.map(r => [r.debit_entity1, r.credit_entity1])).toEqual(
      expect.arrayContaining([
        [EXPENSE, BANK],
        [BANK, OTHER_EXPENSE],
      ]),
    );
  });

  it('keeps flagged records frozen after the lock date is moved back', () => {
    // Locked through 2025, then reopened to the end of 2024: the record keeps its flag.
    const stored = [record('2025-05-01', EXPENSE, BANK, 100, { locked: true })];
    const generated = [record('2025-05-01', OTHER_EXPENSE, BANK, 100)];
    const reopened = '2024-12-31' as TimelessDateString;

    const { frozenRecords, target } = reconcileLedgerWithLock(stored, generated, reopened);

    expect(frozenRecords).toEqual(stored);
    // the dates are in the reopened period, so they stay
    expect(target.map(r => r.invoice_date)).toEqual(['2025-05-01', '2025-05-01']);
    expect(target[0]).toMatchObject({ debit_entity1: BANK, credit_entity1: EXPENSE });
  });
});
