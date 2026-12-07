import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { DeelClientProvider } from '../../../app-providers/deel/deel-client.provider.js';
import type { Invoice, PaymentReceipts } from '../../../app-providers/deel/schemas.js';
import { DeelInvoicesProvider } from '../../providers/deel-invoices.provider.js';
import {
  convertMatchToDeelInvoiceRecord,
  fetchReceipts,
  getChargeMatchesForPayments,
  getContractsFromPaymentBreakdowns,
  getReceiptContractIds,
  matchInvoicesWithPayments,
  type DecoratedPaymentBreakdown,
  type DeelInvoiceMatch,
} from '../deel.helper.js';

const invoice = { id: 'invoice-1', currency: 'GBP', amount: '120.00' } as Invoice;

function breakdown(fields: Partial<DecoratedPaymentBreakdown>) {
  return {
    invoice_id: 'invoice-1',
    receipt_id: 'receipt-1',
    payment_currency: 'USD',
    total_payment_currency: '150.00',
    ...fields,
  } as DecoratedPaymentBreakdown;
}

describe('matchInvoicesWithPayments', () => {
  it("keeps the breakdown's payment currency and amount", async () => {
    const { matches } = await matchInvoicesWithPayments([invoice], [breakdown({})]);
    expect(matches[0]).toMatchObject({
      breakdown_payment_currency: 'USD',
      breakdown_total_payment_currency: '150.00',
    });
  });

  it("falls back to the invoice's currency and amount for a zero-amount invoice whose breakdown has no payment currency", async () => {
    const { matches } = await matchInvoicesWithPayments(
      [{ ...invoice, amount: '0.00' }],
      [breakdown({ payment_currency: '', total_payment_currency: '' })],
    );
    expect(matches[0]).toMatchObject({
      breakdown_payment_currency: 'GBP',
      breakdown_total_payment_currency: '0.00',
    });
  });

  it('fails for a non-zero invoice whose breakdown has no payment currency', async () => {
    await expect(
      matchInvoicesWithPayments(
        [invoice],
        [breakdown({ payment_currency: '', total_payment_currency: '' })],
      ),
    ).rejects.toThrow('Deel payment breakdown for invoice invoice-1 has no payment currency');
  });
});

function match(fields: Partial<DeelInvoiceMatch>) {
  return {
    id: 'invoice-1',
    contract_id: 'contract-1',
    breakdown_contract_country: 'IL',
    breakdown_contract_start_date: '2024-01-01',
    breakdown_contract_type: 'ongoing_time_based',
    breakdown_contractor_email: 'worker@example.com',
    breakdown_contractor_employee_name: 'Worker',
    breakdown_contractor_unique_identifier: 'worker-1',
    ...fields,
  } as DeelInvoiceMatch;
}

/** A Deel fee row on a worker's contract: placeholder name, blank contractor fields */
const feeRow = match({
  id: 'fee-invoice',
  breakdown_contract_country: '',
  breakdown_contract_start_date: '',
  breakdown_contract_type: 'ic_contract_fees',
  breakdown_contractor_email: '',
  breakdown_contractor_employee_name: 'IC contract fees - (contract-1)',
  breakdown_contractor_unique_identifier: '',
});

describe('getContractsFromPaymentBreakdowns', () => {
  it('collects one contract per contract ID', () => {
    const contracts = getContractsFromPaymentBreakdowns([match({}), match({ id: 'invoice-2' })]);
    expect([...contracts.keys()]).toEqual(['contract-1']);
  });

  it.each([
    ['before', () => [feeRow, match({})]],
    ['after', () => [match({}), feeRow]],
  ])("takes the worker's details, not a fee row's, when the fee row comes %s", (_, rows) => {
    const contracts = getContractsFromPaymentBreakdowns(rows());
    expect(contracts.get('contract-1')).toEqual({
      contract_start_date: '2024-01-01',
      contractor_employee_name: 'Worker',
      contractor_unique_identifier: 'worker-1',
    });
  });

  it('does not collect a contract that only has fee rows', () => {
    expect(getContractsFromPaymentBreakdowns([feeRow]).size).toBe(0);
  });

  it('ignores differences in details it does not store', () => {
    expect(() =>
      getContractsFromPaymentBreakdowns([
        match({}),
        match({
          id: 'invoice-2',
          breakdown_contract_country: 'PL',
          breakdown_contract_type: 'pay_as_you_go_time_based',
          breakdown_contractor_email: 'other@example.com',
        }),
      ]),
    ).not.toThrow();
  });

  it('shows both versions of an inconsistent contract and marks the differing fields', () => {
    expect(() =>
      getContractsFromPaymentBreakdowns([
        match({}),
        match({ id: 'invoice-2', breakdown_contractor_employee_name: 'Renamed Worker' }),
      ]),
    ).toThrow(
      [
        'Inconsistent contract info for contract_id [contract-1]',
        'Current (from invoice [invoice-1]) → received (from invoice [invoice-2]):',
        '  contract_start_date: "2024-01-01"',
        '  contractor_employee_name: "Worker" → "Renamed Worker" (differs)',
        '  contractor_unique_identifier: "worker-1"',
      ].join('\n'),
    );
  });
});

