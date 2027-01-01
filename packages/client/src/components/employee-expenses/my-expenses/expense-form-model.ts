import { z } from 'zod';
import {
  BusinessTripExpenseCategories,
  Currency,
  EmployeeExpenseScope,
  FlightClass,
  type EmployeeExpenseInput,
} from '../../../gql/schema-types.js';
import { formatTimelessDateString, type TimelessDateString } from '../../../helpers/dates.js';
import { t } from '../../../i18n/index.js';

/** The parts of an expense type that decide what the form asks. */
export type FormExpenseType = {
  readonly id: string;
  readonly name: string;
  readonly scope: EmployeeExpenseScope;
  readonly tripCategory: BusinessTripExpenseCategories | null | undefined;
  readonly needsReceipt: boolean;
};

/** An expense as the form opens it. */
export type FormExpense = {
  readonly id: string;
  readonly date: string;
  readonly amount: { readonly raw: number; readonly currency: Currency };
  readonly vat: { readonly raw: number } | null | undefined;
  readonly merchant: string | null | undefined;
  readonly description: string | null | undefined;
  readonly businessTripId: string | null | undefined;
  readonly type: { readonly id: string };
  readonly nights: number | null | undefined;
  readonly flightClass: FlightClass | null | undefined;
  readonly businessClassPriceUsd: number | null | undefined;
  readonly rentalDays: number | null | undefined;
  readonly isFuel: boolean;
  readonly receiptUrl: string | null | undefined;
  readonly receiptImageUrl: string | null | undefined;
};

const optionalAmount = z.number().positive(t('Enter an amount above 0')).optional();

export const expenseFormSchema = z
  .object({
    receipt: z.instanceof(File).nullable(),
    onTrip: z.boolean(),
    businessTripId: z.string(),
    typeId: z.string().min(1, t('Choose what this was')),
    date: z.iso.date(t('Enter the date')),
    amount: z.number(t('Enter the amount')).positive(t('Enter an amount above 0')),
    currency: z.enum(Currency),
    vat: z.number().min(0, t('The VAT cannot be negative')).optional(),
    merchant: z.string(),
    description: z.string(),
    nights: z.number().int().min(1, t('A hotel bill covers one night at least')).optional(),
    flightClass: z.enum(FlightClass).optional(),
    businessClassPriceUsd: optionalAmount,
    rentalDays: z.number().int().min(0, t('The days cannot be negative')).optional(),
    isFuel: z.boolean(),
  })
  .refine(({ onTrip, businessTripId }) => !onTrip || !!businessTripId, {
    path: ['businessTripId'],
    message: t('Choose the trip'),
  })
  .refine(({ date }) => date <= formatTimelessDateString(new Date()), {
    path: ['date'],
    message: t('This day has not come yet'),
  })
  .refine(({ vat, amount }) => !vat || vat < amount, {
    path: ['vat'],
    message: t('The VAT is part of the amount, so it must be below it'),
  });

export type ExpenseFormValues = z.infer<typeof expenseFormSchema>;

export function initialExpense(
  expense: FormExpense | null,
  { currency, businessTripId }: { currency: Currency; businessTripId: string | null },
): ExpenseFormValues {
  if (!expense) {
    return {
      receipt: null,
      onTrip: !!businessTripId,
      businessTripId: businessTripId ?? '',
      typeId: '',
      date: '',
      amount: undefined as unknown as number,
      currency,
      vat: undefined,
      merchant: '',
      description: '',
      nights: undefined,
      flightClass: undefined,
      businessClassPriceUsd: undefined,
      rentalDays: undefined,
      isFuel: false,
    };
  }
  return {
    receipt: null,
    onTrip: !!expense.businessTripId,
    businessTripId: expense.businessTripId ?? '',
    typeId: expense.type.id,
    date: expense.date,
    amount: expense.amount.raw,
    currency: expense.amount.currency,
    vat: expense.vat?.raw,
    merchant: expense.merchant ?? '',
    description: expense.description ?? '',
    nights: expense.nights ?? undefined,
    flightClass: expense.flightClass ?? undefined,
    businessClassPriceUsd: expense.businessClassPriceUsd ?? undefined,
    rentalDays: expense.rentalDays ?? undefined,
    isFuel: expense.isFuel,
  };
}

