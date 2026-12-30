import { describe, expect, it } from 'vitest';
import { fundPaymentsOf, type FundTransaction } from '../fund-payments.helper.js';

const FUND = 'fund';
const OTHER_FUND = 'other-fund';
const ALL_FUNDS = 'all-funds';

const transaction = (overrides: Partial<FundTransaction>): FundTransaction => ({
  business_id: FUND,
  amount: '-1000',
  event_date: '2026-02-08',
  debit_date: '2026-02-09',
  source_reference: '700100200',
  is_fee: false,
  ...overrides,
});

describe('fundPaymentsOf', () => {
  it('finds the transfer to the fund, by the day it was debited', () => {
    const payment = fundPaymentsOf([transaction({})], null);
    expect(payment(FUND)).toEqual({ date: '2026-02-09', reference: '700100200' });
    expect(payment(OTHER_FUND)).toBeNull();
  });

  it('falls back to the one transfer to all the funds', () => {
    const payment = fundPaymentsOf(
      [
        transaction({}),
        transaction({ business_id: ALL_FUNDS, debit_date: null, source_reference: ' 300400500 ' }),
      ],
      ALL_FUNDS,
    );
    expect(payment(FUND)?.reference).toBe('700100200');
    expect(payment(OTHER_FUND)).toEqual({ date: '2026-02-08', reference: '300400500' });
  });

  it('passes over bank fees, money that came back, and payments to nobody known', () => {
    const payment = fundPaymentsOf(
      [
        transaction({ is_fee: true, amount: '-7' }),
        transaction({ amount: '1000' }),
        transaction({ business_id: null }),
      ],
      null,
    );
    expect(payment(FUND)).toBeNull();
  });

  it('gives the day of a transfer that has no reference', () => {
    const payment = fundPaymentsOf([transaction({ source_reference: '' })], null);
    expect(payment(FUND)).toEqual({ date: '2026-02-09', reference: null });
  });
});
