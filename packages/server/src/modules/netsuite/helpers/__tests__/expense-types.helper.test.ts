import { describe, expect, it } from 'vitest';
import type { NetSuiteExpenseMappingRow } from '../../providers/netsuite-settings.provider.js';
import {
  findType,
  taxCodeOf,
  toMappings,
  type FoundType,
  type Mapping,
} from '../expense-types.helper.js';
import type { TypedLine } from '../import-plan.helper.js';
import type { NetSuiteListItem } from '../netsuite-lists.helper.js';
import { costOf } from '../posted-lines.helper.js';
import { owedBy, travelAccounts } from '../travel-report.helper.js';
import { postedLine } from './posted-line.fixture.js';

const mapping = (over: Partial<Mapping> = {}): Mapping => ({
  categoryId: null,
  accountId: null,
  tripTaxCodeId: null,
  localTaxCodeId: null,
  ...over,
});

describe('toMappings', () => {
  const categories = new Map([
    ['8', { accountId: '620', subsidiaryIds: ['3', '4'] } as NetSuiteListItem],
  ]);
  const hotel = (
    category_id: string | null,
    account_id: string | null = null,
    subsidiaryId: string | null = '3',
  ) =>
    toMappings(
      [
        {
          type_id: 'hotel',
          category_id,
          account_id,
          trip_tax_code_id: null,
          local_tax_code_id: null,
        } as NetSuiteExpenseMappingRow,
      ],
      categories,
      subsidiaryId,
    ).get('hotel')!;

  it('books a type on the account of its category, unless another was chosen', () => {
    expect(hotel('8').accountId).toBe('620');
    expect(hotel('8', '630').accountId).toBe('630');
    expect(hotel('9').accountId).toBeNull();
    expect(hotel(null).accountId).toBeNull();
  });

  it('leaves out a category that the subsidiary cannot use', () => {
    expect(hotel('8').categoryId).toBe('8');
    expect(hotel('8', null, null).categoryId).toBe('8');
    // the account is for every way of booking, so it stays
    expect(hotel('8', null, '5')).toMatchObject({ categoryId: null, accountId: '620' });
  });
});

describe('taxCodeOf', () => {
  const settings = { tripTaxCodeId: 'trip', localTaxCodeId: 'local' };
  const onTrip = { tax_code_id: null, business_trip_id: 'berlin' };
  const inOffice = { tax_code_id: null, business_trip_id: null };

  it('is the one of the expense, then of its type, then of the settings', () => {
    const ofType = mapping({ tripTaxCodeId: 'type-trip', localTaxCodeId: 'type-local' });
    expect(taxCodeOf({ ...onTrip, tax_code_id: 'own' }, ofType, settings)).toBe('own');
    expect(taxCodeOf(onTrip, ofType, settings)).toBe('type-trip');
    expect(taxCodeOf(inOffice, ofType, settings)).toBe('type-local');
    expect(taxCodeOf(onTrip, mapping(), settings)).toBe('trip');
    expect(taxCodeOf(inOffice, mapping(), settings)).toBe('local');
  });
});

