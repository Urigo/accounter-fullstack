import { describe, expect, it } from 'vitest';
import {
  buildPartA,
  buildPartB,
  eligibilityFactsFromPartA,
  evaluateEligibility,
  type EligibilityFacts,
  type EligibilityMeasures,
  type EligibilityTestId,
  type PartBInput,
} from '../index.js';
import { flatPartBInput, partAInput, partBInput, partBYears, PFE, PTE } from './fixtures.js';

const NO_FACTS: EligibilityFacts = { ventureCapital: false, innovationAuthorityApproval: false };

/** Part B eligibility of the flat company (R&D test only), with changes. */
function flat(overrides: Partial<PartBInput> = {}) {
  return buildPartB(flatPartBInput(overrides));
}

const statuses = (result: ReturnType<typeof flat>) =>
  Object.fromEntries(
    Object.entries(result.eligibility!.tests).map(([id, test]) => [id, test.status]),
  ) as Record<EligibilityTestId, string>;

const ruleIds = (result: ReturnType<typeof flat>) => result.issues.map(found => found.ruleId);

describe('the R&D test', () => {
  it('holds at exactly 7%', () => {
    // 840 000 over 12 000 000 is exactly 7%
    const result = flat({
      years: partBYears({
        revenue: Array.from({ length: 5 }, () => 12_000_000),
        rdExpenses: Array.from({ length: 4 }, () => 840_000),
        headcount: Array.from({ length: 5 }, () => 60),
      }),
    });
    expect(result.values![12].avg).toBe(7);
    expect(statuses(result).RD_RATIO).toBe('HOLDS');
  });

  it('fails just below 7%', () => {
    const result = flat({
      years: partBYears({
        revenue: Array.from({ length: 5 }, () => 12_000_000),
        rdExpenses: Array.from({ length: 4 }, () => 839_999),
        headcount: Array.from({ length: 5 }, () => 60),
      }),
    });
    expect(statuses(result).RD_RATIO).toBe('FAILS');
  });

  it('holds with "מעל 75" whatever the revenue is', () => {
    const result = flat({
      years: partBYears({
        revenue: Array.from({ length: 5 }, () => 5_000_000_000),
        rdExpenses: Array.from({ length: 4 }, () => 80_000_000),
        headcount: Array.from({ length: 5 }, () => 60),
      }),
    });
    expect(result.values![12].avg).toBe('מעל 75');
    expect(statuses(result).RD_RATIO).toBe('HOLDS');
  });

  it('is unknown when row 12 is blank', () => {
    const result = flat({
      years: partBYears({
        revenue: Array.from({ length: 5 }, () => 12_000_000),
        rdExpenses: [1_200_000, 1_200_000, null, 1_200_000],
        headcount: Array.from({ length: 5 }, () => 60),
      }),
    });
    expect(statuses(result).RD_RATIO).toBe('UNKNOWN');
  });
});

