import { describe, expect, it } from 'vitest';
import {
  nightsOfAttendee,
  splitExpense,
  type SharedTripExpense,
} from '../trip-expense-shares.helper.js';

const DANA = 'dana';
const NOAM = 'noam';
const TRAVELLERS = [DANA, NOAM];

function expense(overrides: Partial<SharedTripExpense> = {}): SharedTripExpense {
  return { id: 'expense', employee_business_id: null, payed_by_employee: false, ...overrides };
}

describe('splitExpense', () => {
  it('splits an expense the company paid equally', () => {
    expect(splitExpense(expense(), TRAVELLERS)).toEqual(
      new Map([
        [DANA, 0.5],
        [NOAM, 0.5],
      ]),
    );
  });

  it('puts what a traveller paid on that traveller', () => {
    const paid = expense({ payed_by_employee: true, employee_business_id: NOAM });
    expect(splitExpense(paid, TRAVELLERS)).toEqual(new Map([[NOAM, 1]]));
  });

  it('puts a flight on who flew, also when somebody else paid it', () => {
    const flight = expense({
      payed_by_employee: true,
      employee_business_id: NOAM,
      attendees: [DANA],
    });
    expect(splitExpense(flight, TRAVELLERS)).toEqual(new Map([[DANA, 1]]));
  });

  it('splits lodging by the nights each traveller slept', () => {
    const hotel = expense({
      attendees_stay: [
        { attendeeId: DANA, nightsCount: 3 },
        { attendeeId: NOAM, nightsCount: 1 },
      ],
    });
    expect(splitExpense(hotel, TRAVELLERS)).toEqual(
      new Map([
        [DANA, 0.75],
        [NOAM, 0.25],
      ]),
    );
  });

  it('follows the split a person entered before anything else', () => {
    const flight = expense({ attendees: [DANA] });
    const shares = [
      { attendee_business_id: DANA, weight: '30' },
      { attendee_business_id: NOAM, weight: 70 },
    ];
    expect(splitExpense(flight, TRAVELLERS, shares)).toEqual(
      new Map([
        [DANA, 0.3],
        [NOAM, 0.7],
      ]),
    );
  });

  it('leaves out who is not a traveller, and keeps the whole expense on the trip', () => {
    const hotel = expense({
      attendees_stay: [
        { attendeeId: DANA, nightsCount: 2 },
        { attendeeId: 'left the trip', nightsCount: 2 },
      ],
    });
    expect(splitExpense(hotel, TRAVELLERS)).toEqual(new Map([[DANA, 1]]));

    const paidByOutsider = expense({ payed_by_employee: true, employee_business_id: 'assistant' });
    expect(splitExpense(paidByOutsider, TRAVELLERS).size).toBe(2);
  });

  it('has nothing to split without travellers', () => {
    expect(splitExpense(expense(), []).size).toBe(0);
  });
});

describe('nightsOfAttendee', () => {
  it('adds up the nights of one traveller', () => {
    const hotel = expense({
      attendees_stay: [
        { attendeeId: DANA, nightsCount: 2 },
        { attendeeId: NOAM, nightsCount: 5 },
        { attendeeId: DANA, nightsCount: 1 },
        null,
      ],
    });
    expect(nightsOfAttendee(hotel, DANA)).toBe(3);
  });
});
