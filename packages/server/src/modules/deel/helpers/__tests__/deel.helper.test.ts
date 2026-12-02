import { describe, expect, it } from 'vitest';
import type { Invoice } from '../../../app-providers/deel/schemas.js';
import {
  getContractsFromPaymentBreakdowns,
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

describe('getContractsFromPaymentBreakdowns', () => {
  function match(fields: Partial<DeelInvoiceMatch>) {
    return {
      id: 'invoice-1',
      contract_id: 'contract-1',
      breakdown_contract_country: 'IL',
      breakdown_contract_start_date: '2024-01-01',
      breakdown_contract_type: 'pay_as_you_go_time_based',
      breakdown_contractor_email: 'worker@example.com',
      breakdown_contractor_employee_name: 'Worker',
      breakdown_contractor_unique_identifier: 'worker-1',
      ...fields,
    } as DeelInvoiceMatch;
  }

  it('collects one contract per contract ID', () => {
    const contracts = getContractsFromPaymentBreakdowns([match({}), match({ id: 'invoice-2' })]);
    expect([...contracts.keys()]).toEqual(['contract-1']);
  });

  it('shows both versions of an inconsistent contract and marks the differing fields', () => {
    expect(() =>
      getContractsFromPaymentBreakdowns([
        match({}),
        match({ id: 'invoice-2', breakdown_contractor_email: 'other@example.com' }),
      ]),
    ).toThrow(
      [
        'Inconsistent contract info for contract_id [contract-1]',
        'Current (from invoice [invoice-1]) → received (from invoice [invoice-2]):',
        '  contract_country: "IL"',
        '  contract_start_date: "2024-01-01"',
        '  contract_type: "pay_as_you_go_time_based"',
        '  contractor_email: "worker@example.com" → "other@example.com" (differs)',
        '  contractor_employee_name: "Worker"',
        '  contractor_unique_identifier: "worker-1"',
      ].join('\n'),
    );
  });
});
