import { createModule } from 'graphql-modules';
import { EmployeeFactsProvider } from './providers/employee-facts.provider.js';
import { LeaveDaysProvider } from './providers/leave-days.provider.js';
import { MonthInputsProvider } from './providers/month-inputs.provider.js';
import { PayrollAccessProvider } from './providers/payroll-access.provider.js';
import { PayrollCalculationProvider } from './providers/payroll-calculation.provider.js';
import { PayrollEmployerSettingsProvider } from './providers/payroll-employer-settings.provider.js';
import { PayrollRunsProvider } from './providers/payroll-runs.provider.js';
import { SalaryReimbursementsProvider } from './providers/salary-reimbursements.provider.js';
import { PayrollWorkersProvider } from './providers/workers.provider.js';
import { payrollRunsResolvers } from './resolvers/payroll-runs.resolver.js';
import { salaryReimbursementsResolvers } from './resolvers/salary-reimbursements.resolver.js';
import { selfServiceResolvers } from './resolvers/self-service.resolver.js';
import { workersResolvers } from './resolvers/workers.resolver.js';
import payrollRuns from './typeDefs/payroll-runs.graphql.js';
import salaryReimbursements from './typeDefs/salary-reimbursements.graphql.js';
import selfService from './typeDefs/self-service.graphql.js';
import workers from './typeDefs/workers.graphql.js';

const __dirname = import.meta.dirname;

/**
 * Payroll (docs/payroll/design.md): workers and their effective-dated terms, funds and tax
 * profiles; month inputs; payroll runs calculated by `@accounter/israeli-payroll`; forms; and
 * employee self-service.
 */
export const payrollModule = createModule({
  id: 'payroll',
  dirname: __dirname,
  typeDefs: [workers, payrollRuns, selfService, salaryReimbursements],
  resolvers: [
    workersResolvers,
    payrollRunsResolvers,
    selfServiceResolvers,
    salaryReimbursementsResolvers,
  ],
  providers: () => [
    PayrollWorkersProvider,
    EmployeeFactsProvider,
    MonthInputsProvider,
    LeaveDaysProvider,
    PayrollRunsProvider,
    PayrollAccessProvider,
    PayrollCalculationProvider,
    PayrollEmployerSettingsProvider,
    SalaryReimbursementsProvider,
  ],
});

export * as PayrollTypes from './types.js';
