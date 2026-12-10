import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { Currency } from '../../../shared/enums.js';
import { formatFinancialAmount } from '../../../shared/helpers/amount.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { FinancialAccountsProvider } from '../../financial-accounts/providers/financial-accounts.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import {
  filterExecutionsByAccount,
  ownedExecutionAccountKey,
  type AccountedExecution,
} from '../helpers/security-account.helper.js';
import {
  tradeTypeToRaw,
  transactionTypeToRaw,
} from '../helpers/security-execution-enums.helper.js';
import { calculateSecurityPosition, isOpenPosition } from '../helpers/security-position.helper.js';
import { ForeignSecuritiesProvider } from '../providers/foreign-securities.provider.js';
import { SecurityBusinessesProvider } from '../providers/security-businesses.provider.js';
import { SecurityExecutionChargesProvider } from '../providers/security-execution-charges.provider.js';
import type { ForeignSecuritiesModule, SecurityHoldingProto } from '../types.js';

/**
 * Falls back to the schema default, which graphql-js applies for an omitted argument but not for
 * an explicit `null`.
 */
const DEFAULT_SECURITY_EXECUTIONS_LIMIT = 100;

/** An amount the executions imply, or null when they imply nothing. */
const positionAmount = (value: number | null, currency: string | null) =>
  value == null || currency == null ? null : formatFinancialAmount(value, currency);

/** Narrows one security's executions to the picked account, if any. */
type ExecutionAccountFilter = <T extends AccountedExecution>(
  executions: readonly T[],
  securityOwnerId: string,
) => readonly T[];

/**
 * Narrows executions to one financial account, or leaves them be when none is asked for. An
 * account that cannot stand for an execution's account (unknown, not a bank account, a
 * non-numeric number) narrows to nothing rather than erroring — it simply holds nothing here.
 *
 * Only a security of the account's own owner can have been traded in it. An execution carries a
 * bare bank/branch/account triple, and in a read scope that spans several businesses another
 * business can have an account with the same triple: its securities narrow to nothing.
 */
async function executionAccountFilter(
  injector: Injector,
  financialAccountId: string | null | undefined,
): Promise<ExecutionAccountFilter> {
  if (!financialAccountId) {
    return executions => executions;
  }
  const tuple = (
    await injector.get(ForeignSecuritiesProvider).getAccountTuples([financialAccountId])
  ).get(financialAccountId);
  if (!tuple) {
    return () => [];
  }
  return (executions, securityOwnerId) =>
    securityOwnerId === tuple.ownerId ? filterExecutionsByAccount(executions, tuple) : [];
}

/** Executions of one owner's securities, to resolve against that owner's accounts. */
type OwnedExecutions = {
  ownerId: string;
  executions: Iterable<AccountedExecution>;
};

/**
 * The financial accounts the executions were traded in, by name. Each group resolves against its
 * own owner's accounts only: an execution carries a bare bank/branch/account triple, and in a read
 * scope that spans several businesses another owner can have an account with the same triple.
 */
async function accountsOfExecutions(injector: Injector, groups: Iterable<OwnedExecutions>) {
  const accountIdByOwnedTuple = await injector
    .get(ForeignSecuritiesProvider)
    .getFinancialAccountIdsByOwnedTuple();
  const accountIds = new Set<string>();
  for (const { ownerId, executions } of groups) {
    for (const execution of executions) {
      const accountId = accountIdByOwnedTuple.get(ownedExecutionAccountKey(ownerId, execution));
      if (accountId) {
        accountIds.add(accountId);
      }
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
        const executions = byAccount(
          executionsByBusinessId.get(securityBusiness.id) ?? [],
          securityBusiness.owner_id,
        );
        const position = { id: securityBusiness.id, ...calculateSecurityPosition(executions) };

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
      const [securityBusinesses, executionsByBusinessId] = await Promise.all([
        injector.get(SecurityBusinessesProvider).getAllSecurityBusinesses(),
        injector.get(ForeignSecuritiesProvider).getExecutionsBySecurityBusiness(),
      ]);
      return accountsOfExecutions(
        injector,
        securityBusinesses.map(securityBusiness => ({
          ownerId: securityBusiness.owner_id,
          executions: executionsByBusinessId.get(securityBusiness.id) ?? [],
        })),
      );
    },
    securityBusinessHistory: async (_, { businessId, financialAccountId }, { injector }) => {
      const securityBusiness = await injector
        .get(SecurityBusinessesProvider)
        .getSecurityBusinessByIdLoader.load(businessId);
      if (!securityBusiness) {
        throw new GraphQLError(`Business ID="${businessId}" is not a security`);
      }

      // The security's own owner, not the request's write target: in a read scope that spans
      // several businesses those can differ, and the security's cash moved in its owner's books.
      const ownerId = securityBusiness.owner_id;
      const [{ executions: allExecutions, transactionByExecutionId }, byAccount] =
        await Promise.all([
          injector.get(ForeignSecuritiesProvider).getSecurityBusinessHistory(businessId, ownerId),
          executionAccountFilter(injector, financialAccountId),
        ]);
      // Narrowed only after the pairing: the match is greedy over the security's whole history,
      // so an account's executions keep exactly the charges the unfiltered view gives them.
      const executions = byAccount(allExecutions, ownerId);

      return {
        id: businessId,
        security: securityBusiness,
        position: { id: businessId, ...calculateSecurityPosition(executions) },
        allExecutions,
        executions: executions.map(execution => ({
          id: execution.id,
          execution,
          securityBusinessId: businessId,
          transaction: transactionByExecutionId.get(execution.id) ?? null,
        })),
      };
    },
    securityExecutions: async (_, { filters, page, limit, includeCharges }, { injector }) => {
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

      return injector.get(ForeignSecuritiesProvider).getSecurityExecutionsPage({
        ownerId,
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
      });
    },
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
    accounts: (history, _, { injector }) =>
      accountsOfExecutions(injector, [
        { ownerId: history.security.owner_id, executions: history.allExecutions },
      ]),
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
  },
  SecurityIdentifier: {
    id: identifier => identifier.id,
    type: identifier => identifier.identifier_type,
    value: identifier => identifier.identifier_value,
  },
};
