import type { GraphQLResolveInfo } from 'graphql';
import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../../../shared/enums.js';
import type { LedgerRecordsProto } from '../../../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../../../admin-context/providers/admin-context.provider.js';
import { ExchangeProvider } from '../../../../../exchange-rates/providers/exchange.provider.js';
import { ForeignSecuritiesProvider } from '../../../../../foreign-securities/providers/foreign-securities.provider.js';
import { SecurityBusinessesProvider } from '../../../../../foreign-securities/providers/security-businesses.provider.js';
import { SecurityEodPricesProvider } from '../../../../../foreign-securities/providers/security-eod-prices.provider.js';
import { SecurityMarketPricesProvider } from '../../../../../foreign-securities/providers/security-market-prices.provider.js';
import { SecurityPricesProvider } from '../../../../../foreign-securities/providers/security-prices.provider.js';
import { generateMiscExpensesLedger } from '../../../../helpers/misc-expenses-ledger.helper.js';
import { generateLedgerRecordsForSecuritiesFairValue } from '../securities-fair-value-ledger-generation.resolver.js';

vi.mock('../../../../helpers/misc-expenses-ledger.helper.js', () => ({
  generateMiscExpensesLedger: vi.fn(async () => []),
}));
vi.mock('../../../../helpers/ledgrer-storage.helper.js', () => ({
  storeInitialGeneratedRecords: vi.fn(async () => undefined),
}));

/* The year-end securities fair value charge's generator, over mocked providers. Made-up values. */

const OWNER = 'owner';
const OTHER_OWNER = 'other-owner';
const USD_LABEL = 'דולר ארה"ב';
const USD_RATE = 3.6;
const TAX_CATEGORIES = {
  FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT: 'tc-adjustment',
  FOREIGN_SECURITIES_FAIR_VALUE_GAIN: 'tc-gain',
  FOREIGN_SECURITIES_FAIR_VALUE_LOSS: 'tc-loss',
};

const buy = (id: string, ownerId: string, units: number, cost: number) => ({
  id,
  owner_id: ownerId,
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

const securityRow = (id: string, ownerId: string, isTradable: boolean) => ({
  id,
  owner_id: ownerId,
  isin: `ISIN-${id}`,
  eng_name: `Security ${id}`,
  symbol: id.toUpperCase(),
  currency_code: 'USD',
  is_tradable: isTradable,
});

type MarketPriceStub = {
  closePrice: number;
  currencyDivider: number;
  splitFactor: number;
  currencyCode: string | null;
  date: string;
  splitAdjustmentConfirmed: boolean;
};

const marketPriceStub = (overrides: Partial<MarketPriceStub> = {}): MarketPriceStub => ({
  closePrice: 9000,
  currencyDivider: 100,
  splitFactor: 1,
  currencyCode: 'USD',
  date: '2024-12-31',
  splitAdjustmentConfirmed: true,
  ...overrides,
});

function mockInjector(
  taxCategories: Record<string, string>,
  pricedIds?: string[],
  marketPrice: MarketPriceStub | null = null,
) {
  const securities = [
    securityRow('marketable', OWNER, true),
    securityRow('long-term', OWNER, false),
    securityRow('other-owners', OTHER_OWNER, true),
  ];
  const executions = new Map([
    ['marketable', [buy('marketable', OWNER, 10, 1000)]],
    ['long-term', [buy('long-term', OWNER, 10, 1000)]],
    ['other-owners', [buy('other-owners', OTHER_OWNER, 10, 1000)]],
  ]);
  const price = (securityBusinessId: string) => ({
    security_business_id: securityBusinessId,
    price: '120',
    currency: 'USD',
  });
  const getPricesByOwnerAndDate = vi.fn(
    async () =>
      new Map(
        (pricedIds ?? ['marketable', 'long-term', 'other-owners']).map(
          id => [id, price(id)] as const,
        ),
      ),
  );
  const getMarketPrice = vi.fn(async () => marketPrice);
  const getMarketPriceGap = vi.fn(async () => ({ hasPoalimKey: true, firstPriceAfter: null }));
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          defaultLocalCurrency: Currency.Ils,
          foreignSecurities: { taxCategories },
        }),
      },
    ],
    [SecurityBusinessesProvider, { getAllSecurityBusinesses: async () => securities }],
    [ForeignSecuritiesProvider, { getExecutionsBySecurityBusiness: async () => executions }],
    [SecurityPricesProvider, { getPricesByOwnerAndDate }],
    [SecurityMarketPricesProvider, { getMarketPrice, getMarketPriceGap }],
    // the market-data provider has no close of anything here
    [
      SecurityEodPricesProvider,
      { eodPriceLoader: { loadMany: async (keys: readonly unknown[]) => keys.map(() => null) } },
    ],
    [ExchangeProvider, { getExchangeRates: async () => USD_RATE }],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return { injector, getPricesByOwnerAndDate, getMarketPrice };
}

const charge = {
  id: 'charge',
  owner_id: OWNER,
  user_description: 'Securities fair value charge for 2024',
} as never;

