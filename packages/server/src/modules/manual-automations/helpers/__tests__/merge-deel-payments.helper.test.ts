import { describe, expect, it } from 'vitest';
import {
  buildDeelPaymentMergePlans,
  buildDeelReceiptCandidate,
  DEEL_PAYMENT_MATCH_WINDOW,
  getDeelPaymentMatchRanges,
  isDeelPaymentMatch,
  toCents,
  toDeelTransferCandidate,
  type DeelReceiptCandidate,
  type DeelTransferCandidate,
} from '../merge-deel-payments.helper.js';

const DEEL_BUSINESS = 'deel-business';
const OWNER = 'owner-business';

function receipt(overrides: Partial<DeelReceiptCandidate> = {}): DeelReceiptCandidate {
  return {
    chargeId: 'receipt-charge-1',
    paymentId: 'payment-1',
    currency: 'USD',
    totalCents: 123_456,
    date: '2026-03-10',
    ...overrides,
  };
}

function transfer(overrides: Partial<DeelTransferCandidate> = {}): DeelTransferCandidate {
  return {
    chargeId: 'transfer-charge-1',
    transactionId: 'transaction-1',
    currency: 'USD',
    amountCents: -123_456,
    date: '2026-03-12',
    ...overrides,
  };
}

describe('isDeelPaymentMatch', () => {
  it('matches a transfer of the same currency and amount, dated within the window', () => {
    expect(isDeelPaymentMatch(receipt(), transfer())).toBe(true);
  });

  it('does not match a transfer in another currency', () => {
    expect(isDeelPaymentMatch(receipt(), transfer({ currency: 'EUR' }))).toBe(false);
  });

  it('does not match an amount off by a cent, in either direction', () => {
    expect(isDeelPaymentMatch(receipt(), transfer({ amountCents: -123_455 }))).toBe(false);
    expect(isDeelPaymentMatch(receipt(), transfer({ amountCents: -123_457 }))).toBe(false);
  });

  it('matches a transfer sent a few days before the receipt was marked paid', () => {
    // the receipt was paid on 2026-03-10
    expect(isDeelPaymentMatch(receipt(), transfer({ date: '2026-03-07' }))).toBe(true);
    expect(isDeelPaymentMatch(receipt(), transfer({ date: '2026-03-10' }))).toBe(true);
  });

  it('includes both ends of the window, a week either side of the paid date', () => {
    expect(isDeelPaymentMatch(receipt(), transfer({ date: '2026-03-03' }))).toBe(true);
    expect(isDeelPaymentMatch(receipt(), transfer({ date: '2026-03-17' }))).toBe(true);
  });

  it('does not match a transfer dated 8 days before or after the paid date', () => {
    expect(isDeelPaymentMatch(receipt(), transfer({ date: '2026-03-02' }))).toBe(false);
    expect(isDeelPaymentMatch(receipt(), transfer({ date: '2026-03-18' }))).toBe(false);
  });

  it('takes the window as a parameter', () => {
    const window = { minDaysAfter: 0, maxDaysAfter: 2 };
    expect(isDeelPaymentMatch(receipt(), transfer({ date: '2026-03-09' }), window)).toBe(false);
    expect(isDeelPaymentMatch(receipt(), transfer({ date: '2026-03-12' }), window)).toBe(true);
    expect(isDeelPaymentMatch(receipt(), transfer({ date: '2026-03-13' }), window)).toBe(false);
    expect(DEEL_PAYMENT_MATCH_WINDOW).toEqual({ minDaysAfter: -7, maxDaysAfter: 7 });
  });
});

