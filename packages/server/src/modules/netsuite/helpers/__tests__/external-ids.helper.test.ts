import { describe, expect, it } from 'vitest';
import {
  firstEntryId,
  isEntryFor,
  isTravelRecordOf,
  lineKey,
  movedCostsKey,
  nextEntryId,
  startOfEntryIds,
  travellerOfExternalId,
  travelRecordExternalId,
  tripMovedBy,
} from '../external-ids.helper.js';

const TRIP = '11111111-2222-4333-8444-555555555555';
const OTHER_TRIP = '11111111-2222-4333-8444-666666666666';
const PERSON = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

describe('the Travel Records of Accounter', () => {
  it('say whose trip they are of', () => {
    const externalId = travelRecordExternalId(TRIP, PERSON);
    expect(isTravelRecordOf(TRIP, { externalId })).toBe(true);
    expect(isTravelRecordOf(OTHER_TRIP, { externalId })).toBe(false);
    expect(travellerOfExternalId(externalId)).toEqual({ tripId: TRIP, employeeId: PERSON });
  });

  it('are told from those of others', () => {
    for (const externalId of [null, 'TRIP-7', `${startOfEntryIds('EXCESS', TRIP)}${PERSON}`]) {
      expect(travellerOfExternalId(externalId)).toBeNull();
      expect(isTravelRecordOf(TRIP, { externalId })).toBe(false);
    }
  });
});

describe('a line of NetSuite', () => {
  const key = (externalId: string | null) =>
    lineKey({ id: '700:12', transactionId: '700', externalId }, 2);

  it('is known by its own number, or by its place where Accounter may send it again', () => {
    expect(key(null)).toBe('700:12');
    expect(key('BILL-7')).toBe('700:12');
    expect(key(`accounter-expenses-${TRIP}`)).toBe('700:place-2');
  });
});

describe('the entries of a trip', () => {
  const first = `${startOfEntryIds('RECHARGE', TRIP)}${PERSON}`;

  it('are known by what they are for, and by the trip', () => {
    const line = { externalId: first };
    expect(isEntryFor('RECHARGE', line)).toBe(true);
    expect(isEntryFor('RECHARGE', line, TRIP)).toBe(true);
    expect(isEntryFor('RECHARGE', line, OTHER_TRIP)).toBe(false);
    expect(isEntryFor('EXCESS', line)).toBe(false);
    expect(isEntryFor('RECHARGE', { externalId: null })).toBe(false);
  });

  it('say which trip they move the costs of', () => {
    expect(tripMovedBy({ externalId: first })).toBe(TRIP);
    expect(tripMovedBy({ externalId: `${startOfEntryIds('EXCESS', TRIP)}${PERSON}-3` })).toBe(TRIP);
    for (const externalId of [null, 'JE-7', travelRecordExternalId(TRIP, PERSON)]) {
      expect(tripMovedBy({ externalId })).toBeNull();
    }
  });

  it('move costs that are known by the Travel Record, whatever becomes of the entry', () => {
    const key = (externalId: string | null, travelRecordId = '7') =>
      movedCostsKey({ externalId, travelRecordId });
    const other = `${startOfEntryIds('RECHARGE', TRIP)}${PERSON.replaceAll('a', 'b')}`;
    expect(new Set([first, nextEntryId(first), other].map(id => key(id))).size).toBe(1);
    expect(key(first, '8')).not.toBe(key(first));
    expect(key(`${startOfEntryIds('EXCESS', TRIP)}${PERSON}`)).not.toBe(key(first));
    expect(key(`${startOfEntryIds('RECHARGE', OTHER_TRIP)}${PERSON}`)).not.toBe(key(first));
    expect([null, 'JE-7'].map(id => key(id))).toEqual([null, null]);
  });

  it('get a number after the first one was voided', () => {
    const second = nextEntryId(first);
    const third = nextEntryId(second);
    expect([second, third]).toEqual([`${first}-2`, `${first}-3`]);
    expect([first, second, third].map(firstEntryId)).toEqual([first, first, first]);
    expect(isEntryFor('RECHARGE', { externalId: third }, TRIP)).toBe(true);
  });

  it('are not mixed up when the id of a person ends in digits only', () => {
    const person = 'aaaaaaaa-bbbb-4ccc-8ddd-111111111111';
    const own = `${startOfEntryIds('EXCESS', TRIP)}${person}`;
    expect(firstEntryId(own)).toBe(own);
    expect(nextEntryId(own)).toBe(`${own}-2`);
  });
});
