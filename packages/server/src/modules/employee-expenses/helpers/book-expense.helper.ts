import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { deleteTripExpense } from '../../business-trips/helpers/business-trips-expenses.helper.js';
import { insertCategoryDetails } from '../../business-trips/helpers/trip-expense-category.helper.js';
import { BusinessTripEmployeePaymentsProvider } from '../../business-trips/providers/business-trips-employee-payments.provider.js';
import { BusinessTripExpensesProvider } from '../../business-trips/providers/business-trips-expenses.provider.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import { deleteCharges } from '../../charges/helpers/delete-charges.helper.js';
import { chargesEmptiedByMove } from '../../charges/helpers/delete-empty-charges.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { DiscussionsProvider } from '../../discussions/providers/discussions.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import type { IGetDocumentsByIdsResult, IUpdateDocumentParams } from '../../documents/types.js';
import { UnbalancedBusinessesProvider } from '../../ledger/providers/unbalanced-businesses.provider.js';
import { SalaryReimbursementsProvider } from '../../payroll/providers/salary-reimbursements.provider.js';
import { ChargeTagsProvider } from '../../tags/providers/charge-tags.provider.js';
import {
  EmployeeExpensesProvider,
  type EmployeeExpenseRow,
} from '../providers/employee-expenses.provider.js';
import { ExpenseEmployeesProvider } from '../providers/expense-employees.provider.js';
import type { ExpenseTypeRow } from '../providers/expense-types.provider.js';
import { expenseTitle } from './expense-rules.helper.js';

/** The number of the invoice an expense is booked with; the end of its id tells expenses apart. */
function expenseInvoiceNumber(expenseId: string): string {
  return `EXP-${expenseId.slice(-8).toUpperCase()}`;
}

/** Throws when the books are closed for the day of the expense. */
export function assertBooksOpen(
  expense: Pick<EmployeeExpenseRow, 'date'>,
  ledgerLock: TimelessDateString | null | undefined,
) {
  if (ledgerLock && expense.date <= ledgerLock) {
    throw new GraphQLError(
      `The books are closed up to ${ledgerLock}, so an expense of ${expense.date} cannot be booked or taken back`,
      { extensions: { code: 'LEDGER_LOCK_ERROR' } },
    );
  }
}

/** Throws when the books are closed for the day of the expense, or have no place for it. */
export function assertCanBook(
  expense: Pick<EmployeeExpenseRow, 'date' | 'business_trip_id'>,
  books: {
    ledgerLock: TimelessDateString | null | undefined;
    tripTaxCategoryId: string | null;
  },
) {
  assertBooksOpen(expense, books.ledgerLock);
  if (expense.business_trip_id && !books.tripTaxCategoryId) {
    throw new GraphQLError(
      'Set the tax category of business trips in the settings of the business before approving expenses of a trip',
      { extensions: { code: 'BUSINESS_TRIP_TAX_CATEGORY_MISSING' } },
    );
  }
}

/**
 * Throws when the employee was taken off the trip after they entered the expense: the trip would
 * have a cost of somebody who was not there, with no days to work out its ceiling from. Otherwise
 * they stay on it until the transaction of `client` ends.
 */
export async function assertStillTravels(
  injector: Injector,
  expense: EmployeeExpenseRow,
  client: PoolClient,
) {
  const { employee_id: employeeId, business_trip_id: tripId } = expense;
  if (!tripId) {
    return;
  }
  const employees = injector.get(ExpenseEmployeesProvider);
  if (!(await employees.holdTraveller({ employeeId, tripId }, client))) {
    throw new GraphQLError(
      `${expense.employee_name} does not travel on ${expense.trip_name} any more: add them to the trip again, or take the expense off it, before you approve the expense`,
      { extensions: { code: 'NOT_A_TRAVELLER' } },
    );
  }
}

/** What an expense was booked with */
export type BookedExpense = { chargeId: string; invoiceId: string; tripExpenseId: string | null };

type OwedExpense = Pick<EmployeeExpenseRow, 'owner_id' | 'employee_id'>;

