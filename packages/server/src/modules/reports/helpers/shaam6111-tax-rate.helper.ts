import type { Injector } from 'graphql-modules';
import { mapTaxIncentiveRegimeRow } from '../../tax-incentives/helpers/tax-incentive-regime-row.helper.js';
import { taxIncentivesForYear } from '../../tax-incentives/helpers/tax-incentives.helper.js';
import { checkTaxRateConsistency } from '../../tax-incentives/helpers/tax-rate-consistency.helper.js';
import { TaxIncentivesProvider } from '../../tax-incentives/providers/tax-incentives.provider.js';
import type { Shaam6111Issue } from './shaam6111-computation.helper.js';

/**
 * The 6111 issues about the year's tax rate and the business's tax incentive regimes.
 *
 * The reduced tax rate and the regimes live apart, so the year is flagged when they disagree
 * (`checkTaxRateConsistency`). Both are those of the reported business, whichever business is the
 * session's active one: the tax computation reads the corporate tax rates of the business it is
 * for (#5207), and the regimes are loaded by owner.
 *
 * `taxRate` and `regularTaxRate` are fractions (0.16 = 16%), as `calculateTaxAmounts` returns them
 * (`taxRate` for the income outside sort code 991, `specialTaxRate`, the regular rate, for 991).
 */
export async function taxRateConsistencyIssues(
  injector: Injector,
  params: { ownerId: string; year: number; taxRate: number; regularTaxRate: number },
): Promise<Shaam6111Issue[]> {
  const { ownerId, year, taxRate, regularTaxRate } = params;
  const regimes = await injector
    .get(TaxIncentivesProvider)
    .getRegimesByOwnerIdLoader.load(ownerId.toLowerCase());
  return checkTaxRateConsistency({
    year,
    taxRatePercent: taxRate * 100,
    regularTaxRatePercent: regularTaxRate * 100,
    incentives: taxIncentivesForYear(regimes.map(mapTaxIncentiveRegimeRow), year),
  }).map(finding => ({
    severity: 'WARNING',
    path: 'taxAdjustment.taxRate',
    ruleId: finding.ruleId,
    message: finding.message,
  }));
}
