import type { TaxIncentiveRegimeType, TaxIncentivesDerivation } from '../types.js';
import { regimeTypeLabel } from './tax-incentives.helper.js';

/**
 * Rule IDs of the findings about the tax rate and the tax incentive regimes disagreeing. They
 * share the `accounter.` prefix of the other mapping issues the reports raise.
 */
export const TAX_RATE_CONSISTENCY_RULES = {
  /** A regime with a statutory reduced rate is active, but the year's tax rate is the regular one. */
  regimeWithRegularRate: 'accounter.taxIncentives.regimeWithRegularRate',
  /** The year's tax rate is reduced (below the regular rate), but no regime is active that year. */
  reducedRateWithoutRegime: 'accounter.taxIncentives.reducedRateWithoutRegime',
  /** The year's tax rate is above the regular rate: a data problem, not a regime one. */
  rateAboveRegularRate: 'accounter.taxIncentives.rateAboveRegularRate',
  /** info (raised by the report, not by `checkTaxRateConsistency`): the check could not run. */
  notChecked: 'accounter.taxIncentives.rateNotChecked',
} as const;

export interface TaxRateConsistencyFinding {
  ruleId: Exclude<
    (typeof TAX_RATE_CONSISTENCY_RULES)[keyof typeof TAX_RATE_CONSISTENCY_RULES],
    typeof TAX_RATE_CONSISTENCY_RULES.notChecked
  >;
  message: string;
}

/** Percent rates are compared with this tolerance (fractions of a percent point are not rates). */
const RATE_TOLERANCE = 1e-6;

const TECHNOLOGY_REGIMES: ReadonlySet<TaxIncentiveRegimeType> = new Set([
  'PREFERRED_TECHNOLOGY_ENTERPRISE',
  'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
]);

const LEGACY_REGIMES: ReadonlySet<TaxIncentiveRegimeType> = new Set([
  'APPROVED_ENTERPRISE',
  'BENEFITED_ENTERPRISE',
]);

function formatPercent(rate: number): string {
  return `${Number(rate.toFixed(4))}%`;
}

/**
 * Compares the tax rate of `corporate_tax_variables` with the tax incentive regimes of the year.
 * The two live in different places and nothing keeps them in step: a regime does not set the rate,
 * and the rate does not name a regime. It reports, as warnings only (the tax computation is never
 * changed). The rate is "reduced" only when it is below the regular rate (`original_tax_rate`):
 *
 * - reduced, but no regime is active: the regime is probably not recorded. A year with only a
 *   legacy (approved / benefited) regime has no statutory rate and counts as active;
 * - a regime with a statutory rate is active, but `tax_rate` equals the regular rate: the reduced
 *   rate was probably not entered. For technology regimes the reduced rate applies only to
 *   preferred technology income, so the regular rate can be legitimate and the message says so;
 * - `tax_rate` above the regular rate: a data problem. Rows from before migration
 *   2025-05-13T12-28-00 default `original_tax_rate` to 23 for years whose regular rate was 24, 25
 *   or 26.5, so a pre-2018 year can show this without anything being wrong with the regimes.
 *
 * A reduced rate is not compared with the statutory rates: the variables hold one rate per year
 * and a tax rate may legitimately blend regimes, so any reduced rate (in particular one of the
 * active regimes' `statutoryTaxRates`, not just the lowest) is accepted.
 *
 * Rates are in percent, as `corporate_tax_variables` stores them.
 */
export function checkTaxRateConsistency(params: {
  year: number;
  /** `corporate_tax_variables.tax_rate`, percent: applied to the income outside sort code 991. */
  taxRatePercent: number;
  /** `corporate_tax_variables.original_tax_rate`, percent: the regular rate. */
  regularTaxRatePercent: number;
  incentives: Pick<TaxIncentivesDerivation, 'activeRegimes' | 'statutoryTaxRates'>;
}): TaxRateConsistencyFinding[] {
  const { year, taxRatePercent, regularTaxRatePercent, incentives } = params;
  const isReduced = taxRatePercent < regularTaxRatePercent - RATE_TOLERANCE;
  const isAboveRegular = taxRatePercent > regularTaxRatePercent + RATE_TOLERANCE;
  const findings: TaxRateConsistencyFinding[] = [];

  if (isAboveRegular) {
    findings.push({
      ruleId: TAX_RATE_CONSISTENCY_RULES.rateAboveRegularRate,
      message: `The tax rate of ${year} (${formatPercent(taxRatePercent)}) is above its regular rate (${formatPercent(regularTaxRatePercent)}), which a reduced rate never is. This is probably a data problem in the corporate tax variables of ${year} (rows from before May 2025 default the regular rate to 23%), not a tax incentive one: check the original tax rate`,
    });
  }

  if (!isReduced && !isAboveRegular && incentives.statutoryTaxRates.length > 0) {
    const regimes = incentives.activeRegimes.map(r => regimeTypeLabel(r.regime)).join(', ');
    // legacy regimes have no statutory rate, so only the others can make the regular rate suspect
    const onlyTechnology = incentives.activeRegimes.every(
      r => TECHNOLOGY_REGIMES.has(r.regime) || LEGACY_REGIMES.has(r.regime),
    );
    findings.push({
      ruleId: TAX_RATE_CONSISTENCY_RULES.regimeWithRegularRate,
      message: `The business holds a tax incentive regime in ${year} (${regimes}; statutory rate ${incentives.statutoryTaxRates.map(formatPercent).join(' / ')}), but the tax rate of ${year} is the regular rate ${formatPercent(regularTaxRatePercent)}. ${
        onlyTechnology
          ? 'The reduced rate of a technology regime applies only to preferred technology income, so the regular rate can be legitimate; check the corporate tax variables of the year if the business had such income'
          : 'Check the corporate tax variables of the year'
      }`,
    });
  }

  if (isReduced && incentives.activeRegimes.length === 0) {
    findings.push({
      ruleId: TAX_RATE_CONSISTENCY_RULES.reducedRateWithoutRegime,
      message: `The tax rate of ${year} is ${formatPercent(taxRatePercent)}, below the regular rate ${formatPercent(regularTaxRatePercent)}, but no tax incentive regime is recorded for ${year}. Add the regime in the business admin settings (Tax incentives), or check the corporate tax variables`,
    });
  }

  return findings;
}
