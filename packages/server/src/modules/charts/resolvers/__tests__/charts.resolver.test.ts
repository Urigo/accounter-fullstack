import { describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../../auth/providers/scope.provider.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { BalanceReportProvider } from '../../../reports/providers/balance-report.provider.js';
import type { MonthDataProto } from '../../types.js';
import { chartsResolvers } from '../charts.resolver.js';

const getNormalizedBalanceTransactions = vi.fn(async () => [
  { debit_date: '2026-01-05', amount_usd: '100' },
  { debit_date: '2026-01-20', amount_usd: '-30' },
  { debit_date: '2026-03-01', amount_usd: '-10' },
  // no exchange rate was found
  { debit_date: '2026-03-02', amount_usd: null },
]);
const getExchangeRates = vi.fn(async (_from: Currency, to: Currency, _date: string) =>
  to === Currency.Usd ? 1 : 4,
);
const providers = new Map<unknown, unknown>([
  [
    AdminContextProvider,
    {
      getVerifiedAdminContext: async () => ({ ownerId: 'owner' }),
      adminContextByOwnerIdLoader: {
        load: async () => ({
          financialAccounts: { internalWalletsIds: ['bank', 'card'] },
          bankDeposits: { bankDepositBusinessId: 'deposit' },
        }),
      },
    },
  ],
  [ScopeProvider, { getBusinessPreference: async () => Currency.Usd }],
  [BalanceReportProvider, { getNormalizedBalanceTransactions }],
  [ExchangeProvider, { getExchangeRates }],
]);

async function chart(currency?: Currency): Promise<MonthDataProto[]> {
  const resolve = chartsResolvers.Query!.incomeExpenseChart as unknown as (
    ...args: unknown[]
  ) => Promise<{ monthlyData: MonthDataProto[] }>;
  const { monthlyData } = await resolve(
    {},
    { filters: { fromDate: '2026-01-01', toDate: '2026-03-31', currency } },
    { injector: { get: (token: unknown) => providers.get(token) } },
  );
  return monthlyData;
}

describe('incomeExpenseChart', () => {
  it('counts what the balance report counts: no moves between own accounts', async () => {
    await chart();
    expect(getNormalizedBalanceTransactions).toHaveBeenCalledWith({
      fromDate: '2026-01-01',
      toDate: '2026-03-31',
      ownerId: 'owner',
      internalBusinessIds: ['bank', 'card', 'deposit'],
    });
  });

  it('sums each month that has transactions, and carries the balance on', async () => {
    expect(await chart()).toEqual([
      { date: '2026-01-01', income: 100, expense: 30, balance: 70, currency: 'USD' },
      { date: '2026-03-01', income: 0, expense: 10, balance: 60, currency: 'USD' },
    ]);
  });

  it('converts to the currency asked for, reading the rates of each day once', async () => {
    getExchangeRates.mockClear();
    expect(await chart(Currency.Ils)).toMatchObject([
      { income: 400, expense: 120, balance: 280, currency: 'ILS' },
      { income: 0, expense: 40, balance: 240, currency: 'ILS' },
    ]);
    expect(getExchangeRates).toHaveBeenCalledTimes(4);
  });
});
