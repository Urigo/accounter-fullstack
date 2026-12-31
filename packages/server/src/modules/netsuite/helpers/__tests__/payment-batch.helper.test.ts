import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { NetSuitePaymentItemRow } from '../../providers/netsuite-payments.provider.js';
import type { NetSuitePayee } from '../payables.helper.js';
import {
  isPaidElsewhere,
  masavInput,
  payableProblems,
  planPayments,
  vendorPaymentBody,
  withhold,
  withholdingOn,
  withholdingRateOf,
} from '../payment-batch.helper.js';

const day = (value: string) => value as TimelessDateString;

const item = (over: Partial<NetSuitePaymentItemRow> = {}): NetSuitePaymentItemRow => ({
  id: 'item',
  batch_id: 'batch',
  owner_id: 'owner',
  transaction_id: '700',
  transaction_line: 0,
  transaction_type: 'BILL',
  transaction_number: 'BILL-7',
  entity_id: '40',
  entity_name: 'Example Supplies',
  legal_name: 'Example Supplies Ltd',
  tax_id: '000000018',
  bank_code: '11',
  branch_number: '001',
  account_number: '44-55 66',
  payable_account_id: '210',
  subsidiary_id: '3',
  currency: 'ILS',
  due_date: null,
  memo: null,
  open_amount: '1000.00',
  withholding_rate: '0',
  withholding_amount: '0.00',
  amount: '1000.00',
  netsuite_payment_id: null,
  last_error: null,
  unanswered_at: null,
  may_still_arrive: false,
  ...over,
});

describe('payableProblems', () => {
  const payee: NetSuitePayee = {
    id: '40',
    isEmployee: false,
    legalName: null,
    taxId: '000000018',
    bankCode: '11',
    branchNumber: '001',
    accountNumber: '445566',
    paymentMethod: 'EFT',
    withholdingGroup: null,
    withholdingCertificates: [],
  };
  const bill = { type: 'BILL', currency: 'ILS' } as const;
  const free = { isInAnotherBatch: false, isPaidElsewhere: false };

  it('finds none when the bank could pay it from a file', () => {
    expect(payableProblems(bill, payee, free)).toEqual([]);
    // nobody chose how this vendor is paid, so nothing speaks against a file
    expect(payableProblems(bill, { ...payee, paymentMethod: null }, free)).toEqual([]);
  });

  it('names everything that stands in the way', () => {
    expect(
      payableProblems(
        { ...bill, currency: 'USD' },
        { ...payee, paymentMethod: 'Wire' },
        { isInAnotherBatch: true, isPaidElsewhere: true },
      ),
    ).toEqual(['IN_ANOTHER_BATCH', 'ALREADY_PAID', 'OTHER_CURRENCY', 'OTHER_METHOD']);
    expect(payableProblems(bill, { ...payee, branchNumber: null, taxId: '123' }, free)).toEqual([
      'NO_BANK_ACCOUNT',
      'NO_TAX_ID',
    ]);
    expect(payableProblems(bill, undefined, free)).toEqual(['NO_BANK_ACCOUNT', 'NO_TAX_ID']);
  });

  it('says that certificates cannot be seen, where tax could be withheld', () => {
    const unseen = { ...payee, withholdingCertificates: null };
    expect(payableProblems(bill, unseen, free)).toEqual(['CERTIFICATE_UNREADABLE']);
    expect(payableProblems({ ...bill, type: 'EXPENSE_REPORT' }, unseen, free)).toEqual([]);
  });
});

