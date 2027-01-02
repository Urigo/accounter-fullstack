import { GraphQLError } from 'graphql';
import type { TimelessDateString } from '../../../shared/types/index.js';

export type EmployeeExpenseStatus = 'DRAFT' | 'SUBMITTED' | 'REJECTED' | 'APPROVED' | 'PAID';
export type ExpenseScope = 'LOCAL' | 'TRIP' | 'BOTH';
export type TripCategory =
  'ACCOMMODATION' | 'FLIGHT' | 'TRAVEL_AND_SUBSISTENCE' | 'CAR_RENTAL' | 'OTHER';

function badInput(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

function wrongStatus(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'EXPENSE_STATUS' } });
}

/** What an expense was, in one line: its type, who was paid and what for. */
export function expenseTitle(
  typeName: string,
  { merchant, description }: { merchant: string | null; description: string | null },
): string {
  return [typeName, merchant, description]
    .map(part => part?.trim())
    .filter(Boolean)
    .join(', ');
}

/** The parts of an expense that decide who may do what with it. */
export type ExpenseState = {
  current_status: EmployeeExpenseStatus;
  source: 'ACCOUNTER' | 'NETSUITE';
  manager_id: string | null;
  manager_decided_at: Date | null;
};

/** Whether the employee's manager still has to approve the expense before the bookkeeper. */
export function waitsForManager(expense: ExpenseState): boolean {
  return (
    expense.current_status === 'SUBMITTED' && !!expense.manager_id && !expense.manager_decided_at
  );
}

/**
 * Throws unless the expense can still be changed, deleted or sent. `byEmployee`: once the manager
 * approved it, it is not the employee's to change any more, or the approval would be of something
 * else.
 */
export function assertCanChange(expense: ExpenseState, { byEmployee }: { byEmployee: boolean }) {
  if (expense.source === 'NETSUITE') {
    throw wrongStatus('This expense was entered in NetSuite, so it can only be changed there');
  }
  if (expense.current_status === 'APPROVED' || expense.current_status === 'PAID') {
    throw wrongStatus('This expense is already approved, so it cannot be changed');
  }
  if (byEmployee && expense.current_status === 'SUBMITTED' && expense.manager_decided_at) {
    throw wrongStatus(
      'Your manager already approved this expense, so ask for it to be sent back to you first',
    );
  }
}

export function assertCanSubmit(expense: ExpenseState) {
  assertCanChange(expense, { byEmployee: true });
  if (expense.current_status === 'SUBMITTED') {
    throw wrongStatus('This expense was already sent for approval');
  }
}

/** Throws unless a decision about the expense is still open. */
export function assertWaitsForApproval(expense: ExpenseState) {
  if (expense.current_status !== 'SUBMITTED') {
    throw wrongStatus('This expense does not wait for approval');
  }
}

/**
 * Throws unless the bookkeeper may approve the expense now. The manager comes first, but the
 * business owner is above every manager and may go ahead without them.
 */
export function assertCanApprove(expense: ExpenseState, caller: { isOwner: boolean }) {
  assertWaitsForApproval(expense);
  if (waitsForManager(expense) && !caller.isOwner) {
    throw wrongStatus('This expense waits for the approval of the manager of the employee');
  }
}

/**
 * Throws unless the expense still is what the approver read at `readAt`. The employee can correct it
 * until it is approved, and an approval must not be of an amount that nobody looked at.
 */
export function assertAsRead(
  expense: { employee_name: string; date: TimelessDateString; updated_at: Date },
  readAt: Date | undefined,
) {
  if (expense.updated_at.getTime() !== readAt?.getTime()) {
    throw new GraphQLError(
      `The expense of ${expense.employee_name} from ${expense.date} changed after you read it, so nothing was approved: look at it again first`,
      { extensions: { code: 'EXPENSE_CHANGED' } },
    );
  }
}

