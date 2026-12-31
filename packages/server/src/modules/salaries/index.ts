import { createModule } from 'graphql-modules';
import { EmployeesProvider } from './providers/employees.provider.js';
import { FundsProvider } from './providers/funds.provider.js';
import { LeaveBalancesProvider } from './providers/leave-balances.provider.js';
import { RecoveryProvider } from './providers/recovery.provider.js';
import { SalariesProvider } from './providers/salaries.provider.js';
import { employeesResolvers } from './resolvers/employees.resolvers.js';
import { fundsResolvers } from './resolvers/funds.resolvers.js';
import { leaveBalancesResolvers } from './resolvers/leave-balances.resolvers.js';
import { salariesResolvers } from './resolvers/salaries.resolvers.js';
import employees from './typeDefs/employees.graphql.js';
import funds from './typeDefs/funds.graphql.js';
import salaries from './typeDefs/salaries.graphql.js';

const __dirname = import.meta.dirname;

export const salariesModule = createModule({
  id: 'salaries',
  dirname: __dirname,
  typeDefs: [salaries, employees, funds],
  resolvers: [salariesResolvers, employeesResolvers, fundsResolvers, leaveBalancesResolvers],
  providers: () => [
    SalariesProvider,
    EmployeesProvider,
    FundsProvider,
    RecoveryProvider,
    LeaveBalancesProvider,
  ],
});

export * as SalariesTypes from './types.js';
