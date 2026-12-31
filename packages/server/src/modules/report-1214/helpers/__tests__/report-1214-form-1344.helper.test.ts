import { describe, expect, it } from 'vitest';
import {
  computeForm1344,
  type Form1344Amounts,
  type Form1344Books,
  type Form1344Result,
} from '../../../report-1344/domain/form-1344.js';
import type { Report1214AmountProto } from '../../types.js';
import { computeMainFormAmounts } from '../report-1214-amounts.helper.js';
import { form1344Issues, REPORT_1214_FORM_1344_RULES } from '../report-1214-form-1344.helper.js';

const YEAR = 2024;

const form = (
  typed: Form1344Amounts = {},
  over: Partial<Form1344Books> = {},
  details: string | null = 'Example merger loss',
) =>
  computeForm1344(
    {
      technologyEnterprise: false,
      income: { all: 0 },
      capitalResult: 0,
      capitalLossOffset: 0,
      deferredTaxAssetCarriedIn: false,
      lastYearCarried: {},
      lastYear1214Amounts: {},
      form1214Amounts: {},
      ...over,
    },
    typed,
    details,
  );
const amountsOf = (form1344: ReturnType<typeof form> | null) =>
  computeMainFormAmounts({ year: YEAR, tax: null, form1344, profile: { rdInvestments: [] } })
    .amounts;
const override = (code: string, amount: number): Report1214AmountProto => ({
  code,
  amount,
  source: 'OVERRIDE',
  computedAmount: null,
  defaultAmount: null,
  label: null,
});

describe('the loss fields of form 1214, from form 1344', () => {
  it('takes row 5 of each column', () => {
    const typed = Object.fromEntries(
      [
        'BUSINESS',
        'CAPITAL',
        'SECURITIES_UNTIL_2005',
        'REAL_SECURITIES',
        'BUILDING_RENTAL',
        'TECHNOLOGY_ENTERPRISE',
        'OTHER',
      ].map((column, index) => [`${column}.OPENING`, index + 1]),
    );
    expect(amountsOf(form(typed))).toEqual({
      '086': 1,
      '225': 2,
      '160': 3,
      '096': 4,
      '126': 5,
      '164': 6,
      '065': 7,
    });
  });

  it('fills nothing without a loss, without the form, or from a column that cannot be', () => {
    expect(amountsOf(form())).toEqual({});
    expect(amountsOf(null)).toEqual({});
    expect(amountsOf(form({ 'BUSINESS.OPENING': 10, 'BUSINESS.UTILIZED': 11 }))).toEqual({});
  });
});