/**
 * The employees may stay owed on the charge of their expenses until they are paid back, which may
 * happen on another charge, or in another system.
 */
async function letStayOwed(
  injector: Injector,
  chargeId: string,
  expenses: readonly OwedExpense[],
): Promise<void> {
  await injector.get(UnbalancedBusinessesProvider).insertChargeUnbalancedBusinesses({
    unbalancedBusinesses: expenses.map(expense => ({
      chargeId,
      businessId: expense.employee_id,
      ownerId: expense.owner_id,
      remark: 'Owed to the employee until the expense is paid back',
    })),
  });
}

/**
 * Books an expense an employee paid, inside the transaction of `client`: a charge with an invoice
 * from the employee to the business that carries the receipt. An expense of a trip also becomes an
 * expense of the trip that the employee paid, on a business trip charge, the way the trip screen
 * adds one; an expense of the office is booked to the tax category of its type.
 *
 * The caller locked the expense and checked that it may be booked (`assertCanBook`).
 */
export async function bookExpense(
  injector: Injector,
  {
    expense,
    type,
    invoiceNumber = expenseInvoiceNumber(expense.id),
    remarks,
  }: {
    expense: EmployeeExpenseRow;
    type: Pick<ExpenseTypeRow, 'name' | 'trip_category' | 'tax_category_id'>;
    invoiceNumber?: string;
    remarks: string;
  },
  client: PoolClient,
): Promise<BookedExpense> {
  const { businessTrips } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const {
    owner_id: ownerId,
    employee_id: employeeId,
    business_trip_id: tripId,
    date,
    currency,
  } = expense;
  const title = expenseTitle(type.name, expense);
  const amount = Number(expense.amount);
  const vat = Number(expense.vat_amount ?? 0);

  let tripExpenseId: string | null = null;
  if (tripId) {
    const category = type.trip_category ?? 'OTHER';
    const [tripExpense] = await injector
      .get(BusinessTripExpensesProvider)
      .insertBusinessTripExpense({ businessTripId: tripId, category });
    if (!tripExpense) {
      throw new Error(`Failed to add expense ${expense.id} to its business trip`);
    }
    tripExpenseId = tripExpense.id;
    await insertCategoryDetails(
      injector,
      { id: tripExpense.id, businessTripId: tripId },
      category,
      {
        attendeeIds: [employeeId],
        date,
        title,
        flightClass: expense.flight_class,
        businessClassPriceUsd: expense.business_class_price_usd,
        nights: expense.nights,
        rentalDays: expense.rental_days,
        isFuel: expense.is_fuel,
      },
    );
  }

  const charge = await injector.get(ChargesProvider).generateCharge(
    {
      ownerId,
      taxCategoryId: tripId ? businessTrips.businessTripTaxCategoryId : type.tax_category_id,
      userDescription: title,
      type: tripId ? 'BUSINESS_TRIP' : null,
      // an expense with no VAT to deduct is complete as it is
      optionalVAT: vat === 0,
    },
    client,
  );
  if (!charge) {
    throw new Error(`Failed to create a charge for expense ${expense.id}`);
  }

  if (tripId && tripExpenseId) {
    await injector.get(BusinessTripsProvider).linkChargeToBusinessTrip(charge.id, tripId);
    await injector.get(BusinessTripEmployeePaymentsProvider).insertBusinessTripEmployeePayment({
      businessTripExpenseId: tripExpenseId,
      chargeId: charge.id,
      date,
      valueDate: date,
      amount,
      currency,
      employeeBusinessId: employeeId,
    });
    if (businessTrips.businessTripTagId) {
      await injector
        .get(ChargeTagsProvider)
        .insertChargeTag({ chargeId: charge.id, tagId: businessTrips.businessTripTagId }, client);
    }
  } else {
    // the ledger of a trip knows this by itself
    await letStayOwed(injector, charge.id, [expense]);
  }

  const [invoice] = await injector.get(DocumentsProvider).insertDocuments(
    {
      documents: [
        {
          fileId: expense.receipt_file_id,
          image: expense.receipt_image_url,
          file: expense.receipt_file_url,
          // money back to the employee less than what was paid is a credit
          documentType: amount < 0 ? 'CREDIT_INVOICE' : 'INVOICE',
          serialNumber: invoiceNumber,
          date,
          amount: Math.abs(amount),
          currencyCode: currency,
          vat: Math.abs(vat),
          chargeId: charge.id,
          vatReportDateOverride: null,
          noVatAmount: null,
          creditorId: amount < 0 ? ownerId : employeeId,
          debtorId: amount < 0 ? employeeId : ownerId,
          allocationNumber: null,
          exchangeRateOverride: null,
          fileHash: null,
          description: title,
          remarks,
          ownerId,
        },
      ],
    },
    client,
  );
  if (!invoice) {
    throw new Error(`Failed to create an invoice for expense ${expense.id}`);
  }
  if (vat !== 0) {
    await injector.get(ExpenseEmployeesProvider).reportAsPettyCash({ ownerId, employeeId }, client);
  }
  return { chargeId: charge.id, invoiceId: invoice.id, tripExpenseId };
}

