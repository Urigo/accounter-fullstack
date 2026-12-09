import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { getLedgerValidationFromAnyDate } from '../ledger-lock.js';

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
