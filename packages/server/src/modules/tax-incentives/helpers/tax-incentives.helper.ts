import { earliestNoticeDate } from '@accounter/opcn1214-generator';
import type {
  TaxIncentiveApprovalProto,
  TaxIncentiveApprovalStatus,
  TaxIncentiveRegimeProto,
  TaxIncentiveRegimeType,
  TaxIncentivesDerivation,
} from '../types.js';
import { statutoryTaxRatesOf } from './tax-incentive-rates.js';

/** The regimes of the "preferred enterprise" family of the 2011 amendment. */
const PREFERRED_REGIMES: ReadonlySet<TaxIncentiveRegimeType> = new Set([
  'PREFERRED_ENTERPRISE',
  'SPECIAL_PREFERRED_ENTERPRISE',
]);

/** The technology regimes of the 2017 amendment. */
const TECHNOLOGY_REGIMES: ReadonlySet<TaxIncentiveRegimeType> = new Set([
  'PREFERRED_TECHNOLOGY_ENTERPRISE',
  'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
]);

/**
 * Regimes whose enterprise must file annual form 901a: an industrial preferred or special
 * preferred enterprise (s.18A of the Law).
 */
const FORM_901A_REGIMES = PREFERRED_REGIMES;

/**
 * The regimes whose enterprise files annual form 973 (footnote (1) of the form): the preferred
 * family of the 2011 amendment and the technology family of the 2017 one. They are also the
 * regimes of form 1214 field 850, which the form words "במפעל מועדף/טכנולוגי" and ties to form 973.
 *
 * TO CONFIRM WITH THE ACCOUNTANT: footnote (1) covers a preferred enterprise only when its
 * preferred income follows the post-Amendment 73 definition. Every active preferred enterprise
 * counts for now.
 */
const FORM_973_REGIMES: ReadonlySet<TaxIncentiveRegimeType> = new Set([
  ...PREFERRED_REGIMES,
  ...TECHNOLOGY_REGIMES,
]);

/** Whether a regime row is a technology regime (preferred technology or special preferred technology). */
export function isTechnologyRegime(regime: TaxIncentiveRegimeProto): boolean {
  return TECHNOLOGY_REGIMES.has(regime.regime);
}

const REGIME_ORDER: readonly TaxIncentiveRegimeType[] = [
  'APPROVED_ENTERPRISE',
  'BENEFITED_ENTERPRISE',
  'PREFERRED_ENTERPRISE',
  'SPECIAL_PREFERRED_ENTERPRISE',
  'PREFERRED_TECHNOLOGY_ENTERPRISE',
  'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
];

const REGIME_LABELS: Readonly<Record<TaxIncentiveRegimeType, string>> = {
  APPROVED_ENTERPRISE: 'approved enterprise',
  BENEFITED_ENTERPRISE: 'benefited enterprise',
  PREFERRED_ENTERPRISE: 'preferred enterprise',
  SPECIAL_PREFERRED_ENTERPRISE: 'special preferred enterprise',
  PREFERRED_TECHNOLOGY_ENTERPRISE: 'preferred technology enterprise',
  SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE: 'special preferred technology enterprise',
};

/** A regime type's English name, for messages. */
export function regimeTypeLabel(regime: TaxIncentiveRegimeType): string {
  return REGIME_LABELS[regime];
}

/**
 * Form 1214 code 018 (company type) values that are about a tax incentive regime, per `codes.csv`
 * of the 2024 layout: 2 approved / benefited / preferred / technological enterprise, 5 approved or
 * benefited enterprise in its last benefit year, 6 approved or benefited enterprise in the year
 * before its last benefit year. (3 financial institution, 4 other and 7 house company are not
 * regime facts and are never derived.)
 */
export const COMPANY_TYPE_CODE_018 = {
  enterprise: 2,
  legacyLastBenefitYear: 5,
  legacyYearBeforeLastBenefitYear: 6,
} as const;

