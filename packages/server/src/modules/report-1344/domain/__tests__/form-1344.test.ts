import { describe, expect, it } from 'vitest';
import {
  computeForm1344,
  form1344Carried,
  FORM_1344_COLUMNS,
  type Form1344Amounts,
  type Form1344Books,
  type Form1344Column,
  type Form1344Result,
} from '../form-1344.js';

const books = (over: Partial<Form1344Books> = {}): Form1344Books => ({
  technologyEnterprise: false,
  income: { all: 0 },
  capitalResult: 0,
  capitalLossOffset: 0,
  deferredTaxAssetCarriedIn: false,
  lastYearCarried: {},
  lastYear1214Amounts: {},
  form1214Amounts: {},
  ...over,
});

const form = (
  over: Partial<Form1344Books> = {},
  typed: Form1344Amounts = {},
  details: string | null = null,
) => computeForm1344(books(over), typed, details);

/** Rows 1 to 5 of a column, as the form prints them */
const rows = (result: Form1344Result, column: Form1344Column) => {
  const found = result.columns.find(candidate => candidate.column === column)!;
  return [
    found.opening.amount,
    found.currentYear.amount,
    found.total,
    found.utilized.amount,
    found.carriedForward,
  ];
};
const EMPTY = [null, null, null, null, null];
const codes = (result: Form1344Result) => result.issues.map(({ code }) => code);

