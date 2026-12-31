import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { EmployeeExpensesProvider } from '../providers/employee-expenses.provider.js';
import { ExpenseTypesProvider } from '../providers/expense-types.provider.js';
import { expenseTitle, type TripCategory } from './expense-rules.helper.js';

/**
 * Lets an expense that came from NetSuite follow its trip expense to another category, with a type
 * of that category: which type it is was read from its words, and may be wrong. An expense that was
 * entered here has the type that was approved, so it is refused.
 *
 * Returns what the expense was: in one line, and its own words before those of its type. Null when
 * the trip expense is not from an employee's.
 */
export async function retypeImportedExpense(
  injector: Injector,
  tripExpenseId: string,
  category: TripCategory,
  client: PoolClient,
): Promise<{ title: string; words: Array<string | null> } | null> {
  const expenses = injector.get(EmployeeExpensesProvider);
  const booked = await expenses.bookedExpenseLoader.load(tripExpenseId);
  if (!booked) {
    return null;
  }
  const [expense] = await expenses.lockExpenses(booked.owner_id, [booked.id], client);
  if (expense!.source === 'ACCOUNTER') {
    throw new GraphQLError(
      'This expense was booked from Employee expenses, so take back its approval there and choose another type',
      { extensions: { code: 'EMPLOYEE_EXPENSE_IN_USE' } },
    );
  }
  const types = await injector.get(ExpenseTypesProvider).getTypes(booked.owner_id, client);
  const type = types.find(
    ({ is_active, scope, trip_category }) =>
      is_active && scope !== 'LOCAL' && trip_category === category,
  );
  if (type) {
    await expenses.setType({ ownerId: booked.owner_id, id: booked.id, typeId: type.id }, client);
  }
  const { merchant, description } = expense!;
  return {
    title: expenseTitle(type?.name ?? '', { merchant, description }),
    words: [description, merchant, type?.name ?? null],
  };
}