/** The 018 values that claim a regime. */
export const COMPANY_TYPE_CODE_018_REGIME_VALUES: ReadonlySet<number> = new Set(
  Object.values(COMPANY_TYPE_CODE_018),
);

const LEGACY_REGIMES: ReadonlySet<TaxIncentiveRegimeType> = new Set([
  'APPROVED_ENTERPRISE',
  'BENEFITED_ENTERPRISE',
]);

/** Whether every one of the (non-empty) regimes is a legacy approved / benefited regime. */
export function onlyLegacyRegimes(active: readonly TaxIncentiveRegimeProto[]): boolean {
  return active.length > 0 && active.every(r => LEGACY_REGIMES.has(r.regime));
}

/**
 * Form 1214 code 018 for the active regimes of a year, the one place the mapping lives.
 *
 * - No regime active: `null`.
 * - Only legacy approved / benefited regimes active: 5 when one of them ends this year
 *   (`toYear === year`, its last benefit year), else 6 when one ends next year
 *   (`toYear === year + 1`, the year before its last), else 2.
 * - Any preferred or technology regime active: 2.
 *
 * TO CONFIRM WITH THE ACCOUNTANT: that the last benefit year of a legacy regime is its recorded
 * `toYear`, and that 5 and 6 only apply when no newer regime is active.
 */
function deriveCompanyTypeCode018(
  active: readonly TaxIncentiveRegimeProto[],
  year: number,
): number | null {
  if (active.length === 0) {
    return null;
  }
  if (onlyLegacyRegimes(active)) {
    if (active.some(r => r.toYear === year)) {
      return COMPANY_TYPE_CODE_018.legacyLastBenefitYear;
    }
    if (active.some(r => r.toYear === year + 1)) {
      return COMPANY_TYPE_CODE_018.legacyYearBeforeLastBenefitYear;
    }
  }
  return COMPANY_TYPE_CODE_018.enterprise;
}

/**
 * Form 1214 code 102 (benefit type) values, per `codes.csv` of the 2024 layout:
 * 1 benefits claimed as a benefited enterprise, 2 the report year is the election year,
 * 4 preferred enterprise, 5 technological enterprise, 6 preferred and technological.
 * (3 = subcontractor and 9 = no forms attached are not regime facts and are never derived.)
 */
export const BENEFIT_TYPE_CODE_102 = {
  benefited: 1,
  electionYear: 2,
  preferred: 4,
  technological: 5,
  preferredAndTechnological: 6,
} as const;

/** Whether a regime row is one that makes form 901a due: an industrial (special) preferred enterprise. */
export function isForm901aRegime(regime: TaxIncentiveRegimeProto): boolean {
  return regime.isIndustrial && FORM_901A_REGIMES.has(regime.regime);
}

/**
 * Whether a regime row is one that makes form 973 due: any preferred, special preferred, preferred
 * technology or special preferred technology enterprise. Unlike form 901a it is not tied to
 * `isIndustrial`.
 */
export function isForm973Regime(regime: TaxIncentiveRegimeProto): boolean {
  return FORM_973_REGIMES.has(regime.regime);
}

/** Whether a regime row is in force in a tax year (`toYear` null = still in force). */
export function isRegimeActiveInYear(regime: TaxIncentiveRegimeProto, year: number): boolean {
  return regime.fromYear <= year && (regime.toYear === null || year <= regime.toYear);
}

/**
 * Form 1214 code 102 for the active regimes of a year.
 *
 * Precedence, because the code holds a single value while regimes may overlap:
 * 1. Election year (2): an active BENEFITED_ENTERPRISE whose `electionYear` is the report year
 *    ("the report year is the election year" belongs to the benefited-enterprise election). The
 *    election year of a preferred or technology regime does not trigger it: those keep 4 / 5 / 6.
 *    TO CONFIRM WITH THE ACCOUNTANT: whether an election-year report carries 2 or the benefit.
 * 2. Preferred family and technology family both active: 6; only preferred: 4; only technology: 5.
 * 3. A legacy approved / benefited regime active: 1. TO CONFIRM WITH THE ACCOUNTANT: that an
 *    approved enterprise also takes 1 ("benefits claimed as a benefited enterprise"). The legacy
 *    regimes can overlap a preferred one during the transition; the preferred / technology codes
 *    win then, as they describe the current regime.
 * 4. Otherwise `null`: no regime says anything about code 102.
 */
