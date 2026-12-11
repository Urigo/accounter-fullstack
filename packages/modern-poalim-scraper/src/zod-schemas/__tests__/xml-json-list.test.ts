import { describe, expect, it } from 'vitest';
import {
  isCalendarDay,
  isMytradeNoDate,
  mytradeDate,
  mytradeTimestamp,
  mytradeTradingDay,
} from '../xml-json-list.js';

const messages = (result: { error?: { issues: Array<{ message: string }> } }) =>
  result.error?.issues.map(issue => issue.message);

describe('isCalendarDay', () => {
  it.each(['0001-01-01', '0099-12-31', '2024-01-15', '2024-02-29'])(
    'reads %s as a calendar day, in any year',
    value => {
      expect(isCalendarDay(value)).toBe(true);
    },
  );

  it.each(['2024-02-30', '2023-02-29', '2024-13-01', '0001-00-01'])(
    'refuses %s, which is not a calendar day',
    value => {
      expect(isCalendarDay(value)).toBe(false);
    },
  );
});

describe('isMytradeNoDate', () => {
  it.each([
    '0001-01-01T00:00:00.0000000',
    '0001-01-01T00:00:00',
    '0001-01-01T00:00:00+02:00',
    '0001-01-01T00:00:00Z',
    '0001-01-01',
  ])('reads %s as the bank\'s "no date"', value => {
    expect(isMytradeNoDate(value)).toBe(true);
  });

  it.each([
    '0001-01-01Tgarbage',
    '0001-01-01T10:30:00',
    '0001-01-01T00:00:00.5',
    '0001-01-01T00:00:00+02:00x',
    '0001-01-02',
    '0002-01-01T00:00:00',
  ])('does not read %s as "no date"', value => {
    expect(isMytradeNoDate(value)).toBe(false);
  });
});

describe('mytrade dates', () => {
  it.each(['1900-01-01', '2024-01-15T00:00:00+02:00', '2024-02-29', '2999-12-31'])(
    'mytradeDate reads %s',
    value => {
      expect(mytradeDate.safeParse(value).success).toBe(true);
    },
  );

  it.each(['2024-02-30', '2023-02-29', '2024-13-01'])(
    'mytradeDate refuses %s, which is not a calendar day',
    value => {
      expect(messages(mytradeDate.safeParse(value))).toEqual([`${value} is not a calendar date`]);
    },
  );

  it.each([
    ['1899-12-31', '1899-12-31'],
    ['3000-01-01', '3000-01-01'],
    ['0001-01-02T00:00:00+02:00', '0001-01-02'],
    ['0000-12-31T22:00:00-02:00', '0000-12-31'],
    ['0099-12-31', '0099-12-31'],
  ])('mytradeDate refuses %s, outside the years 1900-2999', (value, day) => {
    expect(messages(mytradeDate.safeParse(value))).toEqual([
      `${day} is outside the years 1900-2999`,
    ]);
  });

  describe.each([
    ['mytradeDate', mytradeDate],
    ['mytradeTradingDay', mytradeTradingDay],
    ['mytradeTimestamp', mytradeTimestamp],
  ] as const)('%s, at the bounds of the years 1900-2999', (_, schema) => {
    const at = (day: string) => `${day}T00:00:00+02:00`;

    it.each(['1900-01-01', '2999-12-31'])('reads %s', day => {
      expect(schema.safeParse(at(day)).success).toBe(true);
    });

    it.each(['1899-12-31', '3000-01-01'])('refuses %s', day => {
      expect(messages(schema.safeParse(at(day)))).toEqual([
        `${day} is outside the years 1900-2999`,
      ]);
    });
  });

  it.each([
    ['mytradeDate', mytradeDate, '0001-01-01T00:00:00'],
    ['mytradeTradingDay', mytradeTradingDay, '0001-01-01'],
    ['mytradeTradingDay', mytradeTradingDay, '0001-01-01T00:00:00+02:00'],
    ['mytradeTimestamp', mytradeTimestamp, '0001-01-01T00:00:00+02:00'],
  ] as const)('%s refuses the bank\'s "no date" %s, where a date is required', (_, schema, value) => {
    expect(messages(schema.safeParse(value))).toEqual([
      `${value} is the bank's "no date", where a date is required`,
    ]);
  });

  it('refuses a malformed year-1 date by its form, not as "no date"', () => {
    expect(messages(mytradeTimestamp.safeParse('0001-01-01Tgarbage'))).toEqual([
      'expected a timestamp like 2024-01-15T00:00:00+02:00, got 0001-01-01Tgarbage',
    ]);
  });
});