describe('the alternatives', () => {
  it('none holds for the flat company, which passes the R&D test only', () => {
    const result = flat();
    expect(statuses(result)).toEqual({
      RD_RATIO: 'HOLDS',
      RD_EMPLOYEES: 'FAILS',
      VENTURE_CAPITAL: 'FAILS',
      REVENUE_GROWTH: 'FAILS',
      HEADCOUNT_GROWTH: 'FAILS',
      INNOVATION_AUTHORITY_APPROVAL: 'FAILS',
    });
    expect(result.eligibility?.status).toBe('NOT_ELIGIBLE');
    expect(result.eligibility?.eligibleBy).toEqual([]);
  });

  it('R&D employees: holds at exactly 20%', () => {
    const result = flat({ rdEmployees: 12 });
    expect(result.values![15].year).toBe(20);
    expect(statuses(result).RD_EMPLOYEES).toBe('HOLDS');
    expect(result.eligibility?.status).toBe('ELIGIBLE');
    expect(result.eligibility?.eligibleBy).toEqual(['RD_RATIO', 'RD_EMPLOYEES']);
  });

  it('R&D employees: fails just below 20%', () => {
    expect(statuses(flat({ rdEmployees: 11.9 })).RD_EMPLOYEES).toBe('FAILS');
  });

  it('R&D employees: holds with "מעל 200"', () => {
    const result = flat({
      years: partBYears({
        revenue: Array.from({ length: 5 }, () => 12_000_000),
        rdExpenses: Array.from({ length: 4 }, () => 1_200_000),
        headcount: Array.from({ length: 5 }, () => 1000),
      }),
      rdEmployees: 200,
    });
    expect(result.values![15].year).toBe('מעל 200');
    expect(statuses(result).RD_EMPLOYEES).toBe('HOLDS');
  });

  it('R&D employees: is unknown when the count cannot be told', () => {
    const result = flat({ rdEmployees: null });
    expect(statuses(result).RD_EMPLOYEES).toBe('UNKNOWN');
    expect(result.eligibility?.status).toBe('UNDETERMINED');
  });

  it('venture capital: holds when field 4 says so', () => {
    const result = flat({ facts: { ...NO_FACTS, ventureCapital: true } });
    expect(statuses(result).VENTURE_CAPITAL).toBe('HOLDS');
    expect(result.eligibility?.status).toBe('ELIGIBLE');
    expect(result.eligibility?.eligibleBy).toEqual(['RD_RATIO', 'VENTURE_CAPITAL']);
  });

  describe('revenue growth', () => {
    /** Revenue of NIS 10M after a base of 8M: 25% each year, exactly. */
    const exact = () =>
      flat({
        years: partBYears({
          revenue: [8_000_000, 10_000_000, 10_000_000, 10_000_000, 10_000_000],
          rdExpenses: [1_000_000, 1_000_000, 1_000_000, 1_000_000],
          headcount: Array.from({ length: 5 }, () => 60),
        }),
      });

    it('holds at exactly 25% growth with exactly NIS 10M in each year', () => {
      const result = exact();
      expect(result.values![17].avg).toBe(25);
      expect(statuses(result).REVENUE_GROWTH).toBe('HOLDS');
      expect(result.eligibility?.eligibleBy).toEqual(['RD_RATIO', 'REVENUE_GROWTH']);
    });

    it('fails when the growth is below 25%', () => {
      const result = flat({
        years: partBYears({
          revenue: [8_000_000, 10_000_000, 10_000_000, 9_999_999, 10_000_000],
          rdExpenses: [1_000_000, 1_000_000, 1_000_000, 1_000_000],
          headcount: Array.from({ length: 5 }, () => 60),
        }),
      });
      expect(statuses(result).REVENUE_GROWTH).toBe('FAILS');
    });

    it('fails when one year of Y-3 to Y is under NIS 10M, however high the growth is', () => {
      const result = flat({
        years: partBYears({
          revenue: [1_000_000, 10_000_000, 11_000_000, 12_000_000, 9_999_999],
          rdExpenses: [100_000, 1_000_000, 1_100_000, 1_200_000],
          headcount: Array.from({ length: 5 }, () => 60),
        }),
      });
      expect(result.values![17].avg).toBeGreaterThan(25);
      expect(statuses(result).REVENUE_GROWTH).toBe('FAILS');
      expect(result.eligibility?.tests.REVENUE_GROWTH.detail).toContain('2024');
    });

    it('needs the minimum in the tax year, not only in the three years before it', () => {
      const result = flat({
        years: partBYears({
          revenue: [1_000_000, 10_000_000, 11_000_000, 12_000_000, 5_000_000],
          rdExpenses: [100_000, 1_000_000, 1_100_000, 1_200_000],
          headcount: Array.from({ length: 5 }, () => 60),
        }),
      });
      expect(statuses(result).REVENUE_GROWTH).toBe('FAILS');
    });

    it('does not need the minimum in Y-4', () => {
      const result = flat({
        years: partBYears({
          revenue: [100_000, 10_000_000, 10_000_000, 10_000_000, 10_000_000],
          rdExpenses: [10_000, 1_000_000, 1_000_000, 1_000_000],
          headcount: Array.from({ length: 5 }, () => 60),
        }),
      });
      expect(statuses(result).REVENUE_GROWTH).toBe('HOLDS');
    });

    it('is unknown when a year is blank and nothing known fails', () => {
      const result = flat({
        years: partBYears({
          revenue: [8_000_000, 10_000_000, null, 10_000_000, 10_000_000],
          rdExpenses: [1_000_000, 1_000_000, 1_000_000, 1_000_000],
          headcount: Array.from({ length: 5 }, () => 60),
        }),
      });
      expect(statuses(result).REVENUE_GROWTH).toBe('UNKNOWN');
    });

    it('fails, not unknown, when a known year is under the minimum although another is blank', () => {
      const result = flat({
        years: partBYears({
          revenue: [8_000_000, 9_000_000, null, 10_000_000, 10_000_000],
          rdExpenses: [1_000_000, 1_000_000, 1_000_000, 1_000_000],
          headcount: Array.from({ length: 5 }, () => 60),
        }),
      });
      expect(statuses(result).REVENUE_GROWTH).toBe('FAILS');
    });
  });

  describe('headcount growth', () => {
    /** 40 employees in the base year and 50 in each year after: 25%, exactly. */
    const exact = (tail: (number | null)[] = [50, 50, 50, 50]) =>
      flat({
        years: partBYears({
          revenue: Array.from({ length: 5 }, () => 12_000_000),
          rdExpenses: Array.from({ length: 4 }, () => 1_200_000),
          headcount: [40, ...tail],
        }),
      });

    it('holds at exactly 25% growth with exactly 50 employees in each year', () => {
      const result = exact();
      expect(result.values![16].avg).toBe(25);
      expect(statuses(result).HEADCOUNT_GROWTH).toBe('HOLDS');
      expect(result.eligibility?.eligibleBy).toEqual(['RD_RATIO', 'HEADCOUNT_GROWTH']);
    });

    it('fails with 49.9 employees in a year', () => {
      expect(statuses(exact([50, 50, 49.9, 50])).HEADCOUNT_GROWTH).toBe('FAILS');
    });

    it('fails when the average growth is below 25%', () => {
      // 40 -> 50, 50, 49: the average is (25 + 25 + 22.5) / 3, but also one year is under 50
      expect(statuses(exact([50, 50, 49.5, 50])).HEADCOUNT_GROWTH).toBe('FAILS');
      const lowBase = flat({
        years: partBYears({
          revenue: Array.from({ length: 5 }, () => 12_000_000),
          rdExpenses: Array.from({ length: 4 }, () => 1_200_000),
          headcount: [45, 50, 50, 50, 50],
        }),
      });
      expect(lowBase.values![16].avg).toBeCloseTo(11.11, 2);
      expect(statuses(lowBase).HEADCOUNT_GROWTH).toBe('FAILS');
    });

    it('is unknown when a year is blank and nothing known fails', () => {
      expect(statuses(exact([50, null, 50, 50])).HEADCOUNT_GROWTH).toBe('UNKNOWN');
    });
  });
});

