import type { Declarations } from '@accounter/opcn1214-generator';
import type { TaxIncentivesDerivation } from '../../tax-incentives/types.js';
import type { Report1214IssueProto, Report1214ProfileProto } from '../types.js';

/**
 * Rule IDs of the issues raised when a stored 1214 profile value disagrees with the business's tax
 * incentive regimes. Warnings: the stored value is an override and is kept.
 */
export const REPORT_1214_REGIME_RULES = {
  /** warning: a stored 849 / 850 / 851-852 declaration differs from what the regimes say. */
  declarationConflict: 'accounter.declarations.regimeConflict',
  /** warning: a stored amount override of code 018 or 102 differs from what the regimes say. */
  codeConflict: 'accounter.amounts.regimeConflict',
} as const;

/** The record 1000 codes the regimes supply a default for. */
export const REGIME_DERIVED_CODES = ['018', '102'] as const;
export type RegimeDerivedCode = (typeof REGIME_DERIVED_CODES)[number];

/** Form 1214 code 102 values that claim a benefit (the regime facts); 3 and 9 are not about regimes. */
const BENEFIT_CODE_102_VALUES: ReadonlySet<number> = new Set([1, 2, 4, 5, 6]);

/** Form 1214 code 018 value for an approved / benefited / preferred / technological enterprise. */
const COMPANY_TYPE_CODE_018_ENTERPRISE = 2;

function issue(ruleId: string, path: string, message: string, code?: string): Report1214IssueProto {
  return {
    ruleId,
    severity: 'warning',
    path,
    message,
    ...(code === undefined ? {} : { code }),
  };
}

/**
 * Applies the regime defaults to the stored declarations, without changing the stored profile.
 *
 * For 849 (`claimsCapitalInvestmentLawBenefits`), 850 (`preferredEnterprise`) and 851-852
 * (`beneficiaryEnterprise`):
 * - unset in the profile: the regime's value is used when the regimes support the declaration
 *   (a regime active, a preferred regime active, a benefited enterprise with a notice date). When
 *   they do not, it stays unset: absence of a regime is not an answer of "no".
 * - set in the profile and equal to the regime: nothing to say.
 * - set in the profile and different from the regime: the stored value is kept as an override and
 *   a `declarationConflict` warning is raised. A stored `true` with no supporting regime is a
 *   conflict too: the regime is probably missing from the business's tax incentive regimes.
 *
 * Returns the declarations to use and the issues found.
 */
export function applyRegimeDeclarationDefaults(
  stored: Report1214ProfileProto['declarations'],
  incentives: Pick<
    TaxIncentivesDerivation,
    'claimsCapitalInvestmentLawBenefits' | 'preferredEnterprise' | 'beneficiaryEnterpriseNoticeDate'
  > | null,
  year: number,
): { declarations: Partial<Declarations>; issues: Report1214IssueProto[] } {
  const declarations: Partial<Declarations> = { ...stored };
  const issues: Report1214IssueProto[] = [];
  if (!incentives) {
    return { declarations, issues };
  }

  const booleans = [
    {
      key: 'claimsCapitalInvestmentLawBenefits',
      field: '849',
      derived: incentives.claimsCapitalInvestmentLawBenefits,
      supports: 'a tax incentive regime is active',
    },
    {
      key: 'preferredEnterprise',
      field: '850',
      derived: incentives.preferredEnterprise,
      supports: 'a preferred or special preferred enterprise regime is active',
    },
  ] as const;
  for (const { key, field, derived, supports } of booleans) {
    const value = stored[key];
    if (value === undefined) {
      if (derived) {
        declarations[key] = true;
      }
    } else if (value !== derived) {
      issues.push(
        issue(
          REPORT_1214_REGIME_RULES.declarationConflict,
          `declarations.${key}`,
          `The 1214 profile sets ${field} (${key}) to ${value ? 'yes' : 'no'}, but the business's tax incentive regimes say ${derived ? 'yes' : 'no'} for ${year} (${derived ? supports : `no matching regime is active`}). The profile value is used: update the regimes or the profile`,
        ),
      );
    }
  }

  const storedNotice = stored.beneficiaryEnterprise?.noticeDate;
  const derivedNotice = incentives.beneficiaryEnterpriseNoticeDate;
  if (storedNotice === undefined) {
    if (derivedNotice) {
      declarations.beneficiaryEnterprise = { noticeDate: derivedNotice };
    }
  } else if (storedNotice !== derivedNotice) {
    issues.push(
      issue(
        REPORT_1214_REGIME_RULES.declarationConflict,
        'declarations.beneficiaryEnterprise',
        derivedNotice
          ? `The 1214 profile sets the beneficiary enterprise notice date (851-852) to ${storedNotice}, but the business's benefited enterprise regime says ${derivedNotice} for ${year}. The profile value is used: update the regime or the profile`
          : `The 1214 profile marks a beneficiary enterprise (851-852, notice date ${storedNotice}), but the business has no benefited enterprise regime with a notice date for ${year}. The profile value is used: add the regime or update the profile`,
      ),
    );
  }

  return { declarations, issues };
}

