import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import {
  ExchangeRateNotAvailableError,
  UnsupportedCurrencyError,
} from '../../../exchange-rates/helpers/exchange.helper.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import type { SecurityMarketPriceProto, SecurityMarketValueProto } from '../../types.js';
import { securityMarketPricesResolvers } from '../security-market-prices.resolver.js';

/* The market value resolvers. All prices, rates and units are made up. */

const DATE = '2026-06-30' as TimelessDateString;

/** Rates to ILS by currency; a currency missing here has no rate stored */
const RATES: Partial<Record<Currency, number>> = { [Currency.Usd]: 4 };

function injectorWith(defaultLocalCurrency: Currency): Injector {
  return {
    get: (token: unknown) => {
      if (token === AdminContextProvider) {
        return { getVerifiedAdminContext: async () => ({ defaultLocalCurrency }) };
      }
      if (token === ExchangeProvider) {
        return {
          getExchangeRates: async (base: Currency, quote: Currency) => {
            if (base === quote) {
              return 1;
            }
            if (base === Currency.Sek) {
              throw new UnsupportedCurrencyError(`New account currency ${base}`);
            }
            if (base === Currency.Jpy) {
              throw new Error('the database is down');
            }
            const rate = RATES[base];
            if (rate == null) {
              throw new ExchangeRateNotAvailableError(`No ${base} rate on ${DATE}`);
            }
            return rate;
          },
        };
      }
      throw new Error(`Unexpected provider token: ${String(token)}`);
    },
  } as unknown as Injector;
}

const price = (currencyCode: string): SecurityMarketPriceProto => ({
  id: 'price-1',
  ownerId: 'owner',
  securityKey: '99000001',
  date: DATE,
  source: 'HISTORY',
  closePrice: 50,
  currencyDivider: 1,
  currencyCode,
  fetchedAt: new Date('2026-06-30T00:00:00Z'),
  basisRestatementId: null,
  splitFactor: 1,
  splitAdjustmentConfirmed: true,
});

const marketValue = (currencyCode: string): SecurityMarketValueProto => ({
  id: 'business-1:2026-06-30',
  date: DATE,
  quantity: 10,
  price: price(currencyCode),
  shares: [{ quantity: 10, splitFactor: 1, confirmed: true }],
});

type Amount = { raw: number; currency: Currency } | null;

const resolvers = securityMarketPricesResolvers as unknown as {
  SecurityMarketValue: {
    splitAdjustmentConfirmed: (parent: SecurityMarketValueProto) => boolean;
    localValue: (
      parent: SecurityMarketValueProto,
      args: object,
      context: { injector: Injector },
    ) => Promise<Amount>;
  };
  SecurityBusiness: {
    marketPriceHistory: (
      parent: unknown,
      args: { from: TimelessDateString; to: TimelessDateString },
      context: { injector: Injector },
    ) => unknown;
  };
};

const localValue = (currencyCode: string, defaultLocalCurrency = Currency.Ils) =>
  resolvers.SecurityMarketValue.localValue(
    marketValue(currencyCode),
    {},
    { injector: injectorWith(defaultLocalCurrency) },
  );

describe('SecurityMarketValue.localValue', () => {
  it('converts at the rate of the date', async () => {
    expect(await localValue('USD')).toMatchObject({ raw: 2000, currency: Currency.Ils });
  });

  it('keeps a value already in the local currency', async () => {
    expect(await localValue('ILS')).toMatchObject({ raw: 500, currency: Currency.Ils });
    expect(await localValue('USD', Currency.Usd)).toMatchObject({
      raw: 500,
      currency: Currency.Usd,
    });
  });

  it('is null when no rate is stored by then', async () => {
    expect(await localValue('EUR')).toBeNull();
  });

  it('is null for a currency the stored rates have no column for', async () => {
    expect(await localValue('SEK')).toBeNull();
  });

  it('is null without a value', async () => {
    expect(await localValue('XYZ')).toBeNull();
  });

  it('lets any other error through', async () => {
    await expect(localValue('JPY')).rejects.toThrow('the database is down');
  });
});

describe('SecurityMarketValue.splitAdjustmentConfirmed', () => {
  it('is false when any account share is not settled', () => {
    const shares = (...confirmed: boolean[]) => ({
      ...marketValue('USD'),
      shares: confirmed.map(settled => ({ quantity: 10, splitFactor: 1, confirmed: settled })),
    });

    expect(resolvers.SecurityMarketValue.splitAdjustmentConfirmed(shares(true, true))).toBe(true);
    expect(resolvers.SecurityMarketValue.splitAdjustmentConfirmed(shares(true, false))).toBe(false);
    expect(resolvers.SecurityMarketValue.splitAdjustmentConfirmed(shares())).toBe(true);
  });
});

describe('SecurityBusiness.marketPriceHistory', () => {
  it('refuses a range that starts after it ends', () => {
    expect(() =>
      resolvers.SecurityBusiness.marketPriceHistory(
        { id: 'business-1' },
        { from: '2026-06-30', to: '2026-06-01' },
        { injector: injectorWith(Currency.Ils) },
      ),
    ).toThrow(
      expect.objectContaining({
        message: expect.stringContaining('starts (2026-06-30) after it ends (2026-06-01)'),
        extensions: expect.objectContaining({ code: 'BAD_USER_INPUT' }),
      }),
    );
  });
});