describe('form1344Issues', () => {
  const { differs, invalid, openingMissing } = REPORT_1214_FORM_1344_RULES;
  const loss = { income: { all: -7655 } };
  const found = (...args: Parameters<typeof form1344Issues>) =>
    form1344Issues(...args).map(({ ruleId, severity, code }) => [ruleId, severity, code]);

  // Removing the amount from the profile helps only where form 1344 then fills the field
  describe('a figure set by hand that is not the one of form 1344', () => {
    const only = (result: Form1344Result, code: string, amount: number) => {
      const issues = form1344Issues(YEAR, result, [override(code, amount)]);
      expect(issues).toHaveLength(1);
      return issues[0];
    };

    it('names both, and offers to remove it, when row 1 is typed', () => {
      const issue = only(form({ 'BUSINESS.OPENING': 0 }, loss), '086', 777);
      expect(issue).toMatchObject({ ruleId: differs, severity: 'warning', code: '086' });
      expect(issue.message).toMatch(/777.*7655.*remove it/);
    });

    it('asks for row 1 when it was never typed, and does not call row 5 the loss to carry', () => {
      const issue = only(form({}, { income: { all: -100 } }), '086', 500);
      expect(issue).toMatchObject({ ruleId: openingMissing, severity: 'warning', code: '086' });
      expect(issue.message).toMatch(/set by hand to 500.*\(row 1\).*or 0 when there are none/);
      expect(issue.message).not.toMatch(/remove|\b100\b/);
    });

    it.each([
      ['with a row 5', { 'OTHER.OPENING': 50 }, '065'],
      ['without one', { 'BUSINESS.OPENING': 10, 'BUSINESS.UTILIZED': 11 }, '086'],
    ])('asks to correct a column with an error, %s', (_, typed, code) => {
      const issue = only(form(typed, {}, null), code, 777);
      expect(issue).toMatchObject({ ruleId: invalid, severity: 'warning', code });
      expect(issue.message).toMatch(/set by hand to 777.*has an error. Correct form 1344/);
      expect(issue.message).not.toContain('remove');
    });

    it('does not offer to remove it when row 1 is typed as 0 and no column has a loss', () => {
      const noLoss = form({ 'BUSINESS.OPENING': 0 });
      // form 1344 is not attached then, so it fills nothing
      expect(amountsOf(noLoss)).toEqual({});
      const issue = only(noLoss, '086', 500);
      expect(issue).toMatchObject({ ruleId: differs, severity: 'warning', code: '086' });
      expect(issue.message).toMatch(/set by hand to 500.*has no loss in its column/);
      expect(issue.message).not.toContain('remove');
    });

    it('asks for the loss on form 1344 when its column is empty', () => {
      const issue = only(form({ 'BUSINESS.OPENING': 0 }, loss), '225', 50) ;
      expect(issue).toMatchObject({ ruleId: differs, severity: 'warning', code: '225' });
      expect(issue.message).toMatch(/set by hand to 50.*has no loss in its column/);
      expect(issue.message).not.toContain('remove');
    });
  });

  it('warns about a loss in a column that form 1344 leaves empty', () => {
    const typed = { 'BUSINESS.OPENING': 5 };
    expect(found(YEAR, form(typed), [override('225', 50)])).toEqual([[differs, 'warning', '225']]);
  });

  it('is silent when both say the same, or when form 1344 has no loss or was not computed', () => {
    const same = [override('086', 7655), override('225', 0)];
    expect(found(YEAR, form({}, loss), same)).toEqual([]);
    expect(found(YEAR, form({ 'BUSINESS.OPENING': 0 }, loss), same)).toEqual([]);
    expect(found(YEAR, form({ 'OTHER.OPENING': 50 }, {}, null), [override('065', 50)])).toEqual([]);
    expect(found(YEAR, form(), [override('086', 777), override('225', 5)])).toEqual([]);
    expect(found(YEAR, null, [override('086', 777)])).toEqual([]);
  });

  it('fills nothing while row 1 was never typed, and gives the reason', () => {
    const untouched = form({}, { income: { all: -80_000 }, deferredTaxAssetCarriedIn: true });
    expect(amountsOf(untouched)).toEqual({});
    expect(found(YEAR, untouched, [])).toEqual([[openingMissing, 'warning', '086']]);
    expect(form1344Issues(YEAR, untouched, [])[0].message).toContain('80000');

    // a zero says there are none
    const confirmed = form({ 'BUSINESS.OPENING': 0 }, { income: { all: -80_000 } });
    expect(amountsOf(confirmed)).toEqual({ '086': 80_000 });
    expect(found(YEAR, confirmed, [])).toEqual([]);
  });

  it('says that losses in the books are on neither form', () => {
    const profitYear = form({}, { income: { all: 10 }, deferredTaxAssetCarriedIn: true });
    expect(found(YEAR, profitYear, [])).toEqual([[openingMissing, 'warning', '086']]);
    expect(found(YEAR, profitYear, [override('086', 50)])).toEqual([]);
  });

  it.each([
    ['more losses offset than there are', { 'BUSINESS.OPENING': 10, 'BUSINESS.UTILIZED': 11 }, '086'],
    ['an other loss that is not specified', { 'OTHER.OPENING': 50_000 }, '065'],
  ])('does not fill a column with an error: %s', (_, typed, code) => {
    const withError = form(typed, {}, null);
    expect(amountsOf(withError)).toEqual({});
    expect(form1344Issues(YEAR, withError, [])).toEqual([
      expect.objectContaining({
        ruleId: invalid,
        code,
        message: expect.stringContaining('is not filled'),
      }),
    ]);
  });

  it('does not say a field is not filled when it is set by hand', () => {
    const withError = form({ 'BUSINESS.OPENING': 10, 'BUSINESS.UTILIZED': 11 });
    const [issue, ...rest] = form1344Issues(YEAR, withError, [override('086', 777)]);
    expect(rest).toEqual([]);
    expect(issue.ruleId).toBe(invalid);
    expect(issue.message).toContain('set by hand to 777');
    expect(issue.message).not.toContain('not filled');
  });
});
