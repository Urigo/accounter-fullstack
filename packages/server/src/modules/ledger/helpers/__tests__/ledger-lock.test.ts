import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  chargeDatesSpanLock,
  getLedgerValidationFromAnyDate,
} from '../ledger-lock.js';

const day = (date: string) => date as TimelessDateString;

describe('getLedgerValidationFromAnyDate', () => {
  it('is unset when there is neither a ledger lock nor a filter', () => {
    expect(getLedgerValidationFromAnyDate(undefined, undefined)).toBeUndefined();
    expect(getLedgerValidationFromAnyDate(null, null)).toBeUndefined();
  });

  it('uses the ledger lock alone', () => {
    expect(getLedgerValidationFromAnyDate(day('2024-12-31'), undefined)).toBe('2024-12-31');
  });

  it('uses the filter alone', () => {
    expect(getLedgerValidationFromAnyDate(undefined, day('2025-03-01'))).toBe('2025-03-01');
  });

  it('takes the later of the two', () => {
    expect(getLedgerValidationFromAnyDate(day('2024-12-31'), day('2025-03-01'))).toBe(
      '2025-03-01',
    );
    expect(getLedgerValidationFromAnyDate(day('2025-06-30'), day('2025-03-01'))).toBe(
      '2025-06-30',
    );
  });
});

describe('chargeDatesSpanLock', () => {
  it('is true when some dates are locked and some are after the lock', () => {
    expect(chargeDatesSpanLock(day('2025-12-20'), day('2026-01-10'), day('2025-12-31'))).toBe(
      true,
    );
  });

  it('is false when the charge ends on the lock or is entirely after it', () => {
    expect(chargeDatesSpanLock(day('2025-12-20'), day('2025-12-31'), day('2025-12-31'))).toBe(
      false,
    );
    expect(chargeDatesSpanLock(day('2026-01-01'), day('2026-01-10'), day('2025-12-31'))).toBe(
      false,
    );
  });

  it('is false without a lock or a bound', () => {
    expect(chargeDatesSpanLock(day('2025-12-20'), day('2026-01-10'), null)).toBe(false);
    expect(chargeDatesSpanLock(null, day('2026-01-10'), day('2025-12-31'))).toBe(false);
  });
});