describe('findType', () => {
  const type = (
    id: string,
    name: string,
    trip_category: FoundType['trip_category'],
    over: Partial<FoundType> = {},
  ): FoundType => ({ id, name, trip_category, scope: 'BOTH', is_active: true, ...over });
  const types = [
    type('flight', 'Flight', 'FLIGHT', { scope: 'TRIP' }),
    type('hotel', 'Hotel', 'ACCOMMODATION', { scope: 'TRIP' }),
    type('taxi', 'Taxi and public transport', 'TRAVEL_AND_SUBSISTENCE'),
    type('car', 'Car rental and its fuel', 'CAR_RENTAL', { scope: 'TRIP' }),
    type('fuel', 'Fuel and parking', null, { scope: 'LOCAL' }),
    type('conference', 'Conference', 'OTHER'),
    type('office', 'Office supplies', null, { scope: 'LOCAL' }),
  ];
  const find = (
    mappings: Record<string, Partial<Mapping>>,
    subject: Partial<TypedLine['subject']>,
    line: Partial<Omit<TypedLine, 'subject'>> = {},
  ) =>
    findType(types, new Map(Object.entries(mappings).map(([id, of]) => [id, mapping(of)])), {
      subject: { categoryId: null, accountId: null, name: 'Example', ...subject },
      description: null,
      travelRecordId: null,
      ...line,
    })?.id;

  it('goes by the category, and by the account when there is none', () => {
    const mappings = {
      taxi: { categoryId: '7', accountId: '620' },
      conference: { categoryId: '8', accountId: '620' },
    };
    expect(find(mappings, { categoryId: '8' })).toBe('conference');
    expect(find(mappings, { accountId: '620' })).toBe('taxi');
    expect(find(mappings, { categoryId: '9' })).toBeUndefined();
    expect(find(mappings, {})).toBeUndefined();
  });

  it('tells the types of one category apart by the words of the line, and then by its name', () => {
    const all = Object.fromEntries(types.map(({ id }) => [id, { categoryId: '7' }]));
    const onTrip = (description: string | null, name = 'Travel abroad') =>
      find(all, { categoryId: '7', name }, { description, travelRecordId: '77' });
    expect(onTrip('Example Inn, hotel for 3 nights')).toBe('hotel');
    expect(onTrip('Taxi to the hotel')).toBe('taxi');
    expect(onTrip('Train to the airport')).toBe('taxi');
    expect(onTrip('Small car, 3 days')).toBe('car');
    expect(onTrip('Ticket of the conference')).toBe('conference');
    expect(onTrip('3 days', 'Car rental & mileage')).toBe('car');
    // nothing tells, so it is the first one
    expect(onTrip(null)).toBe('flight');
  });

  it('leaves out what only a trip has, or only the office', () => {
    const car = { taxi: { categoryId: '7' }, car: { categoryId: '7' }, fuel: { categoryId: '7' } };
    const subject = { categoryId: '7', name: 'Car' };
    expect(find(car, subject, { description: 'Fuel' })).toBe('fuel');
    expect(find(car, subject, { description: 'Fuel', travelRecordId: '77' })).toBe('car');
    // for the office, a type of the office comes first
    expect(find(car, subject)).toBe('fuel');
  });

  it('prefers a type that is still offered', () => {
    const [flight, ...others] = types;
    const mappings = new Map(types.map(({ id }) => [id, mapping({ categoryId: '7' })]));
    expect(
      findType([{ ...flight!, is_active: false }, ...others], mappings, {
        subject: { categoryId: '7', accountId: null, name: 'Travel abroad' },
        description: null,
        travelRecordId: '77',
      })?.id,
    ).toBe('hotel');
  });
});

describe('the travel report', () => {
  it('watches the accounts that only trips use', () => {
    const accounts = travelAccounts(
      [
        { id: 'flight', scope: 'TRIP' },
        { id: 'per-diem', scope: 'TRIP' },
        { id: 'meals', scope: 'BOTH' },
        { id: 'unmapped', scope: 'TRIP' },
      ],
      new Map([
        ['flight', mapping({ accountId: '620' })],
        ['per-diem', mapping({ accountId: '621' })],
        ['meals', mapping({ accountId: '621' })],
      ]),
    );
    expect([...accounts]).toEqual(['620']);
  });

  it('knows who a journal entry owes only when it is one person', () => {
    const owes = (transactionId: string, entityName: string | null, credit = 10) =>
      postedLine({ transactionId, entityName, credit, accountType: 'AcctPay' });
    expect(
      Object.fromEntries(
        owedBy([
          owes('1', 'Dana Example'),
          owes('1', 'Dana Example'),
          owes('2', 'Dana Example'),
          owes('2', 'Noa Example'),
          owes('3', 'Dana Example', 0),
          owes('4', null),
          postedLine({ transactionId: '5', entityName: 'Dana Example', credit: 10 }),
        ]),
      ),
    ).toEqual({ 1: 'Dana Example' });
  });

  it('takes a credit away from the cost', () => {
    expect(costOf({ debit: 120, credit: 0 })).toBe(120);
    expect(costOf({ debit: 0, credit: 20 })).toBe(-20);
  });
});
