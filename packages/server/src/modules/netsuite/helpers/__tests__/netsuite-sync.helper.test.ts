import { describe, expect, it } from 'vitest';
import type { NetSuiteExpenseLine, NetSuiteExpenseReport } from '../netsuite.helper.js';
import {
  countryCodeByName,
  expenseDescription,
  generatedInvoiceSerial,
  isSyncedStatus,
  planExpenseReport,
  tripCategoryForExpenseCategory,
  tripDetails,
  type TripExpenseCategory,
} from '../netsuite-sync.helper.js';

const report: NetSuiteExpenseReport = {
  id: '100',
  number: '82',
  date: '2026-05-04',
  employeeId: '7',
  employeeName: 'Dana L',
  subsidiaryId: '45',
  currency: 'ILS',
  total: 380,
  memo: 'London visit',
  status: 'Approved by Accounting',
};

function line(overrides: Partial<NetSuiteExpenseLine> = {}): NetSuiteExpenseLine {
  const number = overrides.line ?? 1;
  return {
    id: `100:${number}`,
    line: number,
    date: '2026-05-02',
    categoryId: '20',
    categoryName: 'Travel Meals',
    amount: 80,
    currency: 'GBP',
    exchangeRate: 4,
    reportAmount: 320,
    memo: 'dinner',
    hasReceipt: true,
    isNonReimbursable: false,
    isCorporateCard: false,
    travelRecordId: null,
    nonDeductibleAccountId: null,
    ...overrides,
  };
}

const byName = (l: NetSuiteExpenseLine): TripExpenseCategory | null =>
  tripCategoryForExpenseCategory(l.categoryName);

describe('tripCategoryForExpenseCategory', () => {
  it.each([
    ['Airfare', 'FLIGHT'],
    ['Travel Hotel', 'ACCOMMODATION'],
    ['Travel Car rental', 'CAR_RENTAL'],
    ['Fuel', 'CAR_RENTAL'],
    ['Travel Meals', 'TRAVEL_AND_SUBSISTENCE'],
    ['Taxi', 'TRAVEL_AND_SUBSISTENCE'],
    ['טיסות', 'FLIGHT'],
    ['לינה בחו"ל', 'ACCOMMODATION'],
    ['Travel - conference fees', 'OTHER'],
  ])('maps %s to %s', (name, category) => {
    expect(tripCategoryForExpenseCategory(name)).toBe(category);
  });

  it.each(['Office Expense', 'Utilities', null])('leaves %s out of trips', name => {
    expect(tripCategoryForExpenseCategory(name)).toBeNull();
  });
});

describe('isSyncedStatus', () => {
  it('syncs approved and paid reports only', () => {
    expect(isSyncedStatus('Approved by Accounting')).toBe(true);
    expect(isSyncedStatus('Paid In Full')).toBe(true);
    expect(isSyncedStatus('Pending Accounting Approval')).toBe(false);
    expect(isSyncedStatus('Rejected by Supervisor')).toBe(false);
    expect(isSyncedStatus(null)).toBe(false);
  });
});

describe('planExpenseReport', () => {
  it('puts travel lines on the expense report trip with their category', () => {
    const plan = planExpenseReport({
      report,
      lines: [line(), line({ line: 2, categoryName: 'Travel Car rental', currency: 'ILS' })],
      syncedLineIds: new Set(),
      categoryFor: byName,
    });
    expect(plan.skipped).toEqual([]);
    expect(plan.lines.map(p => [p.line.id, p.category, p.currency, p.trip])).toEqual([
      ['100:1', 'TRAVEL_AND_SUBSISTENCE', 'GBP', { recordType: 'expense_report', netsuiteId: '100' }],
      ['100:2', 'CAR_RENTAL', 'ILS', { recordType: 'expense_report', netsuiteId: '100' }],
    ]);
  });

  it('puts a line with a Travel Record on that record, as OTHER when its category is not travel', () => {
    const plan = planExpenseReport({
      report,
      lines: [line({ categoryName: 'Utilities', travelRecordId: '9' })],
      syncedLineIds: new Set(),
      categoryFor: byName,
    });
    expect(plan.lines[0]).toMatchObject({
      category: 'OTHER',
      trip: { recordType: 'travel_record', netsuiteId: '9' },
    });
  });

  it('leaves out lines synced before without listing them', () => {
    const plan = planExpenseReport({
      report,
      lines: [line()],
      syncedLineIds: new Set(['100:1']),
      categoryFor: byName,
    });
    expect(plan).toEqual({ lines: [], skipped: [] });
  });

  it('skips every line of a report that is not approved', () => {
    const plan = planExpenseReport({
      report: { ...report, status: 'Pending Supervisor Approval' },
      lines: [line()],
      syncedLineIds: new Set(),
      categoryFor: byName,
    });
    expect(plan.skipped.map(s => s.reason)).toEqual([
      'the expense report is Pending Supervisor Approval, not approved',
    ]);
  });

  it('says why a line is skipped', () => {
    const plan = planExpenseReport({
      report,
      lines: [
        line({ line: 1, categoryName: 'Office Expense' }),
        line({ line: 2, isCorporateCard: true }),
        line({ line: 3, date: null }),
        line({ line: 4, currency: 'DKK' }),
        line({ line: 5, amount: 0 }),
      ],
      syncedLineIds: new Set(),
      categoryFor: byName,
    });
    expect(plan.lines).toEqual([]);
    expect(plan.skipped.map(s => [s.line.line, s.reason])).toEqual([
      [1, '"Office Expense" is not a travel expense category'],
      [2, 'paid with a corporate card; card lines are not synced yet'],
      [3, 'the line has no expense date'],
      [4, 'currency DKK is not supported'],
      [5, 'the line has no positive amount'],
    ]);
  });
});

describe('tripDetails', () => {
  it('names an expense report trip after the report and dates it by its lines', () => {
    expect(
      tripDetails({
        source: { recordType: 'expense_report', netsuiteId: '100' },
        report,
        travelRecord: null,
        lineDates: ['2026-05-03', '2026-05-01', '2026-05-02'],
      }),
    ).toEqual({
      name: 'NetSuite expense report 82: Dana L',
      destinationCode: null,
      purpose: 'London visit',
      arrival: '2026-05-01',
      departure: '2026-05-03',
    });
  });

  it('takes destination and dates from the Travel Record', () => {
    expect(
      tripDetails({
        source: { recordType: 'travel_record', netsuiteId: '9' },
        report,
        travelRecord: {
          id: '9',
          employeeId: '7',
          countryName: 'Germany',
          city: 'Berlin',
          fromDate: '2026-04-28',
          toDate: '2026-05-05',
          comments: 'Trade fair',
        },
        lineDates: ['2026-05-02'],
      }),
    ).toEqual({
      name: 'NetSuite travel 9: Dana L, Berlin, Germany',
      destinationCode: 'DEU',
      purpose: 'Trade fair',
      arrival: '2026-04-28',
      departure: '2026-05-05',
    });
  });
});

describe('small helpers', () => {
  it('matches country names to their 3-letter codes', () => {
    expect(countryCodeByName('israel')).toBe('ISR');
    expect(countryCodeByName('Atlantis')).toBeNull();
    expect(countryCodeByName(null)).toBeNull();
  });

  it('numbers a generated invoice by report and line', () => {
    expect(generatedInvoiceSerial(report, line({ line: 3 }))).toBe('NS-82-3');
  });

  it('describes an expense by category and memo', () => {
    expect(expenseDescription(line())).toBe('Travel Meals: dinner');
    expect(expenseDescription(line({ categoryName: null, memo: null }))).toBe('NetSuite expense');
  });
});
