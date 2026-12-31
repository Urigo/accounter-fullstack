import { describe, expect, it } from 'vitest';
import { Currency } from '../../../gql/schema-types.js';
import {
  daysBetween,
  expenseLines,
  type TripExpenses,
} from '../traveller-report/expense-lines.js';

const usd = (raw: number) => ({ raw, currency: Currency.Usd });
const eur = (raw: number) => ({ raw, currency: Currency.Eur });
const share = (id: string, portion: number) => ({ attendee: { id }, portion });

const trip: TripExpenses = {
  flightExpenses: [
    {
      id: 'flight',
      date: '2026-12-01',
      amount: usd(-412),
      paidAmount: usd(412),
      payedByEmployee: true,
      employee: { name: 'Maya Example' },
      path: ['TLV', 'BER', 'TLV'],
      class: 'ECONOMY',
      shares: [share('maya', 1)],
    },
  ],
  accommodationExpenses: [
    {
      id: 'hotel',
      date: '2026-12-10',
      amount: usd(-1000),
      paidAmount: eur(900),
      companyCost: { supplier: 'Hotel Spree', reference: 'BILL-1' },
      country: { name: 'Germany' },
      attendeesStay: [
        { attendee: { id: 'maya' }, nightsCount: 3 },
        { attendee: { id: 'noam' }, nightsCount: 1 },
      ],
      shares: [share('maya', 0.75), share('noam', 0.25)],
    },
  ],
  travelAndSubsistenceExpenses: [],
  carRentalExpenses: [
    {
      id: 'fuel',
      date: null,
      amount: null,
      days: 0,
      isFuelExpense: true,
      shares: [share('noam', 1)],
    },
  ],
  otherExpenses: [],
};

describe('the expenses of one traveller', () => {
  it('lists what they carry a part of, by date', () => {
    expect(expenseLines(trip, 'maya')).toEqual([
      {
        id: 'flight',
        date: '2026-12-01',
        category: 'FLIGHT',
        details: 'TLV – BER – TLV · Economy',
        paidBy: 'Maya Example',
        paid: usd(412),
        portion: 1,
        cost: usd(412),
      },
      {
        id: 'hotel',
        date: '2026-12-10',
        category: 'ACCOMMODATION',
        details: 'Germany · 3 nights',
        paidBy: 'The company · Hotel Spree · BILL-1',
        paid: eur(900),
        portion: 0.75,
        cost: usd(750),
      },
    ]);
  });

  it('counts the nights of this traveller, and says when a cost cannot be told', () => {
    const [fuel, hotel] = expenseLines(trip, 'noam');
    expect(fuel).toMatchObject({ details: 'Fuel', cost: null, date: null });
    expect(hotel).toMatchObject({ details: 'Germany · 1 night', cost: usd(250) });
  });

  it('shows what came back below 0, also in the currency it came back in', () => {
    const refund = { ...trip.accommodationExpenses[0]!, amount: usd(100), paidAmount: eur(90) };
    const lines = expenseLines({ ...trip, accommodationExpenses: [refund] }, 'noam');
    expect(lines.at(-1)).toMatchObject({ id: 'hotel', paid: eur(-90), cost: usd(-25) });
  });

  it('is empty for somebody who carries nothing', () => {
    expect(expenseLines(trip, 'tamar')).toEqual([]);
  });
});

describe('daysBetween', () => {
  it('counts both days, also over a change of the clock', () => {
    expect(daysBetween('2026-12-06', '2026-12-06')).toBe(1);
    expect(daysBetween('2026-12-06', '2026-12-10')).toBe(5);
    expect(daysBetween('2026-03-20', '2026-04-02')).toBe(14);
  });
});
