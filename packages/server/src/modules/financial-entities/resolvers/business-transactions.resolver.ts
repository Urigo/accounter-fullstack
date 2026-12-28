import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type {
  BusinessTransactionsFilter,
  FinancialAmount,
  Resolvers,
} from '../../../__generated__/types.js';
import { Currency } from '../../../shared/enums.js';
import {
  compareTimelessDates,
  formatFinancialAmount,
  minTimelessDate,
} from '../../../shared/helpers/index.js';
import type { BusinessTransactionProto, TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import {
  accountOpeningBalance,
  handleBusinessTransaction,
  isProfitLossSortCode,
} from '../helpers/business-transactions.helper.js';
import { hashLedgerFingerprint } from '../helpers/ledger-fingerprint.helper.js';
import { FinancialEntitiesProvider } from '../providers/financial-entities.provider.js';
import type { FinancialEntitiesModule, IGetBusinessesByIdsResult } from '../types.js';
import { businessTransactionsSumFromLedgerRecords } from './business-transactions-sum-from-ledger-records.resolver.js';

/**
 * The opening balance of an account card: the filters name one account, a from date and at most
 * one owner. See `accountOpeningBalance` for the rule.
 */
async function cardOpeningBalance(
  injector: Injector,
  filters: BusinessTransactionsFilter | null | undefined,
): Promise<FinancialAmount | null> {
  const { businessIDs, fromDate, ownerIds } = filters ?? {};
  if (businessIDs?.length !== 1 || !fromDate || (ownerIds?.length ?? 0) > 1) {
    return null;
  }
  const [accountId] = businessIDs;
  const adminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const ownerId = ownerIds?.[0] ?? adminContext.ownerId;
  const yearStart = `${fromDate.slice(0, 4)}-01-01` as TimelessDateString;

  const balancesBefore = async (beforeDate: TimelessDateString) => {
    const rows = await injector
      .get(LedgerProvider)
      .getLedgerBalancesBeforeDate({ beforeDate, ownerId });
    const balances = new Map<string, number>();
    for (const { entity_id, sum } of rows) {
      if (entity_id) {
        balances.set(entity_id, Number(sum ?? '0'));
      }
    }
    return balances;
  };
  const balancesBeforePeriod = await balancesBefore(fromDate);
  const balancesBeforeYear =
    fromDate === yearStart ? balancesBeforePeriod : await balancesBefore(yearStart);

  const entities = await injector.get(FinancialEntitiesProvider).getAllFinancialEntities();
  const profitLossEntityIds = new Set(
    entities.filter(entity => isProfitLossSortCode(entity.sort_code)).map(entity => entity.id),
  );

  return formatFinancialAmount(
    accountOpeningBalance({
      accountId,
      balancesBeforePeriod,
      balancesBeforeYear,
      isProfitLossEntity: entityId => profitLossEntityIds.has(entityId),
      // the setting belongs to the request's business: another owner's books do not use it
      retainedEarningsAccountId:
        ownerId === adminContext.ownerId
          ? adminContext.general.taxCategories.retainedEarningsTaxCategoryId
          : null,
    }),
    adminContext.defaultLocalCurrency,
  );
}

export const businessTransactionsResolvers: FinancialEntitiesModule.Resolvers &
  Pick<
    Resolvers,
    'BusinessTransactionsSumFromLedgerRecordsResult' | 'BusinessTransactionsFromLedgerRecordsResult'
  > = {
  Query: {
    businessTransactionsSumFromLedgerRecords,
    businessTransactionsFromLedgerRecords: async (_, { filters }, context, _info) => {
      const { injector } = context;
      const { ownerIds, businessIDs, fromDate, toDate, type } = filters || {};

      const shouldFetchAllFinancialEntities = !businessIDs?.length && !!type;
      const financialEntities = await (shouldFetchAllFinancialEntities
        ? injector.get(FinancialEntitiesProvider).getAllFinancialEntities()
        : injector
            .get(FinancialEntitiesProvider)
            .getFinancialEntityByIdLoader.loadMany(businessIDs ?? []));

      const isFilteredByFinancialEntities = !!filters?.businessIDs?.length;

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
        .map(business => (business as IGetBusinessesByIdsResult).id);

      try {
        // The records that name the entities, in the date range, read directly: listing their
        // charges first ran the whole charges statement, and then each charge's ledger.
        const ledgerRecords = await injector.get(LedgerProvider).getLedgerRecordsByEntities({
          ownerIds,
          entityIds: businessIDs,
          fromDate,
          toDate,
        });
        // The charges only give the order: the date of each record's charge.
        const chargeIds = [...new Set(ledgerRecords.map(record => record.charge_id))];
        const charges = chargeIds.length
          ? await injector.get(ChargesProvider).getChargesByFilters({ IDs: chargeIds })
          : [];
        const chargeDates = new Map(
          charges.map(charge => [
            charge.id,
            minTimelessDate(charge.documents_min_date, charge.transactions_min_event_date),
          ]),
        );

        const rawTransactions: BusinessTransactionProto[] = [];

        for (const record of ledgerRecords) {
          if (
            record.credit_entity1 &&
            (!isFilteredByFinancialEntities || financialEntitiesIDs.includes(record.credit_entity1))
          ) {
            const transaction = handleBusinessTransaction(
              record,
              record.credit_entity1,
              record.debit_entity1,
              true,
              record.credit_local_amount1,
              record.credit_foreign_amount1,
            );
            rawTransactions.push(transaction);
          }

          if (
            record.credit_entity2 &&
            (!isFilteredByFinancialEntities || financialEntitiesIDs.includes(record.credit_entity2))
          ) {
            const transaction = handleBusinessTransaction(
              record,
              record.credit_entity2,
              record.debit_entity2 ?? record.debit_entity2,
              true,
              record.credit_local_amount2,
              record.credit_foreign_amount2,
            );
            rawTransactions.push(transaction);
          }

          if (
            record.debit_entity1 &&
            (!isFilteredByFinancialEntities || financialEntitiesIDs.includes(record.debit_entity1))
          ) {
            const transaction = handleBusinessTransaction(
              record,
              record.debit_entity1,
              record.credit_entity1,
              false,
              record.debit_local_amount1,
              record.debit_foreign_amount1,
            );
            rawTransactions.push(transaction);
          }

          if (
            record.debit_entity2 &&
            (!isFilteredByFinancialEntities || financialEntitiesIDs.includes(record.debit_entity2))
          ) {
            const transaction = handleBusinessTransaction(
              record,
              record.debit_entity2,
              record.credit_entity2 ?? record.credit_entity1,
              false,
              record.debit_local_amount2,
              record.debit_foreign_amount2,
            );
            rawTransactions.push(transaction);
          }
        }

        return {
          openingBalance: await cardOpeningBalance(context.injector, filters),
          businessTransactions: rawTransactions.sort((a, b) => {
            const dateA = chargeDates.get(a.chargeId);
            const dateB = chargeDates.get(b.chargeId);

            // charges without dates go last
            if (dateA !== dateB) {
              if (!dateA) return 1;
              if (!dateB) return -1;
              return compareTimelessDates(dateA, dateB);
            }

            if (a.chargeId < b.chargeId) return -1;
            if (a.chargeId > b.chargeId) return 1;

            return compareTimelessDates(a.date, b.date);
          }),
        };
      } catch (e) {
        console.error(e);
        return {
          __typename: 'CommonError',
          message: 'Error fetching business transactions from ledger records',
        };
      }
    },
  },
  BusinessTransactionsSumFromLedgerRecordsResult: {
    __resolveType: (obj, _context, _info) => {
      if ('__typename' in obj && obj.__typename === 'CommonError') return 'CommonError';
      return 'BusinessTransactionsSumFromLedgerRecordsSuccessfulResult';
    },
  },
  BusinessTransactionSum: {
    ledgerFingerprint: rawSum => hashLedgerFingerprint(rawSum.fingerprintTuples),
    business: (rawSum, _, { injector }) =>
      injector
        .get(FinancialEntitiesProvider)
        .getFinancialEntityByIdLoader.load(rawSum.businessId)
        .then(res => {
          if (!res) {
            throw new GraphQLError(`Business with id ${rawSum.businessId} not found`);
          }
          return res;
        }),
    credit: async (rawSum, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      return formatFinancialAmount(rawSum[defaultLocalCurrency].credit, defaultLocalCurrency);
    },
    debit: async (rawSum, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      return formatFinancialAmount(rawSum[defaultLocalCurrency].debit, defaultLocalCurrency);
    },
    total: async (rawSum, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      return formatFinancialAmount(rawSum[defaultLocalCurrency].total, defaultLocalCurrency);
    },
    openingBalance: async (rawSum, _, { injector }) => {
      if (rawSum.openingBalance == null) {
        return null;
      }
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      return formatFinancialAmount(rawSum.openingBalance, defaultLocalCurrency);
    },
    closingBalance: async (rawSum, _, { injector }) => {
      if (rawSum.openingBalance == null) {
        return null;
      }
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      return formatFinancialAmount(
        rawSum.openingBalance + rawSum[defaultLocalCurrency].total,
        defaultLocalCurrency,
      );
    },
    foreignCurrenciesSum: async (rawSum, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      const currencies = [];
      for (const key in rawSum) {
        if (!Object.values(Currency).includes(key as Currency)) continue;
        const currency = key as Currency;
        if (currency === defaultLocalCurrency) continue;
        const currencySum = rawSum[currency];
        if (currencySum.credit || currencySum.debit) {
          currencies.push({
            credit: formatFinancialAmount(currencySum.credit, currency),
            debit: formatFinancialAmount(currencySum.debit, currency),
            total: formatFinancialAmount(currencySum.total, currency),
            currency,
          });
        }
      }
      return currencies;
    },
  },
  BusinessTransactionsFromLedgerRecordsResult: {
    __resolveType: parent =>
      'businessTransactions' in parent
        ? 'BusinessTransactionsFromLedgerRecordsSuccessfulResult'
        : 'CommonError',
  },
  BusinessTransaction: {
    amount: async (parent, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      return formatFinancialAmount(
        Number.isNaN(parent.foreignAmount)
          ? parent.amount
          : Number(parent.amount) * (parent.isCredit ? 1 : -1),
        defaultLocalCurrency,
      );
    },
    business: (parent, _, { injector }) =>
      injector
        .get(FinancialEntitiesProvider)
        .getFinancialEntityByIdLoader.load(parent.businessId)
        .then(res => {
          if (!res) {
            throw new GraphQLError(`Financial entity with id ${parent.businessId} not found`);
          }
          return res;
        }),
    foreignAmount: parent =>
      formatFinancialAmount(
        Number.isNaN(parent.foreignAmount)
          ? parent.foreignAmount
          : Number(parent.foreignAmount) * (parent.isCredit ? 1 : -1),
        parent.currency,
      ),

    invoiceDate: parent => parent.date,
    reference: parent => parent.reference ?? null,
    details: parent => parent.details ?? null,
    counterAccount: (parent, _, { injector }) =>
      parent.counterAccountId
        ? injector
            .get(FinancialEntitiesProvider)
            .getFinancialEntityByIdLoader.load(parent.counterAccountId)
            .then(res => {
              if (!res) {
                throw new GraphQLError(
                  `Financial entity with id ${parent.counterAccountId} not found`,
                );
              }
              return res;
            })
        : null,
    chargeId: parent => parent.chargeId,
  },
};
