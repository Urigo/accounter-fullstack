import { GraphQLError, GraphQLResolveInfo } from 'graphql';
import type { Injector } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import type {
  AddBusinessTripTravelAndSubsistenceExpenseInput,
  BusinessTripExpenseCategories,
  Currency,
} from '../../../__generated__/types.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { EmployeeExpensesProvider } from '../../employee-expenses/providers/employee-expenses.provider.js';
import { isSupplementalFeeTransaction } from '../../ledger/helpers/fee-transactions.js';
import { LedgerError } from '../../ledger/helpers/utils.helper.js';
import { generateLedgerRecordsForBusinessTrip } from '../../ledger/resolvers/ledger-generation/business-trip-ledger-generation.resolver.js';
import type { IGetExpensesByChargeIdsResult } from '../../misc-expenses/types.js';
import { ChargeTagsProvider } from '../../tags/providers/charge-tags.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import type { IGetTransactionsByChargeIdsResult } from '../../transactions/types.js';
import { BusinessTripEmployeePaymentsProvider } from '../providers/business-trips-employee-payments.provider.js';
import { BusinessTripAccommodationsExpensesProvider } from '../providers/business-trips-expenses-accommodations.provider.js';
import { BusinessTripCarRentalExpensesProvider } from '../providers/business-trips-expenses-car-rental.provider.js';
import { BusinessTripFlightsExpensesProvider } from '../providers/business-trips-expenses-flights.provider.js';
import { BusinessTripOtherExpensesProvider } from '../providers/business-trips-expenses-other.provider.js';
import { BusinessTripExpensesTransactionsMatchProvider } from '../providers/business-trips-expenses-transactions-match.provider.js';
import { BusinessTripTravelAndSubsistenceExpensesProvider } from '../providers/business-trips-expenses-travel-and-subsistence.provider.js';
import { BusinessTripExpensesProvider } from '../providers/business-trips-expenses.provider.js';
import { BusinessTripsProvider } from '../providers/business-trips.provider.js';
import type {
  business_trip_transaction_type,
  IGetBusinessTripsExpenseMatchesByTransactionIdsResult,
  IUpdateBusinessTripEmployeePaymentParams,
  IUpdateBusinessTripExpenseParams,
} from '../types.js';
import { deleteCategoryDetails } from './trip-expense-category.helper.js';

function validateTransactionAgainstBusinessTripsExpenses(
  transaction: IGetTransactionsByChargeIdsResult,
  transactionMatchingExpenses: IGetBusinessTripsExpenseMatchesByTransactionIdsResult[],
  miscExpenses: IGetExpensesByChargeIdsResult[],
  financialAccounts: AdminContext['financialAccounts'],
): boolean {
  if (!transactionMatchingExpenses?.length && !miscExpenses?.length) {
    throw new LedgerError(
      `Transaction reference "${transaction.source_reference}" is not part of a business trip`,
    );
  }

  const totalAmount = transactionMatchingExpenses.reduce(
    (acc, expense) => acc + Number(expense.amount),
    0,
  );

  // Which way a fee goes only matters for the misc expenses. Asked without any, it fails a fee that
  // is fully matched when its business is not one of the known fee businesses.
  const direction =
    miscExpenses.length > 0 && isSupplementalFeeTransaction(transaction, financialAccounts)
      ? -1
      : 1;

  const miscExpensesAmount = miscExpenses.reduce(
    (acc, expense) => Number(expense.amount) * direction + acc,
    0,
  );

  if (Math.abs(Number(transaction.amount) - miscExpensesAmount - totalAmount) > 0.005) {
    throw new LedgerError(
      `Transaction reference "${transaction.source_reference}" amount does not match the business trip expenses total amount`,
    );
  }

  return true;
}

const sumOf = (rows: ReadonlyArray<{ amount: string | number | null }>) =>
  rows.reduce((sum, { amount }) => sum + Number(amount), 0);

