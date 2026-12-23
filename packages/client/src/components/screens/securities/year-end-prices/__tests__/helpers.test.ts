import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../../gql/graphql.js';
import {
  assessPriceSourcesDeviation,
  changedPrices,
  formatShare,
  parsePriceDraft,
  resolveYearEndPricesYear,
  selectableYearEndPricesYears,
  type PriceRow,
} from '../helpers.js';

const TODAY = new Date(2026, 1, 15);

describe('resolveYearEndPricesYear', () => {
  it('takes a year it offers from the URL, and the last year otherwise', () => {
    expect(resolveYearEndPricesYear('2024', TODAY)).toBe(2024);
    expect(resolveYearEndPricesYear(null, TODAY)).toBe(2025);
    expect(resolveYearEndPricesYear('2027', TODAY)).toBe(2025);
    expect(resolveYearEndPricesYear('1999', TODAY)).toBe(2025);
    expect(resolveYearEndPricesYear('twenty', TODAY)).toBe(2025);
  });

  it('offers the years up to this one, newest first', () => {
    const years = selectableYearEndPricesYears(TODAY);
    expect(years[0]).toBe(2026);
    expect(years.at(-1)).toBe(2015);
  });
});

describe('parsePriceDraft', () => {
  it('reads a non-negative number, with thousands separators', () => {
    expect(parsePriceDraft('120.5')).toBe(120.5);
    expect(parsePriceDraft(' 1,234.75 ')).toBe(1234.75);
    expect(parsePriceDraft('0')).toBe(0);
    expect(parsePriceDraft('.5')).toBe(0.5);
  });

  it('reads an empty field as no price, and anything else as invalid', () => {
    expect(parsePriceDraft('  ')).toBeNull();
    expect(parsePriceDraft('-3')).toBe('invalid');
    expect(parsePriceDraft('12abc')).toBe('invalid');
    expect(parsePriceDraft('1e3')).toBe('invalid');
  });
});

describe('changedPrices', () => {
  const rows: PriceRow[] = [
    { securityId: 'priced', currency: Currency.Usd, savedPrice: 100 },
    { securityId: 'unpriced', currency: Currency.Usd, savedPrice: null },
    { securityId: 'no-currency', currency: null, savedPrice: null },
  ];

  it('sends the prices typed that differ from the saved ones; an emptied field removes one', () => {
    expect(changedPrices(rows, { priced: '', unpriced: '55.5', 'no-currency': '3' })).toEqual({
      changes: [
        { securityId: 'priced', price: null, currency: Currency.Usd },
        { securityId: 'unpriced', price: 55.5, currency: Currency.Usd },
      ],
      invalid: [],
    });
  });

  it('skips a price typed back to the saved one, and lists invalid ones', () => {
    expect(changedPrices(rows, { priced: '100.00', unpriced: 'abc' })).toEqual({
      changes: [],
      invalid: ['unpriced'],
    });
  });
});

describe('assessPriceSourcesDeviation', () => {
  it('allows closes of one day 1% apart, and those of two days 2%', () => {
    expect(assessPriceSourcesDeviation(null, true)).toBe('ok');
    expect(assessPriceSourcesDeviation(0.01, true)).toBe('ok');
    expect(assessPriceSourcesDeviation(0.015, true)).toBe('check');
    expect(assessPriceSourcesDeviation(0.015, false)).toBe('ok');
    expect(assessPriceSourcesDeviation(0.03, false)).toBe('check');
  });

  it('reads more than 5% as two different prices', () => {
    expect(assessPriceSourcesDeviation(0.05, true)).toBe('check');
    expect(assessPriceSourcesDeviation(0.051, false)).toBe('mismatch');
    expect(formatShare(0.5)).toBe('50%');
  });
});