describe('getDeelPaymentMatchRanges', () => {
  it('loads transfers from a week before the earliest paid date to a week after the latest', () => {
    expect(
      getDeelPaymentMatchRanges([receipt({ date: '2026-03-10' }), receipt({ date: '2026-03-12' })]),
    ).toEqual([{ from: '2026-03-03', to: '2026-03-19' }]);
  });

  it('joins overlapping and adjacent windows, and keeps distant ones apart', () => {
    // a window of its own, so the cases below do not depend on the default
    const window = { minDaysAfter: 0, maxDaysAfter: 7 };
    const ranges = getDeelPaymentMatchRanges(
      [
        receipt({ date: '2026-03-10' }),
        receipt({ date: '2025-01-05' }),
        // overlaps the window of 2026-03-10, which ends on 2026-03-17
        receipt({ date: '2026-03-14' }),
        // starts the day after the joined window ends (2026-03-21)
        receipt({ date: '2026-03-22' }),
        receipt({ date: '2026-04-10' }),
      ],
      window,
    );

    expect(ranges).toEqual([
      { from: '2025-01-05', to: '2025-01-12' },
      { from: '2026-03-10', to: '2026-03-29' },
      { from: '2026-04-10', to: '2026-04-17' },
    ]);
  });
});

describe('buildDeelPaymentMergePlans', () => {
  it('merges the one transfer that matches a receipt into the receipt charge', () => {
    const { plans, skipped } = buildDeelPaymentMergePlans(
      [receipt()],
      [transfer(), transfer({ chargeId: 'other-transfer', amountCents: -99_00 })],
    );

    expect(plans).toEqual([
      {
        reference: 'payment-1',
        baseChargeId: 'receipt-charge-1',
        chargeIdsToMerge: ['transfer-charge-1'],
      },
    ]);
    expect(skipped).toEqual([]);
  });

  it('merges each receipt with its own transfer', () => {
    const { plans } = buildDeelPaymentMergePlans(
      [
        receipt(),
        receipt({ chargeId: 'receipt-charge-2', paymentId: 'payment-2', totalCents: 50_000 }),
      ],
      [transfer(), transfer({ chargeId: 'transfer-charge-2', amountCents: -50_000 })],
    );

    expect(plans.map(plan => [plan.baseChargeId, plan.chargeIdsToMerge])).toEqual([
      ['receipt-charge-1', ['transfer-charge-1']],
      ['receipt-charge-2', ['transfer-charge-2']],
    ]);
  });

  it('skips and reports a receipt that two transfers match', () => {
    const { plans, skipped } = buildDeelPaymentMergePlans(
      [receipt()],
      [transfer(), transfer({ chargeId: 'transfer-charge-2', date: '2026-03-14' })],
    );

    expect(plans).toEqual([]);
    expect(skipped).toEqual([
      'Skipping Deel payment "payment-1" (charge ID=receipt-charge-1): 2 bank transfers match it (charge IDs transfer-charge-1, transfer-charge-2); merge the right one by hand',
    ]);
  });

  it('skips and reports two receipts that the same transfer matches', () => {
    const { plans, skipped } = buildDeelPaymentMergePlans(
      [receipt(), receipt({ chargeId: 'receipt-charge-2', paymentId: 'payment-2' })],
      [transfer()],
    );

    expect(plans).toEqual([]);
    expect(skipped).toEqual([
      'Skipping Deel payment "payment-1" (charge ID=receipt-charge-1): its bank transfer (charge ID=transfer-charge-1) also matches 1 other Deel payment; merge it by hand',
      'Skipping Deel payment "payment-2" (charge ID=receipt-charge-2): its bank transfer (charge ID=transfer-charge-1) also matches 1 other Deel payment; merge it by hand',
    ]);
  });

  it('leaves a receipt that no transfer matches alone', () => {
    const { plans, skipped } = buildDeelPaymentMergePlans(
      [receipt()],
      [
        transfer({ currency: 'EUR' }),
        transfer({ chargeId: 'transfer-charge-2', amountCents: -123_455 }),
        transfer({ chargeId: 'transfer-charge-3', date: '2026-03-18' }),
        transfer({ chargeId: 'transfer-charge-4', date: '2026-03-02' }),
      ],
    );

    expect(plans).toEqual([]);
    expect(skipped).toEqual([]);
  });
});

