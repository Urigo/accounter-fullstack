import type { Declarations } from '@accounter/opcn1214-generator';
import {
  BENEFIT_TYPE_CODE_102,
  COMPANY_TYPE_CODE_018,
  COMPANY_TYPE_CODE_018_REGIME_VALUES,
  isTechnologyRegime,
  onlyLegacyRegimes,
} from '../../tax-incentives/helpers/tax-incentives.helper.js';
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
  /** info: a declaration the profile leaves unset was filled in from the regimes. */
  declarationFromRegime: 'accounter.declarations.fromRegime',
} as const;

/** The record 1000 codes the regimes supply a default for. */
export const REGIME_DERIVED_CODES = ['018', '102'] as const;
export type RegimeDerivedCode = (typeof REGIME_DERIVED_CODES)[number];

/** Form 1214 code 102 values that claim a benefit (the regime facts); 3 and 9 are not about regimes. */
const BENEFIT_CODE_102_VALUES: ReadonlySet<number> = new Set(Object.values(BENEFIT_TYPE_CODE_102));

function issue(
  ruleId: string,
  path: string,
  message: string,
  code?: string,
  severity: Report1214IssueProto['severity'] = 'warning',
): Report1214IssueProto {
  return {
    ruleId,
    severity,
    path,
    message,
    ...(code === undefined ? {} : { code }),
  };
}

/**
 * Applies the regime defaults to the stored declarations, without changing the stored profile.
 *
 * For 849 (`claimsCapitalInvestmentLawBenefits`), 850 (`preferredEnterprise`) and 851-852
 * (`beneficiaryEnterprise`). A stored `null` (JSONB null) counts as unset:
 * - unset in the profile: the regime's value is used when the regimes support the declaration
 *   (a regime active, a preferred regime active, a benefited enterprise with a notice date inside
 *   the window the generator accepts) and an INFO issue says so. When they do not, it stays unset:
 *   absence of a regime is not an answer of "no".
 * - set in the profile and equal to the regime: nothing to say.
 * - set in the profile and different from the regime: the stored value is kept as an override and
 *   a `declarationConflict` warning is raised. A stored `true` with no supporting regime is a
 *   conflict too: the regime is probably missing from the business's tax incentive regimes.
 *   Exception: a stored 850 of "yes" is accepted when a technology regime is active. A (special)
 *   preferred technology enterprise is a kind of preferred enterprise, so the profile may mark 850
 *   for it; the regimes do not default 850 to "yes" for it, and a stored "no" is accepted as well.
 * - a stored 849 of "no" leaves the Capital Investment Law section unanswered: 850 and 851-852 get
 *   no default then (a stored value of their own is still compared), and the 849 conflict is kept.
 * - a stored notice date with no derived one is a conflict only when no benefited enterprise with
 *   a notice date is active: a regime whose notice date falls outside the generator's window is
 *   deliberately not defaulted, and is no reason to doubt the stored date.
 *
 * Returns the declarations to use and the issues found.
 */
