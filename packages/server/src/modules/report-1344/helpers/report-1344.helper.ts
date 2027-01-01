import type { Injector } from 'graphql-modules';
import type { Report1344 } from '../../../__generated__/types.js';
import { getLogger, serializeError } from '../../../observability/log.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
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
import type { IGetTaxIncentiveRegimesByOwnerIdsResult } from '../../tax-incentives/types.js';
import {
  computeForm1344,
  form1344Carried,
  type Form1344Books,
  type Form1344Carried,
  type Form1344Cell,
  type Form1344Result,
} from '../domain/form-1344.js';
import { Report1344ProfileProvider } from '../providers/report-1344-profile.provider.js';
import { mapReport1344ProfileRow, MIN_REPORT_1344_YEAR } from './report-1344-profile.helper.js';

const { log } = getLogger(import.meta.url);

/**
 * The year's figures the form needs, from the tax report's own computation: the loss has whatever
 * the report adds back, donations included.
 */
export function form1344BooksOf(
  taxAmounts: Pick<TaxAmounts, 'taxBaskets' | 'securitiesCapitalResult' | 'capitalLossOffset'>,
  facts: Pick<
    Form1344Books,
    | 'technologyEnterprise'
    | 'deferredTaxAssetCarriedIn'
    | 'lastYearCarried'
    | 'lastYear1214Amounts'
    | 'form1214Amounts'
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

/** What form 1344 of a year is filled from, besides last year's forms and form 1214. */
export type Form1344Sources = {
  annualTaxData: AnnualTaxData;
  adminContext: Pick<AdminContext, 'authorities'> | null | undefined;
  regimeRows: readonly IGetTaxIncentiveRegimesByOwnerIdsResult[];
  profileRow: Parameters<typeof mapReport1344ProfileRow>[0];
};

/** Whether a technology regime is in force in the year, which decides the column of a loss. */
export function hasTechnologyRegime(
  regimeRows: Form1344Sources['regimeRows'],
  year: number,
): boolean {
  return taxIncentivesForYear(regimeRows.map(mapTaxIncentiveRegimeRow), year).activeRegimes.some(
    isTechnologyRegime,
  );
}

/**
 * Form 1344 of the year of `annualTaxData`. Rows 2 to 5 need only the sources; `otherForms` adds
 * what row 1 is offered and what form 1214 is compared with. Pure.
 */
export function form1344Of(
  { annualTaxData, adminContext, regimeRows, profileRow }: Form1344Sources,
  otherForms: Partial<
    Pick<Form1344Books, 'lastYearCarried' | 'lastYear1214Amounts' | 'form1214Amounts'>
  > = {},
): Form1344Result {
  const books = form1344BooksOf(annualTaxData.taxAmounts, {
    technologyEnterprise: hasTechnologyRegime(regimeRows, annualTaxData.year),
    deferredTaxAssetCarriedIn: hasDeferredTaxAssetCarriedIn(
      annualTaxData,
      adminContext?.authorities.deferredTaxAssetTaxCategoryId,
    ),
    lastYearCarried: {},
    lastYear1214Amounts: {},
    form1214Amounts: {},
    ...otherForms,
  });
  const profile = mapReport1344ProfileRow(profileRow);
  return computeForm1344(books, profile.amounts, profile.otherLossDetails);
}

/**
 * Row 5 of last year's form 1344, of the columns it can be relied on for, computed from the ledger
 * already read. When last year's taxes
 * cannot be computed (no tax rate for it, say) there is no such form to go by: nothing is carried,
 * and this year's form goes on without it.
 */
async function loadLastYearCarried(
  injector: Injector,
  thisYear: Form1344Sources,
): Promise<Form1344Carried> {
  const { ownerId } = thisYear.annualTaxData;
  const year = thisYear.annualTaxData.year - 1;
  if (year < MIN_REPORT_1344_YEAR) {
    return {};
  }
  try {
    const [annualTaxData, profileRow] = await Promise.all([
      loadAnnualTaxData(injector, ownerId, year, thisYear.annualTaxData),
      injector
        .get(Report1344ProfileProvider)
        .getProfileByOwnerAndYearLoader.load({ ownerId, year }),
    ]);
    return form1344Carried(form1344Of({ ...thisYear, annualTaxData, profileRow }));
  } catch (error) {
    log('warn', "form 1344: last year's form could not be computed", {
      year,
      error: serializeError(error),
    });
    return {};
  }
}

/** Form 1344 of an owner and tax year. Everything is read for `ownerId`. */
export async function loadReport1344(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Report1344> {
  const load1214Amounts = async (ofYear: number) => {
    const row = await injector
      .get(Report1214ProfileProvider)
      .getProfileByOwnerAndYearLoader.load({ ownerId, year: ofYear });
    return mapReport1214ProfileRow(row, ownerId, ofYear).amountOverrides;
  };
  const [
    annualTaxData,
    adminContext,
    regimeRows,
    identity,
    profileRow,
    form1214Amounts,
    lastYear1214Amounts,
  ] = await Promise.all([
    loadAnnualTaxData(injector, ownerId, year),
    injector.get(AdminContextProvider).adminContextByOwnerIdLoader.load(ownerId.toLowerCase()),
    injector.get(TaxIncentivesProvider).getRegimesByOwnerIdLoader.load(ownerId),
    loadCompanyIdentity(injector, ownerId, year),
    injector.get(Report1344ProfileProvider).getProfileByOwnerAndYearLoader.load({ ownerId, year }),
    load1214Amounts(year),
    load1214Amounts(year - 1),
  ]);

  const sources: Form1344Sources = { annualTaxData, adminContext, regimeRows, profileRow };
  const form = form1344Of(sources, {
    lastYearCarried: await loadLastYearCarried(injector, sources),
    lastYear1214Amounts,
    form1214Amounts,
  });

  const id = `${ownerId}:${year}`;
  return {
    id,
    ownerId,
    year,
    required: form.required,
    companyName: identity.companyName ?? null,
    fileNumber: identity.fileNumber ?? null,
    otherLossDetails: mapReport1344ProfileRow(profileRow).otherLossDetails,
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
