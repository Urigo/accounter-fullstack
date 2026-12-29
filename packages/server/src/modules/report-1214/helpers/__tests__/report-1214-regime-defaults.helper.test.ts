import { describe, expect, it } from 'vitest';
import { taxIncentivesForYear } from '../../../tax-incentives/helpers/tax-incentives.helper.js';
import type { TaxIncentiveRegimeProto } from '../../../tax-incentives/types.js';
import {
  applyRegimeDeclarationDefaults,
  checkAmountOverridesAgainstRegime,
  REPORT_1214_REGIME_RULES,
  regimeAmountDefaults,
} from '../report-1214-regime-defaults.helper.js';

const YEAR = 2024;

function regime(overrides: Partial<TaxIncentiveRegimeProto> = {}): TaxIncentiveRegimeProto {
  return {
    id: 'r',
    ownerId: 'o',
    regime: 'PREFERRED_ENTERPRISE',
    isIndustrial: false,
    developmentArea: null,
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
    ...overrides,
  };
}

const none = taxIncentivesForYear([], YEAR);
const preferred = taxIncentivesForYear([regime()], YEAR);
const benefited = taxIncentivesForYear(
  [regime({ regime: 'BENEFITED_ENTERPRISE', noticeDate: '2024-02-01' })],
  YEAR,
);
const preferredAndTech = taxIncentivesForYear(
  [regime(), regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })],
  YEAR,
);

