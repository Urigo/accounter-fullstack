import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { ForeignSecuritiesProvider } from '../../providers/foreign-securities.provider.js';
import { SecurityBusinessesProvider } from '../../providers/security-businesses.provider.js';
import { SecurityEodPricesProvider } from '../../providers/security-eod-prices.provider.js';
import { SecurityMarketPricesProvider } from '../../providers/security-market-prices.provider.js';
import { SecurityPricesProvider } from '../../providers/security-prices.provider.js';
import type { SecuritiesYearEndPricesProto } from '../../types.js';
import { securityYearEndPricesResolvers } from '../security-year-end-prices.resolver.js';

/* The year-end prices screen's query and mutation, over mocked providers. Made-up values. */

const OWNER = 'owner';
const USD_LABEL = 'דולר ארה"ב';

const securityRow = (id: string, ownerId: string, isTradable = true) => ({
  id,
  owner_id: ownerId,
  isin: `ISIN-${id}`,
  eng_name: `Security ${id}`,
  symbol: id.toUpperCase(),
  currency_code: 'USD',
  is_tradable: isTradable,
});

const buy = (id: string, units: number, cost: number) => ({
  id,
  owner_id: OWNER,
  trade_date: '2024-03-01',
  trade_type: 'קניה',
  transaction_type: 'קניה',
  trade_price: '100',
  security: id,
  nv: String(units),
  trade_currency: USD_LABEL,
  settlement_currency: USD_LABEL,
  net_value_trade_currency: String(-cost),
  net_value_settlement_currency: String(-cost),
  net_value_nis: null,
  is_cancel_transaction: 'לא',
  payment_type: null,
  trade_gross_value_trade_currency: null,
  bank_number: 12,
  branch_number: 600,
  account_number: 111_111,
});

function mockInjector(
  marketPrice: {
    closePrice: number;
    currencyDivider: number;
    splitFactor: number;
    currencyCode: string | null;
    date: string;
    splitAdjustmentConfirmed: boolean;
  } | null = null,
  marketPriceGap: { hasPoalimKey: boolean; firstPriceAfter: { date: string; source: 'HISTORY' | 'LAST_KNOWN' } | null } = {
    hasPoalimKey: true,
    firstPriceAfter: null,
  },
  usdRate: number | null = 3.5,
  eodPrice: { symbol: string; date: string; close: number; currency: string | null } | null = null,
) {
  const securities = [
    securityRow('held', OWNER),
    securityRow('unpriced', OWNER),
    securityRow('long-term', OWNER, false),
    securityRow('foreign', 'other-owner'),
  ];
  const setPrices = vi.fn(async () => undefined);
  const getPricesByOwnerAndDate = vi.fn(
    async () =>
      new Map([['held', { security_business_id: 'held', price: '120', currency: 'USD' }]]),
  );
  const getMarketPrice = vi.fn(async () => marketPrice);
  const getMarketPriceGap = vi.fn(async () => marketPriceGap);
  const loadEodPrices = vi.fn(async (keys: readonly unknown[]) =>
    keys.map(() =>
      eodPrice ? { ...eodPrice, adjustedClose: null, fetchedThroughDate: true } : null,
    ),
  );
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: OWNER,
          defaultLocalCurrency: Currency.Ils,
        }),
      },
    ],
    [
      ExchangeProvider,
      {
        getExchangeRates: async () => {
          if (usdRate == null) {
            throw new Error('no rate');
          }
          return usdRate;
        },
      },
    ],
    [
      SecurityBusinessesProvider,
      {
        getAllSecurityBusinesses: async () => securities,
        getSecurityBusinessByIdLoader: {
          load: async (id: string) => securities.find(row => row.id === id),
        },
      },
    ],
    [
      ForeignSecuritiesProvider,
      {
        getExecutionsBySecurityBusiness: async () =>
          new Map([
            ['held', [buy('held', 10, 1000)]],
            ['unpriced', [buy('unpriced', 4, 400)]],
            ['long-term', [buy('long-term', 10, 1000)]],
          ]),
      },
    ],
    [SecurityPricesProvider, { getPricesByOwnerAndDate, setPrices }],
    [SecurityMarketPricesProvider, { getMarketPrice, getMarketPriceGap }],
    [SecurityEodPricesProvider, { eodPriceLoader: { loadMany: loadEodPrices } }],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return {
    injector,
    setPrices,
    getPricesByOwnerAndDate,
    getMarketPrice,
    getMarketPriceGap,
    loadEodPrices,
  };
}

