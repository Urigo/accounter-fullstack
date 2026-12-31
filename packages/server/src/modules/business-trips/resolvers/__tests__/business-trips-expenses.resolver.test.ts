import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { EmployeeExpensesProvider } from '../../../employee-expenses/providers/employee-expenses.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { BusinessTripExpensesTransactionsMatchProvider } from '../../providers/business-trips-expenses-transactions-match.provider.js';
import { BusinessTripExpensesProvider } from '../../providers/business-trips-expenses.provider.js';
import { businessTripExpensesResolvers } from '../business-trips-expenses.resolver.js';

/*
 * categorizeIntoExistingBusinessTripExpense adds a transaction to an expense that already exists.
 * Its amount is optional in the schema, but the match row cannot be stored without one.
 */

const EXPENSE_ID = 'expense';
const TRANSACTION_ID = 'transaction';

type Resolver = (
  parent: unknown,
  args: { fields: { businessTripExpenseId: string; transactionId: string; amount?: number | null } },
  context: { injector: Injector },
) => Promise<string>;

const categorizeIntoExisting = businessTripExpensesResolvers.Mutation!
  .categorizeIntoExistingBusinessTripExpense as unknown as Resolver;

function makeInjector(options: { expense?: object | null; transaction?: object | null }) {
  const insertBusinessTripExpenseMatch = vi.fn(async () => []);
  const providers = new Map<unknown, unknown>([
    [
      BusinessTripExpensesProvider,
      {
        getBusinessTripsExpensesByIdLoader: {
          load: async () => (options.expense === undefined ? { id: EXPENSE_ID } : options.expense),
        },
      },
    ],
    [
      TransactionsProvider,
      {
        transactionByIdLoader: {
          // Like the real loader, rejects for an unknown id
          load: async () => {
            if (options.transaction === null) {
              throw new Error('Transaction not found');
            }
            return options.transaction ?? { amount: '-1302.00' };
          },
        },
      },
    ],
    [BusinessTripExpensesTransactionsMatchProvider, { insertBusinessTripExpenseMatch }],
    // the expense was entered on the trip itself
    [EmployeeExpensesProvider, { bookedExpenseLoader: { load: async () => undefined } }],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return { injector, insertBusinessTripExpenseMatch };
}

function run(injector: Injector, amount?: number | null) {
  return categorizeIntoExisting(
    {},
    { fields: { businessTripExpenseId: EXPENSE_ID, transactionId: TRANSACTION_ID, amount } },
    { injector },
  );
}

describe('categorizeIntoExistingBusinessTripExpense', () => {
  it('matches the whole transaction when no amount is given', async () => {
    const { injector, insertBusinessTripExpenseMatch } = makeInjector({});

    await expect(run(injector)).resolves.toBe(EXPENSE_ID);

    expect(insertBusinessTripExpenseMatch).toHaveBeenCalledWith({
      businessTripExpenseId: EXPENSE_ID,
      transactionId: TRANSACTION_ID,
      amount: -1302,
    });
  });

  it('keeps a given amount, for part of a transaction', async () => {
    const { injector, insertBusinessTripExpenseMatch } = makeInjector({});

    await run(injector, -3500);

    expect(insertBusinessTripExpenseMatch).toHaveBeenCalledWith(
      expect.objectContaining({ amount: -3500 }),
    );
  });

  it('says so when the transaction does not exist', async () => {
    const { injector, insertBusinessTripExpenseMatch } = makeInjector({ transaction: null });

    await expect(run(injector)).rejects.toThrow(`Transaction with id ${TRANSACTION_ID} not found`);
    expect(insertBusinessTripExpenseMatch).not.toHaveBeenCalled();
  });

  it('says so when the expense does not exist', async () => {
    const { injector } = makeInjector({ expense: null });

    await expect(run(injector, -10)).rejects.toThrow(
      `Business trip expense with id ${EXPENSE_ID} not found`,
    );
  });
});
