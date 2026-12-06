import { describe, expect, it } from 'vitest';
import {
  DEEL_PAYMENT_METHOD_TYPES,
  retrieveInvoicesSchema,
  retrievePaymentBreakdownSchema,
  retrievePaymentReceiptsSchema,
} from '../schemas.js';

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
          label: 'Payment',
          paid_at: '2026-01-02T00:00:00.000Z',
          payment_currency: 'USD',
          payment_method: { type: 'bank_transfer' },
          prepaid_billing_credits_used: unusedFunds,
          total: '100.00',
          total_due: '100.00',
          status: 'paid',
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

  it('accepts a receipt with only the fields the sync keys on, as the docs make all optional', () => {
    const parsed = retrievePaymentReceiptsSchema.parse({
      data: { rows: [{ id: 'payment-1', status: 'paid' }] },
    });
    expect(parsed.data.rows).toEqual([{ id: 'payment-1', status: 'paid' }]);
    expect(parsed.data.next_cursor).toBeUndefined();
  });

  it('requires the id and status the sync keys on', () => {
    expect(() =>
      retrievePaymentReceiptsSchema.parse({ data: { rows: [{ status: 'paid' }] } }),
    ).toThrow();
    expect(() =>
      retrievePaymentReceiptsSchema.parse({ data: { rows: [{ id: 'payment-1' }] } }),
    ).toThrow();
  });

  it('drops fields it does not list, such as the invoices and workers older versions sent', () => {
    const parsed = retrievePaymentReceiptsSchema.parse(
      payload({
        invoices: [{ id: 'invoice-1' }],
        workers: [{ id: 'worker-1', contract_id: 'contract-1', picUrl: null }],
        some_new_field: 'value',
      }),
    );
    expect(parsed.data.rows[0]).not.toHaveProperty('invoices');
    expect(parsed.data.rows[0]).not.toHaveProperty('workers');
    expect(parsed.data.rows[0]).not.toHaveProperty('some_new_field');
  });

  it('accepts a stablecoin payment currency', () => {
    const parsed = retrievePaymentReceiptsSchema.parse(
      payload({
        payment_currency: 'USDC',
        general_funds_used: {
          amount: '50.00',
          original_amount: '50.00',
          original_currency: 'USDC',
        },
      }),
    );
    expect(parsed.data.rows[0].payment_currency).toBe('USDC');
  });
});

function invoicesPayload(row: Record<string, unknown> = {}) {
  return {
    data: [
      {
        id: 'invoice-1',
        amount: '100.00',
        billing_type: 'WORK',
        contract_id: 'contract-1',
        created_at: '2026-01-01T00:00:00.000Z',
        currency: 'USD',
        deel_fee: '0.00',
        document_type: 'INVOICE',
        due_date: '2026-01-10T00:00:00.000Z',
        is_overdue: false,
        issued_at: '2026-01-01T00:00:00.000Z',
        label: 'INV-1',
        paid_at: '2026-01-05T00:00:00.000Z',
        status: 'paid',
        total: '100.00',
        vat_id: '',
        vat_percentage: '',
        vat_total: '0.00',
        recipient_legal_entity_id: '00000000-0000-4000-8000-000000000001',
        ...row,
      },
    ],
    page: { total_rows: 1, items_per_page: 50, offset: 0 },
  };
}

