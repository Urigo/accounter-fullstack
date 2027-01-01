import { GraphQLError, type GraphQLResolveInfo } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { Currency } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { FinancialAccountsProvider } from '../../financial-accounts/providers/financial-accounts.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js';

/**
 * What the exchange revaluation of a business revalues: its accounts in a foreign currency, and the
 * tax categories flagged to be revalued at year-end other than the accounts' own (those are
 * revalued as accounts, in the currency of their account).
 */
export async function loadRevaluedEntities(
  injector: Injector,
  ownerId: string,
  defaultLocalCurrency: Currency,
) {
  const taxCategoriesProvider = injector.get(TaxCategoriesProvider);
  const [accountTaxCategories, flaggedTaxCategories, financialAccounts] = await Promise.all([
    taxCategoriesProvider.taxCategoryByFinancialAccountOwnerIdsLoader.load(ownerId),
    taxCategoriesProvider.revaluedTaxCategoriesByOwnerIdLoader.load(ownerId),
    injector.get(FinancialAccountsProvider).getFinancialAccountsByOwnerIdLoader.load(ownerId),
  ]);
  const accountTaxCategoryIds = new Set(accountTaxCategories.map(({ id }) => id));
  return {
    financialAccounts,
    accountTaxCategories,
    foreignAccounts: accountTaxCategories.filter(
      ({ currency }) => currency !== defaultLocalCurrency,
    ),
    revaluedTaxCategories: flaggedTaxCategories.filter(({ id }) => !accountTaxCategoryIds.has(id)),
  };
}

/** The ledger balances of the entities up to the date, per currency, earlier revaluations left out */
export async function loadRevaluedBalances(
  ownerId: string,
  entityIds: string[],
  toDate: TimelessDateString,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
) {
  const balances = await businessTransactionsSumFromLedgerRecords(
    {},
    {
      filters: {
        ownerIds: [ownerId],
        businessIDs: entityIds,
        toDate,
        includeRevaluation: false,
      },
    },
    context,
    info,
  );
  if (!balances || 'message' in balances) {
    throw new GraphQLError('Failed to get accounts transaction-based balance');
  }
  return Promise.all(balances.businessTransactionsSum);
}
