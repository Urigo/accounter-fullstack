import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  businessDaysBetween,
  securityEventDateProblems,
  securityExecutionEventDate,
  type EventDateCheckExecution,
} from '../security-event-date.helper.js';

/*
 * The date a securities execution is priced at: the date it actually happened on. All dates and
 * prices are made up.
 */

const TRADE: TimelessDateString = '2025-03-10';
const SETTLED: TimelessDateString = '2025-03-12';
const PAID: TimelessDateString = '2025-03-14';

function execution(overrides: Partial<EventDateCheckExecution>): EventDateCheckExecution {
  return {
    trade_type: 'קניה',
    payment_type: null,
    trade_date: TRADE,
    value_date: SETTLED,
    settlement_date: SETTLED,
    payment_date: null,
    trade_price: '100',
    trade_currency: 'דולר ארה"ב',
    symbol: 'MOCK',
    security: '7654321',
    isin: 'US0000000001',
    ...overrides,
  };
}

describe('securityExecutionEventDate', () => {
  it.each([
    ['a buy', 'קניה'],
    ['a sale', 'מכירה'],
    ['a transfer out of a series exchange', 'העברה לחובת הפקדון'],
    ['a transfer in of a series exchange', 'העברה לזכות הפקדון'],
  ])('is the trade date of %s', (_, tradeType) => {
    expect(
      securityExecutionEventDate(execution({ trade_type: tradeType, payment_date: PAID })),
    ).toEqual({ date: TRADE, source: 'TRADE_DATE' });
  });

  it('is the redemption date of a redemption', () => {
    expect(
      securityExecutionEventDate(
        execution({ trade_type: 'פדיון', payment_type: 'פידיון', payment_date: PAID }),
      ),
    ).toEqual({ date: PAID, source: 'REDEMPTION_DATE' });
  });

  it('is the trade date of a redemption that reports no payment date', () => {
    expect(securityExecutionEventDate(execution({ trade_type: 'פדיון' }))).toEqual({
      date: TRADE,
      source: 'TRADE_DATE',
    });
  });

  it('is the trade date of a dividend, whatever payment and value dates the bank reports', () => {
    expect(
      securityExecutionEventDate(execution({ trade_type: 'דבידנד תשלום', payment_date: PAID })),
    ).toEqual({ date: TRADE, source: 'TRADE_DATE' });
  });

  it('is the payment date of an interest payment', () => {
    expect(
      securityExecutionEventDate(execution({ trade_type: 'ריבית תשלום', payment_date: PAID })),
    ).toEqual({ date: PAID, source: 'PAYMENT_DATE' });
  });

  it('is the value date of an interest payment that reports no payment date, else its trade date', () => {
    const interest = execution({ trade_type: 'ריבית תשלום' });
    expect(securityExecutionEventDate(interest)).toEqual({ date: SETTLED, source: 'VALUE_DATE' });
    expect(securityExecutionEventDate({ ...interest, value_date: null })).toEqual({
      date: TRADE,
      source: 'TRADE_DATE',
    });
  });

  it('is the distribution date of a dividend in kind', () => {
    expect(
      securityExecutionEventDate(
        execution({
          trade_type: 'הטבה חלוקת מניות',
          payment_type: 'דיבידנד בעין',
          payment_date: PAID,
        }),
      ),
    ).toEqual({ date: SETTLED, source: 'DISTRIBUTION_DATE' });
  });

  it('is a corrected date entered by hand, whatever the execution', () => {
    expect(
      securityExecutionEventDate(execution({ trade_type: 'פדיון', payment_date: PAID }), {
        eventDate: '2025-03-09',
        note: 'the bank dated it a day late',
      }),
    ).toEqual({ date: '2025-03-09', source: 'OVERRIDE', note: 'the bank dated it a day late' });
  });
});

describe('businessDaysBetween', () => {
  it('counts the weekdays after the first date, up to and including the last', () => {
    // Friday 7 Mar to Monday 10 Mar: only the Monday
    expect(businessDaysBetween('2025-03-07', '2025-03-10')).toBe(1);
    // Monday to the next Monday
    expect(businessDaysBetween('2025-03-03', '2025-03-10')).toBe(5);
    expect(businessDaysBetween('2025-03-10', '2025-03-10')).toBe(0);
  });
});

describe('securityEventDateProblems', () => {
  const check = (
    overrides: Partial<EventDateCheckExecution>,
    dayEndPrice?: Parameters<typeof securityEventDateProblems>[2],
  ) => {
    const row = execution(overrides);
    return securityEventDateProblems(row, securityExecutionEventDate(row), dayEndPrice);
  };

  it('passes a trade that settled two business days later at the day-end price', () => {
    expect(check({}, { date: TRADE, close: 100, currency: 'USD' })).toEqual([]);
  });

  it('flags a trade date after the settlement or the value date', () => {
    expect(check({ settlement_date: '2025-03-07', value_date: '2025-03-06' })).toEqual([
      'The dates of the execution of MOCK (US0000000001) on 2025-03-10 are out of order: its trade date, 2025-03-10, is after its settlement date (2025-03-07) and value date (2025-03-06). Check its event date, and set it by hand: to the right date if it is wrong, or to the same date to confirm it.',
    ]);
  });

  it('flags a trade that settled more than five business days later', () => {
    expect(check({ settlement_date: '2025-03-18' })).toEqual([
      expect.stringContaining('settled 6 business days after its trade date'),
    ]);
    expect(check({ settlement_date: '2025-03-17' })).toEqual([]);
  });

  it('does not flag the gap between a dividend and its payment', () => {
    expect(
      check({ trade_type: 'דבידנד תשלום', settlement_date: '2025-04-30', value_date: '2025-04-30' }),
    ).toEqual([]);
  });

  it('flags a trade price far from the day-end price, against the last close before a holiday', () => {
    expect(check({ trade_price: '70' }, { date: '2025-03-07', close: 100, currency: 'usd' })).toEqual(
      [
        "The execution of MOCK (US0000000001) on 2025-03-10 traded at 70 USD, 30% below the security's day-end price of 100 USD on 2025-03-07, the last trading day before it. Check its event date, and set it by hand: to the right date if it is wrong, or to the same date to confirm it.",
      ],
    );
  });

  it('skips the price check without a close in the same unit, or one recent enough', () => {
    expect(check({ trade_price: '70' }, { date: TRADE, close: 100, currency: 'GBX' })).toEqual([]);
    expect(check({ trade_price: '70' }, { date: '2025-03-01', close: 100, currency: 'USD' })).toEqual(
      [],
    );
    expect(check({ trade_price: null }, { date: TRADE, close: 100, currency: 'USD' })).toEqual([]);
  });

  it('reports nothing once the date is set by hand, whatever the scraped dates and price', () => {
    const row = execution({ trade_price: '70', settlement_date: '2025-03-07' });
    expect(
      securityEventDateProblems(
        row,
        securityExecutionEventDate(row, { eventDate: TRADE, note: 'confirmed with the broker' }),
        { date: TRADE, close: 100, currency: 'USD' },
      ),
    ).toEqual([]);
  });
});
