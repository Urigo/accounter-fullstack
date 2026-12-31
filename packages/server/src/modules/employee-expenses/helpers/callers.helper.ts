import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import {
  canReadPayroll,
  canReviewPayroll,
  forbidden,
  type PayrollCaller,
} from '../../payroll/helpers/payroll-access.helper.js';
import { PayrollAccessProvider } from '../../payroll/providers/payroll-access.provider.js';
import type { EmployeeExpenseRow } from '../providers/employee-expenses.provider.js';
import {
  ExpenseEmployeesProvider,
  type ExpenseEmployeeRow,
} from '../providers/expense-employees.provider.js';

/**
 * Who is asking. Like payroll, expenses act for one business at a time, the one of the request, and
 * tell its employees apart themselves: inside a business, row-level security shows every member the
 * same rows.
 */
export type ExpenseCaller = PayrollCaller;

export async function expenseCaller(injector: Injector): Promise<ExpenseCaller> {
  return injector.get(PayrollAccessProvider).getCaller();
}

export type CallerEmployee = {
  ownerId: string;
  userId: string | null;
  employee: ExpenseEmployeeRow;
};

/** The employee the caller is in the business; null when their login belongs to none. */
export async function callerEmployee(injector: Injector): Promise<CallerEmployee | null> {
  const access = injector.get(PayrollAccessProvider);
  const people = injector.get(ExpenseEmployeesProvider);
  const { businessId: ownerId, userId, readOnly } = await access.getCaller();
  const worker = await access.getCallerWorker();
  const employeeId =
    worker?.business_id ??
    (userId ? await people.getEmployeeIdOfUser({ ownerId, userId, readOnly }) : null);
  if (!employeeId) {
    return null;
  }
  return { ownerId, userId, employee: await people.requireEmployee(ownerId, employeeId) };
}

export async function requireCallerEmployee(injector: Injector): Promise<CallerEmployee> {
  const caller = await callerEmployee(injector);
  if (!caller) {
    throw forbidden(
      'Your login is not linked to an employee of this business, so ask its owner to link it',
    );
  }
  return caller;
}

/** The caller, checked to be the owner of the business or its accountant. */
export async function bookkeeper(injector: Injector): Promise<ExpenseCaller> {
  const caller = await expenseCaller(injector);
  if (!canReviewPayroll(caller)) {
    throw forbidden('Only the business owner or its accountant can do this');
  }
  return caller;
}

/**
 * The same for a query that only reads the business's own books, where a member who may only read
 * gets what its accountant gets. Not for a query that asks an outside service.
 */
export async function bookReader(injector: Injector): Promise<ExpenseCaller> {
  const caller = await expenseCaller(injector);
  if (!canReadPayroll(caller)) {
    throw forbidden('Only the business owner or its accountant can do this');
  }
  return caller;
}

/** Throws unless every expense is the employee's own. */
export function assertOwnExpenses(
  expenses: readonly Pick<EmployeeExpenseRow, 'id' | 'employee_id'>[],
  employeeId: string,
) {
  for (const expense of expenses) {
    if (expense.employee_id !== employeeId) {
      // as if it did not exist: whose it is, is not theirs to know
      throw new GraphQLError('This expense was not found', {
        extensions: { code: 'NOT_FOUND', expenseId: expense.id },
      });
    }
  }
}

/** Throws unless every expense is of an employee whose manager this is. */
export function assertManagedExpenses(
  expenses: readonly Pick<EmployeeExpenseRow, 'id' | 'manager_id'>[],
  managerId: string,
) {
  for (const expense of expenses) {
    if (expense.manager_id !== managerId) {
      throw new GraphQLError('This expense was not found', {
        extensions: { code: 'NOT_FOUND', expenseId: expense.id },
      });
    }
  }
}
