import { createModule } from 'graphql-modules';
import { EmployeeExpensesProvider } from './providers/employee-expenses.provider.js';
import { ExpenseEmployeesProvider } from './providers/expense-employees.provider.js';
import { ExpenseTypesProvider } from './providers/expense-types.provider.js';
import { employeeExpensesResolvers } from './resolvers/employee-expenses.resolver.js';
import { expenseSettingsResolvers } from './resolvers/expense-settings.resolver.js';
import { myExpensesResolvers } from './resolvers/my-expenses.resolver.js';
import employeeExpenses from './typeDefs/employee-expenses.graphql.js';

const __dirname = import.meta.dirname;

/**
 * Expenses that employees pay for the business, on a trip or in the office: the employee enters
 * them, a manager and the bookkeeper approve them, and an approved one is booked as a charge.
 */
export const employeeExpensesModule = createModule({
  id: 'employee-expenses',
  dirname: __dirname,
  typeDefs: [employeeExpenses],
  resolvers: [myExpensesResolvers, employeeExpensesResolvers, expenseSettingsResolvers],
  providers: () => [EmployeeExpensesProvider, ExpenseTypesProvider, ExpenseEmployeesProvider],
});

export * as EmployeeExpensesTypes from './types.js';
