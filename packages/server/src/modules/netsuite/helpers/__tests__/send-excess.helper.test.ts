import { describe, expect, it } from 'vitest';
import type { FoundType, Mapping } from '../expense-types.helper.js';
import {
  accountOfCategory,
  companyOfExcess,
  excessBookedElsewhere,
} from '../send-excess.helper.js';
import { postedLine } from './posted-line.fixture.js';

const HOTEL_ACCOUNT = '620';
const SECOND_HOTEL_ACCOUNT = '621';
const MEALS_ACCOUNT = '630';

const type = (id: string, trip_category: string, is_active = true) =>
  ({ id, name: id, trip_category, is_active }) as FoundType;
const mapping = (accountId: string): Mapping => ({
  categoryId: null,
  accountId,
  tripTaxCodeId: null,
  localTaxCodeId: null,
});

const TYPES = [
  type('hotel', 'ACCOMMODATION'),
  type('apartment', 'ACCOMMODATION'),
  type('meals', 'TRAVEL_AND_SUBSISTENCE'),
];
const MAPPINGS = new Map([
  ['hotel', mapping(HOTEL_ACCOUNT)],
  ['apartment', mapping(SECOND_HOTEL_ACCOUNT)],
  ['meals', mapping(MEALS_ACCOUNT)],
]);

const hotel = (amount: number, over: Parameters<typeof postedLine>[0] = {}) =>
  postedLine({ accountId: HOTEL_ACCOUNT, debit: amount, ...over });

describe('accountOfCategory', () => {
  const accountOf = (...books: Array<ReturnType<typeof postedLine>[]>) =>
    accountOfCategory('ACCOMMODATION', TYPES, MAPPINGS, books);

  it('is the account that most of it was booked on', () => {
    const second = hotel(500, { accountId: SECOND_HOTEL_ACCOUNT });
    expect(accountOf([hotel(300), second])).toBe(SECOND_HOTEL_ACCOUNT);
    expect(accountOf([hotel(300), hotel(300), second])).toBe(HOTEL_ACCOUNT);
  });

  it('looks into the first books that have any of it', () => {
    const own = [hotel(100, { accountId: SECOND_HOTEL_ACCOUNT })];
    const everywhere = [...own, hotel(900, { subsidiaryId: '4' })];
    expect(accountOf(own, everywhere)).toBe(SECOND_HOTEL_ACCOUNT);
    expect(accountOf([hotel(50, { accountId: MEALS_ACCOUNT })], everywhere)).toBe(HOTEL_ACCOUNT);
  });

  it('takes the account of the type where nothing of it is left', () => {
    expect(accountOf([])).toBe(HOTEL_ACCOUNT);
    const moved = [hotel(400, { accountId: SECOND_HOTEL_ACCOUNT })];
    const movedBack = hotel(0, { accountId: SECOND_HOTEL_ACCOUNT, credit: 400 });
    expect(accountOf([...moved, movedBack])).toBe(HOTEL_ACCOUNT);
  });

  it('prefers a type that is still in use, and is empty without any', () => {
    const inactive = [type('hotel', 'ACCOMMODATION', false), type('apartment', 'ACCOMMODATION')];
    expect(accountOfCategory('ACCOMMODATION', inactive, MAPPINGS, [])).toBe(SECOND_HOTEL_ACCOUNT);
    expect(accountOfCategory('FLIGHT', TYPES, MAPPINGS, [])).toBeNull();
  });
});

const EMPLOYER = '3';
const OWN = '5';
const inOwnBooks = (amount: number) => hotel(amount, { subsidiaryId: OWN });