describe('isPaidElsewhere', () => {
  const report = { total: 500, open: 500, currency: 'ILS' };
  const shekels = (amount: string) => ({ amount, currency: 'ILS' });

  it('is so while NetSuite has less paid than the employee got back', () => {
    expect(isPaidElsewhere(report, [])).toBe(false);
    expect(isPaidElsewhere(report, [shekels('200.00')])).toBe(true);
    // somebody recorded another payment there, of 150
    expect(isPaidElsewhere({ ...report, open: 350 }, [shekels('200.00')])).toBe(true);
    expect(isPaidElsewhere({ ...report, open: 299.9 }, [shekels('200.05'), shekels('0.05')])).toBe(
      false,
    );
  });

  it('takes any payment in NetSuite for one of another currency', () => {
    const paidBack = [shekels('100.00'), { amount: '40.00', currency: 'EUR' }];
    expect(isPaidElsewhere(report, paidBack)).toBe(true);
    expect(isPaidElsewhere({ ...report, open: 499 }, paidBack)).toBe(false);
  });
});

describe('withholding tax', () => {
  it('has the rate that the group of the vendor is named after', () => {
    expect(withholdingRateOf('WHT30')).toBe(30);
    expect(withholdingRateOf('Withholding 7.5%')).toBe(7.5);
    expect(withholdingRateOf('WHT0')).toBe(0);
    expect(withholdingRateOf('Exempt')).toBe(0);
    expect(withholdingRateOf('Group 2026')).toBe(0);
    expect(withholdingRateOf(null)).toBe(0);
  });

  describe('on a payment date', () => {
    const certificate = (fromDate: string | null, toDate: string | null, rate: number) => ({
      vendorId: '40',
      fromDate: fromDate === null ? null : day(fromDate),
      toDate: toDate === null ? null : day(toDate),
      rate,
    });
    const on = (date: string, certificates: ReturnType<typeof certificate>[] | null) =>
      withholdingOn(
        { type: 'BILL', payee: { withholdingGroup: 'WHT30', withholdingCertificates: certificates } },
        day(date),
      );
    const thisYear = certificate('2026-04-01', '2027-03-31', 5);
    const lastYear = certificate('2025-04-01', '2026-03-31', 20);

    it('goes by the certificate from its first day to its last', () => {
      const byCertificate = { rate: 5, certificateUntil: '2027-03-31', group: null };
      expect(on('2026-04-01', [lastYear, thisYear])).toEqual(byCertificate);
      expect(on('2027-03-31', [thisYear, lastYear])).toEqual(byCertificate);
    });

    it('goes by the group before and after, and says when the last certificate ended', () => {
      expect(on('2025-03-31', [lastYear, thisYear])).toEqual({
        rate: 30,
        certificateUntil: null,
        group: 'WHT30',
      });
      expect(on('2027-04-01', [thisYear, lastYear])).toEqual({
        rate: 30,
        certificateUntil: '2027-03-31',
        group: 'WHT30',
      });
      expect(on('2026-12-31', null)).toEqual({ rate: 30, certificateUntil: null, group: 'WHT30' });
    });

    it('prefers the certificate that started last, also when it says to withhold nothing', () => {
      const exempt = certificate('2026-10-01', null, 0);
      expect(on('2026-12-31', [thisYear, exempt])).toEqual({
        rate: 0,
        certificateUntil: null,
        group: null,
      });
    });

    it('is nothing for what an employee spent, or for someone NetSuite says nothing of', () => {
      const nothing = { rate: 0, certificateUntil: null, group: null };
      const payee = { withholdingGroup: 'WHT30', withholdingCertificates: [thisYear] };
      expect(withholdingOn({ type: 'EXPENSE_REPORT', payee }, day('2026-12-31'))).toEqual(nothing);
      expect(withholdingOn({ type: 'BILL', payee: undefined }, day('2026-12-31'))).toEqual(nothing);
    });
  });

  it('is taken out of the whole amount, to the agora', () => {
    expect(withhold(1180, 30)).toEqual({ amount: 826, withheld: 354 });
    expect(withhold(99.99, 5)).toEqual({ amount: 94.99, withheld: 5 });
    expect(withhold(1180, 0)).toEqual({ amount: 1180, withheld: 0 });
  });
});