describe('applyRegimeDeclarationDefaults', () => {
  it('changes nothing without regime information', () => {
    const stored = { claimsCapitalInvestmentLawBenefits: true };
    expect(applyRegimeDeclarationDefaults(stored, null, YEAR)).toEqual({
      declarations: stored,
      issues: [],
    });
  });

  it('fills unset declarations from the regimes', () => {
    const { declarations, issues } = applyRegimeDeclarationDefaults({}, preferred, YEAR);
    expect(declarations).toEqual({
      claimsCapitalInvestmentLawBenefits: true,
      preferredEnterprise: true,
    });
    expect(issues.map(i => [i.ruleId, i.severity, i.path])).toEqual([
      [REPORT_1214_REGIME_RULES.declarationFromRegime, 'info', 'declarations.claimsCapitalInvestmentLawBenefits'],
      [REPORT_1214_REGIME_RULES.declarationFromRegime, 'info', 'declarations.preferredEnterprise'],
    ]);
    expect(issues[0].message).toContain('849');
    expect(issues[0].message).toContain('set to yes from');
  });

  it('treats a stored JSONB null as unset', () => {
    const stored = {
      claimsCapitalInvestmentLawBenefits: null,
      preferredEnterprise: null,
      beneficiaryEnterprise: { noticeDate: null },
    } as unknown as Parameters<typeof applyRegimeDeclarationDefaults>[0];
    const filled = applyRegimeDeclarationDefaults(stored, benefited, YEAR);
    expect(filled.declarations).toEqual({
      claimsCapitalInvestmentLawBenefits: true,
      beneficiaryEnterprise: { noticeDate: '2024-02-01' },
    });
    expect(filled.issues.every(i => i.severity === 'info')).toBe(true);
    // without a regime the nulls stay unanswered and nothing is reported
    const empty = applyRegimeDeclarationDefaults(stored, none, YEAR);
    expect(empty.declarations).toEqual({});
    expect(empty.issues).toEqual([]);
  });

  it('fills the beneficiary enterprise notice date from a benefited enterprise', () => {
    const { declarations, issues } = applyRegimeDeclarationDefaults({}, benefited, YEAR);
    expect(declarations).toEqual({
      claimsCapitalInvestmentLawBenefits: true,
      beneficiaryEnterprise: { noticeDate: '2024-02-01' },
    });
    expect(issues.map(i => [i.severity, i.path])).toEqual([
      ['info', 'declarations.claimsCapitalInvestmentLawBenefits'],
      ['info', 'declarations.beneficiaryEnterprise'],
    ]);
  });

  describe('a benefited enterprise notice date outside the generator window', () => {
    // earliestNoticeDate(2024) = 2024-01-01: a notice from an earlier year is no default
    const early = taxIncentivesForYear(
      [regime({ regime: 'BENEFITED_ENTERPRISE', noticeDate: '2023-05-01' })],
      YEAR,
    );

    it('gives no default and no conflict', () => {
      const { declarations, issues } = applyRegimeDeclarationDefaults({}, early, YEAR);
      expect(declarations).toEqual({ claimsCapitalInvestmentLawBenefits: true });
      expect(issues.map(i => i.path)).toEqual(['declarations.claimsCapitalInvestmentLawBenefits']);
    });

    it('does not doubt a stored notice date', () => {
      const { declarations, issues } = applyRegimeDeclarationDefaults(
        { claimsCapitalInvestmentLawBenefits: true, beneficiaryEnterprise: { noticeDate: '2024-03-01' } },
        early,
        YEAR,
      );
      expect(declarations.beneficiaryEnterprise).toEqual({ noticeDate: '2024-03-01' });
      expect(issues).toEqual([]);
    });
  });

  it('leaves declarations unset when no regime supports them', () => {
    const { declarations, issues } = applyRegimeDeclarationDefaults({}, none, YEAR);
    expect(declarations).toEqual({});
    expect(issues).toEqual([]);
  });

  it('gives no 850 or 851-852 default while 849 is stored as "no", and keeps the conflict', () => {
    const both = taxIncentivesForYear(
      [regime(), regime({ regime: 'BENEFITED_ENTERPRISE', noticeDate: '2024-02-01' })],
      YEAR,
    );
    const { declarations, issues } = applyRegimeDeclarationDefaults(
      { claimsCapitalInvestmentLawBenefits: false },
      both,
      YEAR,
    );
    expect(declarations).toEqual({ claimsCapitalInvestmentLawBenefits: false });
    expect(issues.map(i => [i.ruleId, i.severity, i.path])).toEqual([
      [REPORT_1214_REGIME_RULES.declarationConflict, 'warning', 'declarations.claimsCapitalInvestmentLawBenefits'],
    ]);
  });

  it('keeps stored values equal to the regimes without an issue', () => {
    const stored = {
      claimsCapitalInvestmentLawBenefits: true,
      preferredEnterprise: true,
      beneficiaryEnterprise: { noticeDate: '2024-02-01' },
    };
    const both = taxIncentivesForYear(
      [regime(), regime({ regime: 'BENEFITED_ENTERPRISE', noticeDate: '2024-02-01' })],
      YEAR,
    );
    const result = applyRegimeDeclarationDefaults(stored, both, YEAR);
    expect(result.declarations).toEqual(stored);
    expect(result.issues).toEqual([]);
  });

  it('keeps a stored value that contradicts the regimes and warns', () => {
    const { declarations, issues } = applyRegimeDeclarationDefaults(
      { claimsCapitalInvestmentLawBenefits: false, preferredEnterprise: false },
      preferred,
      YEAR,
    );
    expect(declarations).toEqual({
      claimsCapitalInvestmentLawBenefits: false,
      preferredEnterprise: false,
    });
    expect(issues.map(i => [i.ruleId, i.severity, i.path])).toEqual([
      [REPORT_1214_REGIME_RULES.declarationConflict, 'warning', 'declarations.claimsCapitalInvestmentLawBenefits'],
      [REPORT_1214_REGIME_RULES.declarationConflict, 'warning', 'declarations.preferredEnterprise'],
    ]);
    expect(issues[0].message).toContain('849');
  });

  it('warns about a stored claim when no regime is recorded', () => {
    const { declarations, issues } = applyRegimeDeclarationDefaults(
      { claimsCapitalInvestmentLawBenefits: true, preferredEnterprise: true },
      none,
      YEAR,
    );
    expect(declarations.claimsCapitalInvestmentLawBenefits).toBe(true);
    expect(declarations.preferredEnterprise).toBe(true);
    expect(issues).toHaveLength(2);
    expect(issues[0].message).toContain('no matching regime');
  });

  it('defaults 850 to yes for a technology regime, and warns about a stored "no"', () => {
    for (const type of [
      'PREFERRED_TECHNOLOGY_ENTERPRISE',
      'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
    ] as const) {
      const technology = taxIncentivesForYear([regime({ regime: type })], YEAR);

      const unset = applyRegimeDeclarationDefaults({}, technology, YEAR);
      expect(unset.declarations).toEqual({
        claimsCapitalInvestmentLawBenefits: true,
        preferredEnterprise: true,
      });
      expect(unset.issues.map(i => [i.ruleId, i.severity, i.path])).toEqual([
        [REPORT_1214_REGIME_RULES.declarationFromRegime, 'info', 'declarations.claimsCapitalInvestmentLawBenefits'],
        [REPORT_1214_REGIME_RULES.declarationFromRegime, 'info', 'declarations.preferredEnterprise'],
      ]);
      expect(unset.issues[1].message).toContain('850');
      expect(unset.issues[1].message).toContain('preferred or technological enterprise regime');

      const yes = { claimsCapitalInvestmentLawBenefits: true, preferredEnterprise: true };
      expect(applyRegimeDeclarationDefaults(yes, technology, YEAR)).toEqual({
        declarations: yes,
        issues: [],
      });

      const no = { claimsCapitalInvestmentLawBenefits: true, preferredEnterprise: false };
      const declined = applyRegimeDeclarationDefaults(no, technology, YEAR);
      // the stored answer wins
      expect(declined.declarations).toEqual(no);
      expect(declined.issues.map(i => [i.ruleId, i.severity, i.path])).toEqual([
        [REPORT_1214_REGIME_RULES.declarationConflict, 'warning', 'declarations.preferredEnterprise'],
      ]);
    }
  });

  it('leaves 850 unset when no preferred or technology regime is active', () => {
    for (const incentives of [none, benefited]) {
      const { declarations, issues } = applyRegimeDeclarationDefaults({}, incentives, YEAR);
      expect(declarations.preferredEnterprise).toBeUndefined();
      expect(issues.filter(i => i.path === 'declarations.preferredEnterprise')).toEqual([]);
    }
  });

  it('does not warn about a stored "no" when no regime is recorded', () => {
    const { issues } = applyRegimeDeclarationDefaults(
      { claimsCapitalInvestmentLawBenefits: false, preferredEnterprise: false },
      none,
      YEAR,
    );
    expect(issues).toEqual([]);
  });

  it('warns about a different notice date, keeping the stored one', () => {
    const { declarations, issues } = applyRegimeDeclarationDefaults(
      { beneficiaryEnterprise: { noticeDate: '2024-06-01' } },
      benefited,
      YEAR,
    );
    expect(declarations.beneficiaryEnterprise).toEqual({ noticeDate: '2024-06-01' });
    const conflicts = issues.filter(i => i.severity === 'warning');
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      ruleId: REPORT_1214_REGIME_RULES.declarationConflict,
      path: 'declarations.beneficiaryEnterprise',
    });
    expect(conflicts[0].message).toContain('2024-02-01');
  });

  it('warns about a stored notice date when there is no benefited enterprise', () => {
    const { issues } = applyRegimeDeclarationDefaults(
      { beneficiaryEnterprise: { noticeDate: '2024-06-01' } },
      preferred,
      YEAR,
    );
    const warnings = issues.filter(i => i.severity === 'warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('no benefited enterprise regime');
  });

  it('does not mutate the stored declarations', () => {
    const stored = {};
    applyRegimeDeclarationDefaults(stored, preferred, YEAR);
    expect(stored).toEqual({});
  });
});

