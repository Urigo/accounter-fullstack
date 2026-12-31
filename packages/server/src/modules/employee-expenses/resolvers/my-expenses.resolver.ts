import { GraphQLError } from 'graphql';
import type { CountryCode } from '../../../shared/enums.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  assertManagedExpenses,
  assertOwnExpenses,
  callerEmployee,
  requireCallerEmployee,
} from '../helpers/callers.helper.js';
import {
  assertAsRead,
  assertCanChange,
  assertCanSubmit,
  assertComplete,
  assertWaitsForApproval,
  waitsForManager,
} from '../helpers/expense-rules.helper.js';
import { openTripFor } from '../helpers/open-trip.helper.js';
import { readReceipt } from '../helpers/receipts.helper.js';
import { detailsOfRow, rulesOfType, saveExpense } from '../helpers/save-expense.helper.js';
import { EmployeeExpensesProvider } from '../providers/employee-expenses.provider.js';
import { ExpenseEmployeesProvider } from '../providers/expense-employees.provider.js';
import { ExpenseTypesProvider } from '../providers/expense-types.provider.js';
import type { EmployeeExpensesModule } from '../types.js';

/** The reason somebody gave for sending an expense back; there has to be one. */
export function requireReason(reason: string): string {
  const text = reason.trim();
  if (!text) {
    throw new GraphQLError('Write why you send the expense back', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
  return text;
}

/** When the approver read each expense, by its id as the database writes it. */
export function readTimes(
  expenses: readonly { id: string; updatedAt: Date }[],
): ReadonlyMap<string, Date> {
  return new Map(expenses.map(({ id, updatedAt }) => [id.toLowerCase(), updatedAt]));
}

/**
 * What an employee does with their own expenses, and a manager with those of their team. Every
 * resolver here starts from the employee the caller's login belongs to, and refuses an expense of
 * anybody else.
 */
export const myExpensesResolvers: EmployeeExpensesModule.Resolvers = {
  Query: {
    myExpenses: async (_, __, { injector }) => {
      const caller = await callerEmployee(injector);
      return caller && { ownerId: caller.ownerId, employee: caller.employee };
    },
  },
  Mutation: {
    saveMyExpense: async (_, { input, receipt, submit }, { injector }) => {
      const { ownerId, userId, employee } = await requireCallerEmployee(injector);
      return saveExpense(injector, {
        ownerId,
        employeeId: employee.id,
        userId,
        input,
        receipt: receipt ?? null,
        submit: submit ?? false,
        byEmployee: true,
      });
    },
    readMyReceipt: async (_, { receipt }, { injector }) => {
      await requireCallerEmployee(injector);
      const { date, amount, currency, vat, remarks, description } = await readReceipt(
        injector,
        receipt,
      );
      return {
        date: date ?? null,
        amount: amount ?? null,
        currency: currency ?? null,
        vat: vat ?? null,
        // the reader puts who issued the document there
        merchant: remarks ?? null,
        description: description ?? null,
      };
    },
    submitMyExpenses: async (_, { ids }, { injector }) => {
      const { ownerId, userId, employee } = await requireCallerEmployee(injector);
      const provider = injector.get(EmployeeExpensesProvider);
      return injector.get(TenantAwareDBClient).transaction(async client => {
        const expenses = await provider.lockExpenses(ownerId, ids, client);
        assertOwnExpenses(expenses, employee.id);
        const types = new Map(
          (await injector.get(ExpenseTypesProvider).getTypes(ownerId, client)).map(type => [
            type.id,
            type,
          ]),
        );
        for (const expense of expenses) {
          assertCanSubmit(expense);
          assertComplete(detailsOfRow(expense), rulesOfType(types.get(expense.type_id)!));
        }
        await provider.submit({ ownerId, ids, userId }, client);
        return provider.requireExpenses(ownerId, ids, client);
      });
    },
    deleteMyExpense: async (_, { id }, { injector }) => {
      const { ownerId, employee } = await requireCallerEmployee(injector);
      const provider = injector.get(EmployeeExpensesProvider);
      await injector.get(TenantAwareDBClient).transaction(async client => {
        const [expense] = await provider.lockExpenses(ownerId, [id], client);
        assertOwnExpenses([expense!], employee.id);
        assertCanChange(expense!, { byEmployee: true });
        await provider.deleteExpense(ownerId, id, client);
      });
      return true;
    },
    openMyBusinessTrip: async (_, { input }, { injector }) => {
      const { ownerId, employee } = await requireCallerEmployee(injector);
      return openTripFor(injector, ownerId, employee, input);
    },
    approveTeamExpenses: async (_, { expenses: read }, { injector }) => {
      const { ownerId, userId, employee } = await requireCallerEmployee(injector);
      const provider = injector.get(EmployeeExpensesProvider);
      const readAt = readTimes(read);
      const ids = [...readAt.keys()];
      return injector.get(TenantAwareDBClient).transaction(async client => {
        const expenses = await provider.lockExpenses(ownerId, ids, client);
        assertManagedExpenses(expenses, employee.id);
        for (const expense of expenses) {
          assertWaitsForApproval(expense);
          assertAsRead(expense, readAt.get(expense.id));
        }
        await provider.approveAsManager({ ownerId, ids, userId }, client);
        return provider.requireExpenses(ownerId, ids, client);
      });
    },
    rejectTeamExpense: async (_, { id, reason }, { injector }) => {
      const text = requireReason(reason);
      const { ownerId, userId, employee } = await requireCallerEmployee(injector);
      const provider = injector.get(EmployeeExpensesProvider);
      return injector.get(TenantAwareDBClient).transaction(async client => {
        const [expense] = await provider.lockExpenses(ownerId, [id], client);
        assertManagedExpenses([expense!], employee.id);
        assertWaitsForApproval(expense!);
        await provider.reject({ ownerId, id, reason: text, userId }, client);
        return provider.requireExpense(ownerId, id, client);
      });
    },
  },
  MyExpenses: {
    employee: ({ employee }) => employee,
    expenses: ({ ownerId, employee }, _, { injector }) =>
      injector.get(EmployeeExpensesProvider).getExpenses(ownerId, { employeeIds: [employee.id] }),
    trips: ({ ownerId, employee }, _, { injector }) =>
      injector
        .get(ExpenseEmployeesProvider)
        .tripsByEmployeeLoader.load({ ownerId, employeeId: employee.id }),
    types: async ({ ownerId }, _, { injector }) =>
      (await injector.get(ExpenseTypesProvider).getTypes(ownerId)).filter(type => type.is_active),
    team: async ({ ownerId, employee }, _, { injector }) =>
      (
        await injector
          .get(EmployeeExpensesProvider)
          .getExpenses(ownerId, { managerId: employee.id, statuses: ['SUBMITTED'] })
      )
        .filter(waitsForManager)
        .reverse(),
  },
  MyBusinessTrip: {
    id: trip => `${trip.id}-${trip.employee_id}`,
    businessTripId: trip => trip.id,
    name: trip => trip.name,
    destination: trip => trip.destination as CountryCode | null,
    destinationCity: trip => trip.destination_city,
    purpose: trip => trip.trip_purpose,
    fromDate: trip => trip.arrival,
    toDate: trip => trip.departure,
  },
};
