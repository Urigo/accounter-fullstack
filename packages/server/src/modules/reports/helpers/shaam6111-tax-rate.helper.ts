import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { isActiveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { mapTaxIncentiveRegimeRow } from '../../tax-incentives/helpers/tax-incentive-regime-row.helper.js';
import { taxIncentivesForYear } from '../../tax-incentives/helpers/tax-incentives.helper.js';
import {
  checkTaxRateConsistency,
  TAX_RATE_CONSISTENCY_RULES,
} from '../../tax-incentives/helpers/tax-rate-consistency.helper.js';
import { TaxIncentivesProvider } from '../../tax-incentives/providers/tax-incentives.provider.js';
import type { Shaam6111Issue } from './shaam6111-computation.helper.js';

/**
 * The 6111 issues about the year's tax rate and the business's tax incentive regimes.
 *
 * The reduced tax rate and the regimes live apart, so the year is flagged when they disagree
 * (`checkTaxRateConsistency`). The tax rates come from the session's tenant
 * (`CorporateTaxesProvider`), so they describe the requested business only when it is the active
 * one. For any other business, or when the request has no active business (`FORBIDDEN`), the check
 * is skipped with one INFO note; any other failure is a real one and propagates.
 *
 * `taxRate` and `regularTaxRate` are fractions (0.16 = 16%), as `calculateTaxAmounts` returns them
 * (`taxRate` for the income outside sort code 991, `specialTaxRate`, the regular rate, for 991).
 */
export async function taxRateConsistencyIssues(
  injector: Injector,
  params: { ownerId: string; year: number; taxRate: number; regularTaxRate: number },
): Promise<Shaam6111Issue[]> {
  const { ownerId, year, taxRate, regularTaxRate } = params;
  const isActiveOwner = await isActiveReportOwner(injector, ownerId).catch((error: unknown) => {
    // no active business: skipped with the info note below; anything else is a real failure
    if (error instanceof GraphQLError && error.extensions.code === 'FORBIDDEN') {
      return false;
    }
    throw error;
  });
  if (!isActiveOwner) {
    return [
      {
        severity: 'INFO',
        path: 'taxAdjustment.taxRate',
        ruleId: TAX_RATE_CONSISTENCY_RULES.notChecked,
        message: `The tax rate of ${year} was not checked against the tax incentive regimes: the corporate tax variables are read for the active business, and this report is of another business (or there is no active business)`,
      },
    ];
  }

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
