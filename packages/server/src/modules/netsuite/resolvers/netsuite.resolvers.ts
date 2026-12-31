import {
  getBankFeedAccounts,
  getBankFeedStatements,
  getBankFileTransactions,
} from '../helpers/bank-feed-statements.helper.js';
import { bankStatementCsv } from '../helpers/bank-statement-csv.helper.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import type { NetsuiteModule } from '../types.js';

export const netSuiteResolvers: NetsuiteModule.Resolvers = {
  Query: {
    netSuiteAccount: async (_parent, _args, { injector }) => {
      const accountId = await injector.get(NetSuiteProvider).getAccountId();
      return { id: accountId, accountId };
    },
    netSuiteBankFeedAccounts: (_parent, { netSuiteAccountId }, { injector }) =>
      getBankFeedAccounts(injector, netSuiteAccountId),
    netSuiteBankFeedTransactions: (_parent, { requests, netSuiteAccountId }, { injector }) =>
      getBankFeedStatements(injector, requests, netSuiteAccountId),
    netSuiteBankStatementFile: async (_parent, { request }, { injector }) => {
      const transactions = await getBankFileTransactions(injector, request);
      const name = `bank-${request.accountMappingKey}-${request.fromDate}-${request.toDate}`;
      return {
        id: name,
        fileName: `${name}.csv`,
        mimeType: 'text/csv',
        encodedContent: Buffer.from(bankStatementCsv(transactions)).toString('base64'),
        transactionCount: transactions.length,
      };
    },
  },
  NetSuiteAccount: {
    subsidiaries: (_parent, _args, { injector }) =>
      injector.get(NetSuiteProvider).getSubsidiaries(),
    employees: (_parent, _args, { injector }) => injector.get(NetSuiteProvider).getEmployees(),
    expenseCategories: (_parent, _args, { injector }) =>
      injector.get(NetSuiteProvider).getExpenseCategories(),
    expenseReports: (_parent, { fromDate, toDate }, { injector }) =>
      injector.get(NetSuiteProvider).getExpenseReports(fromDate, toDate),
  },
  NetSuiteExpenseReport: {
    lines: (parent, _args, { injector }) =>
      injector.get(NetSuiteProvider).getExpenseLines(parent.id),
  },
};
