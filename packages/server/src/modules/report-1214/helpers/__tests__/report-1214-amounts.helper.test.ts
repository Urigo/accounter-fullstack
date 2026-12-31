import { GraphQLError } from 'graphql';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnnualTaxData } from '../../../reports/helpers/annual-tax-data.helper.js';
import type { Report1214ProfileProto } from '../../types.js';
import {
  CODE_SOURCES,
  codeSourcesNeedTaxData,
  computeMainFormAmounts,
  excessExpensesIssues,
  REPORT_1214_AMOUNT_RULES,
  type Report1214AmountsData,
  type Report1214CodeSources,
} from '../report-1214-amounts.helper.js';
import { resolveReport1214TaxData } from '../report-1214-input.helper.js';

const YEAR = 2024;

/** An `AnnualTaxData`-shaped fixture: only the P&L and tax computation the code sources read. */
const TAX = {
  year: YEAR,
  ownerId: 'owner-1',
  profitLoss: { revenue: { amount: 1_000_000.4, records: [] } },
  taxAmounts: {
    taxableIncomeAmount: 100_000.4,
    taxRate: 0.23,
    specialTaxableIncome: { amount: 0 },
    specialTaxRate: 0.23,
    currentTaxExpense: 23_000.09,
    taxableLoss: 0,
    mixedRateLoss: false,
    businessTripsExcessExpensesAmount: 1200.3,
    salaryExcessExpensesAmount: 300.3,
  },
} as unknown as AnnualTaxData;

function data(overrides: Partial<Report1214AmountsData> = {}): Report1214AmountsData {
  return { year: YEAR, tax: TAX, profile: { rdInvestments: [] }, ...overrides };
}

function rdInvestments(...amounts: number[]): Report1214ProfileProto['rdInvestments'] {
  return amounts.map((investmentAmount, index) => ({
    companyName: `חברה ${index + 1}`,
    investmentAmount,
  }));
}

/** A code source that reads the books. */
function taxSource(
  compute: (data: { tax: AnnualTaxData }) => number | undefined = () => undefined,
) {
  return { label: 'test', specRef: 'p.0', requiresTaxData: true, compute } as const;
}

/** A code source that needs no books. */
function profileSource(compute: () => number | undefined) {
  return { label: 'test', specRef: 'p.0', requiresTaxData: false, compute } as const;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CODE_SOURCES', () => {
  it('maps only codes verified against the layout specification', () => {
    expect(Object.keys(CODE_SOURCES).sort()).toEqual([
      '029',
      '065',
      '072',
      '086',
      '094',
      '096',
      '126',
      '160',
      '164',
      '165',
      '225',
      '290',
      '299',
    ]);
    for (const source of Object.values(CODE_SOURCES)) {
      expect(source!.label).not.toBe('');
      expect(source!.specRef).toMatch(/^p\.\d+$/);
    }
  });

  it('is frozen', () => {
    expect(Object.isFrozen(CODE_SOURCES)).toBe(true);
  });

  it('needs the books for the excess expenses (072) and the turnover (094) only', () => {
    expect(codeSourcesNeedTaxData(YEAR)).toBe(true);
    expect(codeSourcesNeedTaxData(YEAR, { '165': CODE_SOURCES['165']! })).toBe(false);
    const sources: Report1214CodeSources = { '072': taxSource() };
    expect(codeSourcesNeedTaxData(YEAR, sources)).toBe(true);
    expect(codeSourcesNeedTaxData(1999, sources)).toBe(false);
    // a derived code is never computed, so it needs no books either
    expect(codeSourcesNeedTaxData(YEAR, { '008': taxSource() } as Report1214CodeSources)).toBe(
      false,
    );
  });
});

