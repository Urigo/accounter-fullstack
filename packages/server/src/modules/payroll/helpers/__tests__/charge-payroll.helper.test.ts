import { describe, expect, it } from 'vitest';
import { payrollMonthOfTransactions } from '../charge-payroll.helper.js';

describe('payrollMonthOfTransactions', () => {
  it('is the month before the earliest payment that is not a fee', () => {
    expect(
      payrollMonthOfTransactions([
        { event_date: '2026-11-11', is_fee: false },
        { event_date: '2026-10-31', is_fee: true },
        { event_date: '2026-11-08', is_fee: false },
      ]),
    ).toBe('2026-10');
  });

  it('turns January payments into the previous December', () => {
    expect(payrollMonthOfTransactions([{ event_date: new Date('2027-01-07T00:00:00Z') }])).toBe(
      '2026-12',
    );
  });

  it('is null without payments', () => {
    expect(payrollMonthOfTransactions([{ event_date: '2026-11-08', is_fee: true }])).toBeNull();
  });
});
