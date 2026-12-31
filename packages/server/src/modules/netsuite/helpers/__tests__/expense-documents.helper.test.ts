import { describe, expect, it } from 'vitest';
import { CountryCode, Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  documentWarning,
  dueDateOf,
  excessJournalBody,
  expenseJournalBody,
  expenseReportBody,
  planDocuments,
  rechargeJournalBody,
  reimbursementRate,
  travelRecordBody,
  type DocumentLine,
} from '../expense-documents.helper.js';

const day = (value: string) => value as TimelessDateString;

describe('dueDateOf', () => {
  it('follows the payment terms of the business', () => {
    expect(dueDateOf(day('2026-05-20'), 'SAME_DAY', null)).toBe('2026-05-20');
    expect(dueDateOf(day('2026-05-20'), 'NET_DAYS', 30)).toBe('2026-06-19');
    expect(dueDateOf(day('2026-05-20'), 'NEXT_MONTH_DAY', 9)).toBe('2026-06-09');
    // a month with no such day is paid on its last one
    expect(dueDateOf(day('2026-01-20'), 'NEXT_MONTH_DAY', 31)).toBe('2026-02-28');
  });
});

describe('planDocuments', () => {
  const expense = (
    id: string,
    date: string,
    over: Partial<{ employeeId: string; businessTripId: string | null; currency: Currency }> = {},
  ) => ({
    id,
    date: day(date),
    employeeId: 'dana',
    businessTripId: null,
    currency: Currency.Ils,
    ...over,
  });
  const expenses = [
    expense('taxi', '2026-05-28'),
    expense('hotel', '2026-05-12', { businessTripId: 'berlin', currency: Currency.Eur }),
    expense('pens', '2026-05-03'),
    expense('meal', '2026-05-11', { businessTripId: 'berlin', currency: Currency.Usd }),
    expense('cake', '2026-05-28', { employeeId: 'noa' }),
  ];
  const options = {
    localCurrency: Currency.Ils,
    payIn: 'LOCAL' as const,
    dueRule: 'NEXT_MONTH_DAY' as const,
    dueValue: 9,
  };

  it('puts the expenses of an employee in one document for each trip and one for the rest', () => {
    expect(planDocuments(expenses, options)).toEqual([
      {
        employeeId: 'dana',
        businessTripId: null,
        currency: 'ILS',
        date: '2026-05-28',
        dueDate: '2026-06-09',
        expenseIds: ['pens', 'taxi'],
      },
      {
        employeeId: 'dana',
        businessTripId: 'berlin',
        currency: 'ILS',
        date: '2026-05-12',
        dueDate: '2026-06-09',
        expenseIds: ['meal', 'hotel'],
      },
      expect.objectContaining({ employeeId: 'noa', expenseIds: ['cake'] }),
    ]);
  });

  it('makes one for each currency when employees are paid back in the currency they spent', () => {
    const documents = planDocuments(expenses, { ...options, payIn: 'SPENT' });
    expect(documents.filter(document => document.businessTripId)).toMatchObject([
      { currency: 'USD', expenseIds: ['meal'] },
      { currency: 'EUR', expenseIds: ['hotel'] },
    ]);
  });

  it('dates every document by the day it is asked for', () => {
    const documents = planDocuments(expenses, { ...options, date: day('2026-06-01') });
    expect(new Set(documents.map(document => document.date))).toEqual(new Set(['2026-06-01']));
  });
});

const hotel: DocumentLine = {
  date: day('2026-05-12'),
  memo: 'Hotel, Example Hotel',
  categoryId: '8',
  accountId: '610',
  taxCodeId: '71',
  travelRecordId: '7',
  hasReceipt: true,
  spent: { amount: 100, currencyId: '4' },
  rate: 4.0123,
  vat: 0,
};
const stationery: DocumentLine = {
  ...hotel,
  memo: 'Office supplies',
  categoryId: null,
  accountId: '620',
  taxCodeId: '72',
  travelRecordId: null,
  spent: { amount: 472, currencyId: '14' },
  rate: 1,
  vat: 72,
};

describe('reimbursementRate', () => {
  it('adds the markup of the business to a converted amount only', () => {
    expect(reimbursementRate(3.5, 1.5)).toBe(3.5525);
    expect(reimbursementRate(1, 1.5)).toBe(1);
  });
});

