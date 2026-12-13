import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import { GraphQLError } from 'graphql';
import { ExchangeRateNotAvailableError } from '../../../exchange-rates/helpers/exchange.helper.js';
import { CryptoExchangeProvider } from '../../../exchange-rates/providers/crypto-exchange.provider.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { AnnualRevenueReportProvider } from '../../providers/annual-revenue-report.provider.js';
import {
  getAnnualRevenueRecords,
  withDefaultForeignAmounts,
} from '../annual-revenue-data.helper.js';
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

function fakeInjector(providers: Map<unknown, unknown>) {
  return {
    get: (token: unknown) => {
      if (!providers.has(token)) {
        throw new Error('unexpected provider');
      }
      return providers.get(token);
    },
  } as unknown as Injector;
}

function conversionInjector({
  getExchangeRates = async () => 1,
  getStoredUsdRate = async () => null as number | null,
}: {
  getExchangeRates?: (base: Currency, quote: Currency, date: string) => Promise<number>;
  getStoredUsdRate?: (key: { coin: string; date: string }) => Promise<number | null>;
} = {}) {
  const exchange = vi.fn(getExchangeRates);
  const stored = vi.fn(getStoredUsdRate);
  const injector = fakeInjector(
    new Map<unknown, unknown>([
      [ExchangeProvider, { getExchangeRates: exchange }],
      [CryptoExchangeProvider, { getStoredUsdRateLoader: { load: stored } }],
    ]),
  );
  return { injector, exchange, stored };
}

const options = { localCurrency: Currency.Ils };

describe('withDefaultForeignAmounts', () => {
  it('converts local-currency records from the local amount and foreign ones from the original', async () => {
    const { injector, exchange } = conversionInjector({
      getExchangeRates: async base => (base === Currency.Ils ? 0.25 : 1.1),
    });

    const [local, eur] = await withDefaultForeignAmounts(
      injector,
      [
        revenue({ currency: Currency.Ils, amountLocal: 400, amountOriginal: 0 }),
        revenue({ currency: Currency.Eur, amountLocal: 4000, amountOriginal: 1000 }),
      ],
      options,
    );

    expect(local.amountDefaultForeign).toBeCloseTo(100);
    expect(eur.amountDefaultForeign).toBeCloseTo(1100);
    expect(exchange).toHaveBeenCalledWith(Currency.Eur, Currency.Usd, '2025-03-01');
  });

  it('converts crypto from the latest stored USD rate, never through the exchange provider', async () => {
    const { injector, exchange, stored } = conversionInjector({
      getStoredUsdRate: async () => 2000,
    });

    const [eth] = await withDefaultForeignAmounts(
      injector,
      [revenue({ currency: Currency.Eth, amountLocal: 7200, amountOriginal: 0.5 })],
      options,
    );

    expect(eth.amountDefaultForeign).toBe(1000);
    expect(stored).toHaveBeenCalledWith({ coin: 'ETH', date: '2025-03-01' });
    expect(exchange).not.toHaveBeenCalled();
  });

  it('pivots crypto through USD when the foreign currency is not USD', async () => {
    const { injector, exchange } = conversionInjector({
      getStoredUsdRate: async () => 2000,
      getExchangeRates: async () => 0.9,
    });

    const [eth] = await withDefaultForeignAmounts(
      injector,
      [revenue({ currency: Currency.Eth, amountOriginal: 0.5 })],
      { localCurrency: Currency.Ils, foreignCurrency: Currency.Eur },
    );

    expect(eth.amountDefaultForeign).toBeCloseTo(900);
    expect(exchange).toHaveBeenCalledWith(Currency.Usd, Currency.Eur, '2025-03-01');
  });

  it('uses the local currency it is given, not the session tenant', async () => {
    const { injector, exchange } = conversionInjector({ getExchangeRates: async () => 0.5 });

    const [usd] = await withDefaultForeignAmounts(
      injector,
      [revenue({ currency: Currency.Eur, amountLocal: 100, amountOriginal: 40 })],
      { localCurrency: Currency.Eur },
    );

    // EUR is this owner's local currency: the local amount is converted
    expect(usd.amountDefaultForeign).toBe(50);
    expect(exchange).toHaveBeenCalledWith(Currency.Eur, Currency.Usd, '2025-03-01');
  });

  it('counts records with no rate as 0, keeps local amounts and warns once per call', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { injector } = conversionInjector({
      getExchangeRates: async () => {
        throw new ExchangeRateNotAvailableError('no rate');
      },
    });

    const converted = await withDefaultForeignAmounts(
      injector,
      [
        revenue({ id: '1', currency: Currency.Eur, amountLocal: 4000, amountOriginal: 1000 }),
        revenue({ id: '2', currency: Currency.Eur, amountLocal: 400, amountOriginal: 100 }),
        revenue({ id: '3', currency: Currency.Eth, amountLocal: 100, amountOriginal: 1 }),
      ],
      options,
    );

    expect(converted.map(record => record.amountDefaultForeign)).toEqual([0, 0, 0]);
    expect(converted.map(record => record.amountLocal)).toEqual([4000, 400, 100]);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toContain('3 record(s)');
    warn.mockRestore();
  });

  it('counts a coin with no stored rate as 0 too', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { injector } = conversionInjector({ getStoredUsdRate: async () => null });

    const [eth] = await withDefaultForeignAmounts(
      injector,
      [revenue({ currency: Currency.Eth, amountLocal: 100, amountOriginal: 1 })],
      options,
    );

    expect(eth.amountDefaultForeign).toBe(0);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('propagates any error that is not a missing rate', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const forbidden = conversionInjector({
      getExchangeRates: async () => {
        throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } });
      },
    });
    const queryFailed = conversionInjector({
      getStoredUsdRate: async () => {
        throw new Error('connection terminated');
      },
    });

    await expect(
      withDefaultForeignAmounts(
        forbidden.injector,
        [revenue({ currency: Currency.Eur, amountOriginal: 10 })],
        options,
      ),
    ).rejects.toThrow('Forbidden');
    await expect(
      withDefaultForeignAmounts(
        queryFailed.injector,
        [revenue({ currency: Currency.Eth, amountOriginal: 1 })],
        options,
      ),
    ).rejects.toThrow('connection terminated');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('does not ask for a rate when there is nothing to convert', async () => {
    const { injector, exchange, stored } = conversionInjector();

    const [converted] = await withDefaultForeignAmounts(
      injector,
      [revenue({ currency: Currency.Gbp, amountLocal: 0, amountOriginal: 0 })],
      options,
    );

    expect(converted.amountDefaultForeign).toBe(0);
    expect(exchange).not.toHaveBeenCalled();
    expect(stored).not.toHaveBeenCalled();
  });
});