describe('retrieveInvoicesSchema', () => {
  it.each(['12.50', '0.00', null, undefined])('accepts the Deel fee %j', deelFee => {
    const parsed = retrieveInvoicesSchema.parse(invoicesPayload({ deel_fee: deelFee }));
    expect(parsed.data[0].deel_fee).toBe(deelFee);
  });

  it.each(['21.00', '0.00', null])('accepts the VAT total %j', vatTotal => {
    const parsed = retrieveInvoicesSchema.parse(invoicesPayload({ vat_total: vatTotal }));
    expect(parsed.data[0].vat_total).toBe(vatTotal);
  });

  it.each(['00000000-0000-4000-8000-000000000002', undefined])(
    'accepts the recipient legal entity %j',
    recipient => {
      const parsed = retrieveInvoicesSchema.parse(
        invoicesPayload({ recipient_legal_entity_id: recipient }),
      );
      expect(parsed.data[0].recipient_legal_entity_id).toBe(recipient);
    },
  );

  it('rejects a recipient legal entity that cannot be stored as a UUID', () => {
    expect(() =>
      retrieveInvoicesSchema.parse(invoicesPayload({ recipient_legal_entity_id: 'entity-1' })),
    ).toThrow();
  });

  it('accepts the credited status', () => {
    const parsed = retrieveInvoicesSchema.parse(invoicesPayload({ status: 'credited' }));
    expect(parsed.data[0].status).toBe('credited');
  });

  it('accepts a null VAT id and percentage', () => {
    const parsed = retrieveInvoicesSchema.parse(
      invoicesPayload({ vat_id: null, vat_percentage: null }),
    );
    expect(parsed.data[0]).toMatchObject({ vat_id: null, vat_percentage: null });
  });

  it('accepts the page cursor and drops fields it does not list', () => {
    const payload = invoicesPayload({ some_new_field: 'value' });
    const parsed = retrieveInvoicesSchema.parse({
      ...payload,
      page: { ...payload.page, cursor: 'cursor-1', items_per_page: 250 },
    });
    expect(parsed.page.cursor).toBe('cursor-1');
    expect(parsed.data[0]).not.toHaveProperty('some_new_field');
  });
});

function breakdownPayload(row: Record<string, unknown> = {}) {
  return {
    data: [
      {
        adjustment: '0.00',
        approve_date: '',
        approvers: '',
        bonus: '0.00',
        commissions: '0.00',
        contract_country: 'US',
        contract_id: null,
        contract_start_date: '',
        contract_type: 'ongoing_time_based',
        contractor_email: 'worker@example.com',
        contractor_employee_name: 'Sample Worker',
        contractor_pic_url: null,
        contractor_unique_identifier: '',
        currency: 'USD',
        date: '2026-01-01T00:00:00.000Z',
        deductions: '0.00',
        expenses: '0.00',
        frequency: 'monthly',
        general_ledger_account: '',
        group_id: '',
        invoice_id: 'invoice-1',
        others: '0.00',
        overtime: '0.00',
        payment_currency: 'USD',
        payment_date: '2026-01-02T00:00:00.000Z',
        pro_rata: '0.00',
        processing_fee: '0.00',
        work: '100.00',
        total: '100.00',
        total_payment_currency: '100.00',
        ...row,
      },
    ],
  };
}

describe('retrievePaymentBreakdownSchema', () => {
  it('accepts non-zero adjustments, bonuses, commissions, deductions and overtime', () => {
    const amounts = {
      adjustment: '-10.00',
      bonus: '250.00',
      commissions: '35.50',
      deductions: '12.00',
      overtime: '80.00',
    };
    const parsed = retrievePaymentBreakdownSchema.parse(breakdownPayload(amounts));
    expect(parsed.data[0]).toMatchObject(amounts);
  });

  it('accepts a contract id and an avatar URL', () => {
    const parsed = retrievePaymentBreakdownSchema.parse(
      breakdownPayload({
        contract_id: 'contract-1',
        contractor_pic_url: 'https://example.com/avatar.png',
      }),
    );
    expect(parsed.data[0]).toMatchObject({
      contract_id: 'contract-1',
      contractor_pic_url: 'https://example.com/avatar.png',
    });
  });

  it('reads a null contract type as no contract type', () => {
    const parsed = retrievePaymentBreakdownSchema.parse(breakdownPayload({ contract_type: null }));
    expect(parsed.data[0].contract_type).toBe('');
  });

  it('drops fields it does not list', () => {
    const parsed = retrievePaymentBreakdownSchema.parse(
      breakdownPayload({ some_new_field: 'value' }),
    );
    expect(parsed.data[0]).not.toHaveProperty('some_new_field');
  });
});
