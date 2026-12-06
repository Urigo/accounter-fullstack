import { describe, expect, it } from 'vitest';
import { DEEL_PAYMENT_METHOD_TYPES, retrievePaymentReceiptsSchema } from '../schemas.js';

const unusedFunds = { amount: '0.00', original_amount: null, original_currency: null };

function payload(row: Record<string, unknown> = {}) {
  return {
    data: {
      rows: [
        {
          id: 'payment-1',
          created_at: '2026-01-01T00:00:00.000Z',
          deel_granted_credits_used: unusedFunds,
          eor_early_invoicing_funds_used: unusedFunds,
          general_funds_used: unusedFunds,
          invoices: [{ id: 'invoice-1' }],
          label: 'Payment',
          paid_at: '2026-01-02T00:00:00.000Z',
          payment_currency: 'USD',
          payment_method: { type: 'bank_transfer' },
          prepaid_billing_credits_used: unusedFunds,
          total: '100.00',
          total_due: '100.00',
          status: 'paid',
          workers: [{ id: 'worker-1', contract_id: 'contract-1', picUrl: null }],
          timezone: null,
          deel_reference: null,
          ...row,
        },
      ],
      total: 1,
      next_cursor: null,
      has_more: false,
      total_count: 1,
    },
  };
}

describe('retrievePaymentReceiptsSchema', () => {
  it('parses a payment with known values', () => {
    expect(() => retrievePaymentReceiptsSchema.parse(payload())).not.toThrow();
  });

  it('accepts the dbc_credits payment method', () => {
    const parsed = retrievePaymentReceiptsSchema.parse(
      payload({ payment_method: { type: 'dbc_credits' } }),
    );
    expect(parsed.data.rows[0].payment_method?.type).toBe('dbc_credits');
  });

  it.each(DEEL_PAYMENT_METHOD_TYPES)('accepts the documented payment method %s', type => {
    const parsed = retrievePaymentReceiptsSchema.parse(payload({ payment_method: { type } }));
    expect(parsed.data.rows[0].payment_method?.type).toBe(type);
  });

  it('accepts the payment methods that used to fail the sync', () => {
    for (const type of ['early_invoice_credits', 'wallet_balance']) {
      expect(() =>
        retrievePaymentReceiptsSchema.parse(payload({ payment_method: { type } })),
      ).not.toThrow();
    }
  });

  it('keeps an unknown payment method type instead of failing', () => {
    const parsed = retrievePaymentReceiptsSchema.parse(
      payload({ payment_method: { type: 'some_new_method' } }),
    );
    expect(parsed.data.rows[0].payment_method?.type).toBe('some_new_method');
  });

  it.each(['paid', 'processing', 'some_new_status'])('accepts the payment status %s', status => {
    const parsed = retrievePaymentReceiptsSchema.parse(payload({ status }));
    expect(parsed.data.rows[0].status).toBe(status);
  });

  it.each([
    [true, true],
    ['true', true],
    [false, false],
    ['false', false],
  ])('reads has_more %j as %j', (raw, expected) => {
    const page = payload();
    const parsed = retrievePaymentReceiptsSchema.parse({
      data: { ...page.data, has_more: raw },
    });
    expect(parsed.data.has_more).toBe(expected);
  });

  it('accepts a worker without an id', () => {
    const parsed = retrievePaymentReceiptsSchema.parse(
      payload({ workers: [{ id: null, contract_id: 'contract-1', picUrl: null }] }),
    );
    expect(parsed.data.rows[0].workers?.[0].id).toBeNull();
  });
});