describe('the Innovation Authority approval', () => {
  it('makes the enterprise eligible although the R&D test fails', () => {
    const result = buildPartB(
      partBInput({
        years: partBYears({
          revenue: Array.from({ length: 5 }, () => 12_000_000),
          rdExpenses: Array.from({ length: 4 }, () => 120_000),
          headcount: Array.from({ length: 5 }, () => 60),
        }),
        rdEmployees: 1,
        facts: { ...NO_FACTS, innovationAuthorityApproval: true },
      }),
    );
    expect(statuses(result).RD_RATIO).toBe('FAILS');
    expect(result.eligibility?.status).toBe('ELIGIBLE');
    expect(result.eligibility?.eligibleBy).toEqual(['INNOVATION_AUTHORITY_APPROVAL']);
    expect(ruleIds(result)).toContain('973.partB.eligibleBy');
    expect(ruleIds(result)).not.toContain('973.partB.notEligible');
  });

  it('is eligible even when no figure is known', () => {
    const result = buildPartB(
      partBInput({
        years: {},
        rdEmployees: null,
        facts: { ...NO_FACTS, innovationAuthorityApproval: true },
      }),
    );
    expect(result.eligibility?.status).toBe('ELIGIBLE');
  });

  it('lists the approval and the tests when both hold', () => {
    const result = buildPartB(
      partBInput({ facts: { ...NO_FACTS, innovationAuthorityApproval: true } }),
    );
    expect(result.eligibility?.eligibleBy).toEqual([
      'INNOVATION_AUTHORITY_APPROVAL',
      'RD_RATIO',
      'RD_EMPLOYEES',
      'REVENUE_GROWTH',
      'HEADCOUNT_GROWTH',
    ]);
  });

  describe('read from the Part A cells', () => {
    const facts = (overrides: Parameters<typeof partAInput>[0]) =>
      eligibilityFactsFromPartA(buildPartA(partAInput({ regimes: [PTE], ...overrides })).cells);

    it('counts a received approval of the Innovation Authority', () => {
      expect(
        facts({ approval: { status: 'RECEIVED', authority: 'INNOVATION_AUTHORITY' } })
          .innovationAuthorityApproval,
      ).toBe(true);
    });

    it.each([
      ['another authority', { status: 'RECEIVED', authority: 'TAX_AUTHORITY' }],
      ['a request only', { status: 'REQUESTED', authority: 'INNOVATION_AUTHORITY' }],
      ['no approval', { status: 'NONE', authority: null }],
      ['an unknown status', { status: null, authority: null }],
    ] as const)('does not count %s', (_name, approval) => {
      expect(facts({ approval }).innovationAuthorityApproval).toBe(false);
    });

    it('reads field 4 from the venture capital year', () => {
      expect(facts({ vcInvestmentYear: 2021 }).ventureCapital).toBe(true);
      expect(facts({ vcInvestmentYear: null }).ventureCapital).toBe(false);
    });

    it('reads the final cells, so an override of field 4 counts', () => {
      const cells = buildPartA(
        partAInput({ regimes: [PTE], overrides: { 'A.f4.status': 'כן' } }),
      ).cells;
      expect(eligibilityFactsFromPartA(cells).ventureCapital).toBe(true);
    });
  });
});

