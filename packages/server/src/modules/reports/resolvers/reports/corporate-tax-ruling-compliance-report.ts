import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type {
  CorporateTaxRule,
  CorporateTaxRulingComplianceReportDifferences,
  QueryCorporateTaxRulingComplianceReportArgs,
  RequireFields,
  ResolverFn,
  ResolversParentTypes,
  ResolversTypes,
} from '../../../../__generated__/types.js';
import {
  allSettledOrThrow,
  currentTenantYear,
  endOfTimelessYear,
  formatFinancialAmount,
  getTimelessDateYear,
  startOfTimelessYear,
} from '../../../../shared/helpers/index.js';
import type {
  CorporateTaxRulingComplianceReportProto,
  LedgerRecordsProto,
} from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../../admin-context/types.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../../charges/types.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import type { IGetAllFinancialEntitiesResult } from '../../../financial-entities/types.js';
import { ledgerGenerationByCharge } from '../../../ledger/helpers/ledger-by-charge-type.helper.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import type { PartDLine } from '../../../report-973/domain/index.js';
import {
  loadPaymentPlatformIds,
  loadRndLines,
} from '../../../report-973/helpers/report-973-rnd-counterparties.helper.js';
import type { RndLedgerRecord } from '../../../report-973/helpers/report-973-rnd-lines.helper.js';
import {
  areaAListForYear,
  type DevelopmentAreaOverride,
} from '../../../tax-incentives/helpers/development-area/development-area.helper.js';
import { mapTaxIncentiveRegimeRow } from '../../../tax-incentives/helpers/tax-incentive-regime-row.helper.js';
import {
  mapTaxRulingConditionRow,
  taxRulingConditionsForYear,
} from '../../../tax-incentives/helpers/tax-ruling-condition-input.helper.js';
import { TaxIncentivesProvider } from '../../../tax-incentives/providers/tax-incentives.provider.js';
import { TaxRulingConditionsProvider } from '../../../tax-incentives/providers/tax-ruling-conditions.provider.js';
import { RndExpenseType, rndTaxCategoryType } from '../../helpers/rnd-classification.helper.js';
import {
  checkTaxRulingConditions,
  type ConditionCounterparty,
  type TaxRulingConditionsCheckResult,
} from '../../helpers/tax-ruling-conditions-check.helper.js';

type ReportYearlyInfo = {
  totalIncome: number;
  researchAndDevelopmentExpenses: number;
  localDevelopmentExpenses: number;
  foreignDevelopmentExpenses: number;
  businessTripRndExpenses: number;
  chargeIds: Set<string>;
};

function handleLedgerSingleSide(
  reportAmounts: ReportYearlyInfo,
  financialEntitiesDict: Map<string, IGetAllFinancialEntitiesResult>,
  financialEntityId: string,
  amount: number,
  {
    general: {
      taxCategories: { developmentForeignTaxCategoryId, developmentLocalTaxCategoryId },
    },
  }: AdminContext,
) {
  const financialEntity = financialEntitiesDict.get(financialEntityId);

  if (!financialEntity) {
    throw new GraphQLError(`No financial entity for ID ${financialEntityId}`);
  }

  const sortCode = financialEntity.sort_code;

  if (sortCode && Math.floor(sortCode / 100) === 8) {
    reportAmounts.totalIncome += amount;
  }

  const rndType = rndTaxCategoryType(sortCode);
  if (rndType) {
    // if R&D expense
    reportAmounts.researchAndDevelopmentExpenses -= amount;

    if (rndType === RndExpenseType.DevOps) {
      if (financialEntityId === developmentForeignTaxCategoryId) {
        reportAmounts.foreignDevelopmentExpenses -= amount;
      } else if (financialEntityId === developmentLocalTaxCategoryId) {
        reportAmounts.localDevelopmentExpenses -= amount;
      }
    }

    if (rndType === RndExpenseType.RndTrips) {
      reportAmounts.businessTripRndExpenses -= amount;
    }
  }
}

