import { describe, expect, it } from 'vitest';
import {
  expenseReportsQuery,
  toEmployee,
  toExpenseCategory,
  toExpenseLine,
  toExpenseReport,
  toSubsidiary,
  toTravelRecord,
  toUsedTaxCodes,
} from '../netsuite.helper.js';

describe('expenseReportsQuery', () => {
  it('bounds the reports by date', () => {
    const query = expenseReportsQuery('2026-01-01', '2026-12-31');
    expect(query).toContain("t.type = 'ExpRept'");
    expect(query).toContain("t.trandate >= TO_DATE('2026-01-01', 'YYYY-MM-DD')");
    expect(query).toContain("t.trandate <= TO_DATE('2026-12-31', 'YYYY-MM-DD')");
  });

  it.each([
    "2026-01-01') OR (1=1",
    '2026-1-1',
    '2026-02-30',
    '01/01/2026',
    '',
  ])('refuses %j, which would be written into the query text', value => {
    expect(() => expenseReportsQuery(value, '2026-12-31')).toThrow('Not a date');
    expect(() => expenseReportsQuery('2026-01-01', value)).toThrow('Not a date');
  });
});

describe('toSubsidiary', () => {
  it('maps a SuiteQL row, where null columns are left out', () => {
    expect(
      toSubsidiary({
        id: '3',
        name: 'Acme Labs',
        currency: 'ILS',
        country: 'IL',
        parent: '1',
        iselimination: 'F',
      }),
    ).toEqual({
      id: '3',
      name: 'Acme Labs',
      countryCode: 'IL',
      currency: 'ILS',
      parentId: '1',
      isElimination: false,
    });
    expect(toSubsidiary({ id: '4', name: 'Elimination', iselimination: 'T' })).toMatchObject({
      countryCode: null,
      currency: null,
      isElimination: true,
    });
  });
});

describe('toUsedTaxCodes', () => {
  it('is one code for all the subsidiaries that used it, with the highest rate it had', () => {
    const row = { id: '7', name: 'Regular input', isinactive: 'F' };
    expect(
      toUsedTaxCodes([
        { ...row, subsidiary: '3', rate: '0.17' },
        { ...row, subsidiary: '4', rate: '0.18' },
        { ...row, subsidiary: '5' },
        { ...row, id: '8', name: 'Unknown', subsidiary: '3' },
      ]),
    ).toEqual([
      expect.objectContaining({ id: '7', rate: 0.18, subsidiaryIds: ['3', '4', '5'] }),
      expect.objectContaining({ id: '8', rate: null, subsidiaryIds: ['3'] }),
    ]);
  });
});

describe('toEmployee', () => {
  it('names the employee as NetSuite shows it', () => {
    expect(
      toEmployee({ id: '501', entityid: 'Dana L', firstname: 'Dana', lastname: 'L', subsidiary: '3', isinactive: 'F' }),
    ).toEqual({
      id: '501',
      name: 'Dana L',
      firstName: 'Dana',
      lastName: 'L',
      email: null,
      subsidiaryId: '3',
      supervisorId: null,
      isInactive: false,
    });
  });

  it('falls back to the first and last name', () => {
    expect(toEmployee({ id: '1', firstname: 'Dana', lastname: 'L' }).name).toBe('Dana L');
  });
});

describe('toExpenseCategory', () => {
  it('maps the expense account and the subsidiaries', () => {
    expect(
      toExpenseCategory({
        id: '8',
        name: 'Travel: Cars',
        expenseacct: '610',
        accountname: '6100 Travel : Cars',
        subsidiary: '3, 4',
        isinactive: 'F',
      }),
    ).toEqual({
      id: '8',
      name: 'Travel: Cars',
      description: null,
      accountId: '610',
      accountName: '6100 Travel : Cars',
      subsidiaryIds: ['3', '4'],
      isInactive: false,
    });
  });
});

describe('toTravelRecord', () => {
  const countryOf = (row: Record<string, string>) =>
    toTravelRecord({ id: '7', ...row }).countryCode;

  it('knows the country by its number, whatever language its name is in', () => {
    expect(countryOf({ country: '57', countryname: 'Deutschland' })).toBe('DEU');
    expect(countryOf({ country: '9999', countryname: 'Germany' })).toBe('DEU');
    expect(countryOf({})).toBeNull();
  });
});

describe('toExpenseReport', () => {
  it('shows the total positive, as NetSuite keeps it negative', () => {
    expect(
      toExpenseReport({
        id: '9001',
        tranid: '12',
        trandate: '2026-05-20',
        entity: '501',
        employeename: 'Dana L',
        subsidiary: '3',
        currency: 'ILS',
        foreigntotal: '-640',
        status: 'Expense Report : Approved by Accounting',
        externalid: 'EXAMPLE-12',
      }),
    ).toEqual({
      id: '9001',
      number: '12',
      date: '2026-05-20',
      employeeId: '501',
      employeeName: 'Dana L',
      subsidiaryId: '3',
      currency: 'ILS',
      total: 640,
      memo: null,
      status: 'Approved by Accounting',
      externalId: 'EXAMPLE-12',
    });
  });

  it('refuses a date SuiteQL formatted some other way', () => {
    expect(() => toExpenseReport({ id: '1', trandate: '5/20/2026', entity: '2', foreigntotal: '-1' })).toThrow(
      'not a YYYY-MM-DD date',
    );
  });
});

describe('toExpenseLine', () => {
  const currencyCodes = new Map([
    ['1', 'USD'],
    ['7', 'DKK'],
  ]);

  it('takes the currency code by id, not the display name', () => {
    expect(
      toExpenseLine(
        '9001',
        {
          line: 2,
          expensedate: '2026-04-07',
          category: { id: '8', refName: 'Car rental' },
          amount: 700,
          foreignamount: 100,
          currency: { id: '7', refName: 'Danish Krone' },
          exchangerate: 7,
          memo: 'Copenhagen',
          receipt: true,
          custcol_il_travel: { id: '5' },
          custcol_nondeductible_account: { id: '612' },
        },
        currencyCodes,
      ),
    ).toEqual({
      id: '9001:2',
      line: 2,
      date: '2026-04-07',
      categoryId: '8',
      categoryName: 'Car rental',
      amount: 100,
      currency: 'DKK',
      exchangeRate: 7,
      reportAmount: 700,
      memo: 'Copenhagen',
      taxAmount: 0,
      taxCodeId: null,
      hasReceipt: true,
      isNonReimbursable: false,
      isCorporateCard: false,
      travelRecordId: '5',
      nonDeductibleAccountId: '612',
    });
  });

  it('uses the report amount when the line has no foreign amount', () => {
    expect(toExpenseLine('9001', { line: 1, amount: 50 }, currencyCodes)).toMatchObject({
      amount: 50,
      reportAmount: 50,
      currency: null,
      travelRecordId: null,
    });
  });
});
