import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { Currency } from '../../../shared/enums.js';
import { formatFinancialAmount } from '../../../shared/helpers/amount.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { FinancialAccountsProvider } from '../../financial-accounts/providers/financial-accounts.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import type { AccountTuple } from '../helpers/match-security-executions.helper.js';
import {
  accountTupleKey,
  filterExecutionsByAccount,
  ownedExecutionAccountKey,
  type OwnedAccountedExecution,
} from '../helpers/security-account.helper.js';
import {
  currencyOfSecurityLabel,
  tradeTypeToRaw,
  transactionTypeToRaw,
} from '../helpers/security-execution-enums.helper.js';
import {
  calculatePositionCostBasis,
  calculateSecurityPosition,
  isOpenPosition,
} from '../helpers/security-position.helper.js';
import {
  ownerSeriesExchangeSource,
  resolveSeriesExchanges,
} from '../helpers/security-series-exchange.helper.js';
import { ForeignSecuritiesProvider } from '../providers/foreign-securities.provider.js';
import { SecurityBusinessesProvider } from '../providers/security-businesses.provider.js';
import { SecurityExecutionChargesProvider } from '../providers/security-execution-charges.provider.js';
import { SecurityPricesProvider } from '../providers/security-prices.provider.js';
import type {
  ForeignSecuritiesModule,
  SecurityHoldingProto,
  SecurityPositionWithIdProto,
} from '../types.js';

/**
 * Falls back to the schema default, which graphql-js applies for an omitted argument but not for
 * an explicit `null`.
 */
const DEFAULT_SECURITY_EXECUTIONS_LIMIT = 100;

/** An amount the executions imply, or null when they imply nothing. */
const positionAmount = (value: number | null, currency: string | null) =>
  value == null || currency == null ? null : formatFinancialAmount(value, currency);

type AccountFilter = {
  /** The executions of the account asked for; all of them when none is */
  filter: <T extends OwnedAccountedExecution>(executions: readonly T[]) => readonly T[];
  /** Whether an account is the one asked for; every account is when none is */
  includesAccount: (account: AccountTuple) => boolean;
};

/**
 * Narrows executions to one financial account, or leaves them be when none is asked for. An
 * account that cannot stand for an execution's account (unknown, not a bank account, a
 * non-numeric number) narrows to nothing rather than erroring — it simply holds nothing here.
 *
 * An execution is the account's only when it is of the account's own owner as well. Its bank,
 * branch and account number alone do not say so: in a read scope that spans several businesses,
 * another business can have an account with the same three.
 */
async function executionAccountFilter(
  injector: Injector,
  financialAccountId: string | null | undefined,
): Promise<AccountFilter> {
  if (!financialAccountId) {
    return { filter: executions => executions, includesAccount: () => true };
  }
  const tuple = (
    await injector.get(ForeignSecuritiesProvider).getAccountTuples([financialAccountId])
  ).get(financialAccountId);
  if (!tuple) {
    return { filter: () => [], includesAccount: () => false };
  }
  const key = accountTupleKey(tuple);
  return {
    filter: executions =>
      filterExecutionsByAccount(
        executions.filter(execution => execution.owner_id === tuple.ownerId),
        tuple,
      ),
    includesAccount: account => accountTupleKey(account) === key,
  };
}

/**
 * The financial accounts the executions were traded in, by name. Each execution resolves against
 * its own owner's accounts only: in a read scope that spans several businesses, another owner can
 * have an account with the same bank, branch and number.
 */
async function accountsOfExecutions(
  injector: Injector,
  executions: Iterable<OwnedAccountedExecution>,
) {
  const accountIdByOwnedTuple = await injector
    .get(ForeignSecuritiesProvider)
    .getFinancialAccountIdsByOwnedTuple();
  const accountIds = new Set<string>();
  for (const execution of executions) {
    const accountId = accountIdByOwnedTuple.get(ownedExecutionAccountKey(execution));
    if (accountId) {
      accountIds.add(accountId);
    }
  }

  const accounts = await injector
    .get(FinancialAccountsProvider)
    .getFinancialAccountByAccountIDLoader.loadMany([...accountIds]);
  return accounts
    .filter(
      (account): account is Exclude<(typeof accounts)[number], Error | undefined | null> =>
        account != null && !(account instanceof Error),
    )
    .sort((a, b) =>
      (a.account_name ?? a.account_number).localeCompare(b.account_name ?? b.account_number),
    );
}

