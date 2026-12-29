import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { Currency, SecurityTradeType } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ExchangeRateNotAvailableError } from '../../../exchange-rates/helpers/exchange.helper.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { securityExecutionEventDate } from '../../../foreign-securities/helpers/security-event-date.helper.js';
import { tradeTypeToRaw } from '../../../foreign-securities/helpers/security-execution-enums.helper.js';
import { ForeignSecuritiesProvider } from '../../../foreign-securities/providers/foreign-securities.provider.js';
import { SecurityEventDatesProvider } from '../../../foreign-securities/providers/security-event-dates.provider.js';
import type { SecurityExecutionRow } from '../../../foreign-securities/types.js';
import { PriceIndexesProvider } from '../../../price-indexes/providers/price-indexes.provider.js';
import { collectSecuritiesAnnualTurnover } from '../securities-annual-turnover.helper.js';

/* Every provider is mocked and all values are made up. */

const OWNER_ID = 'owner-business';
const USD_LABEL = 'דולר ארה"ב';
const ILS_LABEL = 'שקל חדש';
const BUY_DAY: TimelessDateString = '2024-11-10';
const RATES: Record<string, number> = {
  [BUY_DAY]: 3.5,
  '2025-03-12': 3.6,
  '2025-06-30': 3.4,
  '2025-07-01': 3.3,
  '2025-12-31': 3.2,
};

const execution = (
  id: string,
  type: SecurityTradeType,
  tradeDate: TimelessDateString,
  overrides: Partial<SecurityExecutionRow> = {},
) =>
  ({
    id,
    trade_type: tradeTypeToRaw[type],
    trade_date: tradeDate,
    owner_id: OWNER_ID,
    security: '7654321',
    symbol: 'MOCK',
    isin: 'US0000000001',
    bank_number: 12,
    branch_number: 600,
    account_number: 111111,
    trade_currency: USD_LABEL,
    settlement_currency: USD_LABEL,
    commissions_currency: null,
    trade_commission_value_nis: null,
    trade_commission_value_trade_currency: null,
    nv: '10',
    trade_gross_value_trade_currency: '1000',
    net_value_trade_currency: '1000',
    net_value_settlement_currency: '1000',
    net_value_nis: '0',
    payment_type: null,
    is_cancel_transaction: 'לא',
    foreign_tax_value_settlement_currency: null,
    israel_tax_value_by_payments_settlement_currency: null,
    capital_tax_value_settlement_currency: null,
    trade_gross_value_nis: null,
    security_business_id: 'security-business',
    ...overrides,
  }) as SecurityExecutionRow & { security_business_id: string | null };

const buy = execution('buy', SecurityTradeType.Buy, BUY_DAY, {
  nv: '100',
  trade_gross_value_trade_currency: '9000',
  net_value_trade_currency: '-9000',
  net_value_settlement_currency: '-9000',
});
const sell = (id: string, date: TimelessDateString, overrides?: Partial<SecurityExecutionRow>) =>
  execution(id, SecurityTradeType.Sell, date, overrides);

function collect(executions: SecurityExecutionRow[]) {
  const all = [buy, ...executions];
  const providers = new Map<unknown, unknown>([
    [
      SecurityEventDatesProvider,
      { getEventDate: async (row: SecurityExecutionRow) => securityExecutionEventDate(row) },
    ],
    [
      AdminContextProvider,
      { getVerifiedAdminContext: async () => ({ defaultLocalCurrency: Currency.Ils }) },
    ],
    [
      ForeignSecuritiesProvider,
      {
        getOwnerExecutionsByTradeDates: vi.fn(
          async (params: {
            fromDate: TimelessDateString;
            toDate: TimelessDateString;
            tradeTypes: SecurityTradeType[];
          }) =>
            all.filter(
              row =>
                row.trade_date >= params.fromDate &&
                row.trade_date <= params.toDate &&
                params.tradeTypes.map(type => tradeTypeToRaw[type]).includes(row.trade_type),
            ),
        ),
        getSecurityOwnerHistory: async () => all,
      },
    ],
    [
      ExchangeProvider,
      {
        getExchangeRates: async (_from: Currency, _to: Currency, date: TimelessDateString) => {
          const rate = RATES[date];
          if (rate == null) {
            throw new ExchangeRateNotAvailableError(`No mock rate for ${date}`);
          }
          return rate;
        },
      },
    ],
    [
      PriceIndexesProvider,
      {
        linkAmount: async (amount: number) => ({
          linkedAmount: amount,
          linkageDifference: 0,
          ratio: 1,
          changePercent: 0,
          fromIndex: { period: '2024-10-01' },
          toIndex: { period: '2025-02-01' },
        }),
      },
    ],
  ]);
  return collectSecuritiesAnnualTurnover(
    { get: (token: unknown) => providers.get(token) } as unknown as Injector,
    { ownerId: OWNER_ID, year: 2025, localCurrency: Currency.Ils },
  );
}