type Resolver = (parent: unknown, args: unknown, context: unknown, info: unknown) => unknown;
const query = securityYearEndPricesResolvers.Query!.securitiesYearEndPrices as Resolver;
const mutation = securityYearEndPricesResolvers.Mutation!.setSecuritiesYearEndPrices as Resolver;

describe('securitiesYearEndPrices', () => {
  it("lists the active business's Marketable holdings at 31/12, with their prices", async () => {
    const { injector, getPricesByOwnerAndDate } = mockInjector();

    const result = (await query({}, { year: 2024 }, { injector }, {})) as SecuritiesYearEndPricesProto;

    expect(getPricesByOwnerAndDate).toHaveBeenCalledWith(OWNER, '2024-12-31');
    expect(result.date).toBe('2024-12-31');
    expect(result.holdings).toHaveLength(2);
    expect(result.holdings[0]).toMatchObject({
      input: { securityBusinessId: 'held', price: { price: 120, currency: Currency.Usd } },
      units: 10,
      costForeign: 1000,
      issue: null,
    });
  });

  it("offers the bank's market price of a holding with no price set, as the charge would use it", async () => {
    const { injector, getMarketPrice, getMarketPriceGap } = mockInjector({
      closePrice: 11_050,
      currencyDivider: 100,
      splitFactor: 1,
      currencyCode: 'USD',
      date: '2024-12-30',
      splitAdjustmentConfirmed: true,
    });

    const result = (await query({}, { year: 2024 }, { injector }, {})) as SecuritiesYearEndPricesProto;

    // only for the holding with no price set
    expect(getMarketPrice).toHaveBeenCalledTimes(1);
    expect(getMarketPriceGap).not.toHaveBeenCalled();
    const unpriced = result.holdings.find(holding => holding.input.securityBusinessId === 'unpriced')!;
    const fields = securityYearEndPricesResolvers.SecurityYearEndHolding as Record<string, Resolver>;
    const field = (name: string) => fields[name]!(unpriced, {}, { injector }, {});
    expect(field('price')).toBeNull();
    expect(field('bankPrice')).toMatchObject({ raw: 110.5, currency: Currency.Usd });
    expect(field('bankPriceDate')).toBe('2024-12-30');
    expect(field('bankPriceIssue')).toBeNull();
    // 4 units × 110.50
    expect(field('fairValue')).toMatchObject({ raw: 442 });
  });

  it("says why a holding with no price set cannot use the bank's", async () => {
    const { injector } = mockInjector(null);

    const result = (await query({}, { year: 2024 }, { injector }, {})) as SecuritiesYearEndPricesProto;

    const unpriced = result.holdings.find(holding => holding.input.securityBusinessId === 'unpriced')!;
    const fields = securityYearEndPricesResolvers.SecurityYearEndHolding as Record<string, Resolver>;
    expect(fields.bankPrice!(unpriced, {}, { injector }, {})).toBeNull();
    expect(fields.bankPriceIssue!(unpriced, {}, { injector }, {})).toBe(
      'no bank price is stored for it; check the last securities price scrape',
    );
    expect(fields.fairValue!(unpriced, {}, { injector }, {})).toBeNull();
  });

  it("says when the bank's only price of a holding comes after the year end", async () => {
    const { injector, getMarketPriceGap } = mockInjector(null, {
      hasPoalimKey: true,
      firstPriceAfter: { date: '2025-03-04', source: 'LAST_KNOWN' },
    });

    const result = (await query({}, { year: 2024 }, { injector }, {})) as SecuritiesYearEndPricesProto;

    // only for the holding with neither a price set nor a bank price on the date
    expect(getMarketPriceGap).toHaveBeenCalledTimes(1);
    expect(getMarketPriceGap).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'unpriced' }),
      '2024-12-31',
    );
    const unpriced = result.holdings.find(holding => holding.input.securityBusinessId === 'unpriced')!;
    const fields = securityYearEndPricesResolvers.SecurityYearEndHolding as Record<string, Resolver>;
    expect(fields.bankPriceIssue!(unpriced, {}, { injector }, {})).toBe(
      'the bank gives only its latest price, from 2025-03-04, and no past prices: it keeps no daily price history of funds and bonds',
    );
  });

  it("measures a holding the bank has no price of at the provider's close, in its main unit", async () => {
    const { injector, loadEodPrices } = mockInjector(null, undefined, 3.5, {
      symbol: 'UNPRICED.LSE',
      date: '2024-12-31',
      close: 11_050,
      currency: 'USX',
    });

    const result = (await query({}, { year: 2024 }, { injector }, {})) as SecuritiesYearEndPricesProto;

    // only for the holding with no price set
    // one batch, only of the holding with no price set
    expect(loadEodPrices).toHaveBeenCalledTimes(1);
    expect(loadEodPrices).toHaveBeenCalledWith([
      { securityBusinessId: 'unpriced', date: '2024-12-31' },
    ]);
    const [held, unpriced] = result.holdings;
    const fields = securityYearEndPricesResolvers.SecurityYearEndHolding as Record<string, Resolver>;
    const field = (name: string) => fields[name]!(unpriced, {}, { injector }, {});
    expect(fields.priceSource!(held, {}, { injector }, {})).toBe('MANUAL');
    expect(field('eodPriceSymbol')).toBe('UNPRICED.LSE');
    // USX is not a unit the app knows: no price is made up of it
    expect(field('eodPrice')).toBeNull();
    expect(field('eodPriceIssue')).toContain('has no known currency');
    expect(field('priceSource')).toBeNull();
  });

  it("offers the provider's close as the price of a holding the bank has none of, and as a check of the bank's", async () => {
    const eod = { symbol: 'UNPRICED.LSE', date: '2024-12-31', close: 11_271, currency: 'GBX' };
    const fields = securityYearEndPricesResolvers.SecurityYearEndHolding as Record<string, Resolver>;

    const pence = mockInjector(null, undefined, 3.5, eod);
    const [, mismatched] = (
      (await query({}, { year: 2024 }, { injector: pence.injector }, {})) as SecuritiesYearEndPricesProto
    ).holdings;
    // pence into pounds; the holding is in dollars, so it is not used
    expect(fields.eodPriceIssue!(mismatched, {}, {}, {})).toBe(
      'the EODHD UNPRICED.LSE close of 2024-12-31 is in GBP, but the holding is in USD',
    );

    const usd = { ...eod, close: 112.71, currency: 'USD' };
    const alone = mockInjector(null, undefined, 3.5, usd);
    const [, unpriced] = (
      (await query({}, { year: 2024 }, { injector: alone.injector }, {})) as SecuritiesYearEndPricesProto
    ).holdings;
    expect(fields.priceSource!(unpriced, {}, {}, {})).toBe('EOD_PROVIDER');
    expect(fields.eodPrice!(unpriced, {}, {}, {})).toMatchObject({ raw: 112.71, currency: Currency.Usd });
    expect(fields.eodPriceDate!(unpriced, {}, {}, {})).toBe('2024-12-31');
    // 4 units × 112.71
    expect(fields.fairValue!(unpriced, {}, {}, {})).toMatchObject({ raw: 450.84 });
    expect(fields.priceSourcesDeviation!(unpriced, {}, {}, {})).toBeNull();

    const both = mockInjector(
      {
        closePrice: 11_050,
        currencyDivider: 100,
        splitFactor: 1,
        currencyCode: 'USD',
        date: '2024-12-30',
        splitAdjustmentConfirmed: true,
      },
      undefined,
      3.5,
      usd,
    );
    const [, checked] = (
      (await query({}, { year: 2024 }, { injector: both.injector }, {})) as SecuritiesYearEndPricesProto
    ).holdings;
    // the bank's price measures; the close is 2% above it
    expect(fields.priceSource!(checked, {}, {}, {})).toBe('BANK');
    expect(fields.fairValue!(checked, {}, {}, {})).toMatchObject({ raw: 442 });
    expect(fields.priceSourcesDeviation!(checked, {}, {}, {})).toBeCloseTo(0.02);
  });

  it("reads no provider close for a year that is not over: the last close is not the year-end's", async () => {
    const { injector, loadEodPrices } = mockInjector(null, undefined, 3.5, {
      symbol: 'UNPRICED.US',
      date: '2024-12-31',
      close: 100,
      currency: 'USD',
    });

    const year = new Date().getFullYear() + 1;
    const result = (await query({}, { year }, { injector }, {})) as SecuritiesYearEndPricesProto;

    expect(loadEodPrices).not.toHaveBeenCalled();
    expect(result.holdings.every(holding => !holding.input.eodPrice)).toBe(true);
  });

  it('gives the fair value in the local currency, at the rate the charge converts at', async () => {
    const { injector } = mockInjector();

    const result = (await query({}, { year: 2024 }, { injector }, {})) as SecuritiesYearEndPricesProto;

    expect(result.localCurrency).toBe(Currency.Ils);
    const fields = securityYearEndPricesResolvers.SecurityYearEndHolding as Record<string, Resolver>;
    const [held, unpriced] = result.holdings;
    expect(fields.exchangeRate!(held, {}, { injector }, {})).toBe(3.5);
    // 10 units × 120 USD × 3.5
    expect(fields.fairValueLocal!(held, {}, { injector }, {})).toMatchObject({
      raw: 4200,
      currency: Currency.Ils,
    });
    // no price, so no value
    expect(fields.fairValueLocal!(unpriced, {}, { injector }, {})).toBeNull();
  });

  it('leaves the local value out when the rate is not known', async () => {
    const { injector } = mockInjector(null, undefined, null);

    const result = (await query({}, { year: 2024 }, { injector }, {})) as SecuritiesYearEndPricesProto;

    const fields = securityYearEndPricesResolvers.SecurityYearEndHolding as Record<string, Resolver>;
    const [held] = result.holdings;
    expect(fields.fairValue!(held, {}, { injector }, {})).toMatchObject({ raw: 1200 });
    expect(fields.exchangeRate!(held, {}, { injector }, {})).toBeNull();
    expect(fields.fairValueLocal!(held, {}, { injector }, {})).toBeNull();
  });

  it('rejects a year that is not one', async () => {
    const { injector } = mockInjector();
    await expect(query({}, { year: 24 }, { injector }, {})).rejects.toThrow('not a valid year');
  });
});

