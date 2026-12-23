import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import {
  CPI_INDEX_CODE,
  linkAmount,
  PriceIndexNotAvailableError,
  type PriceIndexPoint,
  type PriceIndexSeries,
} from '../../../price-indexes/helpers/price-index.helper.js';
import { PriceIndexesProvider } from '../../../price-indexes/providers/price-indexes.provider.js';
import { ForeignSecuritiesProvider } from '../../providers/foreign-securities.provider.js';
import {
  securityExecutionEventDate,
  type SecurityEventDateOverride,
} from '../../helpers/security-event-date.helper.js';
import { SecurityEventDatesProvider } from '../../providers/security-event-dates.provider.js';
import { foreignSecuritiesResolvers } from '../../resolvers/foreign-securities.resolver.js';
import type { SecurityExecutionRow } from '../../types.js';
import {
  getSecurityCapitalGain,
  SecurityCapitalGainError,
} from '../security-capital-gain.helper.js';

/*
 * A sale's capital gain from its FIFO lots: price vs. exchange rate, and real vs. inflationary
 * under s.88 with the CPI as the index. All values are made up.
 */

const OWNER_ID = 'owner-business';
const USD_LABEL = 'דולר ארה"ב';

const LOT_DAY: TimelessDateString = '2025-01-20';
const SALE_DAY: TimelessDateString = '2025-03-12';

/** A CPI series published on the 15th of the next month: Dec 100, Jan 100.5, Feb 103 */
function cpiSeries(): PriceIndexSeries {
  const row = (period: string, chainedValue: number, publishedOn: string) => ({
    indexCode: CPI_INDEX_CODE,
    period: period as TimelessDateString,
    value: chainedValue,
    baseLabel: 'Average 2024',
    chainedValue,
    monthlyChangePct: null,
    yearlyChangePct: null,
    publishedOn: publishedOn as TimelessDateString,
  });
  return {
    indexCode: CPI_INDEX_CODE,
    bases: [
      {
        baseLabel: 'Average 2024',
        firstPeriod: '2024-01-01' as TimelessDateString,
        chainCoefficient: null,
        chainedFactor: 1,
      },
    ],
    rows: [
      row('2024-12-01', 100, '2025-01-15'),
      row('2025-01-01', 100.5, '2025-02-15'),
      row('2025-02-01', 103, '2025-03-15'),
    ],
  };
}

function execution(
  overrides: Partial<SecurityExecutionRow> & Pick<SecurityExecutionRow, 'id' | 'trade_type'>,
): SecurityExecutionRow {
  return {
    owner_id: OWNER_ID,
    security: '7654321',
    bank_number: 12,
    branch_number: 600,
    account_number: 123456,
    symbol: 'MOCK',
    isin: 'US0000000001',
    trade_currency: USD_LABEL,
    settlement_currency: USD_LABEL,
    net_value_nis: '0',
    payment_type: null,
    is_cancel_transaction: 'לא',
    ...overrides,
  } as SecurityExecutionRow;
}

// 10 units bought for 1,000 at 3.50, sold for 1,100 at 3.60
const buy = execution({
  id: 'execution-buy',
  trade_type: 'קניה',
  trade_date: LOT_DAY,
  value_date: LOT_DAY,
  nv: '10',
  trade_gross_value_trade_currency: '1000',
  net_value_trade_currency: '-1000',
  net_value_settlement_currency: '-1000',
});
const sale = execution({
  id: 'execution-sale',
  trade_type: 'מכירה',
  trade_date: SALE_DAY,
  value_date: SALE_DAY,
  nv: '10',
  trade_gross_value_trade_currency: '1100',
  net_value_trade_currency: '1100',
  net_value_settlement_currency: '1100',
});

