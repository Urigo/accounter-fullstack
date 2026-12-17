import { describe, expect, it } from 'vitest';
import {
  expenseReportsQuery,
  toEmployee,
  toExpenseCategory,
  toExpenseLine,
  toExpenseReport,
  toSubsidiary,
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
    expect(toSubsidiary({ id: '45', name: 'Acme Labs', currency: 'ILS', country: 'IL', iselimination: 'F' })).toEqual({
      id: '45',
      name: 'Acme Labs',
      countryCode: 'IL',
      currency: 'ILS',
      isElimination: false,
    });
    expect(toSubsidiary({ id: '46', name: 'Elimination', iselimination: 'T' })).toMatchObject({
      countryCode: null,
      currency: null,
      isElimination: true,
    });
  });
});

describe('toEmployee', () => {
  it('names the employee as NetSuite shows it', () => {
    expect(
      toEmployee({ id: '3288', entityid: 'Dana L', firstname: 'Dana', lastname: 'L', subsidiary: '45', isinactive: 'F' }),
    ).toEqual({
      id: '3288',
      name: 'Dana L',
      firstName: 'Dana',
      lastName: 'L',
      email: null,
      subsidiaryId: '45',
      isInactive: false,
    });
  });

  it('falls back to the first and last name', () => {
    expect(toEmployee({ id: '1', firstname: 'Dana', lastname: 'L' }).name).toBe('Dana L');
  });
});

describe('toExpenseCategory', () => {
  it('maps the expense account', () => {
    expect(
      toExpenseCategory({ id: '19', name: 'Travel Car rental', expenseacct: '489', accountname: '6300 Travel : Car rental', isinactive: 'F' }),
    ).toEqual({
      id: '19',
      name: 'Travel Car rental',
      description: null,
      accountId: '489',
      accountName: '6300 Travel : Car rental',
      isInactive: false,
    });
  });
});

describe('toExpenseReport', () => {
  it('shows the total positive, as NetSuite keeps it negative', () => {
    expect(
      toExpenseReport({ id: '37226', tranid: '84', trandate: '2026-04-28', entity: '3288', employeename: 'Dana L', subsidiary: '45', currency: 'ILS', foreigntotal: '-424', status: 'Expense Report : Approved by Accounting' }),
    ).toEqual({
      id: '37226',
      number: '84',
      date: '2026-04-28',
      employeeId: '3288',
      employeeName: 'Dana L',
      subsidiaryId: '45',
      currency: 'ILS',
      total: 424,
      memo: null,
      status: 'Approved by Accounting',
    });
  });

  it('refuses a date SuiteQL formatted some other way', () => {
    expect(() => toExpenseReport({ id: '1', trandate: '4/28/2026', entity: '2', foreigntotal: '-1' })).toThrow(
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
        '37226',
        {
          line: 2,
          expensedate: '2026-04-07',
          category: { id: '19', refName: 'Car rental' },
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
      id: '37226:2',
      line: 2,
      date: '2026-04-07',
      categoryId: '19',
      categoryName: 'Car rental',
      amount: 100,
      currency: 'DKK',
      exchangeRate: 7,
      reportAmount: 700,
      memo: 'Copenhagen',
      hasReceipt: true,
      isNonReimbursable: false,
      isCorporateCard: false,
      travelRecordId: '5',
      nonDeductibleAccountId: '612',
    });
  });

  it('uses the report amount when the line has no foreign amount', () => {
    expect(toExpenseLine('37226', { line: 1, amount: 50 }, currencyCodes)).toMatchObject({
      amount: 50,
      reportAmount: 50,
      currency: null,
      travelRecordId: null,
    });
  });
});
