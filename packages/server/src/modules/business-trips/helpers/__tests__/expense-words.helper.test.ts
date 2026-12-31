import { describe, expect, it } from 'vitest';
import { detailsInWords, guessTripCategory, shareWord } from '../expense-words.helper.js';

describe('guessTripCategory', () => {
  it.each([
    ['Airfare', 'FLIGHT'],
    ['טיסות לחו"ל', 'FLIGHT'],
    ['Hotel & lodging', 'ACCOMMODATION'],
    ['לינה', 'ACCOMMODATION'],
    ['Metropol Hotel', 'ACCOMMODATION'],
    ['Car rental', 'CAR_RENTAL'],
    ['Fuel', 'CAR_RENTAL'],
    ['רכב שכור', 'CAR_RENTAL'],
    ['Meals', 'TRAVEL_AND_SUBSISTENCE'],
    ['אש"ל', 'TRAVEL_AND_SUBSISTENCE'],
    ['רכבת', 'TRAVEL_AND_SUBSISTENCE'],
    ['Conference fees', 'OTHER'],
    ['Business cards', 'OTHER'],
    ['Sales training', 'OTHER'],
    [null, 'OTHER'],
  ])('takes %s for %s', (text, category) => {
    expect(guessTripCategory(text)).toBe(category);
  });

  it.each([
    ['Taxi to the hotel', 'TRAVEL_AND_SUBSISTENCE'],
    ['Hotel with breakfast', 'ACCOMMODATION'],
    ['Dinner after the flight', 'TRAVEL_AND_SUBSISTENCE'],
    ['מונית מהמלון', 'TRAVEL_AND_SUBSISTENCE'],
  ])('takes "%s" for what it mentions first', (text, category) => {
    expect(guessTripCategory(text)).toBe(category);
  });
});

describe('shareWord', () => {
  it('looks at whole words, whether one or many are meant', () => {
    expect(shareWord('PC Travel Meals', 'Meal with a customer')).toBe(true);
    expect(shareWord('Business cards', 'Car rental and its fuel')).toBe(false);
    expect(shareWord('ארוחות', 'ארוחות עסקיות')).toBe(true);
  });

  it('does not go by words that say nothing', () => {
    expect(shareWord('Dinner and drinks', 'Taxi and public transport')).toBe(false);
    expect(shareWord('Other expenses', 'Expenses of the office')).toBe(false);
    expect(shareWord(null, 'Meals')).toBe(false);
  });
});

describe('detailsInWords', () => {
  it.each([
    ['TLV-CDG, economy', 'ECONOMY'],
    ['Premium Economy to Boston', 'PREMIUM_ECONOMY'],
    ['טיסה במחלקת עסקים', 'BUSINESS'],
    ['First class, one way', 'FIRST_CLASS'],
    ['TLV-CDG and back', null],
  ])('reads the class of the flight "%s" as %s', (text, flightClass) => {
    expect(detailsInWords('FLIGHT', [text])).toEqual({
      flightClass,
      nights: null,
      rentalDays: null,
      isFuel: false,
    });
  });

  it.each([
    ['Example Hotel, 4 nights', 4],
    ['מלון לדוגמה 12 לילות', 12],
    ['1 night in transit', 1],
    ['Hotel, invoice 20261', null],
    ['Hotel 0 nights', null],
  ])('reads the nights of the stay "%s" as %s', (text, nights) => {
    expect(detailsInWords('ACCOMMODATION', [text]).nights).toBe(nights);
  });

  it('reads the days of a rented car, and tells its fuel apart', () => {
    expect(detailsInWords('CAR_RENTAL', ['Compact car, 5 days'])).toMatchObject({
      rentalDays: 5,
      isFuel: false,
    });
    expect(detailsInWords('CAR_RENTAL', ['Fuel for 5 days'])).toMatchObject({
      rentalDays: null,
      isFuel: true,
    });
    // the name of its type covers both, so its own words decide
    const typeName = 'Car rental and its fuel';
    expect(detailsInWords('CAR_RENTAL', ['Small car, 3 days, with fuel', typeName])).toMatchObject({
      rentalDays: 3,
      isFuel: false,
    });
    expect(detailsInWords('CAR_RENTAL', [null, 'Example station', 'Fuel', typeName]).isFuel).toBe(
      true,
    );
  });

  it('keeps to the category of the line, whatever its words are', () => {
    expect(detailsInWords('OTHER', ['Business class lounge, 2 nights of fuel'])).toEqual({
      flightClass: null,
      nights: null,
      rentalDays: null,
      isFuel: false,
    });
  });
});
