import type { Injector } from 'graphql-modules';
import type {
  QueryBusinessTransactionsSumFromLedgerRecordsArgs,
  ResolverFn,
  ResolversTypes,
} from '../../../__generated__/types.js';
import { Currency } from '../../../shared/enums.js';
import {
  addDaysToTimelessDate,
  formatFinancialAmount,
  todayTimelessDate,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { RawBusinessTransactionsSum } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { resolveLedgerReportOwners } from '../../auth/helpers/ledger-report-owners.helper.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { BANK_DEPOSITS_REVALUATION_LEDGER_DESCRIPTION } from '../../ledger/resolvers/ledger-generation/financial-ledger-generation/bank-deposits-revaluation-ledger-generation.resolver.js';
import { REVALUATION_LEDGER_DESCRIPTION } from '../../ledger/resolvers/ledger-generation/financial-ledger-generation/revaluation-ledger-generation.resolver.js';
import {
  applyOpeningBalances,
  handleBusinessLedgerRecord,
  isProfitLossSortCode,
  reportYearOfPeriod,
  transferIncomeToRetainedEarnings,
} from '../helpers/business-transactions.helper.js';
import { ledgerFingerprintTuple } from '../helpers/ledger-fingerprint.helper.js';
import { ClassificationHistoryProvider } from '../providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../providers/financial-entities.provider.js';
import type { IGetFinancialEntitiesByIdsResult } from '../types.js';

/**
 * The one business whose ledger records an owner filter covers, or null when it covers several or
 * none. No owner filter means every business the request may read, as the ledger queries take it.
 * Null too when the read scope cannot be told: the caller then treats the books as mixed.
 */
export async function singleOwnerOfLedgerFilter(
  injector: Injector,
  ownerIds: readonly string[] | null | undefined,
): Promise<string | null> {
  let owners: readonly string[];
  if (ownerIds?.length) {
    owners = ownerIds;
  } else {
    try {
      owners = await injector.get(ScopeProvider).getReadScope();
    } catch {
      return null;
    }
  }
  const distinct = new Set(owners);
  return distinct.size === 1 ? [...distinct][0] : null;
}

/**
 * The retained earnings account of the one business whose ledger records a filter covers, from
 * that business's own settings. Null when the filter covers several businesses, the business has
 * none set, or its settings cannot be read.
 */
export async function retainedEarningsAccountOfLedgerFilter(
  injector: Injector,
  ownerIds: readonly string[] | null | undefined,
): Promise<string | null> {
  const ownerId = await singleOwnerOfLedgerFilter(injector, ownerIds);
  if (!ownerId) {
    return null;
  }
  try {
    const general = await injector.get(ScopeProvider).getBusinessPreference(ownerId, 'general');
    return general?.taxCategories.retainedEarningsTaxCategoryId ?? null;
  } catch {
    return null;
  }
}

export const businessTransactionsSumFromLedgerRecords: ResolverFn<
  ResolversTypes['BusinessTransactionsSumFromLedgerRecordsResult'],
  object,
  GraphQLModules.Context,
  Partial<QueryBusinessTransactionsSumFromLedgerRecordsArgs>
> = async (_, { filters }, { injector }, _info) => {
  const {
    ownerIds: requestedOwnerIds,
    businessIDs,
    fromDate,
    toDate,
    type,
    includeRevaluation = true,
    includeOpeningBalances = false,
    afterIncomeTransfer = false,
  } = filters || {};
  const isFilteredByFinancialEntities = !!businessIDs?.length || type;
  // the balances before the period: every record dated before fromDate
  const openingDate =
    includeOpeningBalances && fromDate ? addDaysToTimelessDate(fromDate, -1) : null;

  try {
    // A trial balance is of the same business as the yearly ledger. Plain sums keep the filter as
    // it is: without owners they cover every business in the read scope.
    const ownerIds =
      openingDate || afterIncomeTransfer
        ? await resolveLedgerReportOwners(injector, requestedOwnerIds)
        : requestedOwnerIds;

    const financialEntitiesIDsPromise = async () => {
      try {
        const shouldFetchAllFinancialEntities = !businessIDs?.length && !!type;
        const financialEntities = await (shouldFetchAllFinancialEntities
          ? injector.get(FinancialEntitiesProvider).getAllFinancialEntities()
          : injector
              .get(FinancialEntitiesProvider)
              .getFinancialEntityByIdLoader.loadMany(businessIDs ?? []));

        const financialEntitiesIDs = financialEntities
          ?.filter(fe => {
            if (!fe || !('id' in fe)) {
              return false;
            }
            if (type) {
              return type.toLocaleLowerCase() === fe.type;
            }
            return true;
          })
          .map(fe => (fe as IGetFinancialEntitiesByIdsResult).id);

        return financialEntitiesIDs;
      } catch (e) {
        const message = 'Error fetching financial entities';
        console.error(`${message}: ${e}`);
        throw new Error(message, { cause: e });
      }
    };

    const ledgerRecordsPromise = async (
      dates: { fromDate?: TimelessDateString | null; toDate?: TimelessDateString | null } = {
        fromDate,
        toDate,
      },
    ) => {
      try {
        // The records that name the entities, in the date range, read directly: listing their
        // charges first ran the whole charges statement, and then each charge's ledger.
        return await injector.get(LedgerProvider).getLedgerRecordsByEntities({
          ownerIds,
          entityIds: businessIDs,
          fromDate: dates.fromDate,
          toDate: dates.toDate,
        });
      } catch (e) {
        const message = 'Error fetching ledger records';
        console.error(`${message}: ${e}`);
        throw new Error(message, { cause: e });
      }
    };

    const reportYear = reportYearOfPeriod(toDate);
    const withReportYear = (sums: Record<string, RawBusinessTransactionsSum>) =>
      Object.values(sums).map(sum => ({ ...sum, reportYear }));

    const [adminContext, financialEntitiesIDs, ledgerRecords, priorLedgerRecords] =
      await Promise.all([
        injector.get(AdminContextProvider).getVerifiedAdminContext(),
        financialEntitiesIDsPromise(),
        ledgerRecordsPromise(),
        openingDate ? ledgerRecordsPromise({ toDate: openingDate }) : Promise.resolve(null),
      ]);
    const { defaultLocalCurrency } = adminContext;

    const sumLedgerRecords = (
      records: typeof ledgerRecords,
      revaluationOptions: { include: boolean; date: TimelessDateString },
    ): Record<string, RawBusinessTransactionsSum> => {
      const rawRes: Record<string, RawBusinessTransactionsSum> = {};

      for (const ledger of records) {
        // if shouldn't include revaluation ledger, skip records of toDate filter (/today)
        if (
          !revaluationOptions.include &&
          (ledger.description?.includes(REVALUATION_LEDGER_DESCRIPTION) ||
            ledger.description?.includes(BANK_DEPOSITS_REVALUATION_LEDGER_DESCRIPTION)) &&
          revaluationOptions.date === ledger.invoice_date
        ) {
          continue;
        }

        if (
          ledger.credit_entity1 &&
          (!isFilteredByFinancialEntities || financialEntitiesIDs.includes(ledger.credit_entity1))
        ) {
          handleBusinessLedgerRecord(
            rawRes,
            ledger.credit_entity1,
            ledger.currency as Currency,
            true,
            ledger.credit_local_amount1,
            ledger.credit_foreign_amount1,
            defaultLocalCurrency,
          );
          rawRes[ledger.credit_entity1].fingerprintTuples.push(
            ledgerFingerprintTuple(ledger, ledger.credit_entity1, 'credit', 1),
          );
        }

        if (
          ledger.credit_entity2 &&
          (!isFilteredByFinancialEntities || financialEntitiesIDs.includes(ledger.credit_entity2))
        ) {
          handleBusinessLedgerRecord(
            rawRes,
            ledger.credit_entity2,
            ledger.currency as Currency,
            true,
            ledger.credit_local_amount2,
            ledger.credit_foreign_amount2,
            defaultLocalCurrency,
          );
          rawRes[ledger.credit_entity2].fingerprintTuples.push(
            ledgerFingerprintTuple(ledger, ledger.credit_entity2, 'credit', 2),
          );
        }

        if (
          ledger.debit_entity1 &&
          (!isFilteredByFinancialEntities || financialEntitiesIDs.includes(ledger.debit_entity1))
        ) {
          handleBusinessLedgerRecord(
            rawRes,
            ledger.debit_entity1,
            ledger.currency as Currency,
            false,
            ledger.debit_local_amount1,
            ledger.debit_foreign_amount1,
            defaultLocalCurrency,
          );
          rawRes[ledger.debit_entity1].fingerprintTuples.push(
            ledgerFingerprintTuple(ledger, ledger.debit_entity1, 'debit', 1),
          );
        }

        if (
          ledger.debit_entity2 &&
          (!isFilteredByFinancialEntities || financialEntitiesIDs.includes(ledger.debit_entity2))
        ) {
          handleBusinessLedgerRecord(
            rawRes,
            ledger.debit_entity2,
            ledger.currency as Currency,
            false,
            ledger.debit_local_amount2,
            ledger.debit_foreign_amount2,
            defaultLocalCurrency,
          );
          rawRes[ledger.debit_entity2].fingerprintTuples.push(
            ledgerFingerprintTuple(ledger, ledger.debit_entity2, 'debit', 2),
          );
        }
      }

      return rawRes;
    };

    const periodSums = sumLedgerRecords(ledgerRecords, {
      include: !!includeRevaluation,
      date: toDate || todayTimelessDate(),
    });

    // the revaluation at the end of the previous period is part of its closing balances
    const priorSums =
      priorLedgerRecords && openingDate
        ? sumLedgerRecords(priorLedgerRecords, { include: true, date: openingDate })
        : null;

    if (!priorSums && !afterIncomeTransfer) {
      return {
        __typename: 'BusinessTransactionsSumFromLedgerRecordsSuccessfulResult',
        businessTransactionsSum: withReportYear(periodSums),
        priorYearsResult: null,
        periodResult: null,
        retainedEarningsAccount: null,
      };
    }

    // Not looked up for a report narrowed to some accounts: their result alone is not the
    // business's, so it never goes on the retained earnings account.
    const configuredRetainedEarningsId = isFilteredByFinancialEntities
      ? null
      : await retainedEarningsAccountOfLedgerFilter(injector, ownerIds);
    const entities = await injector
      .get(FinancialEntitiesProvider)
      .getFinancialEntityByIdLoader.loadMany([
        ...new Set([
          ...Object.keys(periodSums),
          ...Object.keys(priorSums ?? {}),
          ...(configuredRetainedEarningsId ? [configuredRetainedEarningsId] : []),
        ]),
      ]);
    // the accounts as they were classified in the report year, as on the yearly ledger
    const timeline = await injector.get(ClassificationHistoryProvider).getTimeline();
    const profitLossEntityIds = new Set<string>();
    for (const entity of entities) {
      if (
        entity &&
        !(entity instanceof Error) &&
        isProfitLossSortCode(timeline.entityAt(entity, reportYear).sort_code)
      ) {
        profitLossEntityIds.add(entity.id);
      }
    }
    const isProfitLossEntity = (entityId: string) => profitLossEntityIds.has(entityId);

    // The retained earnings account carries the computed amounts on its own row when the sums are
    // the whole books of its business and of no other: it is a balance sheet account, the records
    // summed belong to that one business, and the report is not narrowed to some accounts (their
    // result alone is not the business's). Otherwise the amounts are returned alone, for lines of
    // their own, and nothing fails.
    const retainedEarningsAccountId =
      configuredRetainedEarningsId && !isProfitLossEntity(configuredRetainedEarningsId)
        ? configuredRetainedEarningsId
        : null;

    let sums = periodSums;
    let priorYearsResult: number | null = null;
    if (priorSums) {
      ({ sums, priorYearsResult } = applyOpeningBalances(
        sums,
        priorSums,
        isProfitLossEntity,
        defaultLocalCurrency,
        retainedEarningsAccountId,
      ));
    }
    let periodResult: number | null = null;
    if (afterIncomeTransfer) {
      ({ sums, periodResult } = transferIncomeToRetainedEarnings(
        sums,
        isProfitLossEntity,
        defaultLocalCurrency,
        retainedEarningsAccountId,
      ));
    }

    return {
      __typename: 'BusinessTransactionsSumFromLedgerRecordsSuccessfulResult',
      businessTransactionsSum: withReportYear(sums),
      priorYearsResult:
        priorYearsResult === null
          ? null
          : formatFinancialAmount(priorYearsResult, defaultLocalCurrency),
      periodResult:
        periodResult === null ? null : formatFinancialAmount(periodResult, defaultLocalCurrency),
      retainedEarningsAccount:
        entities.find(
          (entity): entity is IGetFinancialEntitiesByIdsResult =>
            !!entity && !(entity instanceof Error) && entity.id === retainedEarningsAccountId,
        ) ?? null,
    };
  } catch (e) {
    console.error(e);
    return {
      __typename: 'CommonError',
      message: 'Error fetching business transactions summary from ledger records',
    };
  }
};
