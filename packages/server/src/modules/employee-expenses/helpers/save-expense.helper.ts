import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { EmployeeExpenseInput } from '../../../__generated__/types.js';
import { todayTimelessDate } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { CloudinaryProvider, discardUploadsOnFailure } from '../../app-providers/cloudinary.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  EmployeeExpensesProvider,
  type EmployeeExpenseRow,
} from '../providers/employee-expenses.provider.js';
import { ExpenseEmployeesProvider } from '../providers/expense-employees.provider.js';
import { ExpenseTypesProvider, type ExpenseTypeRow } from '../providers/expense-types.provider.js';
import { assertOwnExpenses } from './callers.helper.js';
import {
  assertCanChange,
  assertComplete,
  assertValidDetails,
  type ExpenseDetails,
  type ExpenseScope,
  type ExpenseTypeRules,
} from './expense-rules.helper.js';
import { storeReceipt } from './receipts.helper.js';

const textOrNull = (value: string | null | undefined) => value?.trim() || null;

export function rulesOfType(
  type: Pick<ExpenseTypeRow, 'scope' | 'trip_category' | 'needs_receipt'>,
): ExpenseTypeRules {
  return {
    scope: type.scope as ExpenseScope,
    tripCategory: type.trip_category,
    needsReceipt: type.needs_receipt,
  };
}

/** The details of an expense as entered, without those that its type has no use for. */
export function detailsOfInput(
  input: EmployeeExpenseInput,
  tripCategory: ExpenseTypeRow['trip_category'],
): ExpenseDetails {
  const category = input.businessTripId ? tripCategory : null;
  const isFirstClass = category === 'FLIGHT' && input.flightClass === 'FIRST_CLASS';
  return {
    date: input.date,
    amount: input.amount.raw,
    currency: input.amount.currency,
    vat: input.vat || null,
    businessTripId: input.businessTripId ?? null,
    nights: category === 'ACCOMMODATION' ? (input.nights ?? null) : null,
    flightClass: category === 'FLIGHT' ? (input.flightClass ?? null) : null,
    businessClassPriceUsd: isFirstClass ? (input.businessClassPriceUsd ?? null) : null,
    rentalDays: category === 'CAR_RENTAL' && !input.isFuel ? (input.rentalDays ?? null) : null,
    isFuel: category === 'CAR_RENTAL' && !!input.isFuel,
  };
}

/** The details of a stored expense, to check it again before it moves on. */
export function detailsOfRow(expense: EmployeeExpenseRow): ExpenseDetails & {
  hasReceipt: boolean;
} {
  return {
    date: expense.date,
    amount: Number(expense.amount),
    currency: expense.currency,
    vat: expense.vat_amount === null ? null : Number(expense.vat_amount),
    businessTripId: expense.business_trip_id,
    nights: expense.nights,
    flightClass: expense.flight_class,
    businessClassPriceUsd:
      expense.business_class_price_usd === null ? null : Number(expense.business_class_price_usd),
    rentalDays: expense.rental_days,
    isFuel: expense.is_fuel,
    hasReceipt: !!expense.receipt_file_url,
  };
}

/** A type an expense may have: one of the business that is offered, or the one it already has. */
async function requireType(
  injector: Injector,
  ownerId: string,
  typeId: string,
  currentTypeId: string | undefined,
): Promise<ExpenseTypeRow> {
  const type = await injector.get(ExpenseTypesProvider).typeByIdLoader.load(typeId);
  if (!type || type.owner_id !== ownerId || (!type.is_active && type.id !== currentTypeId)) {
    throw new GraphQLError('Choose one of the expense types of the business', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
  return type;
}

/**
 * Saves an expense of an employee, as a draft or sent for approval. `byEmployee`: entered by the
 * employee, who needs a receipt where its type asks for one, and whose change takes back an earlier
 * approval. A bookkeeper may do without the receipt, and correct what a manager approved.
 */
export async function saveExpense(
  injector: Injector,
  params: {
    ownerId: string;
    employeeId: string;
    userId: string | null;
    input: EmployeeExpenseInput;
    receipt: File | Blob | null;
    submit: boolean;
    byEmployee: boolean;
  },
): Promise<EmployeeExpenseRow> {
  const { ownerId, employeeId, userId, input, receipt, submit, byEmployee } = params;
  const expenses = injector.get(EmployeeExpensesProvider);

  // Everything that can refuse the expense comes before the receipt is stored.
  const current = input.id ? await expenses.requireExpense(ownerId, input.id) : null;
  if (current) {
    assertOwnExpenses([current], employeeId);
    assertCanChange(current, { byEmployee });
  }
  const type = await requireType(injector, ownerId, input.typeId, current?.type_id);
  const rules = rulesOfType(type);
  const details = detailsOfInput(input, type.trip_category);
  const { defaultLocalCurrency } = await injector
    .get(AdminContextProvider)
    .getVerifiedAdminContext();
  assertValidDetails(details, rules, {
    localCurrency: defaultLocalCurrency,
    today: todayTimelessDate(),
  });
  if (details.businessTripId) {
    const trip = await injector
      .get(ExpenseEmployeesProvider)
      .getTrip({ ownerId, employeeId, tripId: details.businessTripId });
    if (!trip) {
      throw new GraphQLError('This employee does not travel on the trip of the expense', {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }
  }
  if (submit) {
    assertComplete(
      { ...details, hasReceipt: !!receipt || !!current?.receipt_file_url },
      { ...rules, needsReceipt: rules.needsReceipt && byEmployee },
    );
  }

  const stored = receipt ? await storeReceipt(injector, receipt, ownerId) : null;

  // The receipt is already stored: if saving the expense fails, it is deleted with the rows
  return discardUploadsOnFailure(injector.get(CloudinaryProvider), [stored?.upload], () =>
    injector.get(TenantAwareDBClient).transaction(async client => {
      const fields = {
        ownerId,
        businessTripId: details.businessTripId,
        typeId: type.id,
        date: details.date,
        amount: details.amount,
        currency: input.amount.currency,
        vatAmount: details.vat,
        merchant: textOrNull(input.merchant),
        description: textOrNull(input.description),
        nights: details.nights,
        flightClass: input.flightClass && details.flightClass ? input.flightClass : null,
        businessClassPriceUsd: details.businessClassPriceUsd,
        rentalDays: details.rentalDays,
        isFuel: details.isFuel,
        receiptFileUrl: stored?.fileUrl ?? null,
        receiptImageUrl: stored?.imageUrl ?? null,
        receiptHash: stored?.hash ?? null,
        status: submit ? 'SUBMITTED' : 'DRAFT',
        submittedBy: submit ? userId : null,
        submittedAt: submit ? new Date() : null,
      };
      if (!current) {
        const id = await expenses.insertExpense(
          { ...fields, employeeId, source: 'ACCOUNTER', taxCodeId: null, netSuiteDocumentId: null },
          client,
        );
        return expenses.requireExpense(ownerId, id, client);
      }
      // Somebody may have approved it while the receipt was on its way.
      const [locked] = await expenses.lockExpenses(ownerId, [current.id], client);
      assertCanChange(locked!, { byEmployee });
      await expenses.updateExpense(
        { ...fields, id: current.id, keepManagerApproval: !byEmployee },
        client,
      );
      return expenses.requireExpense(ownerId, current.id, client);
    }),
  );
}