describe('the verdict', () => {
  it('is eligible when the R&D test and one alternative hold, with an INFO issue', () => {
    const result = buildPartB(partBInput());
    expect(result.eligibility?.status).toBe('ELIGIBLE');
    expect(result.eligibility?.eligibleBy).toEqual([
      'RD_RATIO',
      'RD_EMPLOYEES',
      'REVENUE_GROWTH',
      'HEADCOUNT_GROWTH',
    ]);
    const [found] = result.issues.filter(issue => issue.ruleId === '973.partB.eligibleBy');
    expect(found).toMatchObject({ severity: 'INFO', part: 'B', path: 'B.r12.avg' });
    expect(found!.message).toContain('R&D employees');
    expect(found!.message).toContain('revenue growth');
    expect(found!.message).toContain('headcount growth');
    expect(found!.message).not.toContain('venture capital');
  });

  it('is not eligible when the R&D test fails, and the warning lists what failed', () => {
    const result = buildPartB(
      partBInput({
        years: partBYears({
          revenue: Array.from({ length: 5 }, () => 12_000_000),
          rdExpenses: Array.from({ length: 4 }, () => 600_000),
          headcount: Array.from({ length: 5 }, () => 60),
        }),
      }),
    );
    expect(result.eligibility?.status).toBe('NOT_ELIGIBLE');
    const [found] = result.issues.filter(issue => issue.ruleId === '973.partB.notEligible');
    expect(found).toMatchObject({ severity: 'WARNING', part: 'B' });
    expect(found!.message).toContain('R&D rate (row 12): the R&D rate is 5%, below the 7% minimum');
    expect(found!.message).toContain('venture capital investment (field 4)');
    expect(found!.message).toContain('Innovation Authority approval (field 3)');
    expect(result.issues.map(issue => issue.ruleId)).not.toContain('973.partB.eligibleBy');
  });

  it('is not eligible when the R&D test holds but no alternative does', () => {
    const result = flat();
    expect(result.eligibility?.status).toBe('NOT_ELIGIBLE');
    const [found] = result.issues.filter(issue => issue.ruleId === '973.partB.notEligible');
    expect(found!.message).not.toContain('R&D rate (row 12)');
    expect(found!.message).toContain('R&D employees (row 15)');
    expect(found!.message).toContain('revenue growth');
    expect(found!.message).toContain('headcount growth');
    expect(found!.message).toContain('venture capital');
  });

  it('is not eligible when the R&D test is unknown but every alternative fails', () => {
    const result = flat({
      years: partBYears({
        revenue: Array.from({ length: 5 }, () => 12_000_000),
        rdExpenses: [1_200_000, 1_200_000, null, 1_200_000],
        headcount: Array.from({ length: 5 }, () => 60),
      }),
    });
    expect(statuses(result).RD_RATIO).toBe('UNKNOWN');
    expect(result.eligibility?.status).toBe('NOT_ELIGIBLE');
    const [found] = result.issues.filter(issue => issue.ruleId === '973.partB.notEligible');
    expect(found!.message).toContain('Undetermined (blank figures): R&D rate (row 12)');
  });

  it('is undetermined, with no verdict issue, while a blank figure could still qualify', () => {
    const result = flat({ rdEmployees: null });
    expect(result.eligibility?.status).toBe('UNDETERMINED');
    // no eligible / not-eligible verdict issue, only the warning that says what is unknown
    expect(ruleIds(result)).toEqual(['973.partB.missingYear', '973.partB.eligibilityUndetermined']);
  });

  it('lists the unknown tests and what would settle them in the undetermined warning', () => {
    const result = flat({ rdEmployees: null });
    const found = result.issues.find(issue => issue.ruleId === '973.partB.eligibilityUndetermined');
    expect(found).toMatchObject({ severity: 'WARNING', part: 'B' });
    expect(found!.message).toContain('R&D employees');
    // the approval is not pending, so the message blames the missing figure only, and lists what failed
    expect(found!.message).toContain('a figure is missing');
    expect(found!.message).not.toContain('pending');
    expect(found!.message).toContain('Failed:');
    expect(found!.message).toContain('venture capital investment (field 4)');
    // the approval is a known "no" here, so it is not listed as unknown
    expect(statuses(result).INNOVATION_AUTHORITY_APPROVAL).toBe('FAILS');
  });

  it('suggests a row 12 override for an enterprise active only in the tax year', () => {
    const result = buildPartB(partBInput({ firstActivityYear: 2024 }));
    expect(result.eligibility?.tests.RD_RATIO.status).toBe('UNKNOWN');
    const found = result.issues.find(issue => issue.ruleId === '973.partB.eligibilityUndetermined');
    expect(found!.message).toContain('no year before the tax year to average, so override row 12');
  });

  it('does not raise the undetermined warning for a settled verdict', () => {
    expect(ruleIds(buildPartB(partBInput()))).not.toContain('973.partB.eligibilityUndetermined');
    expect(ruleIds(flat())).not.toContain('973.partB.eligibilityUndetermined');
    expect(ruleIds(flat())).toContain('973.partB.notEligible');
  });

  it('is undetermined, not eligible, when only the approval is missing and figures are blank', () => {
    const result = buildPartB(partBInput({ years: {}, rdEmployees: null }));
    expect(result.eligibility?.status).toBe('UNDETERMINED');
    expect(ruleIds(result)).not.toContain('973.partB.notEligible');
    expect(ruleIds(result)).toContain('973.partB.missingYear');
  });

  it('has no eligibility for a preferred enterprise', () => {
    const result = buildPartB(partBInput({ regimes: [PFE] }));
    expect(result.eligibility).toBeNull();
    expect(result.issues).toEqual([]);
  });
});

