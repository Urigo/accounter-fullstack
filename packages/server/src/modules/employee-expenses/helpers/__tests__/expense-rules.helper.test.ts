import { describe, expect, it } from 'vitest';
import type { EmployeeExpenseInput } from '../../../../__generated__/types.js';
import { DEFAULT_EXPENSE_TYPES } from '../default-types.helper.js';
import {
  assertCanApprove,
  assertCanChange,
  assertComplete,
  hasReceipt,
  tripName,
  waitsForManager,
  type ExpenseState,
} from '../expense-rules.helper.js';
import { detailsOfInput } from '../save-expense.helper.js';

const submitted: ExpenseState = {
  current_status: 'SUBMITTED',
  source: 'ACCOUNTER',
  manager_id: null,
  manager_decided_at: null,
};
const APPROVED_AT = new Date('2026-06-20T09:00:00Z');

describe('who decides about an expense', () => {
  it('waits for a manager only when the employee has one', () => {
    expect(waitsForManager(submitted)).toBe(false);
    expect(waitsForManager({ ...submitted, manager_id: 'm' })).toBe(true);
    expect(
      waitsForManager({ ...submitted, manager_id: 'm', manager_decided_at: APPROVED_AT }),
    ).toBe(false);
    expect(waitsForManager({ ...submitted, manager_id: 'm', current_status: 'DRAFT' })).toBe(false);
  });

  it('lets the owner, and not the accountant, go ahead without the manager', () => {
    const waiting = { ...submitted, manager_id: 'm' };
    expect(() => assertCanApprove(waiting, { isOwner: false })).toThrow(/waits for the approval/);
    expect(() => assertCanApprove(waiting, { isOwner: true })).not.toThrow();
    expect(() => assertCanApprove({ ...waiting, current_status: 'PAID' }, { isOwner: true })).toThrow(
      'This expense does not wait for approval',
    );
  });

  it('lets a bookkeeper correct what a manager approved, and nobody what NetSuite holds', () => {
    const approved = { ...submitted, manager_id: 'm', manager_decided_at: APPROVED_AT };
    expect(() => assertCanChange(approved, { byEmployee: true })).toThrow(/already approved/);
    expect(() => assertCanChange(approved, { byEmployee: false })).not.toThrow();
    expect(() =>
      assertCanChange({ ...submitted, source: 'NETSUITE' }, { byEmployee: false }),
    ).toThrow(/entered in NetSuite/);
  });
});

describe('the details of an expense', () => {
  const input = {
    typeId: 't',
    businessTripId: 'trip',
    date: '2026-06-10',
    amount: { raw: 100, currency: 'USD' },
    vat: 0,
    nights: 2,
    flightClass: 'BUSINESS',
    businessClassPriceUsd: 1200,
    rentalDays: 4,
    isFuel: false,
  } as unknown as EmployeeExpenseInput;

  it('keep only what the type of expense has a use for', () => {
    const nothing = {
      nights: null,
      flightClass: null,
      businessClassPriceUsd: null,
      rentalDays: null,
      isFuel: false,
    };
    expect(detailsOfInput(input, 'ACCOMMODATION')).toMatchObject({ ...nothing, nights: 2 });
    expect(detailsOfInput(input, 'CAR_RENTAL')).toMatchObject({ ...nothing, rentalDays: 4 });
    expect(detailsOfInput(input, 'TRAVEL_AND_SUBSISTENCE')).toMatchObject(nothing);
    // the price of a business class ticket is asked for first class only
    expect(detailsOfInput(input, 'FLIGHT')).toMatchObject({ ...nothing, flightClass: 'BUSINESS' });
    expect(
      detailsOfInput({ ...input, flightClass: 'FIRST_CLASS' }, 'FLIGHT'),
    ).toMatchObject({ businessClassPriceUsd: 1200 });
    // in the office none of it matters
    expect(detailsOfInput({ ...input, businessTripId: null }, 'ACCOMMODATION')).toMatchObject(
      nothing,
    );
  });

  it('need no days for the fuel of a rented car', () => {
    const type = { scope: 'TRIP', tripCategory: 'CAR_RENTAL', needsReceipt: false } as const;
    const car = { ...detailsOfInput({ ...input, rentalDays: null }, 'CAR_RENTAL') };
    expect(() => assertComplete({ ...car, hasReceipt: false }, type)).toThrow(/how many days/);
    expect(() => assertComplete({ ...car, isFuel: true, hasReceipt: false }, type)).not.toThrow();
  });
});

describe('the receipt of an expense', () => {
  it('is a file of ours, or an address from before we kept them', () => {
    const none = { receipt_file_id: null, receipt_file_url: null };
    expect(hasReceipt(none)).toBe(false);
    expect(hasReceipt({ ...none, receipt_file_id: 'file' })).toBe(true);
    expect(hasReceipt({ ...none, receipt_file_url: 'https://files.example.com/a.pdf' })).toBe(true);
  });
});

describe('the name of a trip', () => {
  const dana = {
    firstName: 'Dana',
    lastName: 'levi',
    fullName: 'Dana Levi',
    fromDate: '2026-05-01',
  } as const;

  it('is the traveller and the day of departure', () => {
    expect(tripName({ ...dana, taken: new Set() })).toBe('DanaL010526');
  });

  it('comes from the full name when it has no parts', () => {
    const noParts = { ...dana, firstName: null, lastName: null };
    expect(tripName({ ...noParts, fullName: 'דנה בן ארי', taken: new Set() })).toBe('דנהב010526');
    expect(tripName({ ...noParts, fullName: 'Dana', taken: new Set() })).toBe('Dana010526');
  });

  it('gets a number when it is taken', () => {
    const taken = new Set(['DanaL010526', 'DanaL010526-2']);
    expect(tripName({ ...dana, taken })).toBe('DanaL010526-3');
  });
});

describe('the common list of types', () => {
  it('says for every type offered on a trip what it counts as there', () => {
    for (const type of DEFAULT_EXPENSE_TYPES) {
      expect(type.tripCategory === null, type.english).toBe(type.scope === 'LOCAL');
    }
    for (const language of ['english', 'hebrew'] as const) {
      const names = DEFAULT_EXPENSE_TYPES.map(type => type[language]);
      expect(new Set(names).size).toBe(names.length);
    }
  });
});