/** What the conditions of every year read, loaded once per request. */
interface ConditionsContext {
  regimes: ReturnType<typeof mapTaxIncentiveRegimeRow>[];
  conditions: ReturnType<typeof mapTaxRulingConditionRow>[];
  overrides: Map<string, DevelopmentAreaOverride>;
}

async function loadConditionsContext(
  injector: Injector,
  ownerId: string,
): Promise<ConditionsContext> {
  const owner = ownerId.toLowerCase();
  const [regimeRows, conditionRows, overrideRows] = await Promise.all([
    injector.get(TaxIncentivesProvider).getRegimesByOwnerIdLoader.load(owner),
    injector.get(TaxRulingConditionsProvider).getConditionsByOwnerIdLoader.load(owner),
    injector.get(TaxRulingConditionsProvider).getDevelopmentAreasByOwnerIdLoader.load(owner),
  ]);
  const overrides = new Map<string, DevelopmentAreaOverride>();
  for (const [businessId, row] of overrideRows) {
    if (row.development_area === 'AREA_A' || row.development_area === 'OTHER') {
      overrides.set(businessId, {
        area: row.development_area,
        note: row.note,
        setBy: row.set_by_email ?? row.set_by_user_id,
        setAt: row.set_at,
      });
    }
  }
  return {
    regimes: regimeRows.map(mapTaxIncentiveRegimeRow),
    conditions: conditionRows.map(mapTaxRulingConditionRow),
    overrides,
  };
}

/** The names and addresses of the counterparties of R&D lines: businesses, or other entities. */
async function loadCounterparties(
  injector: Injector,
  counterpartyIds: Iterable<string>,
  financialEntitiesDict: Map<string, IGetAllFinancialEntitiesResult>,
  paymentPlatformIds: ReadonlySet<string>,
): Promise<Map<string, ConditionCounterparty>> {
  const ids = [...new Set(counterpartyIds)];
  const businesses = await injector.get(BusinessesProvider).getBusinessByIdLoader.loadMany(ids);
  const counterparties = new Map<string, ConditionCounterparty>();
  ids.forEach((id, index) => {
    const business = businesses[index];
    if (business instanceof Error) {
      throw business;
    }
    counterparties.set(id, {
      name: business?.name ?? financialEntitiesDict.get(id)?.name ?? id,
      business: business ? { country: business.country, city: business.city } : null,
      isPaymentPlatform: paymentPlatformIds.has(id),
    });
  });
  return counterparties;
}

/** The year's conditions checked against its amounts and R&D lines. */
function checkYear(
  year: number,
  reportAmounts: ReportYearlyInfo,
  lines: readonly PartDLine[],
  counterparties: Map<string, ConditionCounterparty>,
  conditionsContext: ConditionsContext,
  { defaultLocalCurrency, general }: AdminContext,
): TaxRulingConditionsCheckResult & { usesDefaultConditions: boolean } {
  const { conditions, usesDefaults } = taxRulingConditionsForYear(
    conditionsContext.regimes,
    conditionsContext.conditions,
    year,
  );
  const result = checkTaxRulingConditions({
    year,
    totalIncome: reportAmounts.totalIncome,
    researchAndDevelopmentExpenses: reportAmounts.researchAndDevelopmentExpenses,
    lines,
    localDevelopmentTaxCategoryId: general.taxCategories.developmentLocalTaxCategoryId,
    foreignDevelopmentTaxCategoryId: general.taxCategories.developmentForeignTaxCategoryId,
    conditions,
    usesDefaults,
    counterparties,
    overrides: conditionsContext.overrides,
    currency: defaultLocalCurrency,
  });
  return { ...result, usesDefaultConditions: usesDefaults };
}

/** The published development area A list of a year, in words; `null` when none is loaded. */
function describeAreaAList(year: number): string | null {
  const list = areaAListForYear(year);
  return list ? `${list.fromYear}-${list.toYear}: ${list.source}` : null;
}

/** The counterparties of R&D lines. */
function counterpartyIdsOf(lines: readonly PartDLine[]): string[] {
  return lines.flatMap(line => (line.counterpartyId ? [line.counterpartyId] : []));
}