describe('regimeAmountDefaults', () => {
  it('gives codes 018 and 102 for the active regimes', () => {
    expect(regimeAmountDefaults(preferred)).toEqual({ '018': 2, '102': 4 });
    expect(regimeAmountDefaults(preferredAndTech)).toEqual({ '018': 2, '102': 6 });
    expect(regimeAmountDefaults(benefited)).toEqual({ '018': 2, '102': 1 });
  });

  it('gives 5 / 6 for a legacy regime in its last benefit year / the year before', () => {
    const legacy = (toYear: number) =>
      taxIncentivesForYear(
        [regime({ regime: 'APPROVED_ENTERPRISE', fromYear: 2015, toYear })],
        YEAR,
      );
    expect(regimeAmountDefaults(legacy(YEAR))).toEqual({ '018': 5, '102': 1 });
    expect(regimeAmountDefaults(legacy(YEAR + 1))).toEqual({ '018': 6, '102': 1 });
    expect(regimeAmountDefaults(legacy(YEAR + 2))).toEqual({ '018': 2, '102': 1 });
  });

  it('gives nothing without a regime or without regime information', () => {
    expect(regimeAmountDefaults(none)).toEqual({});
    expect(regimeAmountDefaults(null)).toEqual({});
  });
});

describe('checkAmountOverridesAgainstRegime', () => {
  const rules = (issues: Array<{ ruleId: string }>) => issues.map(i => i.ruleId);

  it('is silent without regime information or overrides', () => {
    expect(checkAmountOverridesAgainstRegime({ '018': 4, '102': 9 }, null, YEAR)).toEqual([]);
    expect(checkAmountOverridesAgainstRegime({}, preferred, YEAR)).toEqual([]);
  });

  it('is silent when an override equals the regime default', () => {
    expect(checkAmountOverridesAgainstRegime({ '018': 2, '102': 4 }, preferred, YEAR)).toEqual([]);
  });

  it('warns when an override differs from the regime default', () => {
    const issues = checkAmountOverridesAgainstRegime({ '018': 4, '102': 6 }, preferred, YEAR);
    expect(rules(issues)).toEqual([
      REPORT_1214_REGIME_RULES.codeConflict,
      REPORT_1214_REGIME_RULES.codeConflict,
    ]);
    expect(issues.map(i => [i.path, i.code, i.severity])).toEqual([
      ['amounts["018"]', '018', 'warning'],
      ['amounts["102"]', '102', 'warning'],
    ]);
  });

  it('warns about an override that claims a regime when none is recorded', () => {
    const issues = checkAmountOverridesAgainstRegime({ '018': 2, '102': 4 }, none, YEAR);
    expect(issues).toHaveLength(2);
    expect(issues[0].message).toContain('claims a tax incentive regime');
  });

  it('counts 018 = 5 and 6 as claims of a regime when none is recorded', () => {
    expect(
      rules(checkAmountOverridesAgainstRegime({ '018': 5 }, none, YEAR)),
    ).toEqual([REPORT_1214_REGIME_RULES.codeConflict]);
    expect(
      rules(checkAmountOverridesAgainstRegime({ '018': 6 }, none, YEAR)),
    ).toEqual([REPORT_1214_REGIME_RULES.codeConflict]);
  });

  it('accepts 018 = 5 or 6 when only legacy regimes are active and the default is 2', () => {
    // toYear well after the year: the default is 2, but the accountant may know it is a last year
    const legacy = taxIncentivesForYear(
      [regime({ regime: 'BENEFITED_ENTERPRISE', fromYear: 2015, toYear: 2030, noticeDate: null })],
      YEAR,
    );
    expect(legacy.companyTypeCode018).toBe(2);
    expect(checkAmountOverridesAgainstRegime({ '018': 5 }, legacy, YEAR)).toEqual([]);
    expect(checkAmountOverridesAgainstRegime({ '018': 6 }, legacy, YEAR)).toEqual([]);
    // a value that is not a regime claim still conflicts
    expect(rules(checkAmountOverridesAgainstRegime({ '018': 4 }, legacy, YEAR))).toEqual([
      REPORT_1214_REGIME_RULES.codeConflict,
    ]);
  });

  it('does not accept 018 = 5 or 6 when a newer regime is active', () => {
    expect(rules(checkAmountOverridesAgainstRegime({ '018': 5 }, preferred, YEAR))).toEqual([
      REPORT_1214_REGIME_RULES.codeConflict,
    ]);
  });

  it('leaves override values that are not regime facts alone when no regime is recorded', () => {
    // 018 = 4 (other), 102 = 3 (subcontractor) / 9 (no forms attached)
    expect(checkAmountOverridesAgainstRegime({ '018': 4, '102': 3 }, none, YEAR)).toEqual([]);
    expect(checkAmountOverridesAgainstRegime({ '102': 9 }, none, YEAR)).toEqual([]);
  });
});
