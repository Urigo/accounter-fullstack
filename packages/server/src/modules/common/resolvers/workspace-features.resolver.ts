import { callerEmployee, expenseCaller } from '../../employee-expenses/helpers/callers.helper.js';
import { ExpenseTypesProvider } from '../../employee-expenses/providers/expense-types.provider.js';
import { canReadPayroll } from '../../payroll/helpers/payroll-access.helper.js';
import { PayrollAccessProvider } from '../../payroll/providers/payroll-access.provider.js';
import { ProviderCredentialsProvider } from '../../provider-credentials/providers/provider-credentials.provider.js';
import type { CommonModule } from '../types.js';

export const workspaceFeaturesResolvers: CommonModule.Resolvers = {
  Query: {
    workspaceFeatures: async (_, __, { injector }) => {
      const caller = await expenseCaller(injector);
      const keepsBooks = canReadPayroll(caller);
      const [types, worker, employee, providers] = await Promise.all([
        injector.get(ExpenseTypesProvider).getTypes(caller.businessId),
        injector.get(PayrollAccessProvider).getCallerWorker(),
        callerEmployee(injector),
        keepsBooks ? injector.get(ProviderCredentialsProvider).getProviderStatuses() : [],
      ]);
      const usesExpenses = types.some(type => type.is_active);
      return {
        id: caller.businessId,
        employeeExpenses: keepsBooks && usesExpenses,
        netSuite: providers.some(({ provider }) => provider === 'netsuite'),
        myExpenses: usesExpenses && employee !== null,
        myPayroll: worker !== null,
      };
    },
  },
};
