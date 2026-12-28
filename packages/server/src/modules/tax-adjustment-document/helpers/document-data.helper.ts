import type { Injector } from 'graphql-modules';
import { loadAnnualTaxData } from '../../reports/helpers/annual-tax-data.helper.js';
import { loadCompanyIdentity } from '../../reports/helpers/company-identity.helper.js';
import { unsummarisedBusinessTripsWarning } from '../../reports/helpers/tax.helper.js';
import type { DocumentInput } from './document-builder.helper.js';
import type { DocumentSettings } from './settings.helper.js';

/**
 * Reads what the tax adjustment document of a year is built from:
 *
 * - the amounts: `loadAnnualTaxData`, the tax report's computation for the owner, which form 6111
 *   takes its adjustment lines from and form 1214 its taxable income;
 * - the company: `loadCompanyIdentity`, the name and file number of the financial statements and
 *   of form 1214;
 * - the tax report's warning about business trips that could not be summarised.
 *
 * The year is the caller's to validate (2000 to 2100).
 */
export async function loadDocumentInput(
  injector: Injector,
  params: { ownerId: string; year: number; settings: DocumentSettings },
): Promise<DocumentInput> {
  const { ownerId, year, settings } = params;
  const [identity, { profitLoss, researchAndDevelopmentAddBack, taxAmounts }] = await Promise.all([
    loadCompanyIdentity(injector, ownerId, year),
    loadAnnualTaxData(injector, ownerId, year),
  ]);
  const warning = unsummarisedBusinessTripsWarning(year, taxAmounts.unsummarisedBusinessTrips);
  return {
    ownerId,
    year,
    settings,
    company: {
      name: identity.companyName ?? '',
      registrationNumber: identity.fileNumber ?? null,
    },
    amounts: {
      profitBeforeTax: profitLoss.profitBeforeTax.amount,
      researchAndDevelopmentAddBack,
      researchAndDevelopmentForTax: taxAmounts.researchAndDevelopmentExpensesForTax,
      fines: taxAmounts.fines.amount,
      untaxableGifts: taxAmounts.untaxableGifts.amount,
      businessTripsExcess: taxAmounts.businessTripsExcessExpensesAmount,
      salaryExcess: taxAmounts.salaryExcessExpensesAmount,
      reserves: taxAmounts.reserves.amount,
      nontaxableLinkage: taxAmounts.nontaxableLinkage.amount,
      securitiesFairValue: taxAmounts.securitiesFairValue.amount,
      taxableIncome: taxAmounts.taxableIncomeAmount,
      taxRate: taxAmounts.taxRate,
      specialTaxableIncome: taxAmounts.specialTaxableIncome.amount,
      specialTaxRate: taxAmounts.specialTaxRate,
      capitalResult: taxAmounts.securitiesCapitalResult.amount,
    },
    warnings: warning ? [warning] : [],
  };
}
