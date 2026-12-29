import type { Injector } from 'graphql-modules';
import type { Report1344 } from '../../../__generated__/types.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { sumEntityDebitBalance } from '../../ledger/resolvers/ledger-generation/financial-ledger-generation/tax-expenses-ledger-generation.resolver.js';
import { mapReport1214ProfileRow } from '../../report-1214/helpers/report-1214-profile.helper.js';
import { Report1214ProfileProvider } from '../../report-1214/providers/report-1214-profile.provider.js';
import {
  loadAnnualTaxData,
  type AnnualTaxData,
  type TaxAmounts,
} from '../../reports/helpers/annual-tax-data.helper.js';
import { loadCompanyIdentity } from '../../reports/helpers/company-identity.helper.js';
import { mapTaxIncentiveRegimeRow } from '../../tax-incentives/helpers/tax-incentive-regime-row.helper.js';
import {
  isTechnologyRegime,
  taxIncentivesForYear,
} from '../../tax-incentives/helpers/tax-incentives.helper.js';
import { TaxIncentivesProvider } from '../../tax-incentives/providers/tax-incentives.provider.js';
import { computeForm1344, type Form1344Books, type Form1344Cell } from '../domain/form-1344.js';
import { Report1344ProfileProvider } from '../providers/report-1344-profile.provider.js';
import { mapReport1344ProfileRow } from './report-1344-profile.helper.js';

/**
 * The year's figures the form needs, from the tax report's own computation.
 *
 * TODO(form 1344, #6135): the loss is read as the tax report has it. Donations are not added back
 * to it there yet; once they are, the form follows with no change here.
 */
export function form1344BooksOf(
  taxAmounts: Pick<TaxAmounts, 'taxBaskets' | 'securitiesCapitalResult' | 'capitalLossOffset'>,
  facts: Pick<
    Form1344Books,
    'technologyEnterprise' | 'deferredTaxAssetCarriedIn' | 'lastYear1214Amounts'
  >,
): Form1344Books {
  const incomeOf = (key: TaxAmounts['taxBaskets'][number]['basket']) =>
    taxAmounts.taxBaskets.find(({ basket }) => basket === key)?.income;
  const all = incomeOf('ALL');
  return {
    ...facts,
    income:
      all === undefined
        ? {
            preferredRate: incomeOf('PREFERRED_RATE') ?? 0,
            regularRate: incomeOf('REGULAR_RATE') ?? 0,
          }
        : { all },
    capitalResult: taxAmounts.securitiesCapitalResult.amount,
    capitalLossOffset: taxAmounts.capitalLossOffset,
  };
}

/** Whether the ledger has a deferred tax asset at the start of `year`, left by a loss year. */
function hasDeferredTaxAssetCarriedIn(
  { ledgerByYear, year }: Pick<AnnualTaxData, 'ledgerByYear' | 'year'>,
  deferredTaxAssetTaxCategoryId: string | null | undefined,
): boolean {
  if (!deferredTaxAssetTaxCategoryId) {
    return false;
  }
  const earlierRecords = [...ledgerByYear]
    .filter(([recordsYear]) => recordsYear < year)
    .flatMap(([, records]) => records);
  return sumEntityDebitBalance(earlierRecords, deferredTaxAssetTaxCategoryId) > 0;
}

/** Form 1344 of an owner and tax year. Everything is read for `ownerId`. */
export async function loadReport1344(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Report1344> {
  const [annualTaxData, adminContext, regimeRows, identity, profileRow, lastYear1214Row] =
    await Promise.all([
      loadAnnualTaxData(injector, ownerId, year),
      injector.get(AdminContextProvider).adminContextByOwnerIdLoader.load(ownerId.toLowerCase()),
      injector.get(TaxIncentivesProvider).getRegimesByOwnerIdLoader.load(ownerId),
      loadCompanyIdentity(injector, ownerId, year),
      injector
        .get(Report1344ProfileProvider)
        .getProfileByOwnerAndYearLoader.load({ ownerId, year }),
      injector
        .get(Report1214ProfileProvider)
        .getProfileByOwnerAndYearLoader.load({ ownerId, year: year - 1 }),
    ]);

  const { activeRegimes } = taxIncentivesForYear(regimeRows.map(mapTaxIncentiveRegimeRow), year);
  const books = form1344BooksOf(annualTaxData.taxAmounts, {
    technologyEnterprise: activeRegimes.some(isTechnologyRegime),
    deferredTaxAssetCarriedIn: hasDeferredTaxAssetCarriedIn(
      annualTaxData,
      adminContext?.authorities.deferredTaxAssetTaxCategoryId,
    ),
    lastYear1214Amounts: mapReport1214ProfileRow(lastYear1214Row, ownerId, year - 1)
      .amountOverrides,
  });
  const profile = mapReport1344ProfileRow(profileRow);
  const form = computeForm1344(books, profile.amounts, profile.otherLossDetails);

  const id = `${ownerId}:${year}`;
  return {
    id,
    ownerId,
    year,
    required: form.required,
    companyName: identity.companyName ?? null,
    fileNumber: identity.fileNumber ?? null,
    otherLossDetails: profile.otherLossDetails,
    columns: form.columns.map(result => {
      const cell = (row: string, value: Form1344Cell) => ({
        id: `${id}:${result.column}:${row}`,
        ...value,
      });
      return {
        ...result,
        id: `${id}:${result.column}`,
        opening: cell('OPENING', result.opening),
        currentYear: cell('CURRENT_YEAR', result.currentYear),
        utilized: cell('UTILIZED', result.utilized),
      };
    }),
    issues: form.issues.map(issue => ({
      ...issue,
      id: `${id}:${issue.code}:${issue.column ?? ''}`,
    })),
  };
}