describe('collectSecuritiesAnnualTurnover', () => {
  it('adds up the sales and redemptions of the year, by the half of their trade date', async () => {
    const turnover = await collect([
      sell('before', '2024-12-31'),
      sell('march', '2025-03-12'),
      sell('june', '2025-06-30'),
      sell('july', '2025-07-01'),
      execution('redeemed', SecurityTradeType.Redemption, '2025-12-31'),
      sell('after', '2026-01-02'),
    ]);

    expect(turnover).toEqual({
      firstHalf: 7000,
      secondHalf: 6500,
      total: 13_500,
      saleCommissions: 0,
      saleCount: 4,
      unpricedSaleCount: 0,
      unmatchedCancellationCount: 0,
      issues: [],
    });
  });

  it('totals the halves as each is rounded, so that the lines add up', async () => {
    const cents = { trade_gross_value_trade_currency: '1000.12' };
    const turnover = await collect([
      sell('june', '2025-06-30', { ...cents, net_value_trade_currency: '1000.12' }), // 3,400.408
      sell('july', '2025-07-01', { ...cents, net_value_trade_currency: '1000.12' }), // 3,300.396
    ]);

    // 6,700.804 would round to 6,701
    expect(turnover).toMatchObject({ firstHalf: 3400, secondHalf: 3300, total: 6700 });
  });

  it('is empty for a year without sales', async () => {
    expect(await collect([])).toMatchObject({ total: 0, saleCommissions: 0, saleCount: 0 });
  });

  it('drops a sale of the first half that is cancelled long into the second', async () => {
    const turnover = await collect([
      sell('march', '2025-03-12'),
      sell('cancellation', '2025-12-31', {
        is_cancel_transaction: 'כן',
        net_value_trade_currency: '-1000',
        net_value_settlement_currency: '-1000',
      }),
    ]);

    expect(turnover).toMatchObject({ total: 0, saleCount: 0, issues: [] });
  });

  it('reports a cancellation that matches no sale of the year', async () => {
    const turnover = await collect([
      sell('cancellation', '2025-03-12', {
        is_cancel_transaction: 'כן',
        net_value_trade_currency: '-1000',
        net_value_settlement_currency: '-1000',
      }),
    ]);

    expect(turnover).toMatchObject({ total: 0, unmatchedCancellationCount: 1 });
    expect(turnover.issues).toEqual([expect.objectContaining({ executionId: 'cancellation' })]);
  });

  it('reports a sale it cannot price, and keeps one the bank prices in shekels', async () => {
    const turnover = await collect([
      sell('no-rate', '2025-04-01'),
      sell('bank-value', '2025-04-02', { trade_gross_value_nis: '3650' }),
    ]);

    expect(turnover).toMatchObject({ total: 3650, saleCount: 2, unpricedSaleCount: 1 });
    expect(turnover.issues).toEqual([
      {
        executionId: 'no-rate',
        message: expect.stringContaining('so the turnover leaves it out'),
      },
    ]);
  });

  it("adds up the sales' commissions without deducting them", async () => {
    const turnover = await collect([
      sell('shekels', '2025-03-12', {
        commissions_currency: ILS_LABEL,
        trade_commission_value_nis: '20.4',
      }),
      sell('dollars', '2025-07-01', {
        commissions_currency: USD_LABEL,
        trade_commission_value_trade_currency: '10',
      }),
    ]);

    // 20.4 + 10 × 3.30
    expect(turnover).toMatchObject({ total: 6900, saleCommissions: 53, issues: [] });
  });

  it('reports a commission it cannot convert or read', async () => {
    const turnover = await collect([
      sell('no-rate', '2025-04-02', {
        trade_gross_value_nis: '3650',
        commissions_currency: USD_LABEL,
        trade_commission_value_trade_currency: '10',
      }),
      sell('no-currency', '2025-03-12', { trade_commission_value_nis: '20' }),
    ]);

    expect(turnover.saleCommissions).toBe(0);
    expect(turnover.issues.map(issue => issue.executionId).sort()).toEqual([
      'no-currency',
      'no-rate',
    ]);
  });
});