/**
 * Whether the transaction pays back an employee who paid for expenses on the same charge. It is no
 * expense of the trip: what the employee paid already is one. An employee who got more than they
 * paid, such as a per diem in the same transfer, has something that is an expense of its own: until
 * that part has a category, none of their transactions counts as paying them back.
 */
async function paysEmployeeBack(
  injector: Injector,
  { charge_id: chargeId, business_id: employeeId, currency }: IGetTransactionsByChargeIdsResult,
): Promise<boolean> {
  if (!chargeId || !employeeId) {
    return false;
  }
  const payments = (
    await injector
      .get(BusinessTripEmployeePaymentsProvider)
      .getBusinessTripEmployeePaymentsByChargeIdLoader.load(chargeId)
  ).filter(payment => payment.employee_business_id === employeeId);
  if (payments.length === 0) {
    return false;
  }
  const transactions = (
    await injector.get(TransactionsProvider).transactionsByChargeIDLoader.load(chargeId)
  ).filter(other => other.business_id === employeeId && other.currency === currency);
  const categorized = await Promise.all(
    transactions.map(({ id }) =>
      injector
        .get(BusinessTripExpensesTransactionsMatchProvider)
        .getBusinessTripsExpenseMatchesByTransactionIdLoader.load(id),
    ),
  );
  const paidBack = sumOf(categorized.flat()) - sumOf(transactions);
  // somebody who paid in several currencies gets it back in one, with no amount to compare
  const isComparable = payments.every(payment => payment.currency === currency);
  return paidBack >= -0.005 && (!isComparable || paidBack <= sumOf(payments) + 0.005);
}

export const validateTransactionAgainstBusinessTrips = async (
  injector: Injector,
  transaction: IGetTransactionsByChargeIdsResult,
): Promise<boolean> => {
  if (await paysEmployeeBack(injector, transaction)) {
    return true;
  }

  const transactionMatchingExpenses = await injector
    .get(BusinessTripExpensesTransactionsMatchProvider)
    .getBusinessTripsExpenseMatchesByTransactionIdLoader.load(transaction.id);

  const { financialAccounts } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  return validateTransactionAgainstBusinessTripsExpenses(
    transaction,
    transactionMatchingExpenses,
    [],
    financialAccounts,
  );
};

export const getTransactionMatchedAmount = async (
  injector: Injector,
  transaction: IGetTransactionsByChargeIdsResult,
): Promise<{ isFullyMatched: boolean; amount: number; errors?: string[] }> => {
  const transactionMatchingExpenses = await injector
    .get(BusinessTripExpensesTransactionsMatchProvider)
    .getBusinessTripsExpenseMatchesByTransactionIdLoader.load(transaction.id);

  if (await paysEmployeeBack(injector, transaction)) {
    return { isFullyMatched: true, amount: sumOf(transactionMatchingExpenses) };
  }

  const expensesSum = transactionMatchingExpenses.reduce(
    (acc, expense) => (expense.amount ? acc + Number(expense.amount) : acc),
    0,
  );

  const { financialAccounts } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  try {
    validateTransactionAgainstBusinessTripsExpenses(
      transaction,
      transactionMatchingExpenses,
      [],
      financialAccounts,
    );
  } catch (e) {
    const errors = [];
    if (e instanceof LedgerError) {
      errors.push(e.message);
    }
    return {
      isFullyMatched: false,
      amount: expensesSum,
      errors,
    };
  }

  const isFullyMatched = Math.abs(Number(transaction.amount) - expensesSum) < 0.005;

  return {
    isFullyMatched,
    amount: Number(transaction.amount),
  };
};

