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
    fromYear: 2020,
    toYear: null,
    electionYear: null,
    form908FiledOn: null,
    noticeDate: null,
    taxRulingReference: null,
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
    expect(issues).toEqual([]);
  });

  it('fills the beneficiary enterprise notice date from a benefited enterprise', () => {
    const { declarations, issues } = applyRegimeDeclarationDefaults({}, benefited, YEAR);
    expect(declarations).toEqual({
      claimsCapitalInvestmentLawBenefits: true,
      beneficiaryEnterprise: { noticeDate: '2024-02-01' },
    });
    expect(issues).toEqual([]);
  });

  it('leaves declarations unset when no regime supports them', () => {
    const { declarations, issues } = applyRegimeDeclarationDefaults({}, none, YEAR);
    expect(declarations).toEqual({});
    expect(issues).toEqual([]);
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
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      ruleId: REPORT_1214_REGIME_RULES.declarationConflict,
      path: 'declarations.beneficiaryEnterprise',
    });
    expect(issues[0].message).toContain('2024-02-01');
  });

  it('warns about a stored notice date when there is no benefited enterprise', () => {
    const { issues } = applyRegimeDeclarationDefaults(
      { beneficiaryEnterprise: { noticeDate: '2024-06-01' } },
      preferred,
      YEAR,
    );
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('no benefited enterprise regime');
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

  it('leaves override values that are not regime facts alone when no regime is recorded', () => {
    // 018 = 4 (other), 102 = 3 (subcontractor) / 9 (no forms attached)
    expect(checkAmountOverridesAgainstRegime({ '018': 4, '102': 3 }, none, YEAR)).toEqual([]);
    expect(checkAmountOverridesAgainstRegime({ '102': 9 }, none, YEAR)).toEqual([]);
  });
});
