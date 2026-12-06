import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { withDefaultForeignAmounts } from '../annual-revenue-data.helper.js';
import type { AnnualRevenueRecord } from '../annual-revenue.helper.js';

function revenue(overrides: Partial<AnnualRevenueRecord>): AnnualRevenueRecord {
  return {
    id: 'r',
    chargeId: 'c',
    businessId: 'b',
    country: 'USA',
    amountLocal: 0,
    amountOriginal: 0,
    currency: Currency.Ils,
    date: '2025-03-01',
    description: null,
    reference: null,
    ...overrides,
  };
}

function fakeInjector(getExchangeRates: ExchangeProvider['getExchangeRates']) {
  return {
    get: (token: unknown) => {
      if (token === ExchangeProvider) {
        return { getExchangeRates };
      }
      if (token === AdminContextProvider) {
        return { getVerifiedAdminContext: async () => ({ defaultLocalCurrency: Currency.Ils }) };
      }
      throw new Error('unexpected provider');
    },
  } as unknown as Injector;
}

describe('withDefaultForeignAmounts', () => {
  it('converts local-currency records from the local amount and foreign ones from the original', async () => {
    const getExchangeRates = vi.fn(async (base: Currency) => (base === Currency.Ils ? 0.25 : 1.1));

    const [local, eur, usd] = await withDefaultForeignAmounts(fakeInjector(getExchangeRates), [
      revenue({ currency: Currency.Ils, amountLocal: 400, amountOriginal: 0 }),
      revenue({ currency: Currency.Eur, amountLocal: 4000, amountOriginal: 1000 }),
      revenue({ currency: Currency.Usd, amountLocal: 3600, amountOriginal: 1000 }),
    ]);

    expect(local.amountDefaultForeign).toBeCloseTo(100);
    expect(eur.amountDefaultForeign).toBeCloseTo(1100);
    expect(getExchangeRates).toHaveBeenCalledWith(Currency.Eur, Currency.Usd, '2025-03-01');
    expect(usd.amountDefaultForeign).toBeCloseTo(1100); // mocked rate for any non-local base
  });

  it('counts a record with no rate as 0 without touching its local amount', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const getExchangeRates = vi.fn(async () => {
      throw new Error('no rate');
    });

    const [converted] = await withDefaultForeignAmounts(fakeInjector(getExchangeRates), [
      revenue({ currency: Currency.Eur, amountLocal: 4000, amountOriginal: 1000 }),
    ]);

    expect(converted.amountDefaultForeign).toBe(0);
    expect(converted.amountLocal).toBe(4000);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('does not ask for a rate when there is nothing to convert', async () => {
    const getExchangeRates = vi.fn(async () => 1);

    const [converted] = await withDefaultForeignAmounts(fakeInjector(getExchangeRates), [
      revenue({ currency: Currency.Gbp, amountLocal: 0, amountOriginal: 0 }),
    ]);

    expect(converted.amountDefaultForeign).toBe(0);
    expect(getExchangeRates).not.toHaveBeenCalled();
  });
});