function deriveBenefitTypeCode102(active: readonly TaxIncentiveRegimeProto[], year: number) {
  if (active.some(r => r.regime === 'BENEFITED_ENTERPRISE' && r.electionYear === year)) {
    return BENEFIT_TYPE_CODE_102.electionYear;
  }
  const preferred = active.some(r => PREFERRED_REGIMES.has(r.regime));
  const technological = active.some(r => TECHNOLOGY_REGIMES.has(r.regime));
  if (preferred && technological) {
    return BENEFIT_TYPE_CODE_102.preferredAndTechnological;
  }
  if (preferred) {
    return BENEFIT_TYPE_CODE_102.preferred;
  }
  if (technological) {
    return BENEFIT_TYPE_CODE_102.technological;
  }
  if (active.length > 0) {
    return BENEFIT_TYPE_CODE_102.benefited;
  }
  return null;
}

const APPROVAL_STATUS_PRECEDENCE: readonly TaxIncentiveApprovalStatus[] = [
  'RECEIVED',
  'REQUESTED',
  'NONE',
];

/**
 * The approval form 973 field 3 reports, from the active form 973 regimes that record an approval
 * status. The field is one answer about "the enterprise" while several regimes may be active (a
 * preferred and a technology one), so the most affirmative status wins: `RECEIVED` over
 * `REQUESTED` over `NONE`. Among the regimes with the winning status, the authority and the date
 * are each the first non-null one in regime order, so a later row's data is not lost because an
 * earlier row left it empty (they may come from different rows). With no status recorded at all the
 * result is `null`.
 *
 * A regime that is not recorded (`null` status) is an open question, not a "no": the migration
 * leaves every existing row there. `RECEIVED` is definitive whatever the other regimes say, but when
 * the winner is `REQUESTED` or `NONE` and an active form 973 regime is still not recorded, that
 * regime may hold an approval, so the status is `null` (with no authority or date) and form 973
 * leaves field 3 blank and warns instead of printing a computed "no".
 *
 * TO CONFIRM WITH THE ACCOUNTANT: that "the most affirmative status wins" is how the form is
 * filled when two regimes of one company disagree.
 */
function deriveApproval(
  active: readonly TaxIncentiveRegimeProto[],
): TaxIncentiveApprovalProto | null {
  const form973 = active.filter(isForm973Regime);
  const candidates = form973.filter(r => r.approvalStatus !== null);
  const someNotRecorded = candidates.length < form973.length;
  for (const status of APPROVAL_STATUS_PRECEDENCE) {
    const winners = candidates.filter(r => r.approvalStatus === status);
    if (winners.length > 0) {
      if (status !== 'RECEIVED' && someNotRecorded) {
        return { status: null, authority: null, date: null };
      }
      return {
        status,
        authority: winners.find(r => r.approvalAuthority !== null)?.approvalAuthority ?? null,
        date: winners.find(r => r.approvalDate !== null)?.approvalDate ?? null,
      };
    }
  }
  return null;
}

