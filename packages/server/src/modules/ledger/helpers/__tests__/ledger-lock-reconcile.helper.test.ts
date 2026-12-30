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

  describe('storno mark in the description', () => {
    const frozen = () =>
      record('2025-05-01', EXPENSE, BANK, 100, { locked: true, description: 'Office rent' });
    const changed = () =>
      record('2025-05-01', OTHER_EXPENSE, BANK, 100, { description: 'Office rent' });

    it('marks the reversal and the re-posting dated after the lock', () => {
      const { target } = reconcileLedgerWithLock([frozen()], [changed()], LOCK);

      expect(target.map(r => r.description)).toEqual([
        'Storno: Office rent',
        'Storno correction: Office rent',
      ]);
    });

    it('marks them in a reopened period too', () => {
      const reopened = '2024-12-31' as TimelessDateString;

      const { target } = reconcileLedgerWithLock([frozen()], [changed()], reopened);

      expect(target.map(r => [r.invoice_date, r.description])).toEqual([
        ['2025-05-01', 'Storno: Office rent'],
        ['2025-05-01', 'Storno correction: Office rent'],
      ]);
    });

    it('marks records that have no description', () => {
      const { target } = reconcileLedgerWithLock(
        [record('2025-05-01', EXPENSE, BANK, 100, { locked: true })],
        [record('2025-05-01', OTHER_EXPENSE, BANK, 100)],
        LOCK,
      );

      expect(target.map(r => r.description)).toEqual(['Storno', 'Storno correction']);
    });

    it('marks a record generated for the locked period with nothing to reverse', () => {
      const generated = record('2025-11-15', EXPENSE, BANK, 70, { description: 'Late invoice' });

      const { target } = reconcileLedgerWithLock([], [generated], LOCK);

      expect(target[0].description).toBe('Storno correction: Late invoice');
    });

    it('leaves a record of the open period as generated', () => {
      const added = record('2026-03-01', EXPENSE, BANK, 40, { description: 'Payment' });

      const { target } = reconcileLedgerWithLock(
        [frozen()],
        [{ ...frozen(), locked: false }, added],
        LOCK,
      );

      expect(target).toEqual([added]);
    });

    it('leaves a later record of a reopened period as generated', () => {
      const reopened = '2024-12-31' as TimelessDateString;
      const added = record('2025-08-01', EXPENSE, BANK, 40, { description: 'Payment' });

      const { target } = reconcileLedgerWithLock(
        [frozen()],
        [{ ...frozen(), locked: false }, added],
        reopened,
      );

      expect(target).toEqual([added]);
    });

    it('is settled once stored, and stays settled after the marked records are frozen', () => {
      const generated = [changed()];
      let stored = regenerate([frozen()], generated, LOCK);
      expect(isSettled(stored, generated, LOCK)).toBe(true);

      const nextLock = '2026-12-31' as TimelessDateString;
      stored = lock(stored, nextLock);
      expect(reconcileLedgerWithLock(stored, generated, nextLock).target).toEqual([]);
    });

    it('marks an open correction that was stored before the mark existed', () => {
      const unmarked = [
        record('2026-01-01', BANK, EXPENSE, 100, { description: 'Office rent' }),
        record('2026-01-01', OTHER_EXPENSE, BANK, 100, { description: 'Office rent' }),
      ];

      expect(isSettled([frozen(), ...unmarked], [changed()], LOCK)).toBe(false);
    });

    it('accepts a frozen correction that was stored before the mark existed', () => {
      const nextLock = '2026-12-31' as TimelessDateString;
      const unmarked = [
        record('2026-01-01', BANK, EXPENSE, 100, { description: 'Office rent', locked: true }),
        record('2026-01-01', OTHER_EXPENSE, BANK, 100, {
          description: 'Office rent',
          locked: true,
        }),
      ];

      const { target } = reconcileLedgerWithLock([frozen(), ...unmarked], [changed()], nextLock);

      expect(target).toEqual([]);
    });

    it('does not stack marks when a frozen storno is itself reversed', () => {
      const nextLock = '2026-12-31' as TimelessDateString;
      const stored = lock(regenerate([frozen()], [changed()], LOCK), nextLock);
      const original = [record('2025-05-01', EXPENSE, BANK, 100, { description: 'Office rent' })];

      const { target } = reconcileLedgerWithLock(stored, original, nextLock);

      expect(target.map(r => r.description).sort()).toEqual([
        'Storno: Office rent',
        'Storno: Office rent',
      ]);
    });
  });
});

describe('a year-end estimate locked as it is', () => {
  const entry = (description: string, amount = 100) =>
    record('2025-12-31', EXPENSE, BANK, amount, { description });
  const stored = lock([entry('(estimate) Reserve for 2025')], LOCK);

  it('has nothing to correct when the final figures are the same', () => {
    expect(isSettled(stored, [entry('Reserve for 2025')], LOCK)).toBe(true);
    // nor while the year is still running
    expect(isSettled(stored, [entry('(estimate) Reserve for 2025')], LOCK)).toBe(true);
  });

  it('is corrected after the lock when they differ, and then settled', () => {
    const final = [entry('Reserve for 2025', 120)];
    expect(isSettled(stored, final, LOCK)).toBe(false);
    const corrected = regenerate(stored, final, LOCK);
    expect(corrected).toHaveLength(3);
    expect(isSettled(corrected, final, LOCK)).toBe(true);
  });
});
