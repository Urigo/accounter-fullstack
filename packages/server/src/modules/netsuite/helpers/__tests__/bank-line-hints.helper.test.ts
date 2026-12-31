import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { bankLineHints, type OpenDocument } from '../bank-line-hints.helper.js';

const day = (date: string) => date as TimelessDateString;

const document = (number: string, fields: Partial<OpenDocument> = {}): OpenDocument => ({
  id: number,
  number,
  date: day('2026-11-01'),
  entityId: `of-${number}`,
  entityName: 'Example Shoes Ltd',
  currency: 'ILS',
  amount: 1170,
  ...fields,
});

const line = (id: string, date: string, amount = 1170, text: string | null = null) => ({
  id,
  date: day(date),
  amount,
  texts: [text],
});

type Lines = Parameters<typeof bankLineHints>[0];
type Open = Parameters<typeof bankLineHints>[2];

const hintsOf = (lines: Partial<Lines>, open: Partial<Open>) =>
  bankLineHints({ receipts: [], payments: [], ...lines }, 'ILS', {
    invoices: [],
    orders: [],
    bills: [],
    ...open,
  });

describe('an invoice a customer paid', () => {
  const paidInvoices = (receipts: Lines['receipts'], invoices: OpenDocument[]) =>
    [...hintsOf({ receipts }, { invoices })].map(([id, { invoiceNumber }]) => [id, invoiceNumber]);

  it('is the only open one of the same amount and currency', () => {
    expect(
      hintsOf(
        { receipts: [line('t1', '2026-11-20')] },
        {
          invoices: [
            document('INV1'),
            document('INV2', { amount: 1171 }),
            document('INV3', { currency: 'USD' }),
          ],
        },
      ),
    ).toEqual(
      new Map([
        [
          't1',
          {
            entity: { id: 'of-INV1', name: 'Example Shoes Ltd', isCustomer: true },
            invoiceNumber: 'INV1',
            document: null,
          },
        ],
      ]),
    );
  });

  it('is told from others of the same amount by what the bank wrote, and else not given', () => {
    const open = [document('INV1'), document('INV2', { entityName: 'חברת נעלי הדוגמה בע"מ' })];
    expect(
      paidInvoices([line('t1', '2026-11-20', 1170, 'העברה מאת נעלי הדוגמה')], open),
    ).toEqual([['t1', 'INV2']]);
    expect(paidInvoices([line('t1', '2026-11-20', 1170, 'Transfer inv1')], open)).toEqual([
      ['t1', 'INV1'],
    ]);
    expect(paidInvoices([line('t1', '2026-11-20', 1170, 'Transfer')], open)).toEqual([]);
  });

  it('is not one that was issued after the receipt', () => {
    expect(paidInvoices([line('t1', '2026-10-20')], [document('INV1')])).toEqual([]);
  });

  it('is given to the latest receipt that fits, and to that one only', () => {
    expect(
      paidInvoices([line('t1', '2026-11-05'), line('t2', '2026-12-05')], [document('INV1')]),
    ).toEqual([['t2', 'INV1']]);
  });
});

describe('an order a customer paid an advance for', () => {
  const orders = [document('SO7', { amount: 9000 }), document('SO8', { entityName: 'Example Hats' })];
  const orderOf = (receipt: ReturnType<typeof line>, open: Partial<Open> = { orders }) =>
    hintsOf({ receipts: [receipt] }, open).get(receipt.id);

  it('is the open order of the customer the bank names', () => {
    expect(orderOf(line('t1', '2026-11-20', 3000, 'Transfer from Example Shoes'))).toEqual({
      entity: { id: 'of-SO7', name: 'Example Shoes Ltd', isCustomer: true },
      invoiceNumber: null,
      document: 'Sales order SO7',
    });
  });

  it('is the order the bank names by its number', () => {
    expect(orderOf(line('t1', '2026-11-20', 500, 'advance so8'))?.document).toBe('Sales order SO8');
  });

  it('is not given for one word of a name, for less than was paid or before it was ordered', () => {
    expect(orderOf(line('t1', '2026-11-20', 3000, 'Example transfer'))).toBeUndefined();
    expect(orderOf(line('t1', '2026-11-20', 9500, 'Example Shoes'))).toBeUndefined();
    expect(orderOf(line('t1', '2026-10-20', 3000, 'Example Shoes'))).toBeUndefined();
  });

  it('is not given when the customer has two', () => {
    expect(
      orderOf(line('t1', '2026-11-20', 3000, 'Example Shoes'), {
        orders: [...orders, document('SO9', { amount: 4000 })],
      }),
    ).toBeUndefined();
  });

  it('is not given when the money pays an open invoice', () => {
    const receipt = line('t1', '2026-11-20', 1170, 'Example Shoes');
    expect(orderOf(receipt, { orders, invoices: [document('INV1')] })).toMatchObject({
      invoiceNumber: 'INV1',
      document: null,
    });
  });
});

describe('a bill the business paid', () => {
  it('is the open one of the same amount, for money out only', () => {
    const paid = line('t1', '2026-11-20', 420);
    const bills = [document('4711', { amount: 420, entityName: 'Example Rentals' })];
    expect(hintsOf({ payments: [paid] }, { bills })).toEqual(
      new Map([
        [
          't1',
          {
            entity: { id: 'of-4711', name: 'Example Rentals', isCustomer: false },
            invoiceNumber: null,
            document: 'Bill 4711 of Example Rentals',
          },
        ],
      ]),
    );
    expect(hintsOf({ receipts: [paid] }, { bills }).size).toBe(0);
  });
});
