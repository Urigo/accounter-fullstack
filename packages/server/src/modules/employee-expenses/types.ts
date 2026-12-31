import type { InvitationPayload } from '../../__generated__/types.js';
import type { EmployeeExpenseRow } from './providers/employee-expenses.provider.js';
import type {
  EmployeeTripRow,
  ExpenseEmployeeRow,
} from './providers/expense-employees.provider.js';
import type { ExpenseTypeRow } from './providers/expense-types.provider.js';

export type * from './__generated__/types.js';
export type * from './__generated__/employee-expenses.types.js';
export type * from './__generated__/expense-employees.types.js';
export type * from './__generated__/expense-types.types.js';
export type { stringArray } from './__generated__/employee-expenses.types.js';

export type EmployeeExpenseProto = EmployeeExpenseRow;
export type EmployeeExpenseKindProto = ExpenseTypeRow;
export type ExpenseEmployeeProto = ExpenseEmployeeRow;
/** The employee is all the rest is found by */
export type MyExpensesProto = { ownerId: string; employee: ExpenseEmployeeRow };
export type MyBusinessTripProto = EmployeeTripRow;
export type InviteExpenseEmployeePayloadProto = {
  employee: ExpenseEmployeeRow;
  invitation: InvitationPayload | null;
};