describe('setSecuritiesYearEndPrices', () => {
  it('sets and removes prices on 31/12 of the year, then lists the holdings again', async () => {
    const { injector, setPrices } = mockInjector();

    const result = (await mutation(
      {},
      {
        year: 2024,
        prices: [
          { securityId: 'held', price: 130, currency: Currency.Usd },
          { securityId: 'long-term', price: null, currency: Currency.Usd },
        ],
      },
      { injector },
      {},
    )) as SecuritiesYearEndPricesProto;

    expect(setPrices).toHaveBeenCalledWith('2024-12-31', [
      { securityBusinessId: 'held', price: 130, currency: Currency.Usd },
      { securityBusinessId: 'long-term', price: null, currency: Currency.Usd },
    ]);
    expect(result.year).toBe(2024);
  });

  it("refuses another business's security, and writes nothing", async () => {
    const { injector, setPrices } = mockInjector();

    await expect(
      mutation(
        {},
        { year: 2024, prices: [{ securityId: 'foreign', price: 1, currency: Currency.Usd }] },
        { injector },
        {},
      ),
    ).rejects.toThrow('is not a security of this business');
    expect(setPrices).not.toHaveBeenCalled();
  });

  it('refuses a negative price, and writes nothing', async () => {
    const { injector, setPrices } = mockInjector();

    await expect(
      mutation(
        {},
        { year: 2024, prices: [{ securityId: 'held', price: -1, currency: Currency.Usd }] },
        { injector },
        {},
      ),
    ).rejects.toThrow('non-negative');
    expect(setPrices).not.toHaveBeenCalled();
  });
});
