import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BalanceReportFilters } from '../../../../__generated__/types.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../../auth/providers/scope.provider.js';
import { FiatExchangeProvider } from '../../../exchange-rates/providers/fiat-exchange.provider.js';
import { FinancialAccountsProvider } from '../../../financial-accounts/providers/financial-accounts.provider.js';
import { BalanceReportProvider } from '../../providers/balance-report.provider.js';
import type { BalanceReportProto } from '../../types.js';
import { balanceReportResolver } from '../balance-report.resolver.js';

const OWNER = 'owner';
const getAccountBalancesAtDates = vi.fn<
  (params: { accountIds: string[] | null; ownerIds: string[]; asOfDates: string[] }) => unknown
>();

/** Two dollar accounts: `main` holds 100 on every day, `loans` 1000. */
function balancesOn({ accountIds, asOfDates }: { accountIds: string[] | null; asOfDates: string[] }) {
  return asOfDates.flatMap(as_of =>
    Object.entries({ main: '100', loans: '1000' })
      .filter(([account_id]) => accountIds?.includes(account_id) ?? true)
      .map(([account_id, balance]) => ({
        as_of,
        account_id,
        balance,
        currency: 'USD',
        event_date: '2026-01-01',
      })),
  );
}

const providers = new Map<unknown, unknown>([
  [ScopeProvider, { getReadScope: async () => [OWNER] }],
  [AdminContextProvider, { adminContextByOwnerIdLoader: { load: async () => null } }],
  [
    BalanceReportProvider,
    { getNormalizedBalanceTransactions: async () => [], getBankMovements: async () => [] },
  ],
  [FinancialAccountsProvider, { getAccountBalancesAtDates }],
  [
    FiatExchangeProvider,
    { getExchangeRatesByDatesLoader: { loadMany: async (dates: string[]) => dates.map(() => null) } },
  ],
]);

async function report(filters: Partial<BalanceReportFilters> = {}): Promise<BalanceReportProto> {
  const resolve = balanceReportResolver.Query!.balanceReport as unknown as (
    ...args: unknown[]
  ) => Promise<BalanceReportProto>;
  return resolve(
    {},
    { filters: { ownerId: OWNER, fromDate: '2026-01-01', toDate: '2026-03-31', ...filters } },
    { injector: { get: (token: unknown) => providers.get(token) } },
  );
}

const usdOf = async (answer: BalanceReportProto) =>
  Promise.all(answer.periods.map(async ({ bankBalance }) => (await bankBalance())?.usd ?? null));

describe('the bank balance of a balance report', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-02-10T10:00:00Z'), toFake: ['Date'] });
    getAccountBalancesAtDates.mockReset().mockImplementation(async params => balancesOn(params));
  });
  afterEach(() => void vi.useRealTimers());

  it('is read once for the opening day and every period, and not before it is asked for', async () => {
    const answer = await report();
    expect(getAccountBalancesAtDates).not.toHaveBeenCalled();
    expect((await answer.openingBankBalance())?.usd).toBe(1100);
    // February has begun, so it shows the newest balance; March has not.
    expect(await usdOf(answer)).toEqual([1100, 1100, null]);
    expect(getAccountBalancesAtDates.mock.calls).toEqual([
      [
        {
          accountIds: null,
          ownerIds: [OWNER],
          asOfDates: ['2025-12-31', '2026-01-31', '2026-02-28', '2026-03-31'],
        },
      ],
    ]);
  });

  it('has one entry a day up to today, read in one pass and only when asked for', async () => {
    const answer = await report({ fromDate: '2026-02-07' });
    expect(getAccountBalancesAtDates).not.toHaveBeenCalled();
    const days = await answer.dailyBankBalances();
    expect(days.map(({ date, bankBalance }) => [date, bankBalance.usd])).toEqual([
      ['2026-02-07', 1100],
      ['2026-02-08', 1100],
      ['2026-02-09', 1100],
      ['2026-02-10', 1100],
    ]);
    expect(getAccountBalancesAtDates).toHaveBeenCalledTimes(1);
  });

  it('leaves out the days before a bank reported a balance, and a range still to come', async () => {
    getAccountBalancesAtDates.mockImplementation(async params =>
      balancesOn(params).filter(({ as_of }) => as_of >= '2026-02-09'),
    );
    const days = await (await report()).dailyBankBalances();
    expect(days.map(({ date }) => date)).toEqual(['2026-02-09', '2026-02-10']);
    const later = await report({ fromDate: '2026-04-01', toDate: '2026-04-30' });
    expect(await later.dailyBankBalances()).toEqual([]);
  });

  it('follows the account filters', async () => {
    expect(await usdOf(await report({ excludedAccounts: ['loans'] }))).toEqual([100, 100, null]);
    expect(await usdOf(await report({ includedAccounts: ['loans'] }))).toEqual([1000, 1000, null]);
    // As for the transactions, a list of accounts to include wins.
    const both = { includedAccounts: ['main'], excludedAccounts: ['main'] };
    expect(await usdOf(await report(both))).toEqual([100, 100, null]);
  });

  it('is unknown when the accounts report none, such as cards', async () => {
    expect(await usdOf(await report({ includedAccounts: ['card'] }))).toEqual([null, null, null]);
  });

  it('explains its change from the opening day to the newest balance', async () => {
    const change = await (await report()).bankBalanceChange();
    expect(change).toMatchObject({ opening: 1100, net: 0, other: 0, closing: 1100 });
  });

  it('does not explain its change by a part of the money, or before the report has begun', async () => {
    const change = async (filters: Partial<BalanceReportFilters>) =>
      (await report(filters)).bankBalanceChange();
    expect(await change({ includedTags: ['tag'] })).toBeNull();
    expect(await change({ excludedCounterparties: ['someone'] })).toBeNull();
    expect(await change({ fromDate: '2026-04-01', toDate: '2026-04-30' })).toBeNull();
    expect(await change({ includedAccounts: ['card'] })).toBeNull();
  });
});