async function generate(
  taxCategories: Record<string, string>,
  pricedIds?: string[],
  marketPrice?: MarketPriceStub | null,
) {
  const { injector, getPricesByOwnerAndDate, getMarketPrice } = mockInjector(
    taxCategories,
    pricedIds,
    marketPrice,
  );
  const result = (await generateLedgerRecordsForSecuritiesFairValue(
    charge,
    { insertLedgerRecordsIfNotExists: false },
    { injector } as never,
    {} as GraphQLResolveInfo,
  )) as LedgerRecordsProto;
  return { result, getPricesByOwnerAndDate, getMarketPrice };
}

describe('generateLedgerRecordsForSecuritiesFairValue', () => {
  it("measures only the charge owner's Marketable securities, on 31/12, reversed on 1/1", async () => {
    const { result, getPricesByOwnerAndDate } = await generate(TAX_CATEGORIES);

    expect(getPricesByOwnerAndDate).toHaveBeenCalledWith(OWNER, '2024-12-31');
    expect(result.errors).toEqual([]);
    expect(result.missingSecuritiesTaxCategories).toEqual([]);
    expect(result.missingSecurityPrices).toBeUndefined();
    expect(result.records).toHaveLength(2);
    const [measurement, reversal] = result.records;
    expect(measurement).toMatchObject({
      debit_entity1: 'tc-adjustment',
      credit_entity1: 'tc-gain',
      invoice_date: '2024-12-31',
    });
    expect(Number(measurement!.debit_local_amount1)).toBeCloseTo(200 * USD_RATE, 2);
    expect(measurement!.description).toContain('MARKETABLE');
    expect(reversal).toMatchObject({
      debit_entity1: 'tc-gain',
      credit_entity1: 'tc-adjustment',
      invoice_date: '2025-01-01',
    });
    expect(generateMiscExpensesLedger).toHaveBeenCalled();
  });

  it('reports the fair value tax categories still missing, and books nothing', async () => {
    const { result } = await generate({
      FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT: 'tc-adjustment',
    });

    expect(result.records).toEqual([]);
    expect(result.missingSecuritiesTaxCategories).toEqual([
      'FOREIGN_SECURITIES_FAIR_VALUE_GAIN',
      'FOREIGN_SECURITIES_FAIR_VALUE_LOSS',
    ]);
    expect(result.errors).toHaveLength(2);
  });

  it('counts the Marketable holdings with no year-end price, for the year-end prices screen', async () => {
    const { result } = await generate(TAX_CATEGORIES, ['long-term', 'other-owners']);

    expect(result.records).toEqual([]);
    expect(result.missingSecurityPrices).toEqual({ year: 2024, count: 1 });
    expect(result.errors).toEqual([
      expect.stringContaining(
        'no price is set for 2024-12-31, and no bank price is stored for it; check the last securities price scrape. Set it on the year-end prices screen',
      ),
    ]);
  });

  it("falls back on the bank's market price when none was entered", async () => {
    // 9000 cents with a 2-for-1 split booked after it: 45 USD a unit as the executions count units
    const { result, getMarketPrice } = await generate(
      TAX_CATEGORIES,
      ['long-term', 'other-owners'],
      marketPriceStub({ splitFactor: 0.5, date: '2024-12-27' }),
    );

    expect(getMarketPrice).toHaveBeenCalledTimes(1);
    expect(getMarketPrice).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'marketable' }),
      '2024-12-31',
    );
    expect(result.errors).toEqual([]);
    expect(result.missingSecurityPrices).toBeUndefined();
    const [measurement, reversal] = result.records;
    // 10 units at 45 against a cost of 1000: a loss of 550 USD
    expect(measurement).toMatchObject({ debit_entity1: 'tc-loss', credit_entity1: 'tc-adjustment' });
    expect(Number(measurement!.debit_local_amount1)).toBeCloseTo(550 * USD_RATE, 2);
    expect(measurement!.description).toContain('bank price of 2024-12-27');
    expect(reversal).toMatchObject({ debit_entity1: 'tc-adjustment', credit_entity1: 'tc-loss' });
  });

  it('reads no bank price for a security with a price entered', async () => {
    const { result, getMarketPrice } = await generate(TAX_CATEGORIES, undefined, marketPriceStub());

    expect(getMarketPrice).not.toHaveBeenCalled();
    expect(result.records[0]!.description).toContain('entered price');
  });

  it.each([
    ['is too old', marketPriceStub({ date: '2024-11-30' }), 'more than 14 days before'],
    [
      'may miss a split',
      marketPriceStub({ splitAdjustmentConfirmed: false }),
      'may not reflect a split',
    ],
    ['has no known currency', marketPriceStub({ currencyCode: null }), 'no known currency'],
  ])(
    "counts a holding whose bank price %s as missing a price",
    async (_case, marketPrice, message) => {
      const { result } = await generate(TAX_CATEGORIES, ['long-term', 'other-owners'], marketPrice);

      expect(result.records).toEqual([]);
      expect(result.missingSecurityPrices).toEqual({ year: 2024, count: 1 });
      expect(result.errors).toHaveLength(1);
      expect(result.errors![0]).toContain(message);
    },
  );

  it('asks for the year in the description', async () => {
    const { injector } = mockInjector(TAX_CATEGORIES);
    const result = await generateLedgerRecordsForSecuritiesFairValue(
      { ...(charge as object), user_description: 'fair value' } as never,
      { insertLedgerRecordsIfNotExists: false },
      { injector } as never,
      {} as GraphQLResolveInfo,
    );

    expect(result).toMatchObject({ __typename: 'CommonError' });
  });
});
