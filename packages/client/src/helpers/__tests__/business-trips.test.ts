import { describe, expect, it } from 'vitest';
import {
  daysLabel,
  flightClassLabel,
  hasCeiling,
  inSummaryOrder,
  nightsLabel,
  privateDaysLabel,
} from '../business-trips.js';

describe('the words of a business trip', () => {
  it('puts the rows of a summary in the order of a report', () => {
    const types = ['TOTAL', 'OTHER', 'CAR_RENTAL', 'FLIGHT', 'ACCOMMODATION'];
    expect(inSummaryOrder(types.map(type => ({ type }))).map(({ type }) => type)).toEqual([
      'FLIGHT',
      'ACCOMMODATION',
      'CAR_RENTAL',
      'OTHER',
      'TOTAL',
    ]);
  });

  it('knows which kinds have a ceiling', () => {
    expect(
      ['FLIGHT', 'ACCOMMODATION', 'TRAVEL_AND_SUBSISTENCE', 'CAR_RENTAL', 'OTHER', 'TOTAL'].filter(
        hasCeiling,
      ),
    ).toEqual(['ACCOMMODATION', 'TRAVEL_AND_SUBSISTENCE', 'CAR_RENTAL']);
  });

  it('names the class of a flight, and shows one it does not know as it is', () => {
    expect(flightClassLabel('FIRST_CLASS')).toBe('First class');
    expect(flightClassLabel('SOMETHING_NEW')).toBe('SOMETHING_NEW');
    expect(flightClassLabel(null)).toBeNull();
  });

  it('counts one and many', () => {
    expect([nightsLabel(1), nightsLabel(2)]).toEqual(['1 night', '2 nights']);
    expect([daysLabel(1), daysLabel(0.5)]).toEqual(['1 day', '0.5 days']);
    expect([privateDaysLabel(1), privateDaysLabel(3)]).toEqual(['1 private day', '3 private days']);
  });
});
