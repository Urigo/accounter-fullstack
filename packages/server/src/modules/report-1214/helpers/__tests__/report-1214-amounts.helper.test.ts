import { GraphQLError } from 'graphql';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLayout } from '@accounter/opcn1214-generator';
import type { AnnualTaxData } from '../../../reports/helpers/annual-tax-data.helper.js';
import type {
  TaxIncentiveRegimeProto,
  TaxIncentiveRegimeType,
  TaxIncentivesDerivation,
} from '../../../tax-incentives/types.js';
import type { Report1214ProfileProto } from '../../types.js';
import {
  CODE_SOURCES,
  codeSourcesNeedTaxData,
  computeMainFormAmounts,
  REPORT_1214_AMOUNT_RULES,
  taxableIncomeByCode,
  type Report1214AmountsData,
  type Report1214CodeSources,
} from '../report-1214-amounts.helper.js';
import { resolveReport1214TaxData } from '../report-1214-input.helper.js';

const YEAR = 2024;

/** An `AnnualTaxData`-shaped fixture: only the tax computation the code sources read. */
const TAX = {
  year: YEAR,
  ownerId: 'owner-1',
  profitLoss: { revenue: { amount: 250_000.6 } },
  taxAmounts: {
    taxableIncomeAmount: 100_000.4,
    taxRate: 0.23,
    specialTaxableIncome: { amount: 0 },
    specialTaxRate: 0.23,
    annualTaxExpenseAmount: 23_000.09,
    currentTaxExpense: 23_000.09,
    taxableLoss: 0,
    mixedRateLoss: false,
  },
} as unknown as AnnualTaxData;

function data(overrides: Partial<Report1214AmountsData> = {}): Report1214AmountsData {
  return { year: YEAR, tax: TAX, profile: { rdInvestments: [] }, ...overrides };
}

/** The books with other tax computation figures (synthetic). */
function taxWith(taxAmounts: Partial<AnnualTaxData['taxAmounts']>): AnnualTaxData {
  return { ...TAX, taxAmounts: { ...TAX.taxAmounts, ...taxAmounts } } as AnnualTaxData;
}

/** The code 165 source alone, for the tests of the computation mechanics. */
const RD_ONLY: Report1214CodeSources = { '165': CODE_SOURCES['165'] };

function regime(
  type: TaxIncentiveRegimeType,
  developmentArea: TaxIncentiveRegimeProto['developmentArea'],
): TaxIncentiveRegimeProto {
  return {
    id: `regime-${type}-${developmentArea}`,
    ownerId: 'owner-1',
    regime: type,
    isIndustrial: false,
    developmentArea,
    areaAShare: null,
    fromYear: 2020,
    toYear: null,
    electionYear: null,
    form908FiledOn: null,
    noticeDate: null,
    taxRulingReference: null,
    approvalStatus: null,
    approvalAuthority: null,
    approvalDate: null,
  } as TaxIncentiveRegimeProto;
}

/** A derivation of the active regimes: only the members the amounts read. */
function incentives(...activeRegimes: TaxIncentiveRegimeProto[]): TaxIncentivesDerivation {
  return {
    activeRegimes,
    requiresForm973: activeRegimes.length > 0,
  } as unknown as TaxIncentivesDerivation;
}

function rdInvestments(...amounts: number[]): Report1214ProfileProto['rdInvestments'] {
  return amounts.map((investmentAmount, index) => ({
    companyName: `חברה ${index + 1}`,
    investmentAmount,
  }));
}

