import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import type { NetsuiteModule } from '../types.js';

export const netSuiteResolvers: NetsuiteModule.Resolvers = {
  Query: {
    netSuiteAccount: async (_parent, _args, { injector }) => {
      const accountId = await injector.get(NetSuiteProvider).getAccountId();
      return { id: accountId, accountId };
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
