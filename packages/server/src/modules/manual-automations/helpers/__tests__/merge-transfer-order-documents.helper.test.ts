import { describe, expect, it } from 'vitest';
import {
  buildTransferOrderDocumentMergePlans,
  extractInvoiceReferences,
  type TransferOrderForDocumentMatch,
  type UnpaidDocumentForTransferMatch,
} from '../merge-transfer-order-documents.helper.js';

const SUPPLIER = 'supplier-business';

function order(overrides: Partial<TransferOrderForDocumentMatch> = {}): TransferOrderForDocumentMatch {
  return {
    order_id: 'order-1',
    charge_id: 'transfer-charge',
    business_id: SUPPLIER,
    amount: '1500.00',
    currency: 'EUR',
    reference: 'INV-0001',
    payment_details: null,
    ...overrides,
  };
}

function document(
  overrides: Partial<UnpaidDocumentForTransferMatch> = {},
): UnpaidDocumentForTransferMatch {
  return {
    id: 'document-1',
    charge_id: 'invoice-charge',
    serial_number: 'INV-0001',
    creditor_id: SUPPLIER,
    total_amount: 1500,
    currency_code: 'EUR',
    ...overrides,
  };
}

describe('extractInvoiceReferences', () => {
  it('keeps the words with digits, normalized', () => {
    expect(extractInvoiceReferences('Invoice inv-0001, #EX/2026/17 thanks')).toEqual(
      new Set(['INV0001', 'EX202617']),
    );
  });

  it('also keeps a long bare number without its leading zeros', () => {
    expect(extractInvoiceReferences('invoice 0042')).toEqual(new Set(['0042', '42']));
  });

  it('reads both the reference and the payment details', () => {
    expect(extractInvoiceReferences('EX-100', 'and EX-101')).toEqual(new Set(['EX100', 'EX101']));
  });

  it('finds nothing in text without numbers', () => {
    expect(extractInvoiceReferences('consulting services', null)).toEqual(new Set());
  });
});

describe('buildTransferOrderDocumentMergePlans', () => {
  it('merges the invoice a transfer names into the transfer charge', () => {
    expect(buildTransferOrderDocumentMergePlans([order()], [document()])).toEqual({
      plans: [
        { reference: 'INV-0001', baseChargeId: 'transfer-charge', chargeIdsToMerge: ['invoice-charge'] },
      ],
      skipped: [],
    });
  });

  it('matches a serial written differently in the payment details', () => {
    const { plans } = buildTransferOrderDocumentMergePlans(
      [order({ reference: 'services', payment_details: 'Payment for inv 0001' })],
      [document({ serial_number: '0001' })],
    );
    expect(plans).toHaveLength(1);
  });

  it('merges several invoices that add up to the transfer', () => {
    const { plans, skipped } = buildTransferOrderDocumentMergePlans(
      [order({ amount: 1500, reference: 'EX-100 EX-101' })],
      [
        document({ id: 'd1', charge_id: 'c1', serial_number: 'EX-100', total_amount: 1000 }),
        document({ id: 'd2', charge_id: 'c2', serial_number: 'EX-101', total_amount: 500 }),
      ],
    );
    expect(skipped).toEqual([]);
    expect(plans).toEqual([
      { reference: 'EX-100, EX-101', baseChargeId: 'transfer-charge', chargeIdsToMerge: ['c1', 'c2'] },
    ]);
  });

  it('counts an invoice and its receipt once', () => {
    const { plans } = buildTransferOrderDocumentMergePlans(
      [order()],
      [document({ id: 'invoice' }), document({ id: 'receipt' })],
    );
    expect(plans).toEqual([
      { reference: 'INV-0001', baseChargeId: 'transfer-charge', chargeIdsToMerge: ['invoice-charge'] },
    ]);
  });

  it('skips documents that do not add up to the amount sent', () => {
    const { plans, skipped } = buildTransferOrderDocumentMergePlans(
      [order()],
      [document({ total_amount: 1400 })],
    );
    expect(plans).toEqual([]);
    expect(skipped).toEqual([
      'Transfer naming INV-0001 was not matched: the documents total 1400.00 EUR, the transfer sent 1500.00',
    ]);
  });

  it('skips a document in another currency', () => {
    const { plans, skipped } = buildTransferOrderDocumentMergePlans(
      [order()],
      [document({ currency_code: 'USD' })],
    );
    expect(plans).toEqual([]);
    expect(skipped).toHaveLength(1);
  });

  it('ignores a document of another counterparty', () => {
    expect(
      buildTransferOrderDocumentMergePlans([order()], [document({ creditor_id: 'someone-else' })]),
    ).toEqual({ plans: [], skipped: [] });
  });

  it('takes a document of any issuer when the transaction has no counterparty yet', () => {
    const { plans } = buildTransferOrderDocumentMergePlans(
      [order({ business_id: null })],
      [document({ creditor_id: 'someone-else' })],
    );
    expect(plans).toHaveLength(1);
  });

  it('does not give one document to two transfers', () => {
    const { plans, skipped } = buildTransferOrderDocumentMergePlans(
      [order(), order({ order_id: 'order-2', charge_id: 'other-transfer-charge' })],
      [document()],
    );
    expect(plans).toEqual([]);
    expect(skipped).toHaveLength(2);
  });

  it('does nothing for a transfer that names no number', () => {
    expect(
      buildTransferOrderDocumentMergePlans([order({ reference: 'thanks' })], [document()]),
    ).toEqual({ plans: [], skipped: [] });
  });
});