/** A code source that reads the books (the verified table has none yet). */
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
  it('maps input codes of the layout, each with the page that defines it', () => {
    expect(Object.keys(CODE_SOURCES).sort()).toEqual([
      '020',
      '039',
      '040',
      '072',
      '081',
      '094',
      '122',
      '141',
      '142',
      '143',
      '149',
      '151',
      '152',
      '162',
      '163',
      '165',
      '263',
    ]);
    const layoutCodes = new Map(
      getLayout(YEAR).records['1000'].codes.map(def => [def.code, def] as const),
    );
    for (const [code, source] of Object.entries(CODE_SOURCES)) {
      const def = layoutCodes.get(code);
      expect(def, code).toBeDefined();
      expect(def!.derived, code).toBe(false);
      expect(source!.label, code).not.toBe('');
      expect(source!.specRef, code).toBe(`p.${def!.specPage}`);
    }
  });

  it('is frozen', () => {
    expect(Object.isFrozen(CODE_SOURCES)).toBe(true);
  });

  it('needs the books only when a code source reads them', () => {
    expect(codeSourcesNeedTaxData(YEAR)).toBe(true);
    expect(codeSourcesNeedTaxData(YEAR, RD_ONLY)).toBe(false);
    const sources: Report1214CodeSources = { '072': taxSource() };
    expect(codeSourcesNeedTaxData(YEAR, sources)).toBe(true);
    expect(codeSourcesNeedTaxData(1999, sources)).toBe(false);
    // a derived code is never computed, so it needs no books either
    expect(codeSourcesNeedTaxData(YEAR, { '008': taxSource() } as Report1214CodeSources)).toBe(
      false,
    );
  });
});