/** The types an employee can choose from: a flight is no office expense, nor printer paper a trip's. */
export function typesFor<T extends FormExpenseType>(types: readonly T[], onTrip: boolean): T[] {
  const other = onTrip ? EmployeeExpenseScope.Local : EmployeeExpenseScope.Trip;
  return types.filter(type => type.scope !== other);
}

/** Which facts the trip's tax ceilings need of this expense; none for the office. */
export function detailsNeeded(
  values: Pick<ExpenseFormValues, 'onTrip' | 'isFuel' | 'flightClass'>,
  type: FormExpenseType | undefined,
): { nights: boolean; flight: boolean; businessClassPrice: boolean; car: boolean; days: boolean } {
  const category = values.onTrip ? type?.tripCategory : null;
  const flight = category === BusinessTripExpenseCategories.Flight;
  const car = category === BusinessTripExpenseCategories.CarRental;
  return {
    nights: category === BusinessTripExpenseCategories.Accommodation,
    flight,
    businessClassPrice: flight && values.flightClass === FlightClass.FirstClass,
    car,
    days: car && !values.isFuel,
  };
}

/** What is still missing before the expense can be approved, by field. A draft may lack it. */
export function missingForApproval(
  values: ExpenseFormValues,
  type: FormExpenseType | undefined,
  hasReceipt: boolean,
): Partial<Record<keyof ExpenseFormValues, string>> {
  const needed = detailsNeeded(values, type);
  const missing: Partial<Record<keyof ExpenseFormValues, string>> = {};
  if (type?.needsReceipt && !values.receipt && !hasReceipt) {
    missing.receipt = t('Attach the receipt before you send this expense');
  }
  if (needed.nights && !values.nights) {
    missing.nights = t('Enter how many nights the bill covers');
  }
  if (needed.flight && !values.flightClass) {
    missing.flightClass = t('Choose the class of the flight');
  }
  if (needed.days && !values.rentalDays) {
    missing.rentalDays = t('Enter for how many days the car was rented');
  }
  return missing;
}

/** The expense as the server takes it, without what does not belong to its type. */
export function expenseInput(
  values: ExpenseFormValues,
  type: FormExpenseType | undefined,
  { id, localCurrency }: { id: string | null; localCurrency: string },
): EmployeeExpenseInput {
  const needed = detailsNeeded(values, type);
  return {
    id,
    typeId: values.typeId,
    businessTripId: values.onTrip ? values.businessTripId : null,
    date: values.date as TimelessDateString,
    amount: { raw: values.amount, currency: values.currency },
    vat: values.currency === localCurrency ? (values.vat ?? null) : null,
    merchant: values.merchant.trim() || null,
    description: values.description.trim() || null,
    nights: needed.nights ? (values.nights ?? null) : null,
    flightClass: needed.flight ? (values.flightClass ?? null) : null,
    businessClassPriceUsd: needed.businessClassPrice
      ? (values.businessClassPriceUsd ?? null)
      : null,
    rentalDays: needed.days ? (values.rentalDays ?? null) : null,
    isFuel: needed.car && values.isFuel,
  };
}

/** What a receipt says, as far as it was read. */
export type ReadDetails = {
  readonly date?: string | null;
  readonly amount?: number | null;
  readonly currency?: Currency | null;
  readonly vat?: number | null;
  readonly merchant?: string | null;
  readonly description?: string | null;
};

/**
 * What to fill in from a receipt: only fields the employee has not filled themselves, since what
 * they typed may correct what the reader got wrong.
 */
export function filledFromReceipt(
  current: Pick<
    ExpenseFormValues,
    'date' | 'amount' | 'currency' | 'vat' | 'merchant' | 'description'
  >,
  read: ReadDetails,
  { localCurrency, today }: { localCurrency: string; today: string },
): Partial<ExpenseFormValues> {
  const filled: Partial<ExpenseFormValues> = {};
  if (!current.date && read.date && read.date <= today) {
    filled.date = read.date;
  }
  if (!current.amount && read.amount && read.amount > 0) {
    filled.amount = read.amount;
    if (read.currency) {
      filled.currency = read.currency;
    }
  }
  const currency = filled.currency ?? current.currency;
  const amount = filled.amount ?? current.amount;
  if (current.vat === undefined && read.vat && currency === localCurrency && read.vat < amount) {
    filled.vat = read.vat;
  }
  if (!current.merchant && read.merchant) {
    filled.merchant = read.merchant;
  }
  if (!current.description && read.description) {
    filled.description = read.description;
  }
  return filled;
}
