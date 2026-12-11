import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  marketPriceCurrency,
  marketUnitPrice,
  marketValueOf,
  mergeMarketPriceHistories,
  pickMarketPrice,
  quantitiesByAccountOnDate,
  quantityOnDate,
  toCurrencyDivider,
  type SecurityMarketPriceSource,
} from '../security-market-price.helper.js';
import type { PositionExecution } from '../security-position.helper.js';

/* Reading stored market prices. All keys, prices and units are made up. */

describe('toCurrencyDivider', () => {
  it('reads a stored divider, and null as 1', () => {
    expect(toCurrencyDivider('100')).toBe(100);
    expect(toCurrencyDivider('1')).toBe(1);
    expect(toCurrencyDivider(null)).toBe(1);
    expect(toCurrencyDivider('0')).toBe(1);
  });
});

describe('marketUnitPrice', () => {
  it('applies the divider and the split factor', () => {
    expect(marketUnitPrice({ closePrice: 12_000, currencyDivider: 100, splitFactor: 1 })).toBe(120);
    expect(marketUnitPrice({ closePrice: 50, currencyDivider: 1, splitFactor: 2 })).toBe(100);
  });
});

describe('marketPriceCurrency', () => {
  it('maps a known code, and nothing else', () => {
    expect(marketPriceCurrency('USD')).toBe(Currency.Usd);
    expect(marketPriceCurrency('ils')).toBe(Currency.Ils);
    expect(marketPriceCurrency('XYZ')).toBeNull();
    expect(marketPriceCurrency(null)).toBeNull();
    expect(marketPriceCurrency('  ')).toBeNull();
  });
});

describe('pickMarketPrice', () => {
  const price = (securityKey: string, date: TimelessDateString, source: SecurityMarketPriceSource) => ({
    securityKey,
    date,
    source,
  });

  it('takes the newest price of any key', () => {
    expect(
      pickMarketPrice([
        price('99000001', '2026-11-27', 'HISTORY'),
        price('99000002', '2026-11-30', 'LAST_KNOWN'),
        null,
      ]),
    ).toEqual(price('99000002', '2026-11-30', 'LAST_KNOWN'));
  });

  it('on the same date, prefers a history close, then the lowest key', () => {
    expect(
      pickMarketPrice([
        price('99000001', '2026-11-30', 'LAST_KNOWN'),
        price('99000003', '2026-11-30', 'HISTORY'),
        price('99000002', '2026-11-30', 'HISTORY'),
      ]),
    ).toEqual(price('99000002', '2026-11-30', 'HISTORY'));
  });

  it('is null with no price', () => {
    expect(pickMarketPrice([null, undefined])).toBeNull();
  });
});

describe('mergeMarketPriceHistories', () => {
  it('orders by date, then key', () => {
    const merged = mergeMarketPriceHistories([
      [
        { securityKey: '99000002', date: '2026-11-02' as TimelessDateString },
        { securityKey: '99000002', date: '2026-11-03' as TimelessDateString },
      ],
      [{ securityKey: '99000001', date: '2026-11-02' as TimelessDateString }],
    ]);

    expect(merged.map(row => `${row.date}:${row.securityKey}`)).toEqual([
      '2026-11-02:99000001',
      '2026-11-02:99000002',
      '2026-11-03:99000002',
    ]);
  });
});

describe('quantityOnDate', () => {
  const execution = (
    tradeDate: TimelessDateString,
    tradeType: string,
    units: number,
  ): PositionExecution => ({
    trade_date: tradeDate,
    trade_type: tradeType,
    nv: String(units),
    net_value_trade_currency: '0',
    trade_currency: 'דולר ארה"ב',
  });

  const executions = [
    execution('2026-01-05', 'קניה', 10),
    execution('2026-03-01', 'מכירה', 4),
    execution('2026-06-10', 'העברה לזכות הפקדון', 6),
  ];

  it('counts the executions traded on or before the date', () => {
    expect(quantityOnDate(executions, '2026-01-04')).toBe(0);
    expect(quantityOnDate(executions, '2026-01-05')).toBe(10);
    expect(quantityOnDate(executions, '2026-06-09')).toBe(6);
    expect(quantityOnDate(executions, '2026-06-10')).toBe(12);
  });
});

describe('quantitiesByAccountOnDate', () => {
  const execution = (
    accountNumber: number,
    tradeDate: TimelessDateString,
    tradeType: string,
    units: number,
  ) => ({
    trade_date: tradeDate,
    trade_type: tradeType,
    nv: String(units),
    net_value_trade_currency: '0',
    trade_currency: 'דולר ארה"ב',
    bank_number: 12,
    branch_number: 600,
    account_number: accountNumber,
  });

  it('counts each account on its own, on or before the date', () => {
    const quantities = quantitiesByAccountOnDate(
      [
        execution(111111, '2026-01-05', 'קניה', 10),
        execution(222222, '2026-01-05', 'קניה', 20),
        execution(111111, '2026-06-10', 'העברה לזכות הפקדון', 10),
        execution(222222, '2026-06-12', 'העברה לזכות הפקדון', 20),
      ],
      '2026-06-11',
    );

    expect(quantities).toEqual(
      new Map([
        ['12-600-111111', 20],
        ['12-600-222222', 20],
      ]),
    );
  });
});

describe('marketValueOf', () => {
  const ils = { closePrice: 12_000, currencyDivider: 100, currencyCode: 'ILS' };

  it('multiplies the units by the real unit price', () => {
    expect(marketValueOf([{ quantity: 10, splitFactor: 1 }], ils)).toEqual({
      amount: 1200,
      currency: Currency.Ils,
    });
  });

  it('adds up the shares, each at its own split factor', () => {
    expect(
      marketValueOf(
        [
          { quantity: 20, splitFactor: 1 },
          { quantity: 10, splitFactor: 2 },
        ],
        ils,
      ),
    ).toEqual({ amount: 20 * 120 + 10 * 240, currency: Currency.Ils });
  });

  it('is null without a price, or with a currency we do not know', () => {
    expect(marketValueOf([{ quantity: 10, splitFactor: 1 }], null)).toBeNull();
    expect(
      marketValueOf([{ quantity: 10, splitFactor: 1 }], {
        closePrice: 100,
        currencyDivider: 1,
        currencyCode: 'XYZ',
      }),
    ).toBeNull();
  });
});
