import type { Injector } from 'graphql-modules';
import { getLogger, serializeError } from '../../../observability/log.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { lossColumnOf } from '../../report-1344/domain/form-1344.js';
import { form1344Of, hasTechnologyRegime } from '../../report-1344/helpers/report-1344.helper.js';
import { Report1344ProfileProvider } from '../../report-1344/providers/report-1344-profile.provider.js';
import {
  loadAnnualTaxData,
  type AnnualTaxData,
} from '../../reports/helpers/annual-tax-data.helper.js';
import { loadCompanyIdentity } from '../../reports/helpers/company-identity.helper.js';
import { getShaam6111Data } from '../../reports/helpers/shaam6111.helper.js';
import {
  businessTripsExcessExpensesWarnings,
  priorPeriodReliefWarnings,
} from '../../reports/helpers/tax.helper.js';
import { TaxIncentivesProvider } from '../../tax-incentives/providers/tax-incentives.provider.js';
import type { DocumentInput } from './document-builder.helper.js';
import type { DocumentSettings } from './settings.helper.js';

const { log } = getLogger(import.meta.url);

/**
 * Reads what the tax adjustment document of a year is built from:
 *
 * - the amounts: `loadAnnualTaxData`, the tax report's computation for the owner, which form 6111
 *   takes its adjustment lines from and form 1214 its taxable income;
 * - the company: `loadCompanyIdentity`, the name and file number of the financial statements and
 *   of form 1214;
 * - the tax report's warnings: about the business trips behind the excess expenses (trips that
 *   could not be summarised, and trips crossing the year end whose part a locked year leaves out),
 *   about donations that earn no tax credit, and about a foreign tax credit that may be wrong or
 *   needs a decision;
 * - lines 100 and 500 of the year's form 6111, and the losses of its form 1344, to compare the
 *   printed figures with.
 *
 * The year is the caller's to validate (2000 to 2100).
 */
export async function loadDocumentInput(
  injector: Injector,
  params: { ownerId: string; year: number; settings: DocumentSettings },
): Promise<DocumentInput> {
  const { ownerId, year, settings } = params;
  const [identity, annualTaxData, form6111] = await Promise.all([
    loadCompanyIdentity(injector, ownerId, year),
    loadAnnualTaxData(injector, ownerId, year),
    loadForm6111Figures(injector, ownerId, year),
  ]);
  const { profitLoss, researchAndDevelopmentAddBack, taxAmounts } = annualTaxData;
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
      // what `getShaam6111Data` gives line 183
      donations: taxAmounts.donations.amount,
      priorPeriodAdjustments: taxAmounts.priorPeriodAdjustments.amount,
      taxableIncome: taxAmounts.taxableIncomeAmount,
      specialTaxableIncome: taxAmounts.specialTaxableIncome.amount,
    },
    baskets: taxAmounts.taxBaskets.map(({ basket, income, rate }) => ({
      basket,
      income,
      rate,
      ...(basket === 'CAPITAL' ? { offsetInYear: taxAmounts.capitalLossOffset } : {}),
    })),
    warnings: [
      ...businessTripsExcessExpensesWarnings(year, taxAmounts),
      ...taxAmounts.donationsTaxCredit.warnings,
      ...priorPeriodReliefWarnings(year, taxAmounts.priorPeriodReliefs),
      // without its notes: they ask for nothing before the document is signed
      ...taxAmounts.foreignTaxCreditWarnings,
    ],
    form6111,
    form1344: await loadForm1344Losses(injector, annualTaxData),
  };
}

/**
 * Lines 100 (profit) and 500 (taxable income) of the year's form 6111, or null when the form
 * cannot be computed. A form that cannot be computed does not stop the document: the check that
 * compares the two says so.
 */
async function loadForm6111Figures(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<DocumentInput['form6111']> {
  try {
    const { reportData } = await getShaam6111Data(injector, ownerId, year);
    const line = (code: number) =>
      reportData.taxAdjustment.find(entry => entry.code === code)?.amount ?? 0;
    return { profit: line(100), taxableIncome: line(500) };
  } catch (error) {
    log('warn', 'tax-adjustment-document-form-6111-unavailable', {
      year,
      error: serializeError(error),
    });
    return null;
  }
}

/**
 * The columns of the year's form 1344 and the column each basket's loss goes to, or null when the
 * form cannot be computed: like form 6111, that is the check's to say.
 */
async function loadForm1344Losses(
  injector: Injector,
  annualTaxData: AnnualTaxData,
): Promise<DocumentInput['form1344']> {
  const { ownerId, year, taxAmounts } = annualTaxData;
  try {
    const [adminContext, regimeRows, profileRow] = await Promise.all([
      injector.get(AdminContextProvider).adminContextByOwnerIdLoader.load(ownerId.toLowerCase()),
      injector.get(TaxIncentivesProvider).getRegimesByOwnerIdLoader.load(ownerId),
      injector
        .get(Report1344ProfileProvider)
        .getProfileByOwnerAndYearLoader.load({ ownerId, year }),
    ]);
    const { columns, issues } = form1344Of({ annualTaxData, adminContext, regimeRows, profileRow });
    const technologyEnterprise = hasTechnologyRegime(regimeRows, year);
    return {
      columns,
      columnOf: Object.fromEntries(
        taxAmounts.taxBaskets.map(({ basket }) => [
          basket,
          lossColumnOf(basket, { technologyEnterprise }),
        ]),
      ),
      openingMissing: issues.some(({ code }) => code === 'OPENING_MISSING'),
    };
  } catch (error) {
    log('warn', 'tax-adjustment-document-form-1344-unavailable', {
      year,
      error: serializeError(error),
    });
    return null;
  }
}
