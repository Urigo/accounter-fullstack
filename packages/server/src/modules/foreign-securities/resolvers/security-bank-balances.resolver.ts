import type { Injector } from 'graphql-modules';
import { Currency } from '../../../shared/enums.js';
import { formatCurrency, formatFinancialAmount } from '../../../shared/helpers/amount.js';
import { FinancialAccountsProvider } from '../../financial-accounts/providers/financial-accounts.provider.js';
import type { AccountTuple } from '../helpers/match-security-executions.helper.js';
import {
  accountTupleKey,
  filterExecutionsByAccount,
  ownedAccountKey,
} from '../helpers/security-account.helper.js';
import {
  allBankUnitsMatch,
  buildBankBalanceSnapshots,
  reconcileBankBalance,
  type TradedAccount,
} from '../helpers/security-bank-balance.helper.js';
import { ForeignSecuritiesProvider } from '../providers/foreign-securities.provider.js';
import { SecurityBankBalancesProvider } from '../providers/security-bank-balances.provider.js';
import type {
  ForeignSecuritiesModule,
  SecurityBankBalanceProto,
  SecurityPositionWithIdProto,
} from '../types.js';

/** One computation per position, shared by its bankBalances and bankUnitsMatch fields. */
const bankBalancesByPosition = new WeakMap<
  SecurityPositionWithIdProto,
  Promise<SecurityBankBalanceProto[]>
>();

/**
 * The bank's latest figures for the position's security, one per account it covers, each
 * compared with what that account's executions add up to by the day of the figures.
 */
export function bankBalancesOf(
  position: SecurityPositionWithIdProto,
  injector: Injector,
): Promise<SecurityBankBalanceProto[]> {
  let balances = bankBalancesByPosition.get(position);
  if (!balances) {
    balances = computeBankBalances(position, injector);
    bankBalancesByPosition.set(position, balances);
  }
  return balances;
}

/** The accounts the position's executions were traded in, each with its first execution's day. */
function tradedAccounts(position: SecurityPositionWithIdProto): TradedAccount[] {
  const accounts = new Map<string, TradedAccount>();
  for (const execution of position.executions) {
    const account: AccountTuple = {
      bankNumber: execution.bank_number,
      branchNumber: execution.branch_number,
      accountNumber: execution.account_number,
    };
    const key = ownedAccountKey(execution.owner_id, account);
    const traded = accounts.get(key);
    if (!traded) {
      accounts.set(key, {
        ownerId: execution.owner_id,
        account,
        firstTradeDate: execution.trade_date,
      });
    } else if (execution.trade_date < traded.firstTradeDate) {
      traded.firstTradeDate = execution.trade_date;
    }
  }
  return [...accounts.values()];
}

async function computeBankBalances(
  position: SecurityPositionWithIdProto,
  injector: Injector,
): Promise<SecurityBankBalanceProto[]> {
  const bankBalancesProvider = injector.get(SecurityBankBalancesProvider);
  const { rows, accountLatestDates } =
    await bankBalancesProvider.latestBalancesByBusinessIdLoader.load(position.id);
  // No key check: executions are found only through the Poalim key, so a keyless business has none.
  const traded = tradedAccounts(position);
  if (rows.length === 0 && traded.length === 0) {
    return [];
  }

  const accountIdByOwnedTuple = await injector
    .get(ForeignSecuritiesProvider)
    .getFinancialAccountIdsByOwnedTuple();

  return buildBankBalanceSnapshots(rows, accountLatestDates, traded)
    .filter(snapshot => position.includesAccount(snapshot.account))
    .map(snapshot => {
      const accountKey = accountTupleKey(snapshot.account);
      return {
        ...reconcileBankBalance(
          snapshot,
          // By owner too: another business in the read scope can have an account of the same
          // numbers. A security business's executions are all its owner's, but this does not rely
          // on that.
          filterExecutionsByAccount(position.executions, snapshot.account).filter(
            execution => execution.owner_id === snapshot.ownerId,
          ),
        ),
        id: `${position.id}:${snapshot.ownerId}:${accountKey}`,
        financialAccountId:
          accountIdByOwnedTuple.get(ownedAccountKey(snapshot.ownerId, snapshot.account)) ?? null,
      };
    });
}

/**
 * An amount in the bank's currency code. Null for no amount, no code, or a code Accounter has no
 * currency for: `formatFinancialAmount` would otherwise report it in the local currency.
 */
function bankAmount(value: number | null, currencyCode: string | null) {
  if (value == null || currencyCode == null) {
    return null;
  }
  const currency = formatCurrency(currencyCode, true);
  return currency ? formatFinancialAmount(value, currency) : null;
}

export const securityBankBalancesResolvers: ForeignSecuritiesModule.Resolvers = {
  SecurityPosition: {
    bankBalances: (position, _, { injector }) => bankBalancesOf(position, injector),
    bankUnitsMatch: async (position, _, { injector }) =>
      allBankUnitsMatch(await bankBalancesOf(position, injector)),
  },
  SecurityBankBalance: {
    id: balance => balance.id,
    account: async (balance, _, { injector }) => {
      if (!balance.financialAccountId) {
        return null;
      }
      const account = await injector
        .get(FinancialAccountsProvider)
        .getFinancialAccountByAccountIDLoader.load(balance.financialAccountId);
      return account && !(account instanceof Error) ? account : null;
    },
    asOfDate: balance => balance.asOfDate,
    scrapedAt: balance => balance.scrapedAt,
    listed: balance => balance.listed,
    units: balance => balance.units,
    morningUnits: balance => balance.morningUnits,
    lastRate: balance => balance.lastRate,
    averagePrice: balance => balance.averagePrice,
    value: balance => bankAmount(balance.value, balance.currencyCode),
    valueIls: balance =>
      balance.valueIls == null ? null : formatFinancialAmount(balance.valueIls, Currency.Ils),
    averagePriceValue: balance => bankAmount(balance.averagePriceValue, balance.currencyCode),
    currencyCode: balance => balance.currencyCode,
    derivedQuantity: balance => balance.derivedQuantity,
    unitsMatch: balance => balance.unitsMatch,
  },
};