export async function coreExpenseUpdate(
  injector: Injector,
  fields: IUpdateBusinessTripExpenseParams &
    IUpdateBusinessTripEmployeePaymentParams & { id: string },
  categoryToValidate?: business_trip_transaction_type,
) {
  const { id, businessTripId, date, valueDate, amount, currency, employeeBusinessId, chargeId } =
    fields;
  const currentExpense = await injector
    .get(BusinessTripExpensesProvider)
    .getBusinessTripsExpensesByIdLoader.load(id);

  if (!currentExpense) {
    throw new GraphQLError(`Business trip expense with id ${id} not found`);
  }
  if (categoryToValidate && currentExpense.category !== categoryToValidate) {
    throw new GraphQLError(
      `Business trip expense with id ${id} is not a ${categoryToValidate} expense`,
    );
  }

  // The screens show the amount without its sign, and send it back that way. Written as it came,
  // money the employee got back would turn into money they paid.
  const isAmountChanged =
    amount != null && Number(amount) !== Math.abs(Number(currentExpense.amount));
  if (currentExpense.payed_by_employee && isAmountChanged && Number(amount) <= 0) {
    throw new GraphQLError('The amount an employee paid must be above 0');
  }
  // what was paid is below 0 on the trip, so above 0 is money back
  const signedAmount = Number(currentExpense.amount) > 0 ? -Number(amount) : amount;

  const isMoved = !!businessTripId && businessTripId !== currentExpense.business_trip_id;
  const isPaymentChanged =
    (!!date && date !== currentExpense.date) ||
    (!!valueDate && valueDate !== currentExpense.value_date) ||
    isAmountChanged ||
    (!!currency && currency !== currentExpense.currency) ||
    (!!employeeBusinessId && employeeBusinessId !== currentExpense.employee_business_id);
  if ((isMoved || isPaymentChanged) && (await isFromEmployeeExpense(injector, id))) {
    throw new GraphQLError(
      'The date, amount, employee and trip of this expense come from Employee expenses, so they cannot be changed here',
      { extensions: { code: 'EMPLOYEE_EXPENSE_IN_USE' } },
    );
  }

  const updateCoreExpensePromise = async () => {
    return businessTripId
      ? injector.get(BusinessTripExpensesProvider).updateBusinessTripExpense({
          businessTripExpenseId: id,
          businessTripId,
          ...(currentExpense.payed_by_employee
            ? {
                date,
                valueDate,
                currency,
                employeeBusinessId,
              }
            : {}),
        })
      : Promise.resolve();
  };

  const updateEmployeePaymentPromise = async () => {
    const hasCommonFieldsToUpdate =
      date || valueDate || isAmountChanged || currency || employeeBusinessId || chargeId;
    return hasCommonFieldsToUpdate
      ? injector.get(BusinessTripEmployeePaymentsProvider).updateBusinessTripEmployeePayment({
          businessTripExpenseId: id,
          chargeId,
          date,
          valueDate,
          amount: isAmountChanged ? signedAmount : null,
          currency,
          employeeBusinessId,
        })
      : Promise.resolve();
  };

  const [updatedTripExpense] = await Promise.all([
    updateCoreExpensePromise(),
    updateEmployeePaymentPromise(),
  ]);

  return updatedTripExpense;
}

/**
 * Whether the trip expense was booked from an expense of an employee. What the employee is owed, and
 * what went to NetSuite, is kept there, so the trip must not say otherwise.
 */
async function isFromEmployeeExpense(injector: Injector, businessTripExpenseId: string) {
  return !!(await injector
    .get(EmployeeExpensesProvider)
    .bookedExpenseLoader.load(businessTripExpenseId));
}

/** Refuses a bank transaction for an expense that an employee paid: it would count twice. */
export async function assertNotFromEmployeeExpense(
  injector: Injector,
  businessTripExpenseId: string,
) {
  if (await isFromEmployeeExpense(injector, businessTripExpenseId)) {
    throw new GraphQLError(
      'An employee paid this expense, so a bank transaction cannot be added to it: put the transfer that pays the employee back on the charge of the expense',
      { extensions: { code: 'EMPLOYEE_EXPENSE_IN_USE' } },
    );
  }
}