describe('expenseReportBody', () => {
  const report = (approve: boolean, lines: DocumentLine[] = [hotel, stationery]) =>
    expenseReportBody({
      employeeId: '501',
      payableAccountId: '210',
      subsidiaryId: '3',
      formId: null,
      currencyId: '14',
      date: day('2026-05-28'),
      dueDate: day('2026-06-09'),
      memo: 'DanaL100526',
      approve,
      lines,
    });

  it('has a line for each expense, in the currency spent and in the one paid back', () => {
    expect(report(false)).toMatchObject({
      entity: { id: '501' },
      account: { id: '210' },
      expensereportcurrency: { id: '14' },
      usemulticurrency: true,
      complete: true,
      supervisorapproval: true,
      accountingapproval: false,
      expense: {
        items: [
          {
            category: { id: '8' },
            expensedate: '2026-05-12',
            currency: { id: '4' },
            foreignamount: 100,
            exchangerate: 4.0123,
            amount: 401.23,
            taxCode: { id: '71' },
            custcol_il_travel: { id: '7' },
            receipt: true,
          },
          {
            expenseaccount: { id: '620' },
            foreignamount: 400,
            amount: 400,
            tax1Amt: 72,
            grossAmt: 472,
            taxCode: { id: '72' },
          },
        ],
      },
    });
    expect(report(true)).toMatchObject({ accountingapproval: true });
  });

  it('says how many receipts have VAT, which is how many NetSuite counts in its VAT file', () => {
    // the hotel abroad has none
    expect(report(false)).toMatchObject({ custbody_il_inv_quantity_for_vat: 1 });
    expect(report(false, [stationery, hotel, stationery])).toMatchObject({
      custbody_il_inv_quantity_for_vat: 2,
    });
    // empty rather than left out, in case it had some when it was sent before
    expect(report(false, [hotel])).toMatchObject({ custbody_il_inv_quantity_for_vat: null });
  });

  it('leaves out what is not set, for NetSuite to fill in', () => {
    expect(report(false)).not.toHaveProperty('customForm');
    const [withCategory, withAccount] = (
      report(false) as { expense: { items: Record<string, unknown>[] } }
    ).expense.items;
    expect(withCategory).not.toHaveProperty('expenseaccount');
    // written out even when there is none, or NetSuite adds the tax of the code to the total
    expect(withCategory).toMatchObject({ tax1Amt: 0, grossAmt: 401.23 });
    expect(withAccount).not.toHaveProperty('custcol_il_travel');
  });
});

describe('expenseJournalBody', () => {
  const journal = (lines: DocumentLine[]) =>
    expenseJournalBody({
      employeeId: '501',
      payableAccountId: '210',
      subsidiaryId: '3',
      formId: '112',
      currencyId: '14',
      date: day('2026-05-28'),
      memo: 'DanaL100526',
      approve: true,
      lines,
    }) as { line: { items: Array<Record<string, unknown>> } };

  it('debits each expense net of VAT and owes the employee the whole', () => {
    expect(journal([hotel, stationery]).line.items).toEqual([
      {
        account: { id: '610' },
        debit: 401.23,
        taxCode: { id: '71' },
        tax1Amt: 0,
        grossAmt: 401.23,
        memo: 'Hotel, Example Hotel',
        custcol_il_travel: { id: '7' },
      },
      {
        account: { id: '620' },
        debit: 400,
        taxCode: { id: '72' },
        tax1Amt: 72,
        grossAmt: 472,
        memo: 'Office supplies',
      },
      { account: { id: '210' }, credit: 873.23, entity: { id: '501' }, memo: 'DanaL100526' },
    ]);
  });

  it('says how many receipts have VAT too', () => {
    expect(journal([stationery, hotel, stationery])).toMatchObject({
      customForm: { id: '112' },
      custbody_il_inv_quantity_for_vat: 2,
    });
  });

  it('credits money that came back', () => {
    const refund = { ...hotel, spent: { ...hotel.spent, amount: -10 }, rate: 4 };
    const items = journal([hotel, refund]).line.items;
    expect(items[1]).toMatchObject({ credit: 40 });
    expect(items[2]).toMatchObject({ credit: 361.23 });
  });
});

describe('documentWarning', () => {
  it('compares the receipts that were sent with those NetSuite counts', () => {
    expect(documentWarning({ receipts_sent: 3, receipts_kept: 1 })).toMatch(
      /^This record has 3 receipts with VAT, but the detailed VAT file of NetSuite counts 1\. /,
    );
    expect(documentWarning({ receipts_sent: 3, receipts_kept: 3 })).toBeNull();
    // not read back yet, or a document without VAT
    expect(documentWarning({ receipts_sent: 3, receipts_kept: null })).toBeNull();
    expect(documentWarning({ receipts_sent: null, receipts_kept: null })).toBeNull();
  });
});

