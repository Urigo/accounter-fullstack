import type {
  TaxIncentiveRegimeProto,
  TaxIncentiveRegimeType,
  TaxIncentivesDerivation,
} from '../types.js';
import { statutoryTaxRateOf } from './tax-incentive-rates.js';

/** The regimes of the "preferred enterprise" family of the 2011 amendment (form 1214 field 850). */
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

const REGIME_ORDER: readonly TaxIncentiveRegimeType[] = [
  'APPROVED_ENTERPRISE',
  'BENEFITED_ENTERPRISE',
  'PREFERRED_ENTERPRISE',
  'SPECIAL_PREFERRED_ENTERPRISE',
  'PREFERRED_TECHNOLOGY_ENTERPRISE',
  'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
];

/** Form 1214 code 018 value for "approved / benefited / preferred / technological enterprise". */
export const COMPANY_TYPE_CODE_018_ENTERPRISE = 2;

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

/** Whether a regime row is in force in a tax year (`toYear` null = still in force). */
export function isRegimeActiveInYear(regime: TaxIncentiveRegimeProto, year: number): boolean {
  return regime.fromYear <= year && (regime.toYear === null || year <= regime.toYear);
}

/**
 * Form 1214 code 102 for the active regimes of a year.
 *
 * Precedence, because the code holds a single value while regimes may overlap:
 * 1. Election year (2): an active regime whose `electionYear` is the report year. Codes 4 / 5 / 6
 *    describe the benefit claimed, but code 2 says the year is the election year, a fact the
 *    report must state; the form has no way to give both. This is the least certain mapping:
 *    confirm with the accountant whether an election-year report should carry 2 or the claimed
 *    benefit.
 * 2. Preferred family and technology family both active: 6; only preferred: 4; only technology: 5.
 * 3. A legacy approved / benefited regime active: 1. The legacy regimes can overlap a preferred
 *    one during the transition; the preferred / technology codes win then, as they describe the
 *    current regime.
 * 4. Otherwise `null`: no regime says anything about code 102.
 */
function deriveBenefitTypeCode102(active: readonly TaxIncentiveRegimeProto[], year: number) {
  if (active.some(r => r.electionYear === year)) {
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

/**
 * What an owner's tax-incentive regimes say about a tax year: the active regimes, whether form
 * 901a is required, the development area, the form 1214 defaults and the statutory tax rate.
 * Pure: the caller loads the owner's regimes.
 *
 * - Active: `fromYear <= year <= toYear`, with a null `toYear` meaning still in force. Rows of
 *   different regimes may overlap; the database keeps rows of the same regime from overlapping.
 * - `developmentArea`: the first non-null area among the active regimes, in regime order. Regimes
 *   of one enterprise are expected to agree; a conflict is not resolved here.
 * - Form 1214 defaults (see the fields of `TaxIncentivesDerivation`): 849 any regime active; 850 a
 *   preferred or special preferred regime active; 851/852 the `noticeDate` of an active
 *   `BENEFITED_ENTERPRISE` (the date is not derived when the row has none); code 018 = 2 when any
 *   regime is active; code 102 as in `deriveBenefitTypeCode102`. Everything is `false` / `null`
 *   when nothing is active: the defaults never say "no benefits", they only say what the regimes
 *   support, so a caller keeps an unset declaration unset.
 * - Statutory rate: the lowest rate among the active regimes that have one
 *   (`statutoryTaxRateOf`, "to confirm" constants), plus all the distinct rates.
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

  const requiresForm901a = activeRegimes.some(
    regime => regime.isIndustrial && FORM_901A_REGIMES.has(regime.regime),
  );
  const developmentArea =
    activeRegimes.find(r => r.developmentArea !== null)?.developmentArea ?? null;
  const beneficiaryEnterpriseNoticeDate =
    activeRegimes.find(r => r.regime === 'BENEFITED_ENTERPRISE' && r.noticeDate !== null)
      ?.noticeDate ?? null;

  const rates = new Set<number>();
  for (const regime of activeRegimes) {
    const rate = statutoryTaxRateOf(regime.regime, regime.developmentArea ?? developmentArea, year);
    if (rate !== null) {
      rates.add(rate);
    }
  }
  const statutoryTaxRates = [...rates].sort((a, b) => a - b);

  return {
    activeRegimes,
    requiresForm901a,
    developmentArea,
    claimsCapitalInvestmentLawBenefits: activeRegimes.length > 0,
    preferredEnterprise: activeRegimes.some(r => PREFERRED_REGIMES.has(r.regime)),
    beneficiaryEnterpriseNoticeDate,
    companyTypeCode018: activeRegimes.length > 0 ? COMPANY_TYPE_CODE_018_ENTERPRISE : null,
    benefitTypeCode102: deriveBenefitTypeCode102(activeRegimes, year),
    statutoryTaxRate: statutoryTaxRates[0] ?? null,
    statutoryTaxRates,
  };
}