/** Refuses to delete from the trip what an approved expense of an employee booked there. */
export async function requireOwnTripExpense(injector: Injector, businessTripExpenseId: string) {
  if (await isFromEmployeeExpense(injector, businessTripExpenseId)) {
    throw new GraphQLError(
      'This expense was booked from Employee expenses, so it cannot be deleted here: take back its approval there',
      { extensions: { code: 'EMPLOYEE_EXPENSE_IN_USE' } },
    );
  }
}

/** Locks a trip expense, which has to exist, until the `transaction()` scope of `client` ends. */
export async function lockTripExpense(
  injector: Injector,
  businessTripExpenseId: string,
  client: PoolClient,
) {
  const locked = await injector
    .get(BusinessTripExpensesProvider)
    .lockBusinessTripExpense(businessTripExpenseId, client);
  if (!locked) {
    throw new GraphQLError(`Business trip expense with id ${businessTripExpenseId} not found`);
  }
}

/**
 * Deletes a trip expense with everything that hangs on it: the details of its category, its
 * transaction matches and its employee payment, when it has one. Call it inside a `transaction()`
 * scope: these are several writes. The matched transactions become uncategorized again; the charge
 * generated for an employee payment is left in place.
 */
export async function deleteTripExpense(injector: Injector, businessTripExpenseId: string) {
  const params = { businessTripExpenseId };
  await deleteCategoryDetails(injector, businessTripExpenseId);
  await injector
    .get(BusinessTripEmployeePaymentsProvider)
    .deleteBusinessTripEmployeePayment(params);
  await injector
    .get(BusinessTripExpensesTransactionsMatchProvider)
    .deleteBusinessTripExpenseMatch(params);

  // The expense itself last: all of the above reference it
  await injector.get(BusinessTripExpensesProvider).deleteBusinessTripExpense(params);
}

export async function generateChargeForEmployeePayment(
  injector: Injector,
  businessTripId: string,
  description?: string,
) {
  const {
    ownerId,
    businessTrips: { businessTripTaxCategoryId },
  } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  if (!businessTripTaxCategoryId) {
    throw new GraphQLError('Business trip tax category not set');
  }
  try {
    const { id: chargeId } = await injector.get(ChargesProvider).generateCharge({
      ownerId,
      taxCategoryId: businessTripTaxCategoryId,
      userDescription: description || 'Employee payment charge',
      type: 'BUSINESS_TRIP',
    });

    if (!chargeId) {
      throw new GraphQLError('Failed to generate initial charge');
    }

    await injector.get(BusinessTripsProvider).updateChargeBusinessTrip(chargeId, businessTripId);

    return chargeId;
  } catch (e) {
    console.error('Failed to generate charge for employee payment', e);
    throw new GraphQLError('Failed to generate charge for employee payment');
  }
}

export const updateExistingTripExpense = async (
  injector: Injector,
  businessTripExpenseId: string,
  transactionId: string,
  category?: BusinessTripExpenseCategories,
  amount?: number | null,
) => {
  if (amount == null) {
    throw new GraphQLError(`No amount to match transaction ${transactionId} to the expense`);
  }
  const updateTransactionMatchPromise = injector
    .get(BusinessTripExpensesTransactionsMatchProvider)
    .insertBusinessTripExpenseMatch({
      businessTripExpenseId,
      transactionId,
      amount,
    });
  const insertToCategoryPromise = async () => {
    switch (category) {
      case 'FLIGHT':
        return injector.get(BusinessTripFlightsExpensesProvider).insertBusinessTripFlightsExpense({
          id: businessTripExpenseId,
        });
      case 'ACCOMMODATION':
        return injector
          .get(BusinessTripAccommodationsExpensesProvider)
          .insertBusinessTripAccommodationsExpense({
            id: businessTripExpenseId,
          });
      case 'TRAVEL_AND_SUBSISTENCE':
        return injector
          .get(BusinessTripTravelAndSubsistenceExpensesProvider)
          .insertBusinessTripTravelAndSubsistenceExpense({ id: businessTripExpenseId });
      case 'OTHER':
        return injector.get(BusinessTripOtherExpensesProvider).insertBusinessTripOtherExpense({
          id: businessTripExpenseId,
        });
      case 'CAR_RENTAL':
        return injector
          .get(BusinessTripCarRentalExpensesProvider)
          .insertBusinessTripCarRentalExpense({
            id: businessTripExpenseId,
            days: 0,
            isFuelExpense: false,
          });
      default:
        throw new GraphQLError(`Invalid category ${category}`);
    }
  };
  await Promise.all([updateTransactionMatchPromise, insertToCategoryPromise()]);
};