describe('computeMainFormAmounts', () => {
  it('computes code 165 as the total of the R&D investments, in whole shekels', () => {
    const { amounts, issues } = computeMainFormAmounts(
      data({ profile: { rdInvestments: rdInvestments(1000, 2500.4, 99.5) } }),
      RD_ONLY,
    );
    expect(amounts).toEqual({ '165': 1000 + 2500 + 100 });
    expect(issues).toEqual([]);
  });

  it('computes code 165 without the books', () => {
    expect(
      computeMainFormAmounts(
        data({ tax: null, profile: { rdInvestments: rdInvestments(5) } }),
        RD_ONLY,
      ).amounts,
    ).toEqual({ '165': 5 });
  });

  it('maps nothing when no source has a value', () => {
    expect(computeMainFormAmounts(data(), RD_ONLY)).toEqual({ amounts: {}, issues: [] });
    expect(computeMainFormAmounts(data({ tax: null }), RD_ONLY)).toEqual({
      amounts: {},
      issues: [],
    });
  });

  it('leaves out a 0 total of a code that does not allow 0 (165)', () => {
    expect(
      computeMainFormAmounts(data({ profile: { rdInvestments: rdInvestments(0, 0.2) } }), RD_ONLY)
        .amounts,
    ).toEqual({});
  });

  it('rounds to whole shekels and keeps 0 only where the layout allows it', () => {
    const sources: Report1214CodeSources = {
      '072': taxSource(({ tax }) => tax.taxAmounts.taxableLoss), // zeroAllowed
      '010': profileSource(() => 0.3), // not zeroAllowed: rounds to 0
      '011': taxSource(({ tax }) => tax.taxAmounts.annualTaxExpenseAmount),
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

describe('taxableIncomeByCode', () => {
  it('reports income at the regular rate, and the special-rate income, in 020', () => {
    expect(
      taxableIncomeByCode(
        taxWith({ taxableIncomeAmount: 1000, specialTaxableIncome: { amount: 200 } } as never),
        null,
        YEAR,
      ),
    ).toEqual({ amounts: { '020': 1200 }, issues: [] });
  });

  it.each([
    ['PREFERRED_ENTERPRISE', 'AREA_A', 0.075, '039'],
    ['PREFERRED_ENTERPRISE', 'OTHER', 0.16, '040'],
    ['PREFERRED_TECHNOLOGY_ENTERPRISE', 'AREA_A', 0.075, '151'],
    ['PREFERRED_TECHNOLOGY_ENTERPRISE', 'OTHER', 0.12, '152'],
    ['SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE', 'AREA_A', 0.06, '163'],
    ['SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE', 'OTHER', 0.06, '163'],
  ] as const)('reports income of a %s in %s at %d in %s', (type, area, taxRate, code) => {
    const { amounts, issues } = taxableIncomeByCode(
      taxWith({ taxableIncomeAmount: 5000, taxRate, specialTaxableIncome: { amount: 300 } } as never),
      incentives(regime(type, area)),
      YEAR,
    );
    expect(amounts).toEqual({ [code]: 5000, '020': 300 });
    expect(issues).toEqual([]);
  });

  it('leaves out reduced-rate income no active regime is taxed at, with a warning', () => {
    for (const taxIncentives of [null, incentives(regime('PREFERRED_ENTERPRISE', 'OTHER'))]) {
      const { amounts, issues } = taxableIncomeByCode(
        taxWith({ taxRate: 0.075 }),
        taxIncentives,
        YEAR,
      );
      expect(amounts).toEqual({});
      expect(issues).toEqual([
        expect.objectContaining({
          ruleId: REPORT_1214_AMOUNT_RULES.incomeCodeUnresolved,
          severity: 'warning',
        }),
      ]);
    }
  });

  it('leaves out reduced-rate income that two regimes of different codes share', () => {
    const { amounts, issues } = taxableIncomeByCode(
      taxWith({ taxRate: 0.075 }),
      incentives(
        regime('PREFERRED_ENTERPRISE', 'AREA_A'),
        regime('PREFERRED_TECHNOLOGY_ENTERPRISE', 'AREA_A'),
      ),
      YEAR,
    );
    expect(amounts).toEqual({});
    expect(issues.map(issue => issue.ruleId)).toEqual([
      REPORT_1214_AMOUNT_RULES.incomeCodeUnresolved,
    ]);
  });

  it('leaves a distributed enterprise to the profile', () => {
    const { amounts, issues } = taxableIncomeByCode(
      taxWith({ taxRate: 0.075 }),
      incentives(regime('PREFERRED_TECHNOLOGY_ENTERPRISE', 'DISTRIBUTED')),
      YEAR,
    );
    expect(amounts).toEqual({});
    expect(issues.map(issue => issue.ruleId)).toEqual([
      REPORT_1214_AMOUNT_RULES.incomeCodeUnresolved,
    ]);
  });

  it('fills no income code in a loss year, with a warning', () => {
    for (const taxAmounts of [
      { taxableIncomeAmount: -100 },
      { taxableLoss: 100, taxableIncomeAmount: 0 },
      { specialTaxableIncome: { amount: -5 } },
    ]) {
      const { amounts, issues } = taxableIncomeByCode(
        taxWith(taxAmounts as never),
        null,
        YEAR,
      );
      expect(amounts).toEqual({});
      expect(issues).toEqual([
        expect.objectContaining({
          ruleId: REPORT_1214_AMOUNT_RULES.taxableLoss,
          severity: 'warning',
        }),
      ]);
    }
  });

  it('fills nothing for no income', () => {
    expect(taxableIncomeByCode(taxWith({ taxableIncomeAmount: 0 }), null, YEAR)).toEqual({
      amounts: {},
      issues: [],
    });
  });
});

describe('the default code sources', () => {
  const toConfirm = (code: string) =>
    expect.objectContaining({
      ruleId: REPORT_1214_AMOUNT_RULES.toConfirm,
      severity: 'info',
      code,
    });

  it('computes the income, the turnover and the 0 defaults of 072 and 081 from the books', () => {
    const { amounts, issues } = computeMainFormAmounts(data());
    expect(amounts).toEqual({ '020': 100_000, '094': 250_001, '072': 0, '081': 0 });
    expect(issues).toEqual([toConfirm('072'), toConfirm('081')]);
  });

  it('raises the income issues once', () => {
    const { amounts, issues } = computeMainFormAmounts(data({ tax: taxWith({ taxRate: 0.075 }) }));
    expect(amounts).not.toHaveProperty('020');
    expect(issues.map(issue => issue.ruleId)).toEqual([
      REPORT_1214_AMOUNT_RULES.incomeCodeUnresolved,
      REPORT_1214_AMOUNT_RULES.toConfirm,
      REPORT_1214_AMOUNT_RULES.toConfirm,
    ]);
  });

  it('routes reduced-rate income by the active regime', () => {
    const { amounts } = computeMainFormAmounts(
      data({
        tax: taxWith({ taxRate: 0.12 }),
        taxIncentives: incentives(regime('PREFERRED_TECHNOLOGY_ENTERPRISE', 'OTHER')),
      }),
    );
    expect(amounts).toMatchObject({ '152': 100_000 });
    expect(amounts).not.toHaveProperty('020');
  });

  it('fills the dividend codes from the dividends of the year', () => {
    const dividends = { distributions: 2, gross: 10_000.4, withheld: 2000.08 };
    const { amounts, issues } = computeMainFormAmounts(data({ tax: null, dividends }));
    expect(amounts).toEqual({ '072': 0, '081': 0, '141': 2, '142': 10_000, '143': 2000 });
    expect(issues).toEqual([toConfirm('072'), toConfirm('081')]);
  });

  it('fills 149 with the whole dividend, to confirm, while a preferred or technological regime is active', () => {
    const dividends = { distributions: 1, gross: 8000, withheld: 1600 };
    const { amounts, issues } = computeMainFormAmounts(
      data({
        tax: null,
        dividends,
        taxIncentives: incentives(regime('PREFERRED_TECHNOLOGY_ENTERPRISE', 'AREA_A')),
      }),
    );
    expect(amounts['149']).toBe(8000);
    expect(issues).toContainEqual(toConfirm('149'));
    // without such a regime, 149 stays out
    expect(
      computeMainFormAmounts(data({ tax: null, dividends, taxIncentives: incentives() })).amounts,
    ).not.toHaveProperty('149');
  });

  it.each([
    [false, false, 9],
    [true, false, 1],
    [false, true, 2],
    [true, true, 3],
  ])(
    'sets 263 from the declarations (tax planning %s, related-party transactions %s): %d',
    (hasTaxPlanningAction, hadRelatedPartyTransactions, expected) => {
      const { amounts } = computeMainFormAmounts(
        data({
          tax: null,
          profile: {
            rdInvestments: [],
            declarations: { hasTaxPlanningAction, hadRelatedPartyTransactions },
          },
        }),
      );
      expect(amounts['263']).toBe(expected);
    },
  );

  it('sets 162 and 122 from the declarations, and leaves out unanswered ones', () => {
    const amountsOf = (declarations: Report1214ProfileProto['declarations']) =>
      computeMainFormAmounts(data({ tax: null, profile: { rdInvestments: [], declarations } }))
        .amounts;
    expect(
      amountsOf({ partOfMultinationalGroup: true, requestsAdvancePayments: true }),
    ).toMatchObject({ '162': 1, '122': 1 });
    expect(
      amountsOf({ partOfMultinationalGroup: false, requestsAdvancePayments: false }),
    ).toMatchObject({ '162': 9, '122': 2 });
    const unanswered = amountsOf({ hasTaxPlanningAction: true });
    for (const code of ['122', '162', '263']) {
      expect(unanswered).not.toHaveProperty(code);
    }
  });
});

describe('resolveReport1214TaxData', () => {
  const params = (overrides: Partial<Parameters<typeof resolveReport1214TaxData>[0]> = {}) => ({
    year: YEAR,
    ownerId: 'owner-1',
    isActiveOwner: vi.fn(async () => true),
    load: vi.fn(async () => TAX),
    codeSources: { '011': taxSource() } as Report1214CodeSources,
    ...overrides,
  });

  it('loads nothing while no code needs the books', async () => {
    const p = params({ codeSources: RD_ONLY });
    expect(await resolveReport1214TaxData(p)).toEqual({ tax: null, issues: [] });
    expect(p.isActiveOwner).not.toHaveBeenCalled();
    expect(p.load).not.toHaveBeenCalled();
  });

  describe('when a code needs the books', () => {
    it('loads the books of the active owner', async () => {
      const p = params();
      expect(await resolveReport1214TaxData(p)).toEqual({ tax: TAX, issues: [] });
      expect(p.load).toHaveBeenCalledOnce();
    });

    it('skips another owner, with a warning', async () => {
      const p = params({ isActiveOwner: vi.fn(async () => false) });
      const result = await resolveReport1214TaxData(p);
      expect(p.load).not.toHaveBeenCalled();
      expect(result.tax).toBeNull();
      expect(result.issues).toEqual([
        expect.objectContaining({
          ruleId: REPORT_1214_AMOUNT_RULES.computationSkipped,
          severity: 'warning',
          message: expect.stringContaining('not the active business'),
        }),
      ]);
    });

    it('skips a year without a layout before checking anything else', async () => {
      const p = params({ year: 1999 });
      expect(await resolveReport1214TaxData(p)).toEqual({ tax: null, issues: [] });
      expect(p.isActiveOwner).not.toHaveBeenCalled();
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
