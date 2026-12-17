import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { FinancialAccountsProvider } from '../../financial-accounts/providers/financial-accounts.provider.js';
import { NetSuiteBankFeedProvider } from '../providers/netsuite-bank-feed.provider.js';
import type { IGetBankFeedTransactionsParams } from '../types.js';
import {
  bankFeedRangeError,
  MAX_BANK_FEED_REQUESTS,
  toBankFeedAccount,
  toBankFeedTransaction,
  type BankFeedAccount,
  type BankFeedTransaction,
} from './bank-feed.helper.js';

export type BankFeedRequest = {
  accountMappingKey: string;
  fromDate: TimelessDateString;
  toDate: TimelessDateString;
};

export type BankFeedStatement = {
  id: string;
  accountMappingKey: string;
  currency: string | null;
  failureReason: string | null;
  closingBalance: number | null;
  dataAsOfDate: TimelessDateString | null;
  transactions: BankFeedTransaction[];
};

export async function getBankFeedAccounts(injector: Injector): Promise<BankFeedAccount[]> {
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const rows = await injector.get(NetSuiteBankFeedProvider).getAccounts(ownerId);
  return rows.map(toBankFeedAccount);
}

function failed(request: BankFeedRequest, failureReason: string): BankFeedStatement {
  return {
    id: request.accountMappingKey,
    accountMappingKey: request.accountMappingKey,
    currency: null,
    failureReason,
    closingBalance: null,
    dataAsOfDate: null,
    transactions: [],
  };
}

export async function getBankFeedStatements(
  injector: Injector,
  requests: readonly BankFeedRequest[],
): Promise<BankFeedStatement[]> {
  if (requests.length > MAX_BANK_FEED_REQUESTS) {
    throw new GraphQLError(`At most ${MAX_BANK_FEED_REQUESTS} accounts can be read at once`, {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const accounts = new Map(
    (await injector.get(NetSuiteBankFeedProvider).getAccounts(ownerId))
      .map(toBankFeedAccount)
      .map(account => [account.accountMappingKey, account]),
  );

  return Promise.all(
    requests.map(async request => {
      const account = accounts.get(request.accountMappingKey);
      if (!account) {
        return failed(request, 'Unknown account: it may have been renamed or removed in Accounter');
      }
      const rangeError = bankFeedRangeError(request.fromDate, request.toDate);
      if (rangeError) {
        return failed(request, rangeError);
      }
      const currency = account.currency as IGetBankFeedTransactionsParams['currency'];
      const [rows, balances] = await Promise.all([
        injector.get(NetSuiteBankFeedProvider).getTransactions({
          ownerId,
          accountId: account.financialAccountId,
          currency,
          fromDate: request.fromDate,
          toDate: request.toDate,
        }),
        injector.get(FinancialAccountsProvider).getLatestAccountBalances({
          accountIds: [account.financialAccountId],
          ownerIds: [ownerId],
          asOfDate: request.toDate,
        }),
      ]);
      const balance = balances.find(row => row.currency === account.currency);
      return {
        id: request.accountMappingKey,
        accountMappingKey: request.accountMappingKey,
        currency: account.currency,
        failureReason: null,
        closingBalance: balance ? Number(balance.balance) : null,
        dataAsOfDate: balance ? request.toDate : null,
        transactions: rows.map(toBankFeedTransaction),
      };
    }),
  );
}
