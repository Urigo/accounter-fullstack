import { describe, expect, it } from 'vitest';
import {
  computeForm1344,
  type Form1344Amounts,
  type Form1344Books,
} from '../../../report-1344/domain/form-1344.js';
import type { Report1214AmountProto } from '../../types.js';
import { computeMainFormAmounts } from '../report-1214-amounts.helper.js';
import { form1344Issues, REPORT_1214_FORM_1344_RULES } from '../report-1214-form-1344.helper.js';

const YEAR = 2024;

const form = (typed: Form1344Amounts = {}, over: Partial<Form1344Books> = {}) =>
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
    null,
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
  it('warns when the figure set by hand is another one, and names both', () => {
    const issues = form1344Issues(YEAR, form({}, { income: { all: -7655 } }), [
      override('086', 777),
    ]);
    expect(issues).toEqual([
      expect.objectContaining({
        ruleId: REPORT_1214_FORM_1344_RULES.differs,
        severity: 'warning',
        code: '086',
        path: 'amounts["086"]',
      }),
    ]);
    expect(issues[0].message).toContain('777');
    expect(issues[0].message).toContain('7655');
  });

  it('warns about a loss that form 1344 does not have', () => {
    expect(form1344Issues(YEAR, form(), [override('225', 50)])).toHaveLength(1);
  });

  it('is silent when both say the same, or when form 1344 could not be computed', () => {
    const loss = form({}, { income: { all: -7655 } });
    expect(form1344Issues(YEAR, loss, [override('086', 7655), override('225', 0)])).toEqual([]);
    expect(form1344Issues(YEAR, null, [override('086', 777)])).toEqual([]);
  });

  it('says that a column with more losses offset than there are gives no amount', () => {
    const invalid = form({ 'BUSINESS.OPENING': 10, 'BUSINESS.UTILIZED': 11 });
    expect(form1344Issues(YEAR, invalid, [])).toEqual([
      expect.objectContaining({
        ruleId: REPORT_1214_FORM_1344_RULES.invalid,
        severity: 'warning',
        code: '086',
      }),
    ]);
  });
});