export function applyRegimeDeclarationDefaults(
  stored: Report1214ProfileProto['declarations'],
  incentives: Pick<
    TaxIncentivesDerivation,
    | 'activeRegimes'
    | 'claimsCapitalInvestmentLawBenefits'
    | 'preferredEnterprise'
    | 'beneficiaryEnterpriseNoticeDate'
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
      acceptsYes: false,
    },
    {
      key: 'preferredEnterprise',
      field: '850',
      derived: incentives.preferredEnterprise,
      supports: 'a preferred or special preferred enterprise regime is active',
      acceptsYes: incentives.activeRegimes.some(isTechnologyRegime),
    },
  ] as const;
  const lawSectionDeclined = stored.claimsCapitalInvestmentLawBenefits === false;
  for (const { key, field, derived, supports, acceptsYes } of booleans) {
    const value = stored[key];
    if (typeof value !== 'boolean') {
      delete declarations[key];
      if (derived && !(lawSectionDeclined && key !== 'claimsCapitalInvestmentLawBenefits')) {
        declarations[key] = true;
        issues.push(
          issue(
            REPORT_1214_REGIME_RULES.declarationFromRegime,
            `declarations.${key}`,
            `${field} (${key}) is set to yes from the business's recorded tax incentive regimes for ${year} (${supports}); the 1214 profile does not set it`,
            undefined,
            'info',
          ),
        );
      }
    } else if (value !== derived && !(value && acceptsYes)) {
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
  if (storedNotice == null) {
    delete declarations.beneficiaryEnterprise;
    if (derivedNotice && !lawSectionDeclined) {
      declarations.beneficiaryEnterprise = { noticeDate: derivedNotice };
      issues.push(
        issue(
          REPORT_1214_REGIME_RULES.declarationFromRegime,
          'declarations.beneficiaryEnterprise',
          `The beneficiary enterprise notice date (851-852) is set to ${derivedNotice} from the business's benefited enterprise regime for ${year}; the 1214 profile does not set it`,
          undefined,
          'info',
        ),
      );
    }
  } else if (storedNotice !== derivedNotice) {
    const hasBenefitedNotice = incentives.activeRegimes.some(
      r => r.regime === 'BENEFITED_ENTERPRISE' && r.noticeDate != null,
    );
    if (derivedNotice) {
      issues.push(
        issue(
          REPORT_1214_REGIME_RULES.declarationConflict,
          'declarations.beneficiaryEnterprise',
          `The 1214 profile sets the beneficiary enterprise notice date (851-852) to ${storedNotice}, but the business's benefited enterprise regime says ${derivedNotice} for ${year}. The profile value is used: update the regime or the profile`,
        ),
      );
    } else if (!hasBenefitedNotice) {
      issues.push(
        issue(
          REPORT_1214_REGIME_RULES.declarationConflict,
          'declarations.beneficiaryEnterprise',
          `The 1214 profile marks a beneficiary enterprise (851-852, notice date ${storedNotice}), but the business has no benefited enterprise regime with a notice date for ${year}. The profile value is used: add the regime or update the profile`,
        ),
      );
    }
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
 * - the regimes give a value and the override differs from it. Exception: when only legacy
 *   (approved / benefited) regimes are active and the default is 2, an override of 5 or 6 (the
 *   last benefit year, or the year before it) is accepted: the regimes only know `toYear`, which
 *   may not be the last benefit year;
 * - the regimes give none, but the override claims a regime (018 = 2, 5 or 6, or a 102 benefit
 *   value 1, 2, 4, 5 or 6). Other values (018 = financial institution, other, house company;
 *   102 = 3 subcontractor, 9 no forms) are not regime facts and are left alone.
 */
export function checkAmountOverridesAgainstRegime(
  overrides: Report1214ProfileProto['amountOverrides'],
  incentives: Pick<
    TaxIncentivesDerivation,
    'activeRegimes' | 'companyTypeCode018' | 'benefitTypeCode102'
  > | null,
  year: number,
): Report1214IssueProto[] {
  if (!incentives) {
    return [];
  }
  const legacyOnly = onlyLegacyRegimes(incentives.activeRegimes);
  const issues: Report1214IssueProto[] = [];
  const checks = [
    {
      code: '018',
      derived: incentives.companyTypeCode018,
      claimsRegime: (value: number) => COMPANY_TYPE_CODE_018_REGIME_VALUES.has(value),
      accepts: (value: number) =>
        legacyOnly &&
        incentives.companyTypeCode018 === COMPANY_TYPE_CODE_018.enterprise &&
        (value === COMPANY_TYPE_CODE_018.legacyLastBenefitYear ||
          value === COMPANY_TYPE_CODE_018.legacyYearBeforeLastBenefitYear),
      name: 'company type',
    },
    {
      code: '102',
      derived: incentives.benefitTypeCode102,
      claimsRegime: (value: number) => BENEFIT_CODE_102_VALUES.has(value),
      accepts: () => false,
      name: 'benefit type',
    },
  ] as const;
  for (const { code, derived, claimsRegime, accepts, name } of checks) {
    const stored = overrides[code];
    if (typeof stored !== 'number') {
      continue;
    }
    if (derived == null ? claimsRegime(stored) : stored !== derived && !accepts(stored)) {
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