/**
 * What an owner's tax-incentive regimes say about a tax year: the active regimes, whether form
 * 901a is required, the development area, the form 1214 defaults and the statutory tax rate.
 * Pure: the caller loads the owner's regimes.
 *
 * - Active: `fromYear <= year <= toYear`, with a null `toYear` meaning still in force. Rows of
 *   different regimes may overlap; the database keeps rows of the same regime from overlapping.
 * - `developmentArea`: the first non-null area among the active regimes, in regime order. Regimes
 *   of one enterprise are expected to agree; a conflict is not resolved here. `areaAShare` is the
 *   share of that same regime (set only when the area is `DISTRIBUTED`).
 * - Form 973: `requiresForm973` (a preferred, special preferred, preferred technology or special
 *   preferred technology regime is active), `technologyEnterprise` (a technology regime is
 *   active), `firstBenefitYear` (the earliest `fromYear` of those four regimes among all rows that
 *   started by `year`, active or not: the Part E baseline) and `approval` (see `deriveApproval`).
 * - Form 1214 defaults (see the fields of `TaxIncentivesDerivation`): 849 any regime active; 850 a
 *   preferred, special preferred, preferred technology or special preferred technology regime
 *   active (the regimes of form 973); 851/852 the `noticeDate` of an active
 *   `BENEFITED_ENTERPRISE`, only when the row has one and it is not before the start of the tax
 *   year (the bound the generator enforces, `earliestNoticeDate`); code 018 as in
 *   `deriveCompanyTypeCode018`; code 102 as in `deriveBenefitTypeCode102`. Everything is `false` / `null`
 *   when nothing is active: the defaults never say "no benefits", they only say what the regimes
 *   support, so a caller keeps an unset declaration unset.
 * - Statutory rate: the lowest rate among the active regimes that have one
 *   (`statutoryTaxRatesOf`, "to confirm" constants), plus all the distinct rates. A `DISTRIBUTED`
 *   regime contributes both its area A and its other-area rate.
 */
export function taxIncentivesForYear(
  regimes: readonly TaxIncentiveRegimeProto[],
  year: number,
): TaxIncentivesDerivation {
  const activeRegimes = regimes
    .filter(regime => isRegimeActiveInYear(regime, year))
    .sort(
      (a, b) =>
        REGIME_ORDER.indexOf(a.regime) - REGIME_ORDER.indexOf(b.regime) || a.fromYear - b.fromYear,
    );

  const requiresForm901a = activeRegimes.some(isForm901aRegime);
  const areaRegime = activeRegimes.find(r => r.developmentArea !== null);
  const developmentArea = areaRegime?.developmentArea ?? null;
  const form973Years = regimes
    .filter(r => isForm973Regime(r) && r.fromYear <= year)
    .map(r => r.fromYear);
  // Fields 851-852: the generator rejects a notice date before the start of the tax year
  // (`main.beneficiaryEnterprise.noticeDateBeforeTaxYear`), and a regime stays active for years
  // after its notice, so an older notice is not a default for this year.
  const noticeDateBound = earliestNoticeDate(year);
  const beneficiaryEnterpriseNoticeDate =
    activeRegimes.find(
      r =>
        r.regime === 'BENEFITED_ENTERPRISE' &&
        r.noticeDate !== null &&
        r.noticeDate >= noticeDateBound,
    )?.noticeDate ?? null;

  const rates = new Set<number>();
  for (const regime of activeRegimes) {
    for (const rate of statutoryTaxRatesOf(
      regime.regime,
      regime.developmentArea ?? developmentArea,
      year,
    )) {
      rates.add(rate);
    }
  }
  const statutoryTaxRates = [...rates].sort((a, b) => a - b);

  return {
    activeRegimes,
    requiresForm901a,
    requiresForm973: activeRegimes.some(isForm973Regime),
    technologyEnterprise: activeRegimes.some(r => TECHNOLOGY_REGIMES.has(r.regime)),
    firstBenefitYear: form973Years.length > 0 ? Math.min(...form973Years) : null,
    developmentArea,
    areaAShare: areaRegime?.areaAShare ?? null,
    approval: deriveApproval(activeRegimes),
    claimsCapitalInvestmentLawBenefits: activeRegimes.length > 0,
    preferredEnterprise: activeRegimes.some(isForm973Regime),
    beneficiaryEnterpriseNoticeDate,
    companyTypeCode018: deriveCompanyTypeCode018(activeRegimes, year),
    benefitTypeCode102: deriveBenefitTypeCode102(activeRegimes, year),
    statutoryTaxRate: statutoryTaxRates[0] ?? null,
    statutoryTaxRates,
  };
}