describe('a pending Innovation Authority approval (field 3 "הוגשה בקשה")', () => {
  const PENDING: EligibilityFacts = { ...NO_FACTS, innovationAuthorityApprovalPending: true };

  it('makes the approval test unknown, with a message saying it is pending', () => {
    const result = flat({ facts: PENDING });
    expect(statuses(result).INNOVATION_AUTHORITY_APPROVAL).toBe('UNKNOWN');
    expect(result.eligibility!.tests.INNOVATION_AUTHORITY_APPROVAL.detail).toContain('pending');
  });

  it('gives an undetermined verdict, not "not eligible", when the other tests fail', () => {
    // the flat company passes the R&D test only: without a pending request it is not eligible
    expect(flat().eligibility?.status).toBe('NOT_ELIGIBLE');
    const result = flat({ facts: PENDING });
    expect(result.eligibility?.status).toBe('UNDETERMINED');
    expect(ruleIds(result)).toContain('973.partB.eligibilityUndetermined');
    expect(ruleIds(result)).not.toContain('973.partB.notEligible');
    const found = result.issues.find(issue => issue.ruleId === '973.partB.eligibilityUndetermined');
    expect(found!.message).toContain('Innovation Authority approval');
    expect(found!.message).toContain('pending');
  });

  it('gives an undetermined verdict even when the R&D test fails', () => {
    const result = flat({
      facts: PENDING,
      years: partBYears({
        revenue: Array.from({ length: 5 }, () => 12_000_000),
        rdExpenses: Array.from({ length: 4 }, () => 120_000),
        headcount: Array.from({ length: 5 }, () => 60),
      }),
    });
    expect(statuses(result).RD_RATIO).toBe('FAILS');
    expect(result.eligibility?.status).toBe('UNDETERMINED');
  });

  it('does not change an eligible verdict', () => {
    const result = buildPartB(partBInput({ facts: PENDING }));
    expect(result.eligibility?.status).toBe('ELIGIBLE');
    expect(result.eligibility?.eligibleBy).not.toContain('INNOVATION_AUTHORITY_APPROVAL');
  });

  it('says so when the authority of the pending request is not recorded', () => {
    const result = flat({ facts: { ...PENDING, pendingAuthorityUnknown: true } });
    expect(result.eligibility?.status).toBe('UNDETERMINED');
    expect(result.eligibility!.tests.INNOVATION_AUTHORITY_APPROVAL.detail).toContain(
      'authority it was submitted to is not recorded',
    );
    expect(statuses(result).INNOVATION_AUTHORITY_APPROVAL).toBe('UNKNOWN');
  });

  it('is overridden by a received approval', () => {
    const result = flat({ facts: { ...PENDING, innovationAuthorityApproval: true } });
    expect(statuses(result).INNOVATION_AUTHORITY_APPROVAL).toBe('HOLDS');
    expect(result.eligibility?.status).toBe('ELIGIBLE');
  });

  it('is read from field 3 of Part A: only a request to the Innovation Authority', () => {
    const read = (
      status: 'REQUESTED' | 'RECEIVED' | 'NONE' | null,
      authority: 'INNOVATION_AUTHORITY' | 'TAX_AUTHORITY' | null,
    ) =>
      eligibilityFactsFromPartA(
        buildPartA(partAInput({ regimes: [PTE], approval: { status, authority } })).cells,
        authority,
      ).innovationAuthorityApprovalPending;
    expect(read('REQUESTED', 'INNOVATION_AUTHORITY')).toBe(true);
    // a request recorded to another authority cannot grant paragraph (3)
    expect(read('REQUESTED', 'TAX_AUTHORITY')).toBe(false);
    // a request whose authority is not recorded may be to the Innovation Authority
    expect(read('REQUESTED', null)).toBe(true);
    for (const status of ['NONE', 'RECEIVED', null] as const) {
      expect(read(status, 'INNOVATION_AUTHORITY')).toBe(false);
      expect(read(status, null)).toBe(false);
    }
  });
});

