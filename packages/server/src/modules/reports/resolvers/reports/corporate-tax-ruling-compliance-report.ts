import { GraphQLError } from 'graphql';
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
  hashStringToInt,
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
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import type { IGetAllFinancialEntitiesResult } from '../../../financial-entities/types.js';
import { ledgerGenerationByCharge } from '../../../ledger/helpers/ledger-by-charge-type.helper.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import { isRevenueSortCode } from '../../helpers/profit-and-loss.helper.js';
import { RndExpenseType, rndTaxCategoryType } from '../../helpers/rnd-classification.helper.js';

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

  // total income is the Revenue line of the P&L
  if (isRevenueSortCode(sortCode)) {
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

/** A rule's result for one year. The year is in the id: the same rule has another result each year. */
function validateCorporateTaxRule(
  year: number,
  ruleDescription: string,
  percentage: number,
  validationFunc: (input: number) => boolean,
): CorporateTaxRule {
  return {
    id: `corporate-tax-rule-${year}-${hashStringToInt(ruleDescription)}`,
    rule: ruleDescription,
    isCompliant: validationFunc(percentage),
    percentage: {
      value: percentage,
      formatted: `${(percentage * 100).toFixed(2)}%`,
    },
  };
}

function validateForeignDevelopmentOfRnd(
  year: number,
  percentage: number,
  isSuggestion = false,
): CorporateTaxRule {
  return validateCorporateTaxRule(
    year,
    'Foreign development expenses should be less than 10% of R&D expenses' +
      (isSuggestion ? ' (suggestion)' : ''),
    percentage,
    value => value * 100 < 10,
  );
}

function validateLocalDevelopmentOfRnd(
  year: number,
  percentage: number,
  isSuggestion = false,
): CorporateTaxRule {
  return validateCorporateTaxRule(
    year,
    'Local development expenses should be less than 10% of R&D expenses' +
      (isSuggestion ? ' (suggestion)' : ''),
    percentage,
    value => value * 100 < 10,
  );
}

function validateRndOfIncome(
  year: number,
  percentage: number,
  isSuggestion = false,
): CorporateTaxRule {
  return validateCorporateTaxRule(
    year,
    'R&D expenses should be at least 7% of total incomes' + (isSuggestion ? ' (suggestion)' : ''),
    percentage,
    value => value * 100 >= 7,
  );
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
  const classificationTimeline = await injector.get(ClassificationHistoryProvider).getTimeline();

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

  ledgerRecords.map(record => {
    const year = getTimelessDateYear(record.invoice_date);
    const reportAmounts = reportAmountsByYear.get(year);
    // the sort codes the entities had in the record's tax year
    const entitiesOfYear = classificationTimeline.entitiesByIdAt(financialEntitiesDict, year);

    if (!reportAmounts) {
      return;
    }

    reportAmounts.chargeIds.add(record.charge_id);

    if (record.credit_entity1) {
      const amount = Number(record.credit_local_amount1);
      handleLedgerSingleSide(
        reportAmounts,
        entitiesOfYear,
        record.credit_entity1,
        amount,
        adminContext,
      );
    }

    if (record.credit_entity2) {
      const amount = Number(record.credit_local_amount2);
      handleLedgerSingleSide(
        reportAmounts,
        entitiesOfYear,
        record.credit_entity2,
        amount,
        adminContext,
      );
    }

    if (record.debit_entity1) {
      const amount = Number(record.debit_local_amount1) * -1;
      handleLedgerSingleSide(
        reportAmounts,
        entitiesOfYear,
        record.debit_entity1,
        amount,
        adminContext,
      );
    }

    if (record.debit_entity2) {
      const amount = Number(record.debit_local_amount2) * -1;
      handleLedgerSingleSide(
        reportAmounts,
        entitiesOfYear,
        record.debit_entity2,
        amount,
        adminContext,
      );
    }
  });

  const { defaultLocalCurrency } = adminContext;

  const yearlyReports: CorporateTaxRulingComplianceReportProto[] = [];
  for (const [year, reportAmounts] of reportAmountsByYear) {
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
      foreignDevelopmentRelativeToRnd: validateForeignDevelopmentOfRnd(
        year,
        reportAmounts.foreignDevelopmentExpenses / reportAmounts.researchAndDevelopmentExpenses,
      ),
      localDevelopmentExpenses: formatFinancialAmount(
        reportAmounts.localDevelopmentExpenses,
        defaultLocalCurrency,
      ),
      localDevelopmentRelativeToRnd: validateLocalDevelopmentOfRnd(
        year,
        reportAmounts.localDevelopmentExpenses / reportAmounts.researchAndDevelopmentExpenses,
      ),
      researchAndDevelopmentExpenses: formatFinancialAmount(
        reportAmounts.researchAndDevelopmentExpenses,
        defaultLocalCurrency,
      ),
      rndRelativeToIncome: validateRndOfIncome(
        year,
        reportAmounts.researchAndDevelopmentExpenses / reportAmounts.totalIncome,
      ),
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

  const financialEntitiesDict = (
    await injector.get(ClassificationHistoryProvider).getTimeline()
  ).entitiesByIdAt(
    new Map<string, IGetAllFinancialEntitiesResult>(
      financialEntities.map(entity => [entity.id, entity]),
    ),
    year,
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

  const { defaultLocalCurrency } = adminContext;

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
      validateForeignDevelopmentOfRnd(
        year,
        reportAmounts.foreignDevelopmentExpenses / reportAmounts.researchAndDevelopmentExpenses,
      ),
    ),
    localDevelopmentRelativeToRnd: ruleDifferences(
      localDevelopmentRelativeToRnd,
      validateLocalDevelopmentOfRnd(
        year,
        reportAmounts.localDevelopmentExpenses / reportAmounts.researchAndDevelopmentExpenses,
      ),
    ),
    rndRelativeToIncome: ruleDifferences(
      rndRelativeToIncome,
      validateRndOfIncome(
        year,
        reportAmounts.researchAndDevelopmentExpenses / reportAmounts.totalIncome,
      ),
    ),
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
    // An id of its own: it is shown beside the rule it differs from.
    return { ...diffRule, id: `${diffRule.id}-suggestion` };
  }

  return null;
}
