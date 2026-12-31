import { describe, expect, it } from 'vitest';
import type { IGetInvoicePaymentCandidatesResult } from '../../types.js';
import { buildInvoicePaymentMergePlans } from '../merge-invoice-payments.helper.js';

function candidate(
  payment: string,
  invoiceCharge: string,
  overrides: Partial<IGetInvoicePaymentCandidatesResult> = {},
): IGetInvoicePaymentCandidatesResult {
  return {
    id: payment,
    charge_id: `charge-${payment}`,
    business_id: null,
    currency: 'USD',
    event_date: '2024-03-04',
    amount: '1500.00',
    source_description: 'Payment from ACME | 10234',
    invoice_number: '10234',
    invoice_charge_id: invoiceCharge,
    customer_id: 'customer',
    ...overrides,
  };
}

describe('buildInvoicePaymentMergePlans', () => {
  it("merges a payment into its invoice's charge, with the customer as counterparty", () => {
    expect(buildInvoicePaymentMergePlans([candidate('p1', 'invoice')])).toEqual({
      plans: [
        {
          reference: '10234',
          baseChargeId: 'invoice',
          chargeIdsToMerge: ['charge-p1'],
          counterparties: [{ transactionId: 'p1', businessId: 'customer' }],
        },
      ],
      skipped: [],
    });
  });

  it('keeps a counterparty that is set already', () => {
    const { plans } = buildInvoicePaymentMergePlans([
      candidate('p1', 'invoice', { business_id: 'customer' }),
    ]);

    expect(plans[0]?.counterparties).toEqual([]);
  });

  it('reports a payment that fits several invoices, and an invoice that several payments name', () => {
    const severalInvoices = buildInvoicePaymentMergePlans([
      candidate('p1', 'invoice-a'),
      candidate('p1', 'invoice-b', { invoice_number: '10235' }),
    ]);
    const severalPayments = buildInvoicePaymentMergePlans([
      candidate('p1', 'invoice'),
      candidate('p2', 'invoice'),
    ]);

    expect(severalInvoices.plans).toEqual([]);
    expect(severalInvoices.skipped).toHaveLength(1);
    expect(severalPayments.plans).toEqual([]);
    expect(severalPayments.skipped).toHaveLength(2);
  });

  it('merges a payment into an invoice charge with locked records', () => {
    const { plans } = buildInvoicePaymentMergePlans([candidate('p1', 'invoice')], new Set(['invoice']));

    expect(plans).toMatchObject([{ baseChargeId: 'invoice', chargeIdsToMerge: ['charge-p1'] }]);
  });

  it('leaves out a payment whose charge has locked records, but still counts it as a fit', () => {
    const frozen = new Set(['charge-p1']);

    expect(buildInvoicePaymentMergePlans([candidate('p1', 'invoice')], frozen)).toEqual({
      plans: [],
      skipped: [],
    });
    const several = buildInvoicePaymentMergePlans(
      [candidate('p1', 'invoice'), candidate('p2', 'invoice')],
      frozen,
    );
    expect(several.plans).toEqual([]);
    expect(several.skipped).toHaveLength(1);
  });
});
