import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { BalanceReportFilters } from '../../../__generated__/types.js';
import { Currency } from '../../../shared/enums.js';
import {
  addDaysToTimelessDate,
  differenceInTimelessDays,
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
import type { IGetExchangeRatesByDatesResult } from '../../exchange-rates/types.js';
import { getFinancialAccountByTransactionId } from '../../financial-accounts/helpers/account-by-transaction.helper.js';
import { FinancialAccountsProvider } from '../../financial-accounts/providers/financial-accounts.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { ChargeTagsProvider } from '../../tags/providers/charge-tags.provider.js';
import { TagsProvider } from '../../tags/providers/tags.provider.js';
import {
  balanceReportShares,
  explainBankBalanceChange,
  ownAccountKinds,
  sumBankBalances,
  summarizeBalanceReport,
} from '../helpers/balance-report.helper.js';
import { BalanceReportProvider } from '../providers/balance-report.provider.js';
import type {
  BalanceReportBankBalanceChangeProto,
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

/** The business a report is about, and the counterparties whose transactions it leaves out. */
type ReportScope = { ownerId: string; internalBusinessIds: string[] | null };

async function resolveReportScope(
  injector: Injector,
  filters: BalanceReportFilters,
): Promise<ReportScope> {
  const ownerId = await resolveReportOwner(injector, filters.ownerId);
  if (filters.includeInternalTransfers) {
    return { ownerId, internalBusinessIds: null };
  }
  if (filters.internalBusinessIds) {
    return { ownerId, internalBusinessIds: [...filters.internalBusinessIds] };
  }
  const context = await injector
    .get(AdminContextProvider)
    .adminContextByOwnerIdLoader.load(ownerId);
  return {
    ownerId,
    internalBusinessIds: context ? getFinancialAccountsBusinessesIds(context) : null,
  };
}

/** The transactions a balance report counts under its filters. */
async function getReportTransactions(
  injector: Injector,
  filters: BalanceReportFilters,
  { ownerId, internalBusinessIds }: ReportScope,
): Promise<IGetNormalizedBalanceTransactionsResult[]> {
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

/** The largest amounts first, whichever way the money went. */
function largestFirst(
  transactions: readonly IGetNormalizedBalanceTransactionsResult[],
): IGetNormalizedBalanceTransactionsResult[] {
  const size = ({ amount_usd }: IGetNormalizedBalanceTransactionsResult) =>
    Math.abs(formatAmount(amount_usd));
  return transactions.toSorted((a, b) => size(b) - size(a));
}

/** The exchange rates of each of these days, by day. */
async function getRates(
  injector: Injector,
  dates: readonly TimelessDateString[],
): Promise<Map<TimelessDateString, IGetExchangeRatesByDatesResult | null>> {
  const rates = await injector
    .get(FiatExchangeProvider)
    .getExchangeRatesByDatesLoader.loadMany(dates);
  return new Map(
    dates.map((date, index) => {
      const rate = rates[index];
      if (rate instanceof Error) {
        throw rate;
      }
      return [date, rate];
    }),
  );
}

/** Why the balance went from one figure to the other under the report's filters. */
async function getBankBalanceChange(
  injector: Injector,
  filters: BalanceReportFilters,
  { ownerId, internalBusinessIds }: ReportScope,
  known: Pick<
    Parameters<typeof explainBankBalanceChange>[0],
    'opening' | 'closing' | 'transactions'
  >,
): Promise<BalanceReportBankBalanceChangeProto> {
  const includedAccounts = listFilter(filters.includedAccounts);
  const [context, movements] = await Promise.all([
    injector.get(AdminContextProvider).adminContextByOwnerIdLoader.load(ownerId),
    injector.get(BalanceReportProvider).getBankMovements({
      ownerId,
      fromDate: filters.fromDate,
      toDate: filters.toDate,
      internalBusinessIds: internalBusinessIds ?? [],
      includedAccounts,
      excludedAccounts: includedAccounts ? null : listFilter(filters.excludedAccounts),
    }),
  ]);
  const rates = await getRates(injector, [
    ...new Set(movements.map(({ event_date }) => event_date)),
  ]);
  return explainBankBalanceChange({
    ...known,
    movements,
    kinds: context ? ownAccountKinds(context) : new Map(),
    ratesOf: date => rates.get(date) ?? null,
  });
}

/**
 * What the report's bank accounts held at the end of each of these days: one pass over the
 * balances, however many days there are. Follows the owner and account filters; a counterparty or
 * a tag has no balance of its own.
 */
async function getBankBalances(
  injector: Injector,
  filters: BalanceReportFilters,
  { ownerId }: ReportScope,
  dates: readonly TimelessDateString[],
): Promise<Map<TimelessDateString, BalanceReportBankBalanceProto | null>> {
  const includedAccounts = listFilter(filters.includedAccounts);
  const excludedAccounts = new Set(includedAccounts ? [] : filters.excludedAccounts);
  const [balances, rates] = await Promise.all([
    injector.get(FinancialAccountsProvider).getAccountBalancesAtDates({
      accountIds: includedAccounts,
      ownerIds: [ownerId],
      asOfDates: dates,
    }),
    getRates(injector, dates),
  ]);
  const rowsByDate = Map.groupBy(
    balances.filter(({ account_id }) => !excludedAccounts.has(account_id)),
    ({ as_of }) => as_of,
  );
  return new Map(
    dates.map(date => [date, sumBankBalances(rowsByDate.get(date) ?? [], rates.get(date) ?? null)]),
  );
}

/** Every day from the first to the last, both included; none when the last comes first. */
function daysBetween(first: TimelessDateString, last: TimelessDateString): TimelessDateString[] {
  const length = Math.max(0, differenceInTimelessDays(last, first) + 1);
  return Array.from({ length }, (_, index) => addDaysToTimelessDate(first, index));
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
      const scope = await resolveReportScope(injector, filters);
      const transactions = await getReportTransactions(injector, filters, scope);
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
        balances ??= getBankBalances(injector, filters, scope, [
          dayBefore,
          ...periods.map(({ toDate }) => toDate),
        ]);
        return (await balances).get(date) ?? null;
      };
      const lastBegun = periods.findLast(({ fromDate }) => fromDate <= today);
      const isPartOfTheMoney = [
        filters.includedCounterparties,
        filters.excludedCounterparties,
        filters.includedTags,
        filters.excludedTags,
      ].some(ids => ids?.length);
      return {
        total,
        transactions,
        bankBalanceChange: async () => {
          if (isPartOfTheMoney || !lastBegun) {
            return null;
          }
          const [opening, closing] = await Promise.all([
            bankBalanceAt(dayBefore),
            bankBalanceAt(lastBegun.toDate),
          ]);
          if (!opening || !closing) {
            return null;
          }
          return getBankBalanceChange(injector, filters, scope, {
            opening: opening.usd,
            closing: closing.usd,
            transactions,
          });
        },
        openingBankBalance: () => bankBalanceAt(dayBefore),
        dailyBankBalances: async () => {
          const days = daysBetween(
            filters.fromDate,
            filters.toDate < today ? filters.toDate : today,
          );
          const byDay = await getBankBalances(injector, filters, scope, days);
          return Array.from(
            byDay,
            ([date, bankBalance]) => bankBalance && { date, bankBalance },
          ).filter(day => day != null);
        },
        periods: periods.map(period => ({
          ...period,
          bankBalance: async () => (period.fromDate > today ? null : bankBalanceAt(period.toDate)),
        })),
      };
    },
    balanceReportTransactions: async (_, { filters }, { injector }) => {
      const scope = await resolveReportScope(injector, filters);
      const transactions = await getReportTransactions(injector, filters, scope);
      return largestFirst(transactions).map(({ id }) => id);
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
    dailyBankBalances: ({ dailyBankBalances }) => dailyBankBalances(),
    bankBalanceChange: ({ bankBalanceChange }) => bankBalanceChange(),
    transactions: ({ transactions }) => largestFirst(transactions),
    shares: async ({ transactions }, { by, side }, { injector }) => {
      if (by === 'COUNTERPARTY') {
        return balanceReportShares(transactions, side, { by });
      }
      const chargeIds = [
        ...new Set(transactions.map(({ charge_id }) => charge_id).filter(id => id != null)),
      ];
      const tags = await injector
        .get(ChargeTagsProvider)
        .getTagsByChargeIDLoader.loadMany(chargeIds);
      const tagIds = new Map(
        chargeIds.map((id, index) => {
          const ofCharge = tags[index];
          if (ofCharge instanceof Error) {
            throw ofCharge;
          }
          return [id, ofCharge.map(tag => tag.id)];
        }),
      );
      return balanceReportShares(transactions, side, { by, tagIdsOf: id => tagIds.get(id) ?? [] });
    },
  },
  BalanceReportShare: {
    counterparty: ({ by, id }, _, { injector }) =>
      by === 'COUNTERPARTY' && id
        ? injector
            .get(FinancialEntitiesProvider)
            .getFinancialEntityByIdLoader.load(id)
            .then(entity => entity ?? null)
        : null,
    tag: ({ by, id }, _, { injector }) =>
      by === 'TAG' && id
        ? injector
            .get(TagsProvider)
            .getTagByIDLoader.load(id)
            .then(tag => tag ?? null)
        : null,
    amount: share => usd(share.usd),
  },
  BalanceReportTransaction: {
    transaction: ({ id }) => id,
    amountUsd: ({ amount_usd }) => (amount_usd == null ? null : usd(formatAmount(amount_usd))),
  },
  BalanceReportBankBalanceChange: {
    opening: ({ opening }) => usd(opening),
    net: ({ net }) => usd(net),
    otherAccounts: ({ otherAccounts }) => usd(otherAccounts),
    timing: ({ timing }) => usd(timing),
    other: ({ other }) => usd(other),
    closing: ({ closing }) => usd(closing),
  },
  BalanceReportOwnAccountMoves: {
    amount: moves => usd(moves.usd),
  },
  BalanceReportOwnAccountMove: {
    counterparty: async ({ businessId }, _, { injector }) => {
      const entity = await injector
        .get(FinancialEntitiesProvider)
        .getFinancialEntityByIdLoader.load(businessId);
      if (!entity) {
        throw new GraphQLError(`Financial entity ${businessId} not found`);
      }
      return entity;
    },
    amount: move => usd(move.usd),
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
