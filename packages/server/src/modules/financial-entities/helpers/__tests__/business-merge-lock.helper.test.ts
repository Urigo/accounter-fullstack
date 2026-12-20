import { describe, expect, it } from 'vitest';
import { assertEntitiesMergeUnlocked } from '../business-merge-lock.helper.js';

describe('assertEntitiesMergeUnlocked', () => {
  it('does nothing without a ledger lock', () => {
    expect(() =>
      assertEntitiesMergeUnlocked(null, [{ invoice_date: '2020-01-01', locked: true }]),
    ).not.toThrow();
  });

  it('allows records dated after the lock', () => {
    expect(() =>
      assertEntitiesMergeUnlocked('2025-12-31', [
        { invoice_date: '2026-01-05', value_date: '2026-01-05', locked: false },
      ]),
    ).not.toThrow();
  });

  it('refuses a record dated on or before the lock', () => {
    expect(() =>
      assertEntitiesMergeUnlocked('2025-12-31', [
        { invoice_date: '2025-12-31', value_date: '2026-01-01', locked: false },
      ]),
    ).toThrow(/Cannot merge businesses/);
    expect(() =>
      assertEntitiesMergeUnlocked('2025-12-31', [
        { invoice_date: '2026-01-05', value_date: '2025-12-20', locked: false },
      ]),
    ).toThrow(/Cannot merge businesses/);
  });

  it('refuses a record flagged as locked', () => {
    expect(() =>
      assertEntitiesMergeUnlocked('2025-12-31', [
        { invoice_date: '2026-01-05', value_date: '2026-01-05', locked: true },
      ]),
    ).toThrow(/Cannot merge businesses/);
  });
});