/**
 * Refuses to take an expense off its charge once a salary refunded any of it: what the salary paid
 * is kept with the charge.
 */
async function assertNotRefundedBySalary(
  injector: Injector,
  { charge_id: chargeId, employee_id: employeeId }: { charge_id: string; employee_id: string },
  client: PoolClient,
): Promise<void> {
  if (
    await injector.get(SalaryReimbursementsProvider).isRefunded({ chargeId, employeeId }, client)
  ) {
    throw new GraphQLError(
      'A salary already paid this expense back, at least in part: take the refund off the salary before you move the expense or take back its approval',
      { extensions: { code: 'EMPLOYEE_EXPENSE_IN_USE' } },
    );
  }
}

/**
 * Deletes what `bookExpense` created, inside the transaction of `client`. Refused when somebody
 * added to it since: another document, a bank transaction or a second expense would lose their
 * place in the books, and so would the refund of a salary, and a discussion would be lost.
 */
export async function unbookExpense(
  injector: Injector,
  expense: EmployeeExpenseRow,
  client: PoolClient,
): Promise<void> {
  const { charge_id: chargeId, invoice_id: invoiceId, trip_expense_id: tripExpenseId } = expense;
  if (chargeId) {
    await assertNotRefundedBySalary(injector, { ...expense, charge_id: chargeId }, client);
  }
  const [emptied, discussions] = await Promise.all([
    chargesEmptiedByMove(
      [chargeId],
      { documentIds: [invoiceId], employeePaymentIds: [tripExpenseId] },
      injector,
    ),
    invoiceId
      ? injector.get(DiscussionsProvider).getDiscussionsByDocumentIdLoader.load(invoiceId)
      : [],
  ]);
  if ((chargeId && emptied.length === 0) || discussions.length > 0) {
    throw new GraphQLError(
      'The charge of this expense also holds other records or a discussion, so its approval cannot be taken back here',
      { extensions: { code: 'EXPENSE_CHARGE_IN_USE' } },
    );
  }
  if (tripExpenseId) {
    await deleteTripExpense(injector, tripExpenseId);
  }
  if (invoiceId) {
    await injector.get(DocumentsProvider).deleteDocument({ documentId: invoiceId }, client);
  }
  if (chargeId) {
    await deleteCharges([chargeId], injector);
  }
}

/**
 * Expenses that moved to another charge are booked there as they were on their former one: on its
 * trip, or with the tax category of their type. A charge that already has a tax category or a type
 * keeps them. Call it in the transaction that moves the expenses, while the former charge exists.
 */
