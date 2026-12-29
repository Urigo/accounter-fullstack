import { describe, expect, it } from 'vitest';
import {
  compareContracted,
  paymentTimes,
  type BillingContract,
  type BillingDocument,
} from '../client-billing.js';

// Invented amounts and dates
const CLIENT = 'client';
const OWNER = 'owner';
const today = '2031-06-15';

const contract = (fields: Partial<BillingContract> = {}): BillingContract => ({
  startDate: '2031-01-01',
  endDate: '2031-12-31',
  amount: { raw: 100, currency: 'USD' },
  billingCycle: 'MONTHLY',
  isActive: true,
  ...fields,
});

let ids = 0;
const document = (
  documentType: string,
  date: string,
  raw: number,
  { charge, vat = 0, paid = [] }: { charge?: string; vat?: number; paid?: string[] } = {},
): BillingDocument => {
  const isCredit = documentType === 'CREDIT_INVOICE';
  return {
    id: `document-${ids++}`,
    documentType,
    date,
    amount: { raw, currency: 'USD' },
    vat: { raw: vat },
    creditor: { id: isCredit ? CLIENT : OWNER },
    debtor: { id: isCredit ? OWNER : CLIENT },
    charge: charge
      ? {
          id: charge,
          transactions: paid.map((date, i) => ({
            id: `${charge}-${i}`,
            effectiveDate: date,
            eventDate: date,
            isFee: false,
            amount: { raw: 1 },
          })),
        }
      : null,
  };
};

const compare = (contracts: BillingContract[], documents: BillingDocument[] = []) =>
  compareContracted({ contracts, documents, clientId: CLIENT, today });
/** The months that have an amount */
const amounts = (
  comparison: ReturnType<typeof compare>[number],
  key: 'contracted' | 'invoiced',
): Record<string, number> =>
  Object.fromEntries(comparison.months.filter(m => m[key]).map(m => [m.key, m[key]]));

describe('compareContracted', () => {
  it('bills a month of a monthly contract in the next one', () => {
    const [comparison] = compare([contract()]);

    expect(comparison.months[0].key).toBe('2030-07');
    expect(comparison.months.at(-1)!.key).toBe('2032-01');
    expect(Object.keys(amounts(comparison, 'contracted'))).toHaveLength(12);
    expect(amounts(comparison, 'contracted')['2031-01']).toBeUndefined();
    expect(comparison.contractedToDate).toBe(500);
  });

  it('counts twelve months in a year that starts mid-month', () => {
    const [comparison] = compare([contract({ startDate: '2031-01-15', endDate: '2032-01-14' })]);
    expect(Object.keys(amounts(comparison, 'contracted'))).toHaveLength(12);
  });

  it('bills an annual contract once a year, at the start of each', () => {
    const year = contract({ billingCycle: 'ANNUAL', startDate: '2031-03-10' });
    expect(amounts(compare([{ ...year, endDate: '2032-03-09' }])[0], 'contracted')).toEqual({
      '2031-03': 100,
    });
    expect(amounts(compare([{ ...year, endDate: '2032-03-10' }])[0], 'contracted')).toEqual({
      '2031-03': 100,
    });
    expect(amounts(compare([{ ...year, endDate: '2033-03-09' }])[0], 'contracted')).toEqual({
      '2031-03': 100,
      '2032-03': 100,
    });
  });

  it('bills a monthly contract past its end until it is retired, and nothing ahead after', () => {
    const past = { startDate: '2031-01-01', endDate: '2031-02-28' };
    expect(compare([contract(past)])[0].contractedToDate).toBe(500);
    expect(compare([contract({ ...past, isActive: false })])[0].contractedToDate).toBe(200);
    expect(compare([contract({ isActive: false })])[0].months.at(-1)!.key).toBe('2031-06');
  });

  it('compares each contract currency on its own', () => {
    const comparisons = compare(
      [contract(), contract({ amount: { raw: 7, currency: 'EUR' } })],
      [document('INVOICE', '2031-02-01', 100)],
    );
    expect(comparisons.map(c => [c.currency, c.invoicedToDate])).toEqual([
      ['USD', 100],
      ['EUR', 0],
    ]);
  });

  it('invoices before VAT, less credit invoices, and only what we issued to the client', () => {
    const fromThem = document('INVOICE', '2031-02-01', 999);
    const [comparison] = compare(
      [contract()],
      [
        document('INVOICE', '2031-02-01', 118, { vat: 18 }),
        document('CREDIT_INVOICE', '2031-03-01', 30),
        { ...fromThem, creditor: { id: CLIENT }, debtor: { id: OWNER } },
      ],
    );
    expect(amounts(comparison, 'invoiced')).toEqual({ '2031-02': 100, '2031-03': -30 });
  });

  it("puts an invoice in its proforma's month, and counts an unpaid proforma", () => {
    const [comparison] = compare(
      [contract()],
      [
        document('PROFORMA', '2031-02-01', 100, { charge: 'a' }),
        document('INVOICE_RECEIPT', '2031-04-20', 100, { charge: 'a' }),
        document('PROFORMA', '2031-05-01', 100, { charge: 'b' }),
      ],
    );
    expect(amounts(comparison, 'invoiced')).toEqual({ '2031-02': 100, '2031-05': 100 });
  });

  it('has nothing to compare without contracts', () => {
    expect(compare([], [document('INVOICE', '2031-02-01', 100)])).toEqual([]);
  });
});