describe('computeForm1344', () => {
  it('has the seven columns of the form, in its order, with their 1214 fields', () => {
    expect(form().columns.map(({ column, field1214 }) => [column, field1214])).toEqual([
      ['BUSINESS', '086'],
      ['CAPITAL', '225'],
      ['SECURITIES_UNTIL_2005', '160'],
      ['REAL_SECURITIES', '096'],
      ['BUILDING_RENTAL', '126'],
      ['TECHNOLOGY_ENTERPRISE', '164'],
      ['OTHER', '065'],
    ]);
  });

  it('is empty and not required in a year with nothing to report', () => {
    const result = form();
    expect(result.required).toBe(false);
    expect(result.issues).toEqual([]);
    for (const column of FORM_1344_COLUMNS) {
      expect(rows(result, column)).toEqual(EMPTY);
    }
  });

  it('does not require the form for a profit with no carried loss', () => {
    const result = form({ income: { all: 5000 } });
    expect(result.required).toBe(false);
    expect(rows(result, 'BUSINESS')).toEqual(EMPTY);
  });

  describe('a loss year', () => {
    it('adds the business loss to the carried one and offsets nothing', () => {
      const result = form({ income: { all: -1000.4 } }, { 'BUSINESS.OPENING': 300 });
      expect(rows(result, 'BUSINESS')).toEqual([300, 1000, 1300, 0, 1300]);
      expect(result.required).toBe(true);
      expect(result.issues).toEqual([]);
    });

    it('rounds a half shekel of loss as form 6111 does, down', () => {
      // form 6111 prints the same loss as -100,000
      expect(rows(form({ income: { all: -100_000.5 } }), 'BUSINESS')[1]).toBe(100_000);
      expect(rows(form({ income: { all: -100_000.51 } }), 'BUSINESS')[1]).toBe(100_001);
      const capital = form({ capitalResult: -500.5, capitalLossOffset: 120.5 });
      expect(rows(capital, 'CAPITAL')).toEqual([null, 500, 500, 120, 380]);
      const regular = form({ income: { preferredRate: 0, regularRate: -70.5 } });
      expect(regular.issues[0].message).toContain('70 shekels');
    });

    it('puts the loss of a technology enterprise in its own column', () => {
      const result = form({
        technologyEnterprise: true,
        income: { preferredRate: -1000, regularRate: 0 },
      });
      expect(rows(result, 'TECHNOLOGY_ENTERPRISE')).toEqual([null, 1000, 1000, 0, 1000]);
      expect(rows(result, 'BUSINESS')).toEqual(EMPTY);
    });

    it('keeps the loss of a preferred enterprise that is not technological in the business column', () => {
      const result = form({ income: { preferredRate: -1000, regularRate: 0 } });
      expect(rows(result, 'BUSINESS')).toEqual([null, 1000, 1000, 0, 1000]);
    });

    it('reports a loss of the regular-rate income, and places it nowhere', () => {
      const result = form({ income: { preferredRate: 0, regularRate: -70 } });
      expect(codes(result)).toEqual(['REGULAR_RATE_LOSS_NOT_PLACED']);
      expect(result.issues[0].message).toContain('70 shekels');
      expect(result.required).toBe(false);
    });
  });

  describe('capital losses', () => {
    it('shows the whole loss of the year and the part offset against dividends and interest', () => {
      const result = form({
        income: { all: 0 },
        capitalResult: -500,
        capitalLossOffset: 120,
      });
      expect(rows(result, 'CAPITAL')).toEqual([null, 500, 500, 120, 380]);
      expect(codes(result)).toEqual(['OPENING_NOT_CONFIRMED']);
    });

    it('offsets no more than the loss when it is typed lower than in the books', () => {
      const result = form(
        { income: { all: 0 }, capitalResult: -100, capitalLossOffset: 40 },
        { 'CAPITAL.CURRENT_YEAR': 30 },
      );
      expect(rows(result, 'CAPITAL')).toEqual([null, 30, 30, 30, 0]);
      expect(codes(result)).toEqual(['OPENING_NOT_CONFIRMED']);
    });

    it('proposes a carried capital loss against a capital gain only', () => {
      const result = form(
        { income: { all: 1000 }, capitalResult: 200 },
        { 'CAPITAL.OPENING': 500 },
      );
      expect(rows(result, 'CAPITAL')).toEqual([500, null, 500, 200, 300]);
      expect(codes(result)).toEqual(['UTILIZATION_PROPOSED']);
    });

    it('uses no capital loss when there is income but no gain', () => {
      const result = form({ income: { all: 1000 } }, { 'CAPITAL.OPENING': 500 });
      expect(rows(result, 'CAPITAL')).toEqual([500, null, 500, 0, 500]);
    });
  });

  describe('a profit year with carried losses', () => {
    it('proposes the carried loss up to the income', () => {
      expect(rows(form({ income: { all: 400 } }, { 'BUSINESS.OPENING': 1000 }), 'BUSINESS')).toEqual(
        [1000, null, 1000, 400, 600],
      );
      expect(rows(form({ income: { all: 4000 } }, { 'BUSINESS.OPENING': 1000 }), 'BUSINESS')).toEqual(
        [1000, null, 1000, 1000, 0],
      );
    });

    it('never uses the same income for two losses', () => {
      const typed: Form1344Amounts = { 'CAPITAL.OPENING': 60, 'BUSINESS.OPENING': 1000 };
      const result = form({ income: { all: 100 }, capitalResult: 80 }, typed);
      expect(rows(result, 'CAPITAL')[3]).toBe(60);
      expect(rows(result, 'BUSINESS')[3]).toBe(40);
      // a typed row 4 counts as used too
      const overridden = form(
        { income: { all: 100 }, capitalResult: 80 },
        { ...typed, 'CAPITAL.UTILIZED': 10 },
      );
      expect(rows(overridden, 'BUSINESS')[3]).toBe(90);
    });

    it('offsets each business loss against the income it is kept with', () => {
      const result = form(
        { technologyEnterprise: true, income: { preferredRate: 100, regularRate: 30 } },
        { 'TECHNOLOGY_ENTERPRISE.OPENING': 500, 'BUSINESS.OPENING': 500 },
      );
      expect(rows(result, 'TECHNOLOGY_ENTERPRISE')[3]).toBe(100);
      expect(rows(result, 'BUSINESS')[3]).toBe(30);
    });
  });

  describe('typed cells', () => {
    it('win over the computed ones, which stay readable', () => {
      const result = form({ income: { all: -1000 } }, { 'BUSINESS.CURRENT_YEAR': 900 });
      expect(rows(result, 'BUSINESS')).toEqual([null, 900, 900, 0, 900]);
      expect(result.columns[0].currentYear).toEqual({
        amount: 900,
        computedAmount: 1000,
        suggestedAmount: null,
        suggestedFrom: null,
        source: 'MANUAL',
      });
    });

    it('keep a typed zero', () => {
      const result = form({ income: { all: -1000 } }, { 'BUSINESS.CURRENT_YEAR': 0 });
      expect(rows(result, 'BUSINESS')).toEqual([null, 0, 0, 0, 0]);
      expect(result.required).toBe(false);
    });

    it('fill the columns the books know nothing of', () => {
      const result = form({}, { 'REAL_SECURITIES.OPENING': 70, 'REAL_SECURITIES.UTILIZED': 20 });
      expect(rows(result, 'REAL_SECURITIES')).toEqual([70, null, 70, 20, 50]);
    });

    it("offer what last year's form 1214 carried, without filling it in", () => {
      const result = form({ lastYear1214Amounts: { '086': 800, '225': 0 } });
      expect(result.columns[0].opening).toEqual({
        amount: null,
        computedAmount: null,
        suggestedAmount: 800,
        suggestedFrom: 'FORM_1214',
        source: 'EMPTY',
      });
      expect(result.columns[1].opening.suggestedAmount).toBeNull();
      expect(result.columns[1].opening.suggestedFrom).toBeNull();
      expect(result.required).toBe(false);
    });

    it("offer what last year's form 1344 carried before what its form 1214 says", () => {
      const result = form({
        lastYearCarried: { BUSINESS: 100_001, CAPITAL: 0 },
        lastYear1214Amounts: { '086': 55_555, '225': 70, '126': 5 },
      });
      const suggested = (column: Form1344Column) => {
        const { opening } = result.columns.find(candidate => candidate.column === column)!;
        return [opening.suggestedAmount, opening.suggestedFrom];
      };
      expect(suggested('BUSINESS')).toEqual([100_001, 'FORM_1344']);
      // form 1344 used the loss up: the figure on form 1214 is not offered
      expect(suggested('CAPITAL')).toEqual([null, null]);
      // form 1344 says nothing about this one
      expect(suggested('BUILDING_RENTAL')).toEqual([5, 'FORM_1214']);
    });
  });

  describe('row 5 as other forms may use it', () => {
    const loss = { income: { all: -80_000 } };

    it('needs row 1 typed, a zero included, and says so', () => {
      const untouched = form(loss);
      expect(form1344Carried(untouched)).toEqual({});
      expect(untouched.issues).toMatchObject([
        { code: 'OPENING_NOT_CONFIRMED', severity: 'WARNING', column: 'BUSINESS' },
      ]);
      expect(form1344Carried(form(loss, { 'BUSINESS.OPENING': 0 }))).toEqual({ BUSINESS: 80_000 });
      const typed = form(loss, { 'BUSINESS.OPENING': 500_000 });
      expect(form1344Carried(typed)).toEqual({ BUSINESS: 580_000 });
      expect(typed.issues).toEqual([]);
    });

    it('leaves out a column with any error', () => {
      const typed: Form1344Amounts = { 'OTHER.OPENING': 50_000 };
      expect(form1344Carried(form({}, typed))).toEqual({});
      expect(form1344Carried(form({}, typed, 'Example merger loss'))).toEqual({ OTHER: 50_000 });
      expect(form1344Carried(form({}, { 'BUSINESS.OPENING': 1, 'BUSINESS.UTILIZED': 2 }))).toEqual(
        {},
      );
    });
  });

  describe('issues', () => {
    it('refuses more losses offset than there are', () => {
      const result = form({}, { 'BUILDING_RENTAL.OPENING': 10, 'BUILDING_RENTAL.UTILIZED': 11 });
      expect(result.issues).toMatchObject([
        { code: 'UTILIZED_ABOVE_TOTAL', severity: 'ERROR', column: 'BUILDING_RENTAL' },
      ]);
      expect(result.issues[0].message).toContain('126');
      // there is no negative loss to carry, on this form or on form 1214
      expect(rows(result, 'BUILDING_RENTAL')).toEqual([10, null, 10, 11, null]);
      // and with no loss at all in the column
      expect(codes(form({}, { 'OTHER.UTILIZED': 1 }))).toEqual(['UTILIZED_ABOVE_TOTAL']);
    });

    it('warns when form 1214 has another figure typed, and names both', () => {
      const result = form(
        { income: { all: -7655 }, form1214Amounts: { '086': 777 } },
        { 'BUSINESS.OPENING': 0 },
      );
      expect(result.issues).toMatchObject([
        { code: 'FORM_1214_DIFFERS', severity: 'WARNING', column: 'BUSINESS' },
      ]);
      expect(result.issues[0].message).toContain('777');
      expect(result.issues[0].message).toContain('7655');
      // a loss typed on form 1214 in a column this form leaves empty
      const other = form({ form1214Amounts: { '225': 9 } }, { 'BUSINESS.OPENING': 5 });
      expect(codes(other)).toEqual(['FORM_1214_DIFFERS']);
      // or that this form says is used up
      expect(codes(form({ form1214Amounts: { '086': 9 } }, { 'BUSINESS.OPENING': 0 }))).toEqual([
        'FORM_1214_DIFFERS',
      ]);
    });

    it('compares with form 1214 only a column that can be relied on', () => {
      const books = { income: { all: -100 }, form1214Amounts: { '086': 500, '065': 7 } };
      // row 1 never typed: row 5 is not yet the loss to carry
      const [opening, ...rest] = form(books).issues;
      expect(rest.map(({ code, column }) => [code, column])).toEqual([
        ['FORM_1214_DIFFERS', 'OTHER'],
      ]);
      expect(opening).toMatchObject({ code: 'OPENING_NOT_CONFIRMED', column: 'BUSINESS' });
      expect(opening.message).toMatch(/form 1214 has 500 set by hand.*row 1.*or 0/);
      expect(opening.message).not.toMatch(/not filled|\b100\b/);
      // an error comes first
      expect(codes(form(books, { 'BUSINESS.OPENING': 0, 'OTHER.OPENING': 50 }))).toEqual([
        'OTHER_LOSS_DETAILS_MISSING',
        'FORM_1214_DIFFERS',
      ]);
    });

    it('asks for row 1 when form 1214 has a loss and a zero is typed in row 2', () => {
      const books = { income: { all: -100 }, form1214Amounts: { '086': 500 } };
      const typed = { 'BUSINESS.CURRENT_YEAR': 0, 'CAPITAL.OPENING': 5 };
      expect(codes(form(books, typed))).toEqual(['OPENING_NOT_CONFIRMED']);
    });

    it('says nothing about form 1214 when this form has no loss', () => {
      expect(codes(form({ form1214Amounts: { '086': 5, '225': 9 } }))).toEqual([]);
    });

    it('does not warn when form 1214 has the same figure, or a zero for no loss', () => {
      const same = { '086': 7655, '225': 0, '299': 4 };
      expect(codes(form({ income: { all: -7655 }, form1214Amounts: same }, { 'BUSINESS.OPENING': 0 }))).toEqual([]);
    });

    it('asks what the other loss is', () => {
      const typed: Form1344Amounts = { 'OTHER.OPENING': 10 };
      expect(codes(form({}, typed))).toEqual(['OTHER_LOSS_DETAILS_MISSING']);
      expect(codes(form({}, typed, 'Example merger loss'))).toEqual([]);
    });

    it('warns when the books carry a loss and row 1 is empty', () => {
      const carried = { deferredTaxAssetCarriedIn: true };
      expect(codes(form(carried))).toEqual(['OPENING_MISSING']);
      expect(codes(form(carried, { 'BUSINESS.OPENING': 0 }))).toEqual([]);
    });
  });
});