describe('getAnnualRevenueRecords', () => {
  it('maps rows to records, with no country when there is no customer', async () => {
    const getNormalizedRevenueRecords = vi.fn(async () => [
      {
        id: 'lr-1',
        charge_id: 'charge-1',
        amount_local: '3600.50',
        amount_foreign: '1000',
        currency: 'USD',
        date: '2025-04-10',
        reference: 'INV-1',
        description: 'Consulting',
        business_id: 'customer-1',
        country: 'USA',
      },
      {
        id: 'lr-2',
        charge_id: 'charge-2',
        amount_local: '-250',
        amount_foreign: null,
        currency: 'ILS',
        date: '2025-05-01',
        reference: null,
        description: null,
        business_id: null,
        country: null,
      },
    ]);
    const injector = fakeInjector(
      new Map<unknown, unknown>([[AnnualRevenueReportProvider, { getNormalizedRevenueRecords }]]),
    );

    const records = await getAnnualRevenueRecords(injector, { ownerId: 'owner-1', year: 2025 });

    expect(getNormalizedRevenueRecords).toHaveBeenCalledWith({
      revenueSortCodes: [800, 810],
      ownerId: 'owner-1',
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
    });
    expect(records).toEqual([
      {
        id: 'lr-1',
        chargeId: 'charge-1',
        businessId: 'customer-1',
        country: 'USA',
        amountLocal: 3600.5,
        amountOriginal: 1000,
        currency: 'USD',
        date: '2025-04-10',
        description: 'Consulting',
        reference: 'INV-1',
      },
      {
        id: 'lr-2',
        chargeId: 'charge-2',
        businessId: null,
        country: null,
        amountLocal: -250,
        amountOriginal: 0,
        currency: 'ILS',
        date: '2025-05-01',
        description: null,
        reference: null,
      },
    ]);
  });
});
