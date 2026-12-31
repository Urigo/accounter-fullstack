import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { RawBusinessTransactionsSum } from '../../../../shared/types/index.js';
import {
  describeRevaluedCurrencies,
  getHeldForeignCurrencies,
  getMultiCurrencyRevaluation,
  isRevaluationToBook,
} from '../multi-currency-revaluation.helper.js';

/*
 * Amounts are fictional. A balance is credit minus debit, so an asset (a deposit held with a
 * supplier) has a negative balance.
 */

/** Ledger sums of one entity: `local` is its local balance, `foreign` its balance per currency */
function sums(
  local: number,
  foreign: Partial<Record<Currency, number>> = {},
): RawBusinessTransactionsSum {
  const result = Object.fromEntries(
    Object.values(Currency).map(currency => [currency, { credit: 0, debit: 0, total: 0 }]),
  ) as unknown as RawBusinessTransactionsSum;
  result.businessId = 'tax-category';
  result.fingerprintTuples = [];
  result[Currency.Ils].total = local;
  for (const [currency, total] of Object.entries(foreign)) {
    result[currency as Currency].total = total;
  }
  return result;
}

const RATES = new Map<Currency, number>([
  [Currency.Usd, 3.5],
  [Currency.Eur, 4],
]);

describe('getHeldForeignCurrencies', () => {
  it('lists the foreign currencies with a balance, not the local one or rounding remainders', () => {
    expect(
      getHeldForeignCurrencies(
        sums(-1000, { [Currency.Usd]: -100, [Currency.Eur]: 0, [Currency.Gbp]: -1.8e-12 }),
        Currency.Ils,
      ),
    ).toEqual([Currency.Usd]);
  });
});

describe('getMultiCurrencyRevaluation', () => {
  it('revalues a balance in one currency to its rate', () => {
    // 1,000 USD carried at 3.2 (3,200), worth 3,500 at 3.5: the asset is debited 300
    const result = getMultiCurrencyRevaluation(
      sums(-3200, { [Currency.Usd]: -1000 }),
      Currency.Ils,
      RATES,
    );
    expect(result.diff).toBeCloseTo(300);
    expect(result.currencies).toEqual([{ currency: Currency.Usd, balance: -1000, rate: 3.5 }]);
    expect(result.missingRates).toEqual([]);
  });

  it('revalues a balance held in several currencies, each to its own rate', () => {
    // 1,000 USD (3,500) and 500 EUR (2,000) are worth 5,500, carried at 5,800: credited 300
    const result = getMultiCurrencyRevaluation(
      sums(-5800, { [Currency.Usd]: -1000, [Currency.Eur]: -500 }),
      Currency.Ils,
      RATES,
    );
    expect(result.diff).toBeCloseTo(-300);
    expect(result.currencies.map(({ currency }) => currency).sort()).toEqual([
      Currency.Eur,
      Currency.Usd,
    ]);
  });

  it('takes the whole local balance as the carrying value of the foreign balances', () => {
    // local-only records (an exchange difference, an earlier revaluation) are already in the
    // local balance: once the foreign balance is gone, revaluation clears what is left
    const result = getMultiCurrencyRevaluation(sums(-120, {}), Currency.Ils, RATES);
    expect(result.currencies).toEqual([]);
    expect(result.diff).toBeCloseTo(-120);
  });

  it('books nothing for a balance already at the rate', () => {
    const result = getMultiCurrencyRevaluation(
      sums(-3500, { [Currency.Usd]: -1000 }),
      Currency.Ils,
      RATES,
    );
    expect(isRevaluationToBook(result.diff)).toBe(false);
  });

  it('reports the currencies with no rate and revalues nothing', () => {
    const result = getMultiCurrencyRevaluation(
      sums(-5000, { [Currency.Usd]: -1000, [Currency.Gbp]: -300 }),
      Currency.Ils,
      RATES,
    );
    expect(result.missingRates).toEqual([Currency.Gbp]);
    expect(result.diff).toBe(0);
  });
});

describe('isRevaluationToBook', () => {
  it('books half a cent and above, either way', () => {
    expect(isRevaluationToBook(0.004)).toBe(false);
    expect(isRevaluationToBook(-0.005)).toBe(true);
    expect(isRevaluationToBook(12.3)).toBe(true);
  });
});

describe('describeRevaluedCurrencies', () => {
  it('names each balance and its rate', () => {
    expect(
      describeRevaluedCurrencies([
        { currency: Currency.Usd, balance: -1000, rate: 3.5 },
        { currency: Currency.Eur, balance: -500.5, rate: 4 },
      ]),
    ).toBe('USD -1,000.00 @ 3.5, EUR -500.50 @ 4');
  });
});
