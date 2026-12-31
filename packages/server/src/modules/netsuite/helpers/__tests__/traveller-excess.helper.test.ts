import { describe, expect, it } from 'vitest';
import { missingDetailProblem } from '../traveller-excess.helper.js';

const expense = {
  id: 'expense',
  employee_business_id: null,
  payed_by_employee: false,
  amount: '-100.00',
};
const flight = (flightClass: string | null, price: string | null = null) => ({
  ...expense,
  class: flightClass,
  business_class_price_usd: price,
});
const stay = (nights: number | null) => ({ ...expense, nights_count: nights });
const rental = (days: number, isFuel = false) => ({
  ...expense,
  days,
  is_fuel_expense: isFuel,
});
const trip = (given: Partial<Parameters<typeof missingDetailProblem>[0]>) =>
  missingDetailProblem({
    flightExpenses: [],
    accommodationsExpenses: [],
    carRentalExpenses: [],
    ...given,
  });

describe('missingDetailProblem', () => {
  it('finds nothing missing on a trip whose details are all known', () => {
    expect(
      trip({
        flightExpenses: [flight('ECONOMY'), flight('FIRST_CLASS', '2100')],
        accommodationsExpenses: [stay(3)],
        carRentalExpenses: [rental(2), rental(0, true)],
      }),
    ).toBeNull();
  });

  it('says which detail is missing', () => {
    expect(trip({ flightExpenses: [flight('ECONOMY'), flight(null)] })).toBe(
      'A flight of this trip has no class yet',
    );
    expect(trip({ flightExpenses: [flight('FIRST_CLASS')] })).toBe(
      'A first class flight of this trip needs the price of business class on the same flight',
    );
    expect(trip({ accommodationsExpenses: [stay(null)] })).toBe(
      'A hotel bill of this trip has no number of nights yet',
    );
    expect(trip({ carRentalExpenses: [rental(0)] })).toBe(
      'A rented car of this trip has no number of days yet',
    );
  });

  it('needs no details of what came back', () => {
    const refund = { amount: '100.00' };
    expect(
      trip({
        flightExpenses: [
          { ...flight(null), ...refund },
          { ...flight('FIRST_CLASS'), ...refund },
        ],
        accommodationsExpenses: [{ ...stay(null), ...refund }],
        carRentalExpenses: [{ ...rental(0), ...refund }],
      }),
    ).toBeNull();
  });
});
