import { describe, expect, it } from 'vitest';
import { extractInvoiceNumbers, matchCustomerByInvoice } from '../payment-reference.helper.js';

describe('extractInvoiceNumbers', () => {
  it('returns each number of four digits or more once', () => {
    expect(
      extractInvoiceNumbers('Payment from EXAMPLE CO - XX-998877 | RMR*IV*10234**1500 inv 10234 12/26'),
    ).toEqual(['998877', '10234', '1500']);
  });

  it('returns nothing for a text without such numbers', () => {
    expect(extractInvoiceNumbers('Payment 12')).toEqual([]);
  });
});

describe('matchCustomerByInvoice', () => {
  const payment = { amount: 1500, currency: 'USD' };
  const invoice = { debtor_id: 'customer-a', total_amount: 1500, currency_code: 'USD' };

  it('returns the customer of the one invoice with the amount and currency', () => {
    expect(
      matchCustomerByInvoice(payment, [
        invoice,
        { debtor_id: 'customer-b', total_amount: 90, currency_code: 'USD' },
      ]),
    ).toBe('customer-a');
  });

  it('returns null when the invoices of that amount belong to two customers', () => {
    expect(matchCustomerByInvoice(payment, [invoice, { ...invoice, debtor_id: 'customer-b' }])).toBe(
      null,
    );
  });

  it('skips an invoice without a customer or an amount', () => {
    expect(
      matchCustomerByInvoice(payment, [
        { ...invoice, debtor_id: null },
        { ...invoice, total_amount: null },
      ]),
    ).toBe(null);
  });
});