describe('buildDeelReceiptCandidate', () => {
  function document(id: string, overrides: Partial<Parameters<typeof buildDeelReceiptCandidate>[1][number]> = {}) {
    return {
      id,
      type: 'INVOICE' as const,
      creditor_id: DEEL_BUSINESS,
      debtor_id: OWNER,
      ...overrides,
    };
  }

  function record(
    documentId: string,
    overrides: Partial<Parameters<typeof buildDeelReceiptCandidate>[2][number]> = {},
  ) {
    return {
      document_id: documentId,
      payment_id: 'payment-1',
      payment_currency: 'USD' as const,
      total_payment_currency: '600.25',
      paid_at: new Date('2026-03-10T21:30:00.000Z'),
      status: 'paid',
      ...overrides,
    };
  }

  it('sums the invoice records of the receipt in the payment currency', () => {
    const candidate = buildDeelReceiptCandidate(
      'receipt-charge-1',
      [document('doc-1'), document('doc-2')],
      [
        record('doc-1'),
        record('doc-2', {
          total_payment_currency: '634.31',
          paid_at: new Date('2026-03-11T08:00:00.000Z'),
        }),
      ],
      DEEL_BUSINESS,
    );

    expect(candidate).toEqual({
      chargeId: 'receipt-charge-1',
      paymentId: 'payment-1',
      currency: 'USD',
      totalCents: 123_456,
      // the earliest paid date, as a UTC day
      date: '2026-03-10',
    });
  });

  it("leaves a zero-amount record's currency out", () => {
    const candidate = buildDeelReceiptCandidate(
      'receipt-charge-1',
      [document('doc-1'), document('doc-2')],
      [record('doc-1'), record('doc-2', { payment_currency: 'EUR', total_payment_currency: '0.00' })],
      DEEL_BUSINESS,
    );

    expect(candidate).toMatchObject({ currency: 'USD', totalCents: 60_025 });
  });

  it('ignores documents that are not Deel invoices', () => {
    const candidate = buildDeelReceiptCandidate(
      'receipt-charge-1',
      [document('doc-1'), document('doc-2', { type: 'RECEIPT' }), document('doc-3', { creditor_id: 'someone-else' })],
      [record('doc-1')],
      DEEL_BUSINESS,
    );

    expect(candidate?.totalCents).toBe(60_025);
  });

  it('is not a receipt without Deel invoice records', () => {
    expect(
      buildDeelReceiptCandidate('receipt-charge-1', [document('doc-1')], [], DEEL_BUSINESS),
    ).toBeNull();
  });

  it('is not a receipt when a Deel invoice document has no record', () => {
    expect(
      buildDeelReceiptCandidate(
        'receipt-charge-1',
        [document('doc-1'), document('doc-2')],
        [record('doc-1')],
        DEEL_BUSINESS,
      ),
    ).toBeNull();
  });

  it.each([
    ['records of two payments', [record('doc-1'), record('doc-2', { payment_id: 'payment-2' })]],
    ['two payment currencies', [record('doc-1'), record('doc-2', { payment_currency: 'EUR' })]],
    ['a refunded invoice', [record('doc-1'), record('doc-2', { status: 'refunded' })]],
    ['no payment', [record('doc-1', { payment_id: '' }), record('doc-2', { payment_id: '' })]],
  ])('is not a receipt with %s', (_, records) => {
    expect(
      buildDeelReceiptCandidate(
        'receipt-charge-1',
        [document('doc-1'), document('doc-2')],
        records,
        DEEL_BUSINESS,
      ),
    ).toBeNull();
  });
});

describe('toDeelTransferCandidate', () => {
  const transaction = {
    id: 'transaction-1',
    charge_id: 'transfer-charge-1',
    currency: 'USD' as const,
    amount: '-1234.56',
    event_date: '2026-03-12' as const,
  };

  it('describes an outgoing transaction, in cents', () => {
    expect(toDeelTransferCandidate(transaction)).toEqual(transfer());
  });

  it('skips incoming transactions', () => {
    expect(toDeelTransferCandidate({ ...transaction, amount: '1234.56' })).toBeNull();
  });
});

describe('toCents', () => {
  it('rounds to whole cents', () => {
    expect(toCents('1234.56')).toBe(123_456);
    expect(toCents('0.29')).toBe(29);
    expect(toCents('not a number')).toBeNull();
  });
});