/** The details of an expense, whether they come from the API or from NetSuite. */
export type ExpenseDetails = {
  date: TimelessDateString;
  amount: number;
  currency: string;
  vat: number | null;
  businessTripId: string | null;
  nights: number | null;
  flightClass: string | null;
  businessClassPriceUsd: number | null;
  rentalDays: number | null;
  isFuel: boolean;
};

export type ExpenseTypeRules = {
  scope: ExpenseScope;
  tripCategory: TripCategory | null;
  needsReceipt: boolean;
};

/** Throws when the details cannot be right, whoever enters them and however unfinished. */
export function assertValidDetails(
  details: ExpenseDetails,
  type: ExpenseTypeRules,
  { localCurrency, today }: { localCurrency: string; today: TimelessDateString },
) {
  if (!Number.isFinite(details.amount) || details.amount <= 0) {
    throw badInput('The amount of an expense must be above 0');
  }
  if (details.date > today) {
    throw badInput('An expense cannot be dated in the future');
  }
  if (details.vat != null && details.vat !== 0) {
    if (details.currency !== localCurrency) {
      throw badInput('Only an expense in the local currency can have VAT to deduct');
    }
    if (details.vat < 0 || details.vat >= details.amount) {
      throw badInput('The VAT of an expense must be below its amount');
    }
  }
  if (details.businessTripId && type.scope === 'LOCAL') {
    throw badInput('This type of expense is only for the office, so it cannot be on a trip');
  }
  if (!details.businessTripId && type.scope === 'TRIP') {
    throw badInput('This type of expense is only for a business trip, so choose the trip');
  }
  if (details.nights != null && details.nights < 1) {
    throw badInput('A hotel bill covers one night at least');
  }
  if (details.rentalDays != null && details.rentalDays < 0) {
    throw badInput('The days of a car rental cannot be negative');
  }
  if (details.businessClassPriceUsd != null && details.businessClassPriceUsd <= 0) {
    throw badInput('The price of a business class ticket must be above 0');
  }
}

/** Throws when something is missing that whoever approves the expense needs. */
export function assertComplete(
  details: ExpenseDetails & { hasReceipt: boolean },
  type: ExpenseTypeRules,
) {
  if (type.needsReceipt && !details.hasReceipt) {
    throw badInput('Attach the receipt before you send this expense');
  }
  if (!details.businessTripId) {
    return;
  }
  if (type.tripCategory === 'ACCOMMODATION' && !details.nights) {
    throw badInput('Enter how many nights the hotel bill covers');
  }
  if (type.tripCategory === 'FLIGHT' && !details.flightClass) {
    throw badInput('Choose the class of the flight');
  }
  if (type.tripCategory === 'CAR_RENTAL' && !details.isFuel && !details.rentalDays) {
    throw badInput('Enter for how many days the car was rented');
  }
}

/** Two-digit parts of a date, day first: 2026-05-01 is 010526. */
function shortDate(date: TimelessDateString): string {
  const [year, month, day] = date.split('-');
  return `${day}${month}${year!.slice(-2)}`;
}

/**
 * The name of a trip a traveller opens: first name, first letter of the surname and the day of
 * departure (`DanaL010526`). A name that is taken gets a number.
 */
export function tripName(params: {
  firstName: string | null;
  lastName: string | null;
  fullName: string;
  fromDate: TimelessDateString;
  taken: ReadonlySet<string>;
}): string {
  const [first = '', ...rest] = params.fullName.trim().split(/\s+/);
  const firstName = params.firstName?.trim() || first;
  const lastName = params.lastName?.trim() || rest.join(' ');
  const [initial = ''] = [...lastName];
  const base = `${firstName.replaceAll(/\s+/g, '')}${initial.toUpperCase()}${shortDate(params.fromDate)}`;
  let name = base;
  for (let number = 2; params.taken.has(name); number += 1) {
    name = `${base}-${number}`;
  }
  return name;
}

/** Older receipts have an address of their own; the newer ones are on the list of files. */
export function hasReceipt(expense: {
  receipt_file_id: string | null;
  receipt_file_url: string | null;
}): boolean {
  return !!(expense.receipt_file_id ?? expense.receipt_file_url);
}
