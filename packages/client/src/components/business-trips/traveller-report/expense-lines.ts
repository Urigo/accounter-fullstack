import { BusinessTripExpenseCategories, type Currency } from '../../../gql/schema-types.js';
import {
  daysLabel,
  flightClassLabel,
  isRefund,
  nightsLabel,
  schoolMonthsLabel,
} from '../../../helpers/business-trips.js';
import { inOneLine, t } from '../../../i18n/index.js';

type Money = { readonly raw: number; readonly currency: Currency };

type Expense = {
  readonly id: string;
  readonly date?: string | null;
  /** The whole expense in dollars: negative, unless money came back */
  readonly amount?: Money | null;
  /** What was paid, in its own currency and without a sign */
  readonly paidAmount?: Money | null;
  readonly payedByEmployee?: boolean | null;
  readonly employee?: { readonly name: string } | null;
  readonly companyCost?: {
    readonly supplier?: string | null;
    readonly reference?: string | null;
  } | null;
  readonly shares: ReadonlyArray<{
    readonly attendee: { readonly id: string };
    readonly portion: number;
  }>;
};

export type TripExpenses = {
  readonly flightExpenses: ReadonlyArray<
    Expense & { readonly path?: readonly string[] | null; readonly class?: string | null }
  >;
  readonly accommodationExpenses: ReadonlyArray<
    Expense & {
      readonly country?: { readonly name: string } | null;
      readonly attendeesStay: ReadonlyArray<{
        readonly attendee: { readonly id: string };
        readonly nightsCount: number;
      }>;
    }
  >;
  readonly travelAndSubsistenceExpenses: ReadonlyArray<
    Expense & { readonly expenseType?: string | null }
  >;
  readonly carRentalExpenses: ReadonlyArray<
    Expense & { readonly days: number; readonly isFuelExpense: boolean }
  >;
  readonly otherExpenses: ReadonlyArray<
    Expense & {
      readonly description?: string | null;
      readonly educationChildMonths?: number | null;
    }
  >;
};

/** One expense of a trip, as the report of one traveller lists it */
export type ExpenseLine = {
  id: string;
  date: string | null;
  category: BusinessTripExpenseCategories;
  details: string;
  /** Empty when nobody is recorded */
  paidBy: string;
  /** Below 0 when money came back, as the cost is */
  paid: Money | null;
  /** The traveller's part of the expense, from 0 to 1 */
  portion: number;
  /** What it cost for this traveller, in dollars; null when it cannot be told */
  cost: Money | null;
};

/** What the trip's expenses were for one traveller, by date: only those they carry a part of. */
export function expenseLines(trip: TripExpenses, travellerId: string): ExpenseLine[] {
  const line = (
    category: BusinessTripExpenseCategories,
    expense: Expense,
    details: string,
  ): ExpenseLine[] => {
    const portion = expense.shares.find(({ attendee }) => attendee.id === travellerId)?.portion;
    if (!portion) {
      return [];
    }
    const { amount, paidAmount, companyCost } = expense;
    return [
      {
        id: expense.id,
        date: expense.date ?? null,
        category,
        details,
        paidBy: expense.payedByEmployee
          ? (expense.employee?.name ?? '')
          : inOneLine([t('The company'), companyCost?.supplier, companyCost?.reference]),
        paid:
          paidAmount && isRefund(amount)
            ? { ...paidAmount, raw: -paidAmount.raw }
            : (paidAmount ?? null),
        portion,
        cost: amount ? { raw: -amount.raw * portion || 0, currency: amount.currency } : null,
      },
    ];
  };

  return [
    ...trip.flightExpenses.flatMap(expense =>
      line(
        BusinessTripExpenseCategories.Flight,
        expense,
        inOneLine([expense.path?.join(' – '), flightClassLabel(expense.class)]),
      ),
    ),
    ...trip.accommodationExpenses.flatMap(expense => {
      const nights = expense.attendeesStay
        .filter(({ attendee }) => attendee.id === travellerId)
        .reduce((sum, stay) => sum + stay.nightsCount, 0);
      return line(
        BusinessTripExpenseCategories.Accommodation,
        expense,
        inOneLine([expense.country?.name, nights ? nightsLabel(nights) : null]),
      );
    }),
    ...trip.travelAndSubsistenceExpenses.flatMap(expense =>
      line(BusinessTripExpenseCategories.TravelAndSubsistence, expense, expense.expenseType ?? ''),
    ),
    ...trip.carRentalExpenses.flatMap(expense =>
      line(
        BusinessTripExpenseCategories.CarRental,
        expense,
        expense.isFuelExpense ? t('Fuel') : daysLabel(expense.days),
      ),
    ),
    ...trip.otherExpenses.flatMap(expense =>
      line(
        BusinessTripExpenseCategories.Other,
        expense,
        inOneLine([
          expense.description,
          expense.educationChildMonths == null
            ? null
            : schoolMonthsLabel(expense.educationChildMonths),
        ]),
      ),
    ),
  ].toSorted((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
}

/** How many days there are from one date until another, both included */
export function daysBetween(from: string, until: string): number {
  return Math.round((Date.parse(until) - Date.parse(from)) / 86_400_000) + 1;
}
