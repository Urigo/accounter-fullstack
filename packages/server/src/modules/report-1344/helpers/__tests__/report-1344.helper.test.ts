import { describe, expect, it, vi } from 'vitest';
import { computeCurrentTax } from '../../../reports/helpers/tax.helper.js';
import { computeForm1344 } from '../../domain/form-1344.js';
import { form1344BooksOf } from '../report-1344.helper.js';

vi.mock('@accounter/green-invoice-graphql', () => ({}));

const facts = {
  technologyEnterprise: true,
  deferredTaxAssetCarriedIn: false,
  lastYearCarried: {},
  lastYear1214Amounts: {},
  form1214Amounts: {},
};

/** The books of the form from the tax report's own computation */
const booksOf = (input: Parameters<typeof computeCurrentTax>[0], capitalResult = 0) =>
  form1344BooksOf(
    {
      ...computeCurrentTax({ ...input, capitalResultAmount: capitalResult }),
      securitiesCapitalResult: { amount: capitalResult, records: [] },
    },
    facts,
  );

describe('form1344BooksOf', () => {
  it('reads one income in a year with one tax rate', () => {
    const books = booksOf({
      taxableIncomeAmount: -1000,
      taxRate: 0.23,
      specialTaxableIncomeAmount: 300,
      specialTaxRate: 0.23,
    });
    expect(books.income).toEqual({ all: -700 });
  });

  it('keeps the two incomes apart under two rates, without the capital loss', () => {
    const books = booksOf(
      {
        taxableIncomeAmount: -1000,
        taxRate: 0.12,
        // dividends of 200 and a capital loss of 500
        specialTaxableIncomeAmount: -300,
        specialTaxRate: 0.23,
        capitalLossOffsetRoom: 200,
      },
      -500,
    );
    expect(books).toMatchObject({
      income: { preferredRate: -1000, regularRate: 0 },
      capitalResult: -500,
      capitalLossOffset: 200,
    });
    // the form's capital column ends at the loss the tax report carries forward
    const { columns, issues } = computeForm1344(books, {}, null);
    expect(columns.find(({ column }) => column === 'CAPITAL')!.carriedForward).toBe(300);
    expect(columns.find(({ column }) => column === 'TECHNOLOGY_ENTERPRISE')!.carriedForward).toBe(
      1000,
    );
    expect(issues.map(({ code }) => code)).toEqual([
      'OPENING_NOT_CONFIRMED',
      'OPENING_NOT_CONFIRMED',
    ]);
  });
});
