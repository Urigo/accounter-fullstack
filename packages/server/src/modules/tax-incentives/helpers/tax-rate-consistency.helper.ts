import type { TaxIncentivesDerivation } from '../types.js';
import { regimeTypeLabel } from './tax-incentives.helper.js';

/**
 * Rule IDs of the findings about the tax rate and the tax incentive regimes disagreeing. They
 * share the `accounter.` prefix of the other mapping issues the reports raise.
 */
export const TAX_RATE_CONSISTENCY_RULES = {
  /** A regime with a statutory reduced rate is active, but the year's tax rate is the regular one. */
  regimeWithRegularRate: 'accounter.taxIncentives.regimeWithRegularRate',
  /** The year's tax rate is reduced, but no regime is active that year. */
  reducedRateWithoutRegime: 'accounter.taxIncentives.reducedRateWithoutRegime',
} as const;

export interface TaxRateConsistencyFinding {
  ruleId: (typeof TAX_RATE_CONSISTENCY_RULES)[keyof typeof TAX_RATE_CONSISTENCY_RULES];
  message: string;
}

/** Percent rates are compared with this tolerance (fractions of a percent point are not rates). */
const RATE_TOLERANCE = 1e-6;

function formatPercent(rate: number): string {
  return `${Number(rate.toFixed(4))}%`;
}

/**
 * Compares the tax rate of `corporate_tax_variables` with the tax incentive regimes of the year.
 * The two live in different places and nothing keeps them in step: a reduced `tax_rate` only
 * implies a regime (`tax_rate <> original_tax_rate`), and a regime does not set the rate. It
 * reports, as warnings only (the tax computation is never changed):
 *
 * - a regime with a statutory rate is active, but `tax_rate` equals the regular rate
 *   (`original_tax_rate`): the reduced rate was probably not entered;
 * - `tax_rate` is reduced, but no regime is active: the regime is probably not recorded. A year
 *   with only a legacy (approved / benefited) regime has no statutory rate and counts as active.
 *
 * A reduced rate that differs from the statutory one is not reported: the variables hold one rate
 * per year and a tax rate may legitimately blend regimes.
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
  const isReduced = Math.abs(taxRatePercent - regularTaxRatePercent) > RATE_TOLERANCE;
  const findings: TaxRateConsistencyFinding[] = [];

  if (!isReduced && incentives.statutoryTaxRates.length > 0) {
    const regimes = incentives.activeRegimes.map(r => regimeTypeLabel(r.regime)).join(', ');
    findings.push({
      ruleId: TAX_RATE_CONSISTENCY_RULES.regimeWithRegularRate,
      message: `The business holds a tax incentive regime in ${year} (${regimes}; statutory rate ${incentives.statutoryTaxRates.map(formatPercent).join(' / ')}), but the tax rate of ${year} is the regular rate ${formatPercent(regularTaxRatePercent)}. Check the corporate tax variables of ${year}`,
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