function makeInjector(params: {
  history: SecurityExecutionRow[];
  series?: PriceIndexSeries;
  /** Every execution of the owner, when the history spans more than one security */
  portfolio?: SecurityExecutionRow[];
  /** Rates of other days than the lot's and the sale's */
  rates?: Record<string, number>;
  /** Corrected event dates entered by hand, by execution id */
  overrides?: Record<string, SecurityEventDateOverride>;
}) {
  const rates: Record<string, number> = { [LOT_DAY]: 3.5, [SALE_DAY]: 3.6, ...params.rates };
  const series = params.series ?? cpiSeries();
  const providers = new Map<unknown, unknown>([
    [
      SecurityEventDatesProvider,
      {
        getEventDate: async (row: SecurityExecutionRow) =>
          securityExecutionEventDate(row, params.overrides?.[row.id]),
      },
    ],
    [
      AdminContextProvider,
      { getVerifiedAdminContext: async () => ({ defaultLocalCurrency: Currency.Ils }) },
    ],
    [
      ForeignSecuritiesProvider,
      {
        getSecurityOwnerHistory: vi.fn(async (row: Pick<SecurityExecutionRow, 'security'>) =>
          params.portfolio
            ? params.portfolio.filter(other => other.security === row.security)
            : params.history,
        ),
        getOwnerExecutionsByTradeDates: vi.fn(
          async ({ fromDate, toDate }: { fromDate: string; toDate: string }) =>
            (params.portfolio ?? params.history).filter(
              row => row.trade_date >= fromDate && row.trade_date <= toDate,
            ),
        ),
      },
    ],
    [
      ExchangeProvider,
      {
        getExchangeRates: async (_from: Currency, _to: Currency, date: TimelessDateString) => {
          const rate = rates[date];
          if (rate == null) {
            throw new Error(`No mock rate for ${date}`);
          }
          return rate;
        },
      },
    ],
    [
      PriceIndexesProvider,
      {
        linkAmount: async (amount: number, from: PriceIndexPoint, to: PriceIndexPoint) =>
          linkAmount(series, amount, from, to),
      },
    ],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

describe('getSecurityCapitalGain', () => {
  it('splits the gain by price and rate, and by the CPI known on the trade dates', async () => {
    const gain = await getSecurityCapitalGain(makeInjector({ history: [buy, sale] }), sale);

    expect(gain).not.toBeNull();
    expect(gain!.quantity).toBe(10);
    expect(gain!.originCurrencyGain).toBeCloseTo(100, 6);
    // 1,100 × 3.60 − 1,000 × 3.50
    expect(gain!.nominalGain).toBeCloseTo(460, 6);
    expect(gain!.priceGain).toBeCloseTo(360, 6);
    expect(gain!.exchangeRateGain).toBeCloseTo(100, 6);
    // known on 20 Jan: Dec (100); known on 12 Mar: Jan (100.5) — Feb is only published on the 15th
    expect(gain!.lots).toEqual([
      expect.objectContaining({
        purchaseExecutionId: 'execution-buy',
        purchaseDate: LOT_DAY,
        costLocal: 3500,
        purchaseRate: 3.5,
        purchaseIndexPeriod: '2024-12',
        saleIndexPeriod: '2025-01',
      }),
    ]);
    expect(gain!.lots[0]!.indexRatio).toBeCloseTo(1.005, 9);
    // 3,500 × 0.5% of the gain is exempt
    expect(gain!.inflationaryAmount).toBeCloseTo(17.5, 6);
    expect(gain!.realGain).toBeCloseTo(442.5, 6);
  });

  it('costs a new fund series at the purchase of the old one it was exchanged for', async () => {
    const exchangeDay: TimelessDateString = '2025-02-10';
    const noCashLeg = (id: string, tradeType: string, security: string, price: string) =>
      execution({
        id,
        security,
        isin: null,
        trade_type: tradeType,
        transaction_type: 'תשלומים ואירועי חברה',
        payment_type: 'הצעת רכש כפויה',
        trade_date: exchangeDay,
        value_date: exchangeDay,
        nv: '10',
        trade_price: price,
        trade_gross_value_trade_currency: '0',
        net_value_trade_currency: '0',
        net_value_settlement_currency: '0',
      });
    const NEW_SERIES = '7654322';
    const oldBuy = { ...buy, isin: null };
    const newRedemption = execution({
      ...sale,
      id: 'execution-redemption',
      security: NEW_SERIES,
      isin: null,
      trade_type: 'פדיון',
    });
    const portfolio = [
      oldBuy,
      noCashLeg('execution-out', 'העברה לחובת הפקדון', oldBuy.security, '0'),
      noCashLeg('execution-in', 'העברה לזכות הפקדון', NEW_SERIES, '105'),
      newRedemption,
    ];

    const gain = await getSecurityCapitalGain(
      makeInjector({ history: [], portfolio }),
      newRedemption,
    );

    expect(gain!.cost).toBeCloseTo(1000, 6);
    expect(gain!.nominalGain).toBeCloseTo(460, 6);
    expect(gain!.lots).toEqual([
      expect.objectContaining({
        purchaseExecutionId: 'execution-buy',
        purchaseDate: LOT_DAY,
        purchaseRate: 3.5,
      }),
    ]);
  });

  it("prices a sale at its trade date, not the day its cash settled", async () => {
    const settledLater: SecurityExecutionRow = {
      ...sale,
      value_date: '2025-03-13',
      settlement_date: '2025-03-13',
    };

    const gain = await getSecurityCapitalGain(
      makeInjector({ history: [buy, settledLater], rates: { '2025-03-13': 3.7 } }),
      settledLater,
    );

    expect(gain!.saleRate).toBe(3.6);
  });

  it('prices a redemption at its redemption date', async () => {
    const redemption = execution({
      ...sale,
      id: 'execution-redemption',
      trade_type: 'פדיון',
      payment_type: 'פידיון',
      trade_date: '2025-03-10',
      payment_date: SALE_DAY,
    });

    const gain = await getSecurityCapitalGain(
      makeInjector({ history: [buy, redemption], rates: { '2025-03-10': 3.4 } }),
      redemption,
    );

    expect(gain!.saleRate).toBe(3.6);
    expect(gain!.exchangeRateGain).toBeCloseTo(100, 6);
  });

  it('prices a lot at a corrected event date entered by hand', async () => {
    const gain = await getSecurityCapitalGain(
      makeInjector({
        history: [buy, sale],
        rates: { '2025-01-17': 3.4 },
        overrides: { [buy.id]: { eventDate: '2025-01-17', note: 'dated late by the bank' } },
      }),
      sale,
    );

    // 1,000 × (3.60 − 3.40)
    expect(gain!.lots[0]!.purchaseRate).toBe(3.4);
    expect(gain!.exchangeRateGain).toBeCloseTo(200, 6);
    // the lot's dates for the CPI stay its trade date
    expect(gain!.lots[0]!.purchaseDate).toBe(LOT_DAY);
  });

  it('is null for an execution that is not a disposal', async () => {
    expect(await getSecurityCapitalGain(makeInjector({ history: [buy] }), buy)).toBeNull();
  });

  it('is null for a cancelled sale', async () => {
    const cancelled = { ...sale, is_cancel_transaction: 'כן' };
    expect(await getSecurityCapitalGain(makeInjector({ history: [buy] }), cancelled)).toBeNull();
  });

  it('is null for a sale a later row cancels', async () => {
    const cancellation = execution({
      ...sale,
      id: 'execution-sale-cancellation',
      trade_date: '2025-03-13',
      is_cancel_transaction: 'כן',
      nv: '-10',
      trade_gross_value_trade_currency: '-1100',
      net_value_trade_currency: '-1100',
    });
    const history = [buy, sale, cancellation];

    expect(await getSecurityCapitalGain(makeInjector({ history }), sale)).toBeNull();
  });

  it('says why when the purchase cost is not known', async () => {
    await expect(getSecurityCapitalGain(makeInjector({ history: [sale] }), sale)).rejects.toThrow(
      SecurityCapitalGainError,
    );
  });

  it('fails on a CPI that is not available', async () => {
    const series = { ...cpiSeries(), rows: [] };
    await expect(
      getSecurityCapitalGain(makeInjector({ history: [buy, sale], series }), sale),
    ).rejects.toThrow(PriceIndexNotAvailableError);
  });
});

describe('SecurityExecution.capitalGain', () => {
  const resolve = (injector: Injector, row: SecurityExecutionRow) => {
    const resolver = foreignSecuritiesResolvers.SecurityExecution!.capitalGain as (
      ...args: unknown[]
    ) => Promise<unknown>;
    return resolver(row, {}, { injector }, {});
  };

  it('answers what the user can act on as an error', async () => {
    const series = { ...cpiSeries(), rows: [] };
    expect(await resolve(makeInjector({ history: [buy, sale], series }), sale)).toEqual({
      __typename: 'CommonError',
      message: expect.stringContaining('not available'),
    });
    expect(await resolve(makeInjector({ history: [sale] }), sale)).toEqual({
      __typename: 'CommonError',
      message: expect.stringContaining('Could not find the purchase of 10 of 10 units of MOCK'),
    });
  });
});