export const securityBusinessesResolvers: ForeignSecuritiesModule.Resolvers = {
  Query: {
    allSecurityBusinesses: async (_, __, { injector }) => {
      const securityBusinesses = await injector
        .get(SecurityBusinessesProvider)
        .getAllSecurityBusinesses();

      const businesses = await injector
        .get(BusinessesProvider)
        .getBusinessByIdLoader.loadMany(securityBusinesses.map(security => security.id));

      // A security row whose business vanished is a broken FK, not a reason to fail the query.
      return businesses.filter(
        (business): business is Exclude<(typeof businesses)[number], Error | undefined | null> =>
          business != null && !(business instanceof Error),
      );
    },
    securityHoldings: async (_, { includeClosed, financialAccountId }, { injector }) => {
      const [securityBusinesses, executionsByBusinessId, byAccount] = await Promise.all([
        injector.get(SecurityBusinessesProvider).getAllSecurityBusinesses(),
        injector.get(ForeignSecuritiesProvider).getExecutionsBySecurityBusiness(),
        executionAccountFilter(injector, financialAccountId),
      ]);

      const holdings: SecurityHoldingProto[] = [];
      for (const securityBusiness of securityBusinesses) {
        const history = executionsByBusinessId.get(securityBusiness.id) ?? [];
        const executions = byAccount.filter(history);
        const position: SecurityPositionWithIdProto = {
          id: securityBusiness.id,
          ...calculateSecurityPosition(executions),
          executions,
          history,
          includesAccount: byAccount.includesAccount,
        };

        // Closed positions are the bulk of a long-lived portfolio, so the screen asks for them
        // explicitly. Across every account, a security with nothing ingested against it reads as
        // closed too. Narrowed to one account, a security that account never traded is not one of
        // its closed positions — it is simply none of that account's business.
        const keep = includeClosed
          ? !financialAccountId || executions.length > 0
          : isOpenPosition(position);
        if (keep) {
          holdings.push({ id: securityBusiness.id, security: securityBusiness, position });
        }
      }

      // Ordered here so an unsorted render is stable across requests.
      return holdings.sort((a, b) =>
        (a.security.eng_name ?? a.security.isin).localeCompare(
          b.security.eng_name ?? b.security.isin,
        ),
      );
    },
    securityAccounts: async (_, __, { injector }) => {
      const executionsByBusinessId = await injector
        .get(ForeignSecuritiesProvider)
        .getExecutionsBySecurityBusiness();
      return accountsOfExecutions(injector, [...executionsByBusinessId.values()].flat());
    },
    securityBusinessHistory: async (_, { businessId, financialAccountId }, { injector }) => {
      const securityBusiness = await injector
        .get(SecurityBusinessesProvider)
        .getSecurityBusinessByIdLoader.load(businessId);
      if (!securityBusiness) {
        throw new GraphQLError(`Business ID="${businessId}" is not a security`);
      }

      const [{ executions: allExecutions, transactionByExecutionId }, byAccount] =
        await Promise.all([
          injector.get(ForeignSecuritiesProvider).getSecurityBusinessHistory(securityBusiness),
          executionAccountFilter(injector, financialAccountId),
        ]);
      // Narrowed only after the pairing: the match is greedy over the security's whole history,
      // so an account's executions keep exactly the charges the unfiltered view gives them.
      const executions = byAccount.filter(allExecutions);

      return {
        id: businessId,
        security: securityBusiness,
        position: {
          id: businessId,
          ...calculateSecurityPosition(executions),
          executions,
          history: allExecutions,
          includesAccount: byAccount.includesAccount,
        },
        allExecutions,
        executions: executions.map(execution => ({
          id: execution.id,
          execution,
          securityBusinessId: businessId,
          transaction: transactionByExecutionId.get(execution.id) ?? null,
        })),
      };
    },
    securityExecutions: async (_, { filters, page, limit, includeCharges }, { injector }) =>
      injector.get(ForeignSecuritiesProvider).getSecurityExecutionsPage({
        page: page ?? 0,
        limit: limit ?? DEFAULT_SECURITY_EXECUTIONS_LIMIT,
        includeCharges: includeCharges ?? false,
        filters: {
          securityBusinessIds: filters?.securityBusinessIds,
          isins: filters?.isins,
          symbols: filters?.symbols,
          fromTradeDate: filters?.fromTradeDate,
          toTradeDate: filters?.toTradeDate,
          // Translated here rather than in the provider so the bank's Hebrew stays confined to
          // the enum helper — the provider filters on labels and never learns what they say.
          rawTradeTypes: filters?.tradeTypes?.map(tradeType => tradeTypeToRaw[tradeType]),
          rawTransactionTypes: filters?.transactionTypes?.map(
            transactionType => transactionTypeToRaw[transactionType],
          ),
        },
      }),
  },
  Mutation: {
    updateSecurityBusinessTradability: async (_, { businessId, isTradable }, { injector }) => {
      const updated = await injector
        .get(SecurityBusinessesProvider)
        .updateIsTradable(businessId, isTradable);
      if (!updated) {
        throw new GraphQLError(`Security business ID="${businessId}" not found`);
      }
      return updated;
    },
    upsertSecurityPrice: async (_, { businessId, date, price, currency }, { injector }) => {
      if (!Number.isFinite(price) || price < 0) {
        throw new GraphQLError('A security price must be a non-negative number');
      }
      const securityBusiness = await injector
        .get(SecurityBusinessesProvider)
        .getSecurityBusinessByIdLoader.load(businessId);
      if (!securityBusiness) {
        throw new GraphQLError(`Business ID="${businessId}" is not a security`);
      }
      await injector
        .get(SecurityPricesProvider)
        .upsertPrice({ securityBusinessId: businessId, date, price, currency });
      return securityBusiness;
    },
    deleteSecurityPrice: async (_, { businessId, date }, { injector }) => {
      const securityBusiness = await injector
        .get(SecurityBusinessesProvider)
        .getSecurityBusinessByIdLoader.load(businessId);
      if (!securityBusiness) {
        throw new GraphQLError(`Business ID="${businessId}" is not a security`);
      }
      await injector.get(SecurityPricesProvider).deletePrice(businessId, date);
      return securityBusiness;
    },
  },
  PaginatedSecurityExecutions: {
    nodes: executionsPage => executionsPage.nodes,
    pageInfo: executionsPage => ({
      totalRecords: executionsPage.totalRecords,
      totalPages: Math.ceil(executionsPage.totalRecords / executionsPage.pageSize),
      currentPage: executionsPage.currentPage,
      pageSize: executionsPage.pageSize,
    }),
  },
  SecurityHistoryExecution: {
    id: historyExecution => historyExecution.id,
    execution: historyExecution => historyExecution.execution,
    securityBusiness: async (historyExecution, _, { injector }) => {
      const securityBusiness = await injector
        .get(SecurityBusinessesProvider)
        .getSecurityBusinessByIdLoader.load(historyExecution.securityBusinessId);
      if (!securityBusiness) {
        throw new GraphQLError(
          `Business ID="${historyExecution.securityBusinessId}" is not a security`,
        );
      }
      return securityBusiness;
    },
    // Transaction concrete types are mapped to their id (see codegen.ts mappers); Charge is
    // mapped to its row, so it has to be loaded.
    transaction: historyExecution => historyExecution.transaction?.id ?? null,
    charge: async (historyExecution, _, { injector }) => {
      // an execution with no cash leg (a stock distribution) is booked by its charge directly
      const chargeId =
        historyExecution.transaction?.charge_id ??
        (await injector
          .get(SecurityExecutionChargesProvider)
          .chargeIdByExecutionIdLoader.load(historyExecution.execution.id));
      if (!chargeId) {
        return null;
      }
      return (await injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId)) ?? null;
    },
  },
  SecurityBusinessHistory: {
    accounts: (history, _, { injector }) => accountsOfExecutions(injector, history.allExecutions),
  },
  SecurityPosition: {
    id: position => position.id,
    quantity: position => position.quantity,
    // A security with no ingested executions has no currency to report an amount in, and
    // `formatFinancialAmount` would fall back to the local one — turning "nothing is known"
    // into a confident ILS 0. Null is the honest answer; the client renders it as an em dash.
    averageCost: position => positionAmount(position.averageCost, position.currency),
    totalBought: position => positionAmount(position.totalBought, position.currency),
    totalSold: position => positionAmount(position.totalSold, position.currency),
    historyStartDate: position => position.historyStartDate,
    lastExecutionDate: position => position.lastExecutionDate,
    costBasis: async (position, _, { injector }) => {
      // units that came from a fund series exchange carry the old series' lots
      const currency = currencyOfSecurityLabel(position.currency);
      const ownerId = position.history[0]?.owner_id;
      const seriesExchanges =
        currency && ownerId
          ? await resolveSeriesExchanges(
              position.history,
              currency,
              ownerSeriesExchangeSource(injector, ownerId),
            )
          : undefined;
      const costBasis = calculatePositionCostBasis(
        position.history,
        position.currency,
        execution =>
          position.includesAccount({
            bankNumber: execution.bank_number,
            branchNumber: execution.branch_number,
            accountNumber: execution.account_number,
          }),
        seriesExchanges,
      );
      return (
        costBasis && {
          id: position.id,
          amount: formatFinancialAmount(costBasis.amount, costBasis.currency),
          coveredQuantity: costBasis.coveredQuantity,
          unknownCostQuantity: costBasis.unknownCostQuantity,
          openingPositionUnknown: costBasis.openingPositionUnknown,
        }
      );
    },
  },
  LtdFinancialEntity: {
    securityInfo: async (business, _, { injector }) =>
      (await injector
        .get(SecurityBusinessesProvider)
        .getSecurityBusinessByIdLoader.load(business.id)) ?? null,
  },
  SecurityBusiness: {
    id: securityBusiness => securityBusiness.id,
    ownerId: securityBusiness => securityBusiness.owner_id,
    business: async (securityBusiness, _, { injector }) => {
      const business = await injector
        .get(BusinessesProvider)
        .getBusinessByIdLoader.load(securityBusiness.id);
      if (!business) {
        throw new GraphQLError(`Business ID="${securityBusiness.id}" not found`);
      }
      return business;
    },
    isin: securityBusiness => securityBusiness.isin,
    identifiers: async (securityBusiness, _, { injector }) =>
      injector
        .get(SecurityBusinessesProvider)
        .getIdentifiersByBusinessIdLoader.load(securityBusiness.id),
    symbol: securityBusiness => securityBusiness.symbol,
    engName: securityBusiness => securityBusiness.eng_name,
    hebName: securityBusiness => securityBusiness.heb_name,
    exchange: securityBusiness => securityBusiness.exchange,
    // The column is accounter_schema.currency, whose values are the GraphQL enum's — the same
    // cast the financial-accounts resolvers use for their currency columns.
    currencyCode: securityBusiness => securityBusiness.currency_code as Currency | null,
    itemType: securityBusiness => securityBusiness.item_type,
    stockType: securityBusiness => securityBusiness.stock_type,
    isEtf: securityBusiness => securityBusiness.is_etf,
    isForeign: securityBusiness => securityBusiness.is_foreign,
    issuerCountryCode: securityBusiness => securityBusiness.issuer_country_code,
    isTradable: securityBusiness => securityBusiness.is_tradable,
    prices: async (securityBusiness, _, { injector }) =>
      injector.get(SecurityPricesProvider).getPricesByBusinessIdLoader.load(securityBusiness.id),
  },
  SecurityPrice: {
    id: price => price.id,
    date: price => price.date,
    price: price => formatFinancialAmount(Number(price.price), price.currency),
  },
  SecurityIdentifier: {
    id: identifier => identifier.id,
    type: identifier => identifier.identifier_type,
    value: identifier => identifier.identifier_value,
  },
};