describe('paymentTimes', () => {
  const times = (...documents: BillingDocument[]) => paymentTimes(documents, CLIENT, today);

  it('counts from the first bill of a charge to its last payment', () => {
    const { bills, medianDays, waiting, longestWait } = times(
      document('PROFORMA', '2031-02-01', 100, { charge: 'a', paid: ['2031-02-11', '2031-03-03'] }),
      document('INVOICE_RECEIPT', '2031-03-03', 100, { charge: 'a' }),
      document('INVOICE', '2031-01-01', 100, { charge: 'b', paid: ['2031-01-11'] }),
    );
    expect(bills.map(({ id, days }) => [id, days])).toEqual([
      ['b', 10],
      ['a', 30],
    ]);
    expect(medianDays).toBe(20);
    expect([waiting, longestWait]).toEqual([0, null]);
  });

  it('counts a bill with no payment as waiting until today', () => {
    const { bills, medianDays, waiting, longestWait } = times(
      document('INVOICE', '2031-06-05', 100, { charge: 'a' }),
      document('INVOICE', '2031-05-16', 100),
    );
    expect(bills.map(bill => bill.paidOn)).toEqual([null, null]);
    expect([medianDays, waiting, longestWait]).toEqual([null, 2, 30]);
  });

  it('is negative for a payment in advance, and ignores fees and money out', () => {
    const paid = document('INVOICE', '2031-02-10', 100, { charge: 'a', paid: ['2031-02-01'] });
    const [transaction] = paid.charge!.transactions;
    const { bills } = times({
      ...paid,
      charge: {
        id: 'a',
        transactions: [
          transaction,
          { ...transaction, id: 'fee', effectiveDate: '2031-05-01', isFee: true },
          { ...transaction, id: 'refund', effectiveDate: '2031-05-02', amount: { raw: -5 } },
        ],
      },
    });
    expect(bills[0].days).toBe(-9);
  });

  it('leaves out what is issued once paid, and what a credit invoice cancelled', () => {
    expect(
      times(
        document('INVOICE_RECEIPT', '2031-02-01', 100, { charge: 'a', paid: ['2031-02-01'] }),
        document('INVOICE', '2031-02-01', 100, { charge: 'b' }),
        document('CREDIT_INVOICE', '2031-02-02', 100, { charge: 'b' }),
      ).bills,
    ).toEqual([]);
  });

  it('shows the latest 24', () => {
    const { bills } = times(
      ...Array.from({ length: 30 }, (_, i) =>
        document('INVOICE', `2031-05-${String(i + 1).padStart(2, '0')}`, 1),
      ),
    );
    expect(bills).toHaveLength(24);
    expect(bills[0].billedOn).toBe('2031-05-07');
  });
});