describe('evaluateEligibility directly', () => {
  const measures = (overrides: Partial<EligibilityMeasures> = {}): EligibilityMeasures => ({
    taxYear: 2024,
    rdRate: 8,
    rdEmployeeRate: 10,
    revenue: [10e6, 10e6, 10e6, 10e6],
    revenueGrowthAverage: 10,
    headcount: [50, 50, 50, 50],
    headcountGrowthAverage: 10,
    ...overrides,
  });

  it('is eligible by the R&D test and an alternative', () => {
    const result = evaluateEligibility({
      measures: measures({ rdEmployeeRate: 20 }),
      facts: NO_FACTS,
    });
    expect(result.status).toBe('ELIGIBLE');
    expect(result.eligibleBy).toEqual(['RD_RATIO', 'RD_EMPLOYEES']);
    expect(result.issues.map(found => found.ruleId)).toEqual(['973.partB.eligibleBy']);
  });

  it('does not accept a text other than the over-text as a rate', () => {
    const result = evaluateEligibility({ measures: measures({ rdRate: 'abc' }), facts: NO_FACTS });
    expect(result.tests.RD_RATIO.status).toBe('FAILS');
  });

  it('tolerates floating-point noise at a threshold', () => {
    const result = evaluateEligibility({
      measures: measures({ rdRate: 6.999999999999999, revenueGrowthAverage: 24.999999999999996 }),
      facts: NO_FACTS,
    });
    expect(result.tests.RD_RATIO.status).toBe('HOLDS');
  });
});
