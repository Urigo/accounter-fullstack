import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import {
  balancePeriodKey,
  balancePeriodsBetween,
  sumBankBalances,
  summarizeBalanceReport,
  type AccountBalanceRow,
  type BalanceReportRow,
} from '../balance-report.helper.js';

const row = (
  month: number,
  amount: string,
  amountUsd: string | null,
  currency: Currency = Currency.Ils,
): BalanceReportRow => ({ year: 2026, month, amount, amount_usd: amountUsd, currency }) as BalanceReportRow;

describe('balance report periods', () => {
  it('names a period by its first month, quarter, half or year', () => {
    const august = { year: 2026, month: 8 };
    expect(balancePeriodKey(august, 'MONTHLY')).toBe('2026-08');
    expect(balancePeriodKey(august, 'BI_MONTHLY')).toBe('2026-07');
    expect(balancePeriodKey(august, 'QUARTERLY')).toBe('2026-Q3');
    expect(balancePeriodKey(august, 'SEMI_ANNUALLY')).toBe('2026-H2');
    expect(balancePeriodKey(august, 'ANNUALLY')).toBe('2026');
  });

  it('covers the whole range, cut to it at both ends', () => {
    expect(balancePeriodsBetween('2025-11-15', '2026-02-10', 'BI_MONTHLY')).toEqual([
      { key: '2025-11', fromDate: '2025-11-15', toDate: '2025-12-31' },
      { key: '2026-01', fromDate: '2026-01-01', toDate: '2026-02-10' },
    ]);
    expect(balancePeriodsBetween('2024-02-01', '2024-02-29', 'MONTHLY')).toEqual([
      { key: '2024-02', fromDate: '2024-02-01', toDate: '2024-02-29' },
    ]);
    expect(balancePeriodsBetween('2026-02-01', '2026-01-01', 'MONTHLY')).toEqual([]);
  });
});

describe('summarizeBalanceReport', () => {
  const range = { fromDate: '2026-01-01', toDate: '2026-03-31', period: 'MONTHLY' } as const;

  it('sums each side, keeps empty periods and carries the net over', () => {
    const { periods, total } = summarizeBalanceReport(
      [row(1, '370', '100'), row(1, '-74', '-20'), row(3, '-50', '-55', Currency.Eur)],
      range,
    );
    expect(
      periods.map(({ key, totals, cumulativeNet }) => [
        key,
        totals.income,
        totals.expense,
        totals.transactionsCount,
        cumulativeNet,
      ]),
    ).toEqual([
      ['2026-01', 100, -20, 2, 80],
      ['2026-02', 0, 0, 0, 80],
      ['2026-03', 0, -55, 1, 25],
    ]);
    expect(total).toMatchObject({ income: 100, expense: -75, transactionsCount: 3 });
    expect([...total.byCurrency]).toEqual([
      [Currency.Ils, { income: 370, expense: -74 }],
      [Currency.Eur, { income: 0, expense: -50 }],
    ]);
  });

  it('counts what had no exchange rate, and still knows its side and currency', () => {
    const { total } = summarizeBalanceReport([row(2, '-10', null, Currency.Grt)], range);
    expect(total).toMatchObject({ income: 0, expense: 0, unconvertedCount: 1 });
    expect(total.byCurrency.get(Currency.Grt)).toEqual({ income: 0, expense: -10 });
  });

  it('counts a zero amount as a transaction, without a currency of its own', () => {
    const { total } = summarizeBalanceReport([row(2, '0', null, Currency.Eth)], range);
    expect(total).toMatchObject({ transactionsCount: 1, unconvertedCount: 0 });
    expect(total.byCurrency.size).toBe(0);
  });

  it('refuses a transaction outside the dates instead of dropping it', () => {
    expect(() => summarizeBalanceReport([row(4, '1', '1')], range)).toThrow('2026-04');
  });
});

describe('sumBankBalances', () => {
  const held = (
    currency: Currency,
    balance: string,
    event_date: string,
    account_id = 'a',
  ): AccountBalanceRow => ({ account_id, currency, balance, event_date }) as AccountBalanceRow;
  // Shekels per unit.
  const rates = { exchange_date: '2026-01-30', usd: '3.7', eur: '4.07', gbp: null } as never;

  it('adds up the accounts in dollars and per currency, as of the newest report', () => {
    expect(
      sumBankBalances(
        [
          held(Currency.Ils, '370', '2026-01-10'),
          held(Currency.Usd, '50', '2026-01-28'),
          held(Currency.Eur, '100', '2025-12-01'),
          held(Currency.Usd, '-20', '2026-01-05', 'b'),
          held(Currency.Gbp, '0', '2026-01-02'),
        ],
        rates,
      ),
    ).toMatchObject({
      usd: expect.closeTo(100 + 30 + 110, 6),
      byCurrency: new Map([
        [Currency.Ils, 370],
        [Currency.Usd, 30],
        [Currency.Eur, 100],
      ]),
      asOfDate: '2026-01-28',
      unconvertedCurrencies: [],
    });
  });

  it('splits into the accounts, in the same order whatever the rows are in', () => {
    const rows = [
      held(Currency.Usd, '-20', '2026-01-05', 'b'),
      held(Currency.Usd, '50', '2026-01-28', 'a'),
      held(Currency.Ils, '370', '2026-01-10', 'a'),
      held(Currency.Usd, '0', '2026-01-02', 'c'),
    ];
    const accounts = [
      {
        accountId: 'a',
        usd: expect.closeTo(150, 6),
        byCurrency: new Map([
          [Currency.Ils, 370],
          [Currency.Usd, 50],
        ]),
        asOfDate: '2026-01-28',
      },
      { accountId: 'b', usd: -20, byCurrency: new Map([[Currency.Usd, -20]]), asOfDate: '2026-01-05' },
      // It reported that it is empty, which is not the same as reporting nothing.
      { accountId: 'c', usd: 0, byCurrency: new Map(), asOfDate: '2026-01-02' },
    ];
    expect(sumBankBalances(rows, rates)).toMatchObject({ accounts });
    expect(sumBankBalances(rows.toReversed(), rates)).toMatchObject({ accounts });
  });

  it('names what it cannot convert instead of counting it as nothing', () => {
    const rows = [held(Currency.Gbp, '5', '2026-01-02'), held(Currency.Usd, '7', '2026-01-02')];
    expect(sumBankBalances(rows, rates)).toMatchObject({ usd: 7, unconvertedCurrencies: ['GBP'] });
    expect(sumBankBalances(rows, null)).toMatchObject({ usd: 7, unconvertedCurrencies: ['GBP'] });
  });

  it('tells no reported balance from a balance of zero', () => {
    expect(sumBankBalances([], rates)).toBeNull();
    expect(sumBankBalances([held(Currency.Usd, '0', '2026-01-02')], rates)).toMatchObject({ usd: 0 });
  });
});
