import { describe, expect, it } from 'vitest';
import {
  BusinessTripExpenseCategories,
  Currency,
  EmployeeExpenseScope,
  FlightClass,
} from '../../../gql/schema-types.js';
import {
  detailsNeeded,
  expenseFormSchema,
  expenseInput,
  filledFromReceipt,
  initialExpense,
  missingForApproval,
  typesFor,
  type ExpenseFormValues,
  type FormExpenseType,
} from '../my-expenses/expense-form-model.js';

const type = (
  id: string,
  tripCategory: BusinessTripExpenseCategories | null,
  scope: EmployeeExpenseScope = EmployeeExpenseScope.Both,
): FormExpenseType => ({ id, name: id, scope, tripCategory, needsReceipt: true });

const hotel = type(
  'hotel',
  BusinessTripExpenseCategories.Accommodation,
  EmployeeExpenseScope.Trip,
);
const flight = type('flight', BusinessTripExpenseCategories.Flight, EmployeeExpenseScope.Trip);
const car = type('car', BusinessTripExpenseCategories.CarRental, EmployeeExpenseScope.Trip);
const taxi = type('taxi', BusinessTripExpenseCategories.TravelAndSubsistence);
const paper = type('paper', null, EmployeeExpenseScope.Local);

const values = (changes: Partial<ExpenseFormValues> = {}): ExpenseFormValues => ({
  ...initialExpense(null, { currency: Currency.Eur, businessTripId: 'trip' }),
  typeId: 'hotel',
  date: '2026-06-01',
  amount: 100,
  ...changes,
});

/** What the form says is wrong, by field */
function problems(changes: Partial<ExpenseFormValues>): Record<string, string> {
  const result = expenseFormSchema.safeParse(values(changes));
  return Object.fromEntries(
    result.success ? [] : result.error.issues.map(({ path, message }) => [path.join('.'), message]),
  );
}

describe('a new expense', () => {
  it('starts on the trip it was opened from', () => {
    expect(initialExpense(null, { currency: Currency.Ils, businessTripId: 'trip' })).toMatchObject({
      onTrip: true,
      businessTripId: 'trip',
      currency: Currency.Ils,
    });
    expect(initialExpense(null, { currency: Currency.Ils, businessTripId: null }).onTrip).toBe(
      false,
    );
  });

  it('can be saved with a type, a date and an amount', () => {
    expect(problems({})).toEqual({});
  });

  it('says what is wrong next to the field', () => {
    expect(problems({ typeId: '' })).toEqual({ typeId: 'Choose what this was' });
    expect(problems({ date: '' })).toEqual({ date: 'Enter the date' });
    expect(problems({ date: '2999-01-01' })).toEqual({ date: 'This day has not come yet' });
    expect(problems({ amount: 0 })).toEqual({ amount: 'Enter an amount above 0' });
    expect(problems({ amount: undefined as unknown as number })).toEqual({
      amount: 'Enter the amount',
    });
    expect(problems({ vat: 100 })).toEqual({
      vat: 'The VAT is part of the amount, so it must be below it',
    });
    expect(problems({ businessTripId: '' })).toEqual({ businessTripId: 'Choose the trip' });
    expect(problems({ onTrip: false, businessTripId: '' })).toEqual({});
  });
});

describe('typesFor', () => {
  it('offers a flight only on a trip, and paper only in the office', () => {
    const all = [hotel, taxi, paper];
    expect(typesFor(all, true)).toEqual([hotel, taxi]);
    expect(typesFor(all, false)).toEqual([taxi, paper]);
  });
});

describe('detailsNeeded', () => {
  const asked = (changes: Partial<ExpenseFormValues>, of: FormExpenseType) =>
    Object.entries(detailsNeeded(values(changes), of))
      .filter(([, needed]) => needed)
      .map(([name]) => name);

  it('asks what the ceiling of each kind is counted by', () => {
    expect(asked({}, hotel)).toEqual(['nights']);
    expect(asked({}, flight)).toEqual(['flight']);
    expect(asked({}, car)).toEqual(['car', 'days']);
    expect(asked({}, taxi)).toEqual([]);
  });

  it('asks for the price of business class only in first class, and no days for fuel', () => {
    expect(asked({ flightClass: FlightClass.FirstClass }, flight)).toEqual([
      'flight',
      'businessClassPrice',
    ]);
    expect(asked({ isFuel: true }, car)).toEqual(['car']);
  });

  it('asks nothing of an expense in the office', () => {
    expect(asked({ onTrip: false }, hotel)).toEqual([]);
  });
});

describe('missingForApproval', () => {
  it('lists what has to be there before it is sent', () => {
    expect(Object.keys(missingForApproval(values(), hotel, false))).toEqual(['receipt', 'nights']);
    expect(Object.keys(missingForApproval(values(), flight, true))).toEqual(['flightClass']);
    expect(Object.keys(missingForApproval(values(), car, true))).toEqual(['rentalDays']);
  });

  it('asks for no receipt where the type needs none', () => {
    expect(
      missingForApproval(values({ nights: 2 }), { ...hotel, needsReceipt: false }, false),
    ).toEqual({});
  });
});

describe('expenseInput', () => {
  const context = { id: null, localCurrency: Currency.Ils };

  it('leaves out what does not belong to the type', () => {
    // chosen as a flight first, then changed to a hotel
    const input = expenseInput(
      values({ nights: 3, flightClass: FlightClass.FirstClass, businessClassPriceUsd: 900 }),
      hotel,
      context,
    );
    expect(input).toMatchObject({
      nights: 3,
      flightClass: null,
      businessClassPriceUsd: null,
      rentalDays: null,
      isFuel: false,
    });
  });

  it('sends VAT only in the local currency', () => {
    expect(expenseInput(values({ vat: 10 }), hotel, context).vat).toBeNull();
    expect(
      expenseInput(values({ vat: 10, currency: Currency.Ils }), hotel, context).vat,
    ).toBe(10);
  });

  it('sends no trip for the office, and nothing for empty texts', () => {
    expect(
      expenseInput(values({ onTrip: false, merchant: '  ', description: ' Taxi ' }), taxi, context),
    ).toMatchObject({ businessTripId: null, merchant: null, description: 'Taxi' });
  });
});

describe('filledFromReceipt', () => {
  const empty = initialExpense(null, { currency: Currency.Ils, businessTripId: null });
  const context = { localCurrency: Currency.Ils, today: '2026-12-30' };
  const receipt = {
    date: '2026-12-08',
    amount: 118,
    currency: Currency.Ils,
    vat: 18,
    merchant: 'Office Corner',
    description: 'Printer paper',
  };

  it('fills the empty form', () => {
    expect(filledFromReceipt(empty, receipt, context)).toEqual(receipt);
  });

  it('never replaces what the employee typed', () => {
    expect(
      filledFromReceipt(
        { ...empty, date: '2026-12-07', amount: 120, vat: 5, merchant: 'Mine', description: 'Own' },
        receipt,
        context,
      ),
    ).toEqual({});
  });

  it('leaves out a day that has not come, and VAT that cannot be', () => {
    expect(filledFromReceipt(empty, { date: '2027-01-01' }, context)).toEqual({});
    expect(filledFromReceipt(empty, { ...receipt, currency: Currency.Eur }, context).vat).toBe(
      undefined,
    );
    expect(filledFromReceipt(empty, { ...receipt, vat: 118 }, context).vat).toBe(undefined);
  });
});