describe('planPayments', () => {
  it('makes one payment for a payee on one account and in one currency', () => {
    const payments = planPayments('b1', 'accounter-', [
      item({ id: 'a' }),
      item({ id: 'b', transaction_id: '701' }),
      item({ id: 'c', currency: 'USD' }),
      item({ id: 'd', payable_account_id: '211' }),
      item({ id: 'e', entity_id: '41' }),
    ]);
    expect(payments.map(({ externalId, items }) => [externalId, items.map(({ id }) => id)])).toEqual([
      ['accounter-pay-b1-40-210-ILS', ['a', 'b']],
      ['accounter-pay-b1-40-210-USD', ['c']],
      ['accounter-pay-b1-40-211-ILS', ['d']],
      ['accounter-pay-b1-41-210-ILS', ['e']],
    ]);
  });
});

describe('vendorPaymentBody', () => {
  const body = (items: NetSuitePaymentItemRow[], formId: string | null = '222') =>
    vendorPaymentBody(planPayments('b1', 'accounter-', items)[0]!, {
      batchName: 'january-1',
      paymentAccountId: '610',
      formId,
      currencyId: '14',
      date: day('2027-01-05'),
    });

  it('has the tax that was withheld as the discount of its line, and its total on top', () => {
    expect(
      body([
        item({ amount: '700.00', withholding_amount: '300.00' }),
        item({ transaction_id: '701', amount: '95.00', withholding_amount: '5.00' }),
        item({ transaction_id: '702', amount: '50.00' }),
      ]),
    ).toEqual({
      customForm: { id: '222' },
      entity: { id: '40' },
      apAcct: { id: '210' },
      account: { id: '610' },
      currency: { id: '14' },
      tranDate: '2027-01-05',
      memo: 'january-1',
      custbody_il_eft_name: 'january-1',
      custbody_il_wht_totalamount: 305,
      apply: {
        items: [
          { doc: { id: '700' }, apply: true, amount: 700, disc: 300 },
          { doc: { id: '701' }, apply: true, amount: 95, disc: 5 },
          { doc: { id: '702' }, apply: true, amount: 50 },
        ],
      },
    });
  });

  it('leaves the form to NetSuite when there is none to name', () => {
    expect(body([item({})], null)).not.toHaveProperty('customForm');
  });

  it('says which line of a journal entry it pays, and leaves withholding out when there is none', () => {
    const payment = body([
      item({ transaction_type: 'JOURNAL_ENTRY', transaction_id: '800', transaction_line: 3 }),
    ]);
    expect(payment).not.toHaveProperty('custbody_il_wht_totalamount');
    expect(payment.apply).toEqual({
      items: [{ doc: { id: '800' }, line: 3, apply: true, amount: 1000 }],
    });
  });
});

describe('masavInput', () => {
  const input = (items: NetSuitePaymentItemRow[], today = '2026-12-31') =>
    masavInput({
      institutionCode: '12345678',
      senderCode: '54321',
      businessName: 'An example business with a rather long name',
      paymentDate: day('2027-01-05'),
      today: day(today),
      items,
    });

  it('transfers once to a payee, however many bills it pays', () => {
    const { payments, institution, creationDate } = input([
      item({ amount: '100.10' }),
      item({ transaction_id: '701', amount: '0.20' }),
      item({ entity_id: '41', legal_name: null, entity_name: 'Dana Example', amount: '64.00' }),
    ]);
    expect(payments).toEqual([
      {
        beneficiaryName: 'Example Supplies Ltd',
        beneficiaryId: '000000018',
        bankCode: '11',
        branchCode: '001',
        accountNumber: '445566',
        amountAgorot: 10_030,
        reference: '40',
      },
      expect.objectContaining({ beneficiaryName: 'Dana Example', amountAgorot: 6400 }),
    ]);
    // the file has room for 30 letters
    expect(institution.name).toBe('An example business with a rat');
    expect(creationDate).toBe('2026-12-31');
  });

  it('is never created after the day it pays', () => {
    expect(input([item()], '2027-01-08').creationDate).toBe('2027-01-05');
  });
});