/**
 * The fields of an employee payment that `business_trips_employee_payments` requires: its date,
 * amount, currency and employee are NOT NULL. Check them before anything is written, so a missing
 * one fails the mutation with this error, not with a database error after the expense and its
 * charge were already created.
 */
export function requireEmployeePaymentFields(fields: {
  date?: TimelessDateString | null;
  valueDate?: TimelessDateString | null;
  amount?: number | null;
  currency?: Currency | null;
  employeeBusinessId?: string | null;
}) {
  const { date, amount, currency, employeeBusinessId } = fields;
  if (date == null || amount == null || currency == null || employeeBusinessId == null) {
    const missing = Object.entries({ date, amount, currency, employeeBusinessId })
      .filter(([, value]) => value == null)
      .map(([name]) => name);
    throw new GraphQLError(`An expense an employee paid needs ${missing.join(', ')}`);
  }
  return { date, valueDate: fields.valueDate ?? null, amount, currency, employeeBusinessId };
}

export async function createTravelAndSubsistenceExpense(
  context: GraphQLModules.Context,
  fields: AddBusinessTripTravelAndSubsistenceExpenseInput,
): Promise<string> {
  const { injector } = context;
  const adminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const { businessTripTagId } = adminContext.businessTrips;
  const payment = requireEmployeePaymentFields(fields);
  try {
    const coreExpensePromise = injector
      .get(BusinessTripExpensesProvider)
      .insertBusinessTripExpense({
        businessTripId: fields.businessTripId,
        category: 'TRAVEL_AND_SUBSISTENCE',
      })
      .then(res => res[0]);

    const chargeGenerationPromise = generateChargeForEmployeePayment(
      injector,
      fields.businessTripId,
      fields.expenseType ?? undefined,
    );

    const [coreExpense, chargeId] = await Promise.all([
      coreExpensePromise,
      chargeGenerationPromise,
    ]);

    const [charge] = await Promise.all([
      injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId),
      injector
        .get(BusinessTripTravelAndSubsistenceExpensesProvider)
        .insertBusinessTripTravelAndSubsistenceExpense({
          id: coreExpense.id,
          expenseType: fields.expenseType,
        }),
      injector.get(BusinessTripEmployeePaymentsProvider).insertBusinessTripEmployeePayment({
        businessTripExpenseId: coreExpense.id,
        chargeId,
        ...payment,
      }),
      businessTripTagId
        ? injector.get(ChargeTagsProvider).insertChargeTag({ chargeId, tagId: businessTripTagId })
        : Promise.resolve(),
    ]);

    if (!charge) {
      throw new GraphQLError('Failed to generate charge for employee payment');
    }

    // generate ledger records
    await generateLedgerRecordsForBusinessTrip(
      charge,
      { insertLedgerRecordsIfNotExists: true },
      context,
      {} as GraphQLResolveInfo,
    );

    return coreExpense.id;
  } catch (e) {
    console.error(`Error adding new business trip travel & subsistence expense`, e);
    throw new GraphQLError('Error adding new business trip travel & subsistence expense');
  }
}