export async function bookMovedExpenses(
  injector: Injector,
  {
    expenses,
    chargeId,
    formerChargeId,
  }: { expenses: readonly OwedExpense[]; chargeId: string; formerChargeId: string },
  client: PoolClient,
): Promise<void> {
  if (expenses.length === 0) {
    return;
  }
  await letStayOwed(injector, chargeId, expenses);
  const like = { chargeId, exampleChargeId: formerChargeId };
  if (!(await injector.get(ChargesProvider).classifyChargeLike(like, client))) {
    return;
  }
  const isOnTrip = await injector.get(BusinessTripsProvider).linkChargeToTripOfCharge(like, client);
  const { businessTrips } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  if (isOnTrip && businessTrips.businessTripTagId) {
    await injector
      .get(ChargeTagsProvider)
      .insertChargeTag({ chargeId, tagId: businessTrips.businessTripTagId }, client);
  }
}

/**
 * An expense goes along when its invoice is moved to another charge, such as that of the bank
 * transfer that paid it back. So does the payment its trip knows of: left behind, the ledger of the
 * former charge would book the cost from the payment, and that of the new one from the invoice.
 * Call it in the transaction that moves a document, for any document.
 */
export async function followMovedInvoice(
  injector: Injector,
  { documentId, chargeId }: { documentId: string; chargeId: string },
  client: PoolClient,
): Promise<void> {
  const expenses = injector.get(EmployeeExpensesProvider);
  const expense = await expenses.getExpenseOfInvoice(documentId, client);
  if (!expense) {
    return;
  }
  await assertNotRefundedBySalary(injector, expense, client);
  await expenses.followInvoice({ invoiceId: documentId, chargeId }, client);
  if (expense.trip_expense_id) {
    await injector.get(BusinessTripEmployeePaymentsProvider).updateBusinessTripEmployeePayment({
      businessTripExpenseId: expense.trip_expense_id,
      chargeId,
    });
  }
  await bookMovedExpenses(
    injector,
    { expenses: [expense], chargeId, formerChargeId: expense.charge_id },
    client,
  );
}

/** What an invoice says that the expense it was booked from says too */
type SharedWithInvoice = Pick<
  IUpdateDocumentParams,
  'totalAmount' | 'currencyCode' | 'vatAmount' | 'date' | 'type' | 'creditorId' | 'debtorId'
>;

/**
 * Refuses to change what the invoice of an approved expense says about it: the books would hold
 * something else than what the employee is owed, and than what NetSuite was told. A field that is
 * not given, or given as it is, is no change.
 */
export function assertKeepsExpense(
  invoice: IGetDocumentsByIdsResult,
  changes: SharedWithInvoice,
): void {
  const isAnother = <T>(change: T | null | undefined, stored: T | null) =>
    change != null && change !== stored;
  // the screens show the amounts of a credit without their sign, or with the other one
  const isAnotherAmount = (change: number | null | void, stored: number | null) =>
    change != null && Math.abs(Math.abs(Number(change)) - Math.abs(stored ?? 0)) > 0.005;
  if (
    isAnotherAmount(changes.totalAmount, invoice.total_amount) ||
    isAnotherAmount(changes.vatAmount, invoice.vat_amount) ||
    isAnother(changes.currencyCode, invoice.currency_code) ||
    isAnother(changes.date, invoice.date) ||
    isAnother(changes.type, invoice.type) ||
    isAnother(changes.creditorId, invoice.creditor_id) ||
    isAnother(changes.debtorId, invoice.debtor_id)
  ) {
    throw new GraphQLError(
      'This invoice was booked from Employee expenses, so its amount, VAT, date, type and sides cannot be changed here: take back the approval of the expense there',
      { extensions: { code: 'EMPLOYEE_EXPENSE_IN_USE' } },
    );
  }
}

/** Refuses to delete the invoice of an approved expense: the cost would leave the books with it. */
export async function assertNotInvoiceOfExpense(injector: Injector, documentId: string) {
  if (await injector.get(EmployeeExpensesProvider).getExpenseOfInvoice(documentId)) {
    throw new GraphQLError(
      'This invoice was booked from Employee expenses, so it cannot be deleted here: take back the approval of the expense there',
      { extensions: { code: 'EMPLOYEE_EXPENSE_IN_USE' } },
    );
  }
}