describe('excessExpensesIssues', () => {
  type Row = Parameters<typeof excessExpensesIssues>[2][number];
  const computed = (amount: number): Row => ({
    code: '072',
    amount,
    source: 'COMPUTED',
    computedAmount: amount,
  });
  const override = (code: string, amount: number, computedAmount: number | null = null): Row => ({
    code,
    amount,
    source: 'OVERRIDE',
    computedAmount,
  });
  const ruleIds = (rows: Row[], tax: AnnualTaxData | null = TAX) =>
    excessExpensesIssues(YEAR, tax, rows).map(issue => issue.ruleId);

  it('says nothing about a computed 072 with every trip summarised', () => {
    expect(excessExpensesIssues(YEAR, TAX, [computed(1501)])).toEqual([]);
    expect(excessExpensesIssues(YEAR, null, [])).toEqual([]);
  });

  it('warns that 072 may be too low when business trips could not be summarised', () => {
    const tax = {
      ...TAX,
      taxAmounts: { ...TAX.taxAmounts, unsummarisedBusinessTrips: ['Berlin 05/2024'] },
    } as unknown as AnnualTaxData;
    expect(excessExpensesIssues(YEAR, tax, [computed(0)])).toEqual([
      {
        ruleId: REPORT_1214_AMOUNT_RULES.excessExpensesIncomplete,
        severity: 'warning',
        path: 'amounts["072"]',
        code: '072',
        message: expect.stringContaining('could not be summarised in full'),
      },
    ]);
  });

  it('warns that a locked year leaves out its part of trips that cross the year end', () => {
    const tax = {
      ...TAX,
      taxAmounts: {
        ...TAX.taxAmounts,
        yearEndBusinessTripsLeftOut: [{ name: 'London 12/2024', amount: 400 }],
      },
    } as unknown as AnnualTaxData;
    expect(excessExpensesIssues(YEAR, tax, [computed(0)])).toEqual([
      {
        ruleId: REPORT_1214_AMOUNT_RULES.excessExpensesYearEndTripsLeftOut,
        severity: 'warning',
        path: 'amounts["072"]',
        code: '072',
        message: expect.stringContaining(`leave out 400 of business trips that cross the year end`),
      },
    ]);
  });

  it('notes an override of 072 that differs from the computed amount', () => {
    // an override typed while 072 had no computed amount, such as a 0
    expect(excessExpensesIssues(YEAR, TAX, [override('072', 0, 1501)])).toEqual([
      {
        ruleId: REPORT_1214_AMOUNT_RULES.excessExpensesOverridden,
        severity: 'info',
        path: 'amounts["072"]',
        code: '072',
        message:
          'Code 072 (excess expenses) is set by hand to 0, while the tax adjustment report computes 1501. The amount set by hand is used: remove it from the 1214 profile to use the computed one',
      },
    ]);
    // the same amount, or no computed amount to compare with (the books were not loaded)
    expect(ruleIds([override('072', 1501, 1501)])).toEqual([]);
    expect(ruleIds([override('072', 500)], null)).toEqual([]);
  });

  it('warns when 014 says 012 is greater than 072 and it is not', () => {
    const conflict = REPORT_1214_AMOUNT_RULES.excessAdvancesChoiceConflict;
    for (const choice of [2, 12]) {
      // an answer given while 072 was 0, with advances of 1000
      expect(ruleIds([override('012', 1000), override('014', choice), computed(1501)])).toEqual([
        conflict,
      ]);
      // 012 missing counts as 0, and equal amounts are not "greater"
      expect(ruleIds([override('014', choice), computed(0)])).toEqual([conflict]);
      expect(ruleIds([override('012', 2000), override('014', choice), computed(1501)])).toEqual([]);
    }
    // 1 is about code 010 only, and an unanswered 014 is not checked
    expect(ruleIds([override('012', 1000), override('014', 1), computed(1501)])).toEqual([]);
    expect(ruleIds([override('012', 2000), computed(1501)])).toEqual([]);
    expect(
      excessExpensesIssues(YEAR, TAX, [
        override('012', 1000),
        override('014', 2),
        computed(1501),
      ])[0],
    ).toMatchObject({
      severity: 'warning',
      path: 'amounts["014"]',
      code: '014',
      message:
        'Code 014 is set to 2, which says that the advances on excess expenses (code 012) are greater than the excess expenses (code 072), but code 012 is 1000 and code 072 is 1501. Check codes 012, 014 and 072 in the 1214 profile',
    });
  });
});