/** The regime-derived defaults of codes 018 and 102 (only the codes the regimes have a value for). */
export function regimeAmountDefaults(
  incentives: Pick<TaxIncentivesDerivation, 'companyTypeCode018' | 'benefitTypeCode102'> | null,
): Partial<Record<RegimeDerivedCode, number>> {
  const defaults: Partial<Record<RegimeDerivedCode, number>> = {};
  if (incentives?.companyTypeCode018 != null) {
    defaults['018'] = incentives.companyTypeCode018;
  }
  if (incentives?.benefitTypeCode102 != null) {
    defaults['102'] = incentives.benefitTypeCode102;
  }
  return defaults;
}

/**
 * Compares the stored overrides of codes 018 and 102 with the regime defaults. An override stays
 * in force (it wins in `assembleAmounts`); a different one raises a `codeConflict` warning:
 * - the regimes give a value and the override differs from it;
 * - the regimes give none, but the override claims a regime (018 = 2, or a 102 benefit value
 *   1, 2, 4, 5 or 6). Other values (018 = financial institution, other, house company; 102 = 3
 *   subcontractor, 9 no forms) are not regime facts and are left alone.
 */
export function checkAmountOverridesAgainstRegime(
  overrides: Report1214ProfileProto['amountOverrides'],
  incentives: Pick<TaxIncentivesDerivation, 'companyTypeCode018' | 'benefitTypeCode102'> | null,
  year: number,
): Report1214IssueProto[] {
  if (!incentives) {
    return [];
  }
  const issues: Report1214IssueProto[] = [];
  const checks = [
    {
      code: '018',
      derived: incentives.companyTypeCode018,
      claimsRegime: (value: number) => value === COMPANY_TYPE_CODE_018_ENTERPRISE,
      name: 'company type',
    },
    {
      code: '102',
      derived: incentives.benefitTypeCode102,
      claimsRegime: (value: number) => BENEFIT_CODE_102_VALUES.has(value),
      name: 'benefit type',
    },
  ] as const;
  for (const { code, derived, claimsRegime, name } of checks) {
    const stored = overrides[code];
    if (typeof stored !== 'number') {
      continue;
    }
    if (derived == null ? claimsRegime(stored) : stored !== derived) {
      issues.push(
        issue(
          REPORT_1214_REGIME_RULES.codeConflict,
          `amounts["${code}"]`,
          derived == null
            ? `The stored value of code ${code} (${name}) is ${stored}, which claims a tax incentive regime, but the business has none recorded for ${year}. The stored value is used: add the regime or remove the override from the 1214 profile`
            : `The stored value of code ${code} (${name}) is ${stored}, but the business's tax incentive regimes give ${derived} for ${year}. The stored value is used: update the regimes or remove the override from the 1214 profile`,
          code,
        ),
      );
    }
  }
  return issues;
}
