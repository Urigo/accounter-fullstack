import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import {
  balancePeriodKey,
  balancePeriodsBetween,
  summarizeBalanceReport,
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