describe('excessJournalBody', () => {
  it('moves each part to the account of excess expenses', () => {
    expect(
      excessJournalBody({
        excessAccountId: '700',
        subsidiaryId: '3',
        formId: null,
        currencyId: '14',
        date: day('2026-05-14'),
        memo: 'Excess expenses: DanaL100526',
        approve: false,
        travelRecordId: '7',
        parts: [
          { accountId: '610', amount: 120.5, memo: 'Accommodation' },
          { accountId: '630', amount: 30, memo: 'Meals' },
        ],
      }),
    ).toMatchObject({
      approved: false,
      line: {
        items: [
          { account: { id: '700' }, debit: 150.5, custcol_il_travel: { id: '7' } },
          { account: { id: '610' }, credit: 120.5, memo: 'Accommodation' },
          { account: { id: '630' }, credit: 30 },
        ],
      },
    });
  });
});

describe('rechargeJournalBody', () => {
  type Cost = { accountId: string; amount: number; isExcess?: boolean };
  const entry = (costs: Cost[]) =>
    rechargeJournalBody({
      subsidiaryId: '3',
      companyId: '4',
      currencyId: '14',
      date: day('2026-05-14'),
      memo: 'Trip of Dana, charged to Example Inc',
      approve: true,
      travelRecordId: '7',
      costs: costs.map(cost => ({ isExcess: false, ...cost })),
      receivable: { accountId: '190', entityId: null, companyId: '4' },
      payable: { accountId: '290', entityId: '55', companyId: null },
    }).line as { items: Array<Record<string, unknown>> };
  const linesOf = (costs: Cost[]) =>
    entry(costs).items.map(({ memo: _, custcol_il_travel: __, ...line }) => line);
  const [own, other] = [{ lineSubsidiary: { id: '3' } }, { lineSubsidiary: { id: '4' } }];

  it('takes each cost out of one company, and puts it in the other, which then owes it', () => {
    expect(
      linesOf([
        { accountId: '610', amount: 120.1 },
        { accountId: '630', amount: 30.2 },
      ]),
    ).toEqual([
      { ...own, account: { id: '610' }, credit: 120.1 },
      { ...own, account: { id: '630' }, credit: 30.2 },
      { ...own, account: { id: '190' }, debit: 150.3, dueToFromSubsidiary: { id: '4' } },
      { ...other, account: { id: '610' }, debit: 120.1 },
      { ...other, account: { id: '630' }, debit: 30.2 },
      { ...other, account: { id: '290' }, credit: 150.3, entity: { id: '55' } },
    ]);
  });

  it('goes the other way for money that came back', () => {
    expect(linesOf([{ accountId: '610', amount: -40 }])).toEqual([
      { ...own, account: { id: '610' }, debit: 40 },
      { ...own, account: { id: '190' }, credit: 40, dueToFromSubsidiary: { id: '4' } },
      { ...other, account: { id: '610' }, credit: 40 },
      { ...other, account: { id: '290' }, debit: 40, entity: { id: '55' } },
    ]);
  });

  it('says in both books which line is above the ceilings already', () => {
    const { items } = entry([
      { accountId: '610', amount: 120 },
      { accountId: '690', amount: 30, isExcess: true },
    ]);
    const memo = 'Trip of Dana, charged to Example Inc';
    expect(items.map(line => line.memo)).toEqual([
      memo,
      'Excess expenses',
      memo,
      memo,
      'Excess expenses',
      memo,
    ]);
  });

  it('leaves nothing owed when what moves comes to nothing', () => {
    const accounts = entry([
      { accountId: '610', amount: 40 },
      { accountId: '630', amount: -40 },
    ]).items.map(({ account }) => (account as { id: string }).id);
    expect(accounts).toEqual(['610', '630', '610', '630']);
  });
});

describe('travelRecordBody', () => {
  it('names the country by the number NetSuite has for it', () => {
    const trip = {
      name: 'DanaL100526',
      employeeId: '501',
      city: 'Berlin',
      fromDate: day('2026-05-10'),
      toDate: day('2026-05-14'),
      comments: null,
    };
    expect(travelRecordBody({ ...trip, countryCode: CountryCode.Germany })).toEqual({
      name: 'DanaL100526',
      custrecord_travel_employee_name: { id: '501' },
      custrecord_travel_destination_country: { id: '57' },
      custrecord_travel_destination_city: 'Berlin',
      custrecord_travel_from_date: '2026-05-10',
      custrecord_travel_to_date: '2026-05-14',
      // NetSuite requires something here
      custrecord_travel_free_text: 'DanaL100526',
    });
    expect(travelRecordBody({ ...trip, countryCode: null })).not.toHaveProperty(
      'custrecord_travel_destination_country',
    );
  });
});
