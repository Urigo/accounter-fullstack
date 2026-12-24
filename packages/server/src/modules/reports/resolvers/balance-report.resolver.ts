import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { BalanceReportFilters } from '../../../__generated__/types.js';
import { Currency } from '../../../shared/enums.js';
import {
  addDaysToTimelessDate,
  formatAmount,
  formatCurrency,
  formatFinancialAmount,
  todayTimelessDate,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { getFinancialAccountsBusinessesIds } from '../../admin-context/helpers/admin-context.helper.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { FiatExchangeProvider } from '../../exchange-rates/providers/fiat-exchange.provider.js';
import { getFinancialAccountByTransactionId } from '../../financial-accounts/helpers/account-by-transaction.helper.js';
import { FinancialAccountsProvider } from '../../financial-accounts/providers/financial-accounts.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { sumBankBalances, summarizeBalanceReport } from '../helpers/balance-report.helper.js';
import { BalanceReportProvider } from '../providers/balance-report.provider.js';
import type {
  BalanceReportBankBalanceProto,
  IGetNormalizedBalanceTransactionsResult,
  ReportsModule,
} from '../types.js';

/**
 * The business a report is about. An explicit owner is validated against the read scope (throws if
 * out of scope); blank or omitted defaults to the primary business.
 */
async function resolveReportOwner(
  injector: Injector,
  ownerId: string | null | undefined,
): Promise<string> {
  const trimmedOwnerId = ownerId?.trim();
  if (trimmedOwnerId) {
    await injector.get(ScopeProvider).getReadScope([trimmedOwnerId]);
    return trimmedOwnerId;
  }
  return (await injector.get(AdminContextProvider).getVerifiedAdminContext()).ownerId;
}

/** An empty list filters nothing, as a list left out does. */
function listFilter(ids: readonly string[] | null | undefined): string[] | null {
  return ids?.length ? [...ids] : null;
}

/** The transactions a balance report counts under its filters. */
async function getReportTransactions(
  injector: Injector,
  filters: BalanceReportFilters,
): Promise<IGetNormalizedBalanceTransactionsResult[]> {
  const ownerId = await resolveReportOwner(injector, filters.ownerId);
  let internalBusinessIds: string[] | null = null;
  if (!filters.includeInternalTransfers) {
    if (filters.internalBusinessIds) {
      internalBusinessIds = [...filters.internalBusinessIds];
    } else {
      const context = await injector
        .get(AdminContextProvider)
        .adminContextByOwnerIdLoader.load(ownerId);
      internalBusinessIds = context ? getFinancialAccountsBusinessesIds(context) : null;
    }
  }
  const includedCounterparties = listFilter(filters.includedCounterparties);
  const includedTags = listFilter(filters.includedTags);
  const includedAccounts = listFilter(filters.includedAccounts);
  try {
    return await injector.get(BalanceReportProvider).getNormalizedBalanceTransactions({
      fromDate: filters.fromDate,
      toDate: filters.toDate,
      ownerId,
      internalBusinessIds,
      includedCounterparties,
      excludedCounterparties: includedCounterparties
        ? null
        : listFilter(filters.excludedCounterparties),
      includedTags,
      excludedTags: includedTags ? null : listFilter(filters.excludedTags),
      includedAccounts,
      excludedAccounts: includedAccounts ? null : listFilter(filters.excludedAccounts),
    });
  } catch {
    // The provider has logged it.
    throw new GraphQLError('Failed to get balance transactions');
  }
}

/**
 * What the report's bank accounts held at the end of each of these days: one pass over the
 * balances, however many days there are. Follows the owner and account filters; a counterparty or
 * a tag has no balance of its own.
 */
async function getBankBalances(
  injector: Injector,
  filters: BalanceReportFilters,
  dates: readonly TimelessDateString[],
): Promise<Map<TimelessDateString, BalanceReportBankBalanceProto | null>> {
  const includedAccounts = listFilter(filters.includedAccounts);
  const excludedAccounts = new Set(includedAccounts ? [] : filters.excludedAccounts);
  const ownerId = await resolveReportOwner(injector, filters.ownerId);
  const [balances, rates] = await Promise.all([
    injector.get(FinancialAccountsProvider).getAccountBalancesAtDates({
      accountIds: includedAccounts,
      ownerIds: [ownerId],
      asOfDates: dates,
    }),
    injector.get(FiatExchangeProvider).getExchangeRatesByDatesLoader.loadMany(dates),
  ]);
  const rowsByDate = Map.groupBy(
    balances.filter(({ account_id }) => !excludedAccounts.has(account_id)),
    ({ as_of }) => as_of,
  );
  return new Map(
    dates.map((date, index) => {
      const rate = rates[index];
      if (rate instanceof Error) {
        throw rate;
      }
      return [date, sumBankBalances(rowsByDate.get(date) ?? [], rate)];
    }),
  );
}

const usd = (amount: number) => formatFinancialAmount(amount, Currency.Usd);

/** Balances of several currencies, each in its own, by currency code. */
const currencyAmounts = (byCurrency: ReadonlyMap<string, number>) =>
  Array.from(byCurrency, ([currency, amount]) => formatFinancialAmount(amount, currency)).sort(
    (a, b) => a.currency.localeCompare(b.currency),
  );

export const balanceReportResolver: ReportsModule.Resolvers = {
  Query: {
    balanceReport: async (_, { filters }, { injector }) => {
      const transactions = await getReportTransactions(injector, filters);
      const { periods, total } = summarizeBalanceReport(transactions, {
        fromDate: filters.fromDate,
        toDate: filters.toDate,
        period: filters.period ?? 'MONTHLY',
      });
      const today = todayTimelessDate();
      const dayBefore = addDaysToTimelessDate(filters.fromDate, -1);
      // Read when a balance is first asked for, and once for all of them.
      let balances: ReturnType<typeof getBankBalances> | undefined;
      const bankBalanceAt = async (date: TimelessDateString) => {
        balances ??= getBankBalances(injector, filters, [
          dayBefore,
          ...periods.map(({ toDate }) => toDate),
        ]);
        return (await balances).get(date) ?? null;
      };
      return {
        total,
        openingBankBalance: () => bankBalanceAt(dayBefore),
        periods: periods.map(period => ({
          ...period,
          bankBalance: async () => (period.fromDate > today ? null : bankBalanceAt(period.toDate)),
        })),
      };
    },
    balanceReportTransactions: async (_, { filters }, { injector }) => {
      const transactions = await getReportTransactions(injector, filters);
      const size = ({ amount_usd }: IGetNormalizedBalanceTransactionsResult) =>
        Math.abs(formatAmount(amount_usd));
      return transactions.sort((a, b) => size(b) - size(a)).map(({ id }) => id);
    },
    transactionsForBalanceReport: async (_, { fromDate, toDate, ownerId }, { injector }) => {
      const targetOwnerId = await resolveReportOwner(injector, ownerId);
      try {
        return await injector.get(BalanceReportProvider).getNormalizedBalanceTransactions({
          fromDate,
          toDate,
          ownerId: targetOwnerId,
        });
      } catch {
        // The provider has logged it.
        throw new GraphQLError('Failed to get balance transactions');
      }
    },
  },
  BalanceReport: {
    openingBankBalance: ({ openingBankBalance }) => openingBankBalance(),
  },
  BalanceReportPeriod: {
    cumulativeNet: ({ cumulativeNet }) => usd(cumulativeNet),
    bankBalance: ({ bankBalance }) => bankBalance(),
  },
  BalanceReportBankBalance: {
    total: balance => usd(balance.usd),
    byCurrency: ({ byCurrency }) => currencyAmounts(byCurrency),
    unconvertedCurrencies: ({ unconvertedCurrencies }) =>
      unconvertedCurrencies.map(currency => formatCurrency(currency)),
  },
  BalanceReportAccountBalance: {
    account: async ({ accountId }, _, { injector }) => {
      const account = await injector
        .get(FinancialAccountsProvider)
        .getFinancialAccountByAccountIDLoader.load(accountId);
      if (!account) {
        throw new GraphQLError(`Financial account ${accountId} not found`);
      }
      return account;
    },
    total: balance => usd(balance.usd),
    byCurrency: ({ byCurrency }) => currencyAmounts(byCurrency),
  },
  BalanceReportTotals: {
    income: ({ income }) => usd(income),
    expense: ({ expense }) => usd(expense),
    net: ({ income, expense }) => usd(income + expense),
    byCurrency: ({ byCurrency }) =>
      Array.from(byCurrency, ([rawCurrency, { income, expense }]) => ({
        currency: formatCurrency(rawCurrency),
        income: formatFinancialAmount(income, rawCurrency),
        expense: formatFinancialAmount(expense, rawCurrency),
        net: formatFinancialAmount(income + expense, rawCurrency),
      })).sort((a, b) => a.currency.localeCompare(b.currency)),
  },
  BalanceTransactions: {
    id: t => t.id,
    chargeId: t => t.charge_id,
    amount: t => formatFinancialAmount(t.amount, t.currency),
    amountUsd: t => formatFinancialAmount(t.amount_usd, Currency.Usd),
    date: t => t.debit_date!,
    month: t => t.month!,
    year: t => t.year!,
    counterparty: (t, _, { injector }) =>
      t.business_id
        ? injector
            .get(FinancialEntitiesProvider)
            .getFinancialEntityByIdLoader.load(t.business_id)
            .then(res => res ?? null)
        : null,
    isFee: t => t.is_fee ?? false,
    description: t => t.source_description ?? null,
    charge: (t, _, context) => {
      if (!t.charge_id) {
        throw new GraphQLError(`Charge ID missing for transaction ID ${t.id}`);
      }
      return context.injector
        .get(ChargesProvider)
        .getChargeByIdLoader.load(t.charge_id)
        .then(res => {
          if (!res) {
            throw new GraphQLError(`Charge not found for ID ${t.charge_id}`);
          }
          return res;
        });
    },
    account: async (t, _, { injector }) => getFinancialAccountByTransactionId(t.id, injector),
  },
};