describe('computeMainFormAmounts', () => {
  it('computes code 165 as the total of the R&D investments, in whole shekels', () => {
    const { amounts, issues } = computeMainFormAmounts(
      data({ profile: { rdInvestments: rdInvestments(1000, 2500.4, 99.5) } }),
    );
    expect(amounts).toEqual({ '072': 1501, '094': 1_000_000, '165': 1000 + 2500 + 100 });
    expect(issues).toEqual([]);
  });

  it('computes code 094 as the year\'s revenue, in whole shekels', () => {
    expect(computeMainFormAmounts(data()).amounts).toMatchObject({ '094': 1_000_000 });
  });

  it('computes code 072 as the excess expenses of the tax adjustment report, never negative', () => {
    const withExcess = (businessTrips: number, salary: number) =>
      ({
        ...TAX,
        taxAmounts: {
          ...TAX.taxAmounts,
          businessTripsExcessExpensesAmount: businessTrips,
          salaryExcessExpensesAmount: salary,
        },
      }) as unknown as AnnualTaxData;
    const code072 = (tax: AnnualTaxData) => computeMainFormAmounts(data({ tax })).amounts['072'];
    // the sum is rounded once, as form 6111 rounds its line 110
    expect(code072(TAX)).toBe(1501);
    // the form requires the code and allows 0
    expect(code072(withExcess(0, 0))).toBe(0);
    // a net refund is not an excess expense
    expect(code072(withExcess(100, -400))).toBe(0);
  });

  it('keeps a 094 of 0 (the layout allows it) and leaves out a negative revenue', () => {
    const withRevenue = (amount: number) =>
      ({ ...TAX, profitLoss: { revenue: { amount, records: [] } } }) as unknown as AnnualTaxData;
    expect(computeMainFormAmounts(data({ tax: withRevenue(0) })).amounts['094']).toBe(0);
    expect(computeMainFormAmounts(data({ tax: withRevenue(-5) })).amounts).not.toHaveProperty(
      '094',
    );
  });

  it('leaves out 072 and 094 when the books were not loaded', () => {
    expect(computeMainFormAmounts(data({ tax: null })).amounts).toEqual({});
  });

  it('computes code 165 without the books', () => {
    expect(
      computeMainFormAmounts(data({ tax: null, profile: { rdInvestments: rdInvestments(5) } }))
        .amounts,
    ).toEqual({ '165': 5 });
  });

  it('maps nothing when no source has a value', () => {
    expect(computeMainFormAmounts(data({ tax: null }))).toEqual({ amounts: {}, issues: [] });
    expect(computeMainFormAmounts(data(), { '011': taxSource() })).toEqual({
      amounts: {},
      issues: [],
    });
  });

  it('leaves out a 0 total of a code that does not allow 0 (165)', () => {
    expect(
      computeMainFormAmounts(
        data({ tax: null, profile: { rdInvestments: rdInvestments(0, 0.2) } }),
      ).amounts,
    ).toEqual({});
  });

  it('rounds to whole shekels and keeps 0 only where the layout allows it', () => {
    const sources: Report1214CodeSources = {
      '072': taxSource(({ tax }) => tax.taxAmounts.taxableLoss), // zeroAllowed
      '010': profileSource(() => 0.3), // not zeroAllowed: rounds to 0
      '011': taxSource(({ tax }) => tax.taxAmounts.currentTaxExpense),
      '012': profileSource(() => -0.4), // -0 is 0
    };
    expect(computeMainFormAmounts(data(), sources).amounts).toEqual({ '072': 0, '011': 23_000 });
  });

  it('skips the codes that need the books when they were not loaded', () => {
    const compute = vi.fn(() => 1);
    expect(
      computeMainFormAmounts(data({ tax: null }), { '011': taxSource(compute) }).amounts,
    ).toEqual({});
    expect(compute).not.toHaveBeenCalled();
  });

  it('never computes a derived code or one the layout lacks', () => {
    const sources = {
      '008': taxSource(() => 1), // derived from appliesAccountingStandards
      '999': taxSource(() => 1),
    } as Report1214CodeSources;
    expect(computeMainFormAmounts(data(), sources).amounts).toEqual({});
  });

  it('computes nothing for a year without a layout', () => {
    expect(
      computeMainFormAmounts(data({ year: 1999, profile: { rdInvestments: rdInvestments(5) } })),
    ).toEqual({ amounts: {}, issues: [] });
  });

  it('reports a non-finite computed amount instead of writing it', () => {
    const { amounts, issues } = computeMainFormAmounts(data(), {
      '011': taxSource(() => Number.NaN),
    });
    expect(amounts).toEqual({});
    expect(issues).toEqual([
      expect.objectContaining({
        ruleId: REPORT_1214_AMOUNT_RULES.computedInvalid,
        severity: 'warning',
        code: '011',
        path: 'amounts["011"]',
      }),
    ]);
  });
});