describe('convertMatchToDeelInvoiceRecord', () => {
  it("does not link an IC contract fee to the worker's contract", () => {
    expect(convertMatchToDeelInvoiceRecord(feeRow, 'document-1').contractId).toBeNull();
  });

  it("links a worker's invoice to their contract", () => {
    expect(convertMatchToDeelInvoiceRecord(match({}), 'document-1').contractId).toBe('contract-1');
  });

  it('keeps the Deel fee, VAT total and recipient legal entity Deel sends', () => {
    const record = convertMatchToDeelInvoiceRecord(
      match({
        deel_fee: '12.50',
        vat_total: '21.00',
        recipient_legal_entity_id: '00000000-0000-4000-8000-000000000001',
      }),
      'document-1',
    );
    expect(record).toMatchObject({
      deelFee: '12.50',
      vatTotal: '21.00',
      recipientLegalEntityId: '00000000-0000-4000-8000-000000000001',
    });
  });

  it('stores a missing Deel fee as 0 and a missing recipient legal entity as null', () => {
    const record = convertMatchToDeelInvoiceRecord(
      match({ deel_fee: null, vat_total: null, recipient_legal_entity_id: undefined }),
      'document-1',
    );
    expect(record).toMatchObject({
      deelFee: '0.00',
      vatTotal: null,
      recipientLegalEntityId: null,
    });
  });
});

describe('getReceiptContractIds', () => {
  it("collects each worker contract a receipt paid, once, without Deel's fees", () => {
    const matches = [
      match({ id: 'a', contract_id: 'contract-1', breakdown_receipt_id: 'r-1' }),
      match({ id: 'b', contract_id: 'contract-2', breakdown_receipt_id: 'r-1' }),
      match({ id: 'c', contract_id: 'contract-1', breakdown_receipt_id: 'r-1' }),
      match({ id: 'd', contract_id: null, breakdown_receipt_id: 'r-1' }),
      match({ id: 'e', contract_id: 'contract-3', breakdown_receipt_id: 'r-2' }),
      { ...feeRow, contract_id: 'contract-4', breakdown_receipt_id: 'r-1' },
    ];

    expect(getReceiptContractIds(matches, 'r-1')).toEqual(['contract-1', 'contract-2']);
    expect(getReceiptContractIds(matches, 'r-3')).toEqual([]);
  });
});

describe('getChargeMatchesForPayments', () => {
  it("maps a charged receipt's invoices through its breakdown and lists the receipts without a charge", async () => {
    const receipts = [
      { id: 'r-old', status: 'paid' },
      { id: 'r-new', status: 'paid' },
    ] as PaymentReceipts[];
    const breakdowns = [
      { invoice_id: 'invoice-a', receipt_id: 'r-old' },
      { invoice_id: 'invoice-b', receipt_id: 'r-new' },
    ] as DecoratedPaymentBreakdown[];
    const invoicesProvider = {
      getReceiptToCharge: async () => new Map([['r-old', 'charge-1']]),
    };
    const injector = {
      get: (token: unknown) => (token === DeelInvoicesProvider ? invoicesProvider : undefined),
    } as unknown as Injector;

    const { invoiceChargeMap, newReceipts } = await getChargeMatchesForPayments(
      injector,
      receipts,
      breakdowns,
    );

    expect([...invoiceChargeMap]).toEqual([['invoice-a', 'charge-1']]);
    expect(newReceipts.map(r => r.id)).toEqual(['r-new']);
  });
});

describe('fetchReceipts', () => {
  const receipt = (id: string, status: string) => ({ id, status }) as PaymentReceipts;

  it('skips receipts that are not paid yet', async () => {
    const deelClient = {
      getPaymentReceipts: async () => [
        receipt('r-paid', 'paid'),
        receipt('r-processing', 'processing'),
        receipt('r-unknown', 'some_new_status'),
      ],
    };
    const injector = {
      get: (token: unknown) => (token === DeelClientProvider ? deelClient : undefined),
    } as unknown as Injector;

    const receipts = await fetchReceipts(injector);

    expect(receipts.map(r => r.id)).toEqual(['r-paid']);
  });
});