describe('companyOfExcess', () => {
  const companyOf = (
    books: Parameters<typeof companyOfExcess>[1],
    over: Partial<Parameters<typeof companyOfExcess>[0]> = {},
  ) => companyOfExcess({ standing: null, own: OWN, employer: EMPLOYER, ...over }, books);

  it('is the company that the employee works for before anything is booked', () => {
    expect(companyOf([])).toBe(EMPLOYER);
    expect(companyOf([[], []])).toBe(EMPLOYER);
    expect(companyOf([], { employer: null })).toBe(OWN);
  });

  it('is this business as soon as it has some of the costs, and otherwise the one that does', () => {
    expect(companyOf([[hotel(900), inOwnBooks(300)]])).toBe(OWN);
    expect(companyOf([[hotel(900)]])).toBe(EMPLOYER);
    expect(companyOf([[hotel(900, { subsidiaryId: '7' })]])).toBe('7');
    // what came to nothing, line by line, is no cost any more
    const charged = [inOwnBooks(300.1), hotel(0, { credit: 300.1, subsidiaryId: OWN })];
    expect(companyOf([[...charged, hotel(300.1)]])).toBe(EMPLOYER);
    // and neither is a line that nobody spent, such as the VAT
    expect(companyOf([[hotel(54, { isTaxLine: true, subsidiaryId: OWN }), hotel(300)]])).toBe(
      EMPLOYER,
    );
  });

  it('goes by all the costs when there are none of the kind that is above the ceilings', () => {
    expect(companyOf([[hotel(300)], [inOwnBooks(900), hotel(300)]])).toBe(EMPLOYER);
    expect(companyOf([[], [inOwnBooks(900), hotel(300)]])).toBe(OWN);
  });

  it('stays the one whose books an entry is in, as long as they have some of the costs', () => {
    const standing = { standing: EMPLOYER };
    expect(companyOf([[hotel(1), inOwnBooks(900)]], standing)).toBe(EMPLOYER);
    expect(companyOf([], { standing: '7' })).toBe('7');
    expect(companyOf([[inOwnBooks(900)]], standing)).toBe(OWN);
  });
});

describe('excessBookedElsewhere', () => {
  const EXCESS_ACCOUNT = '690';
  const PERSON = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const entryOf = (kind: 'excess' | 'recharge') =>
    `accounter-${kind}-11111111-2222-4333-8444-666666666666-${PERSON}`;
  const excess = (over: Parameters<typeof postedLine>[0] = {}) =>
    postedLine({ accountId: EXCESS_ACCOUNT, debit: 100, transactionNumber: 'JE7', ...over });
  const bookedElsewhere = (
    lines: ReturnType<typeof postedLine>[],
    charge: ReturnType<typeof postedLine>[] = [],
  ) => {
    const found = excessBookedElsewhere({ lines, charge }, OWN, EXCESS_ACCOUNT);
    return found && [found.line.transactionNumber, found.isCharged];
  };

  it('is that of the company this trip was charged to', () => {
    const charge = [hotel(0, { credit: 300, subsidiaryId: OWN }), hotel(300)];
    expect(bookedElsewhere([inOwnBooks(300), excess()], charge)).toEqual(['JE7', true]);
    // also on an account that only that company has for it
    const onTheirs = excess({ accountId: '695', externalId: entryOf('excess') });
    expect(bookedElsewhere([inOwnBooks(300), onTheirs], charge)).toEqual(['JE7', true]);
    // not when somebody took it back since, or when the trip was charged to another company
    expect(bookedElsewhere([excess(), excess({ debit: 0, credit: 100 })], charge)).toBeNull();
    expect(bookedElsewhere([excess({ subsidiaryId: '7' })], charge)).toBeNull();
    expect(bookedElsewhere([excess()])).toBeNull();
  });

  it('is that of the company that charged the trip here before it booked it', () => {
    const theirs = excess({ externalId: entryOf('excess') });
    const chargedHere = (over: Parameters<typeof postedLine>[0] = {}) =>
      inOwn({ externalId: entryOf('recharge'), debit: 300, ...over });
    const inOwn = (over: Parameters<typeof postedLine>[0]) =>
      postedLine({ subsidiaryId: OWN, accountId: HOTEL_ACCOUNT, ...over });
    expect(bookedElsewhere([theirs, chargedHere()])).toEqual(['JE7', false]);
    // it came along, and there was nothing to charge in the first place
    expect(
      bookedElsewhere([theirs, chargedHere(), chargedHere({ accountId: EXCESS_ACCOUNT })]),
    ).toBeNull();
    expect(bookedElsewhere([theirs, inOwnBooks(300)])).toBeNull();
  });

  it('is never what stands in the books of this business', () => {
    expect(bookedElsewhere([excess({ subsidiaryId: OWN })], [inOwnBooks(300)])).toBeNull();
  });
});