describe('resolveReport1214TaxData', () => {
  const params = (overrides: Partial<Parameters<typeof resolveReport1214TaxData>[0]> = {}) => ({
    year: YEAR,
    load: vi.fn(async () => TAX),
    codeSources: { '011': taxSource() } as Report1214CodeSources,
    ...overrides,
  });

  it('loads nothing while no code needs the books', async () => {
    const p = params({ codeSources: { '165': CODE_SOURCES['165']! } });
    expect(await resolveReport1214TaxData(p)).toEqual({ tax: null, issues: [] });
    expect(p.load).not.toHaveBeenCalled();
  });

  describe('when a code needs the books', () => {
    it('loads the books for the turnover (094) of CODE_SOURCES', async () => {
      const p = params({ codeSources: undefined }); // CODE_SOURCES
      expect(await resolveReport1214TaxData(p)).toEqual({ tax: TAX, issues: [] });
      expect(p.load).toHaveBeenCalledOnce();
    });

    it('loads the books of the owner', async () => {
      const p = params();
      expect(await resolveReport1214TaxData(p)).toEqual({ tax: TAX, issues: [] });
      expect(p.load).toHaveBeenCalledOnce();
    });

    it('skips a year without a layout before loading anything', async () => {
      const p = params({ year: 1999 });
      expect(await resolveReport1214TaxData(p)).toEqual({ tax: null, issues: [] });
      expect(p.load).not.toHaveBeenCalled();
    });

    it('reports a failing tax computation and goes on without the books', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const p = params({
        load: vi.fn(async () => {
          throw new GraphQLError('No tax rate for year');
        }),
      });
      const result = await resolveReport1214TaxData(p);
      expect(result.tax).toBeNull();
      expect(result.issues).toEqual([
        expect.objectContaining({
          ruleId: REPORT_1214_AMOUNT_RULES.computationFailed,
          severity: 'warning',
          message: expect.stringContaining('No tax rate for year'),
        }),
      ]);
      expect(console.error).toHaveBeenCalledOnce();
    });

    it('does not echo the message of an unexpected error', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const error = new Error('connect ECONNREFUSED 10.0.0.5:5432 (secret detail)');
      const result = await resolveReport1214TaxData(
        params({
          load: vi.fn(async () => {
            throw error;
          }),
        }),
      );
      expect(result.issues).toHaveLength(1);
      expect(result.issues[0]).toMatchObject({
        ruleId: REPORT_1214_AMOUNT_RULES.computationFailed,
        message: expect.stringContaining('see server log'),
      });
      expect(result.issues[0].message).not.toContain('secret detail');
      expect(console.error).toHaveBeenCalledWith(
        'Failed to compute 1214 amounts from the books:',
        error,
      );
    });
  });
});