export const corporateTaxRulingComplianceReport: ResolverFn<
  ReadonlyArray<ResolversTypes['CorporateTaxRulingComplianceReport']>,
  ResolversParentTypes['Query'],
  GraphQLModules.Context,
  RequireFields<QueryCorporateTaxRulingComplianceReportArgs, 'years'>
> = async (_, { years }, context) => {
  const { injector } = context;
  const adminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  years.map(year => {
    if (year < 2000 || year > currentTenantYear()) {
      throw new GraphQLError('Invalid year');
    }
  });

  const from = startOfTimelessYear(Math.min(...years));
  const to = endOfTimelessYear(Math.max(...years));
  const [ledgerRecords, financialEntities] = await Promise.all([
    injector.get(LedgerProvider).getLedgerRecordsByDates({ fromDate: from, toDate: to }),
    injector.get(FinancialEntitiesProvider).getAllFinancialEntities(),
  ]);

  const financialEntitiesDict = new Map<string, IGetAllFinancialEntitiesResult>(
    financialEntities.map(entity => [entity.id, entity]),
  );

  const reportAmountsByYear = new Map<number, ReportYearlyInfo>(
    years.map(year => [
      year,
      {
        totalIncome: 0,
        researchAndDevelopmentExpenses: 0,
        localDevelopmentExpenses: 0,
        foreignDevelopmentExpenses: 0,
        businessTripRndExpenses: 0,
        chargeIds: new Set<string>(),
      },
    ]),
  );

  const recordsByYear = new Map<number, RndLedgerRecord[]>(years.map(year => [year, []]));

  ledgerRecords.map(record => {
    const year = getTimelessDateYear(record.invoice_date);
    const reportAmounts = reportAmountsByYear.get(year);

    if (!reportAmounts) {
      return;
    }

    reportAmounts.chargeIds.add(record.charge_id);
    recordsByYear.get(year)!.push(record);

    if (record.credit_entity1) {
      const amount = Number(record.credit_local_amount1);
      handleLedgerSingleSide(
        reportAmounts,
        financialEntitiesDict,
        record.credit_entity1,
        amount,
        adminContext,
      );
    }

    if (record.credit_entity2) {
      const amount = Number(record.credit_local_amount2);
      handleLedgerSingleSide(
        reportAmounts,
        financialEntitiesDict,
        record.credit_entity2,
        amount,
        adminContext,
      );
    }

    if (record.debit_entity1) {
      const amount = Number(record.debit_local_amount1) * -1;
      handleLedgerSingleSide(
        reportAmounts,
        financialEntitiesDict,
        record.debit_entity1,
        amount,
        adminContext,
      );
    }

    if (record.debit_entity2) {
      const amount = Number(record.debit_local_amount2) * -1;
      handleLedgerSingleSide(
        reportAmounts,
        financialEntitiesDict,
        record.debit_entity2,
        amount,
        adminContext,
      );
    }
  });

  // the report reads one business: the request's primary one, whose admin context gives its tax
  // categories and currency; its regimes and ruling conditions belong to the same business
  const { defaultLocalCurrency, ownerId: reportOwnerId, crossYear } = adminContext;

  // an accrual line takes its supplier from the charge (the worker, for a payment platform), as in
  // form 973 Part D
  const paymentPlatformIds = await loadPaymentPlatformIds(injector);
  const linesByYear = new Map<number, PartDLine[]>(
    await Promise.all(
      [...recordsByYear].map(
        async ([year, records]) =>
          [
            year,
            await loadRndLines(
              injector,
              records,
              financialEntitiesDict,
              crossYear,
              paymentPlatformIds,
            ),
          ] as const,
      ),
    ),
  );
  const [conditionsContext, counterparties] = await Promise.all([
    loadConditionsContext(injector, reportOwnerId),
    loadCounterparties(
      injector,
      counterpartyIdsOf([...linesByYear.values()].flat()),
      financialEntitiesDict,
      paymentPlatformIds,
    ),
  ]);

  const yearlyReports: CorporateTaxRulingComplianceReportProto[] = [];
  for (const [year, reportAmounts] of reportAmountsByYear) {
    const checked = checkYear(
      year,
      reportAmounts,
      linesByYear.get(year) ?? [],
      counterparties,
      conditionsContext,
      adminContext,
    );
    yearlyReports.push({
      id: `corporate-tax-ruling-compliant-report-${year}`,
      year,
      totalIncome: formatFinancialAmount(reportAmounts.totalIncome, defaultLocalCurrency),
      businessTripRndExpenses: formatFinancialAmount(
        reportAmounts.businessTripRndExpenses,
        defaultLocalCurrency,
      ),
      foreignDevelopmentExpenses: formatFinancialAmount(
        reportAmounts.foreignDevelopmentExpenses,
        defaultLocalCurrency,
      ),
      foreignDevelopmentRelativeToRnd: checked.foreignDevelopmentRelativeToRnd,
      localDevelopmentExpenses: formatFinancialAmount(
        reportAmounts.localDevelopmentExpenses,
        defaultLocalCurrency,
      ),
      localDevelopmentRelativeToRnd: checked.localDevelopmentRelativeToRnd,
      researchAndDevelopmentExpenses: formatFinancialAmount(
        reportAmounts.researchAndDevelopmentExpenses,
        defaultLocalCurrency,
      ),
      rndRelativeToIncome: checked.rndRelativeToIncome,
      usesDefaultConditions: checked.usesDefaultConditions,
      developmentAreaList: describeAreaAList(year),
      conditions: checked.checks,
      chargeIds: reportAmounts.chargeIds,
    });
  }

  return yearlyReports.sort((a, b) => a.year - b.year);
};

function areNumbersEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.005;
}

export const corporateTaxRulingComplianceReportDifferences: ResolverFn<
  ResolversTypes['CorporateTaxRulingComplianceReportDifferences'],
  ResolversParentTypes['CorporateTaxRulingComplianceReport'],
  GraphQLModules.Context,
  object
> = async (
  {
    year,
    chargeIds,
    businessTripRndExpenses,
    foreignDevelopmentExpenses,
    localDevelopmentExpenses,
    researchAndDevelopmentExpenses,
    totalIncome,
    foreignDevelopmentRelativeToRnd,
    localDevelopmentRelativeToRnd,
    rndRelativeToIncome,
  },
  _,
  context,
  info,
) => {
  const { injector } = context;

  const adminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  const [charges, financialEntities] = await Promise.all([
    injector
      .get(ChargesProvider)
      .getChargeByIdLoader.loadMany(Array.from(chargeIds))
      .then(res =>
        res.map(charge => {
          if (!charge) {
            throw new GraphQLError(`One of the ledger records has no charge`);
          }
          if (charge instanceof Error) {
            console.error(charge);
            throw new GraphQLError(`Error fetching charge`);
          }
          return charge;
        }),
      ) as Promise<IGetChargesByIdsResult[]>,
    injector.get(FinancialEntitiesProvider).getAllFinancialEntities(),
  ]);

  // Not `Promise.all`: a throwing generation must not let the request return
  // (and its DB client be disposed) while the other charges still generate.
  const ledgerRecords = await allSettledOrThrow(
    charges.map(charge =>
      ledgerGenerationByCharge(charge, { insertLedgerRecordsIfNotExists: false }, context, info),
    ),
  ).then(res => {
    const successfulRes = res.filter(
      record => record && !('message' in record),
    ) as LedgerRecordsProto[];
    const ledgerRecords = successfulRes
      .map(res => res.records)
      .flat()
      .filter(record => getTimelessDateYear(record.invoice_date) === year);
    return ledgerRecords;
  });

  const financialEntitiesDict = new Map<string, IGetAllFinancialEntitiesResult>(
    financialEntities.map(entity => [entity.id, entity]),
  );

  const reportAmounts: ReportYearlyInfo = {
    totalIncome: 0,
    researchAndDevelopmentExpenses: 0,
    localDevelopmentExpenses: 0,
    foreignDevelopmentExpenses: 0,
    businessTripRndExpenses: 0,
    chargeIds: new Set<string>(),
  };

  ledgerRecords.map(record => {
    if (record.credit_entity1) {
      const amount = Number(record.credit_local_amount1);
      handleLedgerSingleSide(
        reportAmounts,
        financialEntitiesDict,
        record.credit_entity1,
        amount,
        adminContext,
      );
    }

    if (record.credit_entity2) {
      const amount = Number(record.credit_local_amount2);
      handleLedgerSingleSide(
        reportAmounts,
        financialEntitiesDict,
        record.credit_entity2,
        amount,
        adminContext,
      );
    }

    if (record.debit_entity1) {
      const amount = Number(record.debit_local_amount1) * -1;
      handleLedgerSingleSide(
        reportAmounts,
        financialEntitiesDict,
        record.debit_entity1,
        amount,
        adminContext,
      );
    }

    if (record.debit_entity2) {
      const amount = Number(record.debit_local_amount2) * -1;
      handleLedgerSingleSide(
        reportAmounts,
        financialEntitiesDict,
        record.debit_entity2,
        amount,
        adminContext,
      );
    }
  });

  // the report reads one business: the request's primary one, whose admin context gives its tax
  // categories and currency; its regimes and ruling conditions belong to the same business
  const { defaultLocalCurrency, ownerId: reportOwnerId, crossYear } = adminContext;

  const paymentPlatformIds = await loadPaymentPlatformIds(injector);
  const lines = await loadRndLines(
    injector,
    ledgerRecords,
    financialEntitiesDict,
    crossYear,
    paymentPlatformIds,
  );
  const [conditionsContext, counterparties] = await Promise.all([
    loadConditionsContext(injector, reportOwnerId),
    loadCounterparties(
      injector,
      counterpartyIdsOf(lines),
      financialEntitiesDict,
      paymentPlatformIds,
    ),
  ]);
  const checked = checkYear(
    year,
    reportAmounts,
    lines,
    counterparties,
    conditionsContext,
    adminContext,
  );

  const yearlyReport: CorporateTaxRulingComplianceReportDifferences = {
    id: `corporate-tax-ruling-compliant-report-suggestions-${year}`,
    totalIncome: areNumbersEqual(reportAmounts.totalIncome, totalIncome.raw)
      ? null
      : formatFinancialAmount(reportAmounts.totalIncome, defaultLocalCurrency),
    businessTripRndExpenses: areNumbersEqual(
      reportAmounts.businessTripRndExpenses,
      businessTripRndExpenses.raw,
    )
      ? null
      : formatFinancialAmount(reportAmounts.businessTripRndExpenses, defaultLocalCurrency),
    foreignDevelopmentExpenses: areNumbersEqual(
      reportAmounts.foreignDevelopmentExpenses,
      foreignDevelopmentExpenses.raw,
    )
      ? null
      : formatFinancialAmount(reportAmounts.foreignDevelopmentExpenses, defaultLocalCurrency),
    localDevelopmentExpenses: areNumbersEqual(
      reportAmounts.localDevelopmentExpenses,
      localDevelopmentExpenses.raw,
    )
      ? null
      : formatFinancialAmount(reportAmounts.localDevelopmentExpenses, defaultLocalCurrency),
    researchAndDevelopmentExpenses: areNumbersEqual(
      reportAmounts.researchAndDevelopmentExpenses,
      researchAndDevelopmentExpenses.raw,
    )
      ? null
      : formatFinancialAmount(reportAmounts.researchAndDevelopmentExpenses, defaultLocalCurrency),
    foreignDevelopmentRelativeToRnd: ruleDifferences(
      foreignDevelopmentRelativeToRnd,
      checked.foreignDevelopmentRelativeToRnd,
    ),
    localDevelopmentRelativeToRnd: ruleDifferences(
      localDevelopmentRelativeToRnd,
      checked.localDevelopmentRelativeToRnd,
    ),
    rndRelativeToIncome: ruleDifferences(rndRelativeToIncome, checked.rndRelativeToIncome),
  };

  return yearlyReport;
};

function ruleDifferences(
  originalRule: CorporateTaxRule,
  diffRule: CorporateTaxRule,
): CorporateTaxRule | null {
  if (
    originalRule.isCompliant !== diffRule.isCompliant ||
    originalRule.percentage.value !== diffRule.percentage.value
  ) {
    return diffRule;
  }

  return null;
}
