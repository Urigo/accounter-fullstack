import { endOfMonth, format } from 'date-fns';
import type { BalanceReportPeriodLength } from '../../../__generated__/types.js';
import { Currency } from '../../../shared/enums.js';
import { formatAmount, formatCurrency } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  ExchangeRateNotAvailableError,
  getRateForCurrency,
  UnsupportedCurrencyError,
} from '../../exchange-rates/helpers/exchange.helper.js';
import type { IGetExchangeRatesByDatesResult } from '../../exchange-rates/types.js';
import type { IGetAccountBalancesAtDatesResult } from '../../financial-accounts/types.js';
import type {
  BalanceReportAccountBalanceProto,
  BalanceReportBankBalanceProto,
  BalanceReportPeriodSums,
  BalanceReportTotalsProto,
  IGetNormalizedBalanceTransactionsResult,
} from '../types.js';

export type BalanceReportRow = Pick<
  IGetNormalizedBalanceTransactionsResult,
  'amount' | 'amount_usd' | 'currency' | 'month' | 'year'
>;

const MONTHS_IN_PERIOD: Record<BalanceReportPeriodLength, number> = {
  MONTHLY: 1,
  BI_MONTHLY: 2,
  QUARTERLY: 3,
  SEMI_ANNUALLY: 6,
  ANNUALLY: 12,
};

type YearMonth = { year: number; month: number };

/** The first month of the period that holds a month. */
function periodStart({ year, month }: YearMonth, length: BalanceReportPeriodLength): YearMonth {
  const months = MONTHS_IN_PERIOD[length];
  return { year, month: Math.floor((month - 1) / months) * months + 1 };
}

/** `2026-07` for one or two months, `2026-Q3`, `2026-H2` or `2026`. */
export function balancePeriodKey(date: YearMonth, length: BalanceReportPeriodLength): string {
  const { year, month } = periodStart(date, length);
  switch (length) {
    case 'MONTHLY':
    case 'BI_MONTHLY':
      return `${year}-${String(month).padStart(2, '0')}`;
    case 'QUARTERLY':
      return `${year}-Q${(month + 2) / 3}`;
    case 'SEMI_ANNUALLY':
      return `${year}-H${month > 6 ? 2 : 1}`;
    case 'ANNUALLY':
      return String(year);
  }
}

function yearMonthOf(date: string): YearMonth {
  const [year, month] = date.split('-').map(Number);
  return { year, month };
}

type EmptyPeriod = Pick<BalanceReportPeriodSums, 'key' | 'fromDate' | 'toDate'>;

/** Every period that has a day between the two dates, cut to them at both ends. */
export function balancePeriodsBetween(
  fromDate: TimelessDateString,
  toDate: TimelessDateString,
  length: BalanceReportPeriodLength,
): EmptyPeriod[] {
  const periods: EmptyPeriod[] = [];
  let { year, month } = periodStart(yearMonthOf(fromDate), length);
  for (;;) {
    const firstDay = `${year}-${String(month).padStart(2, '0')}-01` as TimelessDateString;
    if (firstDay > toDate) {
      return periods;
    }
    const lastMonth = month + MONTHS_IN_PERIOD[length] - 1;
    const lastDay = format(
      endOfMonth(new Date(year, lastMonth - 1, 1)),
      'yyyy-MM-dd',
    ) as TimelessDateString;
    periods.push({
      key: balancePeriodKey({ year, month }, length),
      fromDate: firstDay < fromDate ? fromDate : firstDay,
      toDate: lastDay > toDate ? toDate : lastDay,
    });
    month = lastMonth + 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
}

function emptyTotals(): BalanceReportTotalsProto {
  return {
    income: 0,
    expense: 0,
    byCurrency: new Map(),
    transactionsCount: 0,
    unconvertedCount: 0,
  };
}

function addRow(totals: BalanceReportTotalsProto, row: BalanceReportRow): void {
  const amount = formatAmount(row.amount);
  const amountUsd = formatAmount(row.amount_usd);
  totals.transactionsCount += 1;
  if (row.amount_usd == null && amount !== 0) {
    totals.unconvertedCount += 1;
  }
  if (amount === 0) {
    return;
  }
  // The side comes from the amount itself, which is there also when no rate was found.
  const side = amount > 0 ? 'income' : 'expense';
  totals[side] += amountUsd;
  const inCurrency = totals.byCurrency.get(row.currency) ?? { income: 0, expense: 0 };
  inCurrency[side] += amount;
  totals.byCurrency.set(row.currency, inCurrency);
}

/** Sums transactions into the periods between two dates. */
export function summarizeBalanceReport(
  rows: readonly BalanceReportRow[],
  {
    fromDate,
    toDate,
    period,
  }: {
    fromDate: TimelessDateString;
    toDate: TimelessDateString;
    period: BalanceReportPeriodLength;
  },
): { periods: BalanceReportPeriodSums[]; total: BalanceReportTotalsProto } {
  const total = emptyTotals();
  const totalsByKey = new Map<string, BalanceReportTotalsProto>();
  const periods = balancePeriodsBetween(fromDate, toDate, period);
  for (const { key } of periods) {
    totalsByKey.set(key, emptyTotals());
  }
  for (const row of rows) {
    const key = balancePeriodKey({ year: row.year!, month: row.month! }, period);
    const totals = totalsByKey.get(key);
    if (!totals) {
      throw new Error(`Transaction of ${key} is outside the report's dates`);
    }
    addRow(totals, row);
    addRow(total, row);
  }

  let cumulativeNet = 0;
  return {
    total,
    periods: periods.map(empty => {
      const totals = totalsByKey.get(empty.key)!;
      cumulativeNet += totals.income + totals.expense;
      return { ...empty, totals, cumulativeNet };
    }),
  };
}

export type AccountBalanceRow = Pick<
  IGetAccountBalancesAtDatesResult,
  'account_id' | 'balance' | 'currency' | 'event_date'
>;

/** How many dollars one unit of a currency was worth, or null when no rate says. */
function usdRate(currency: Currency, rates: IGetExchangeRatesByDatesResult | null): number | null {
  if (currency === Currency.Usd) {
    return 1;
  }
  if (!rates) {
    return null;
  }
  try {
    // The stored rates are shekels per unit.
    return (
      getRateForCurrency(currency, rates, Currency.Ils) /
      getRateForCurrency(Currency.Usd, rates, Currency.Ils)
    );
  } catch (error) {
    if (
      error instanceof ExchangeRateNotAvailableError ||
      error instanceof UnsupportedCurrencyError
    ) {
      return null;
    }
    throw error;
  }
}

/** Adds up what each account held in each currency on one day. Null when no bank reported any. */
export function sumBankBalances(
  rows: readonly AccountBalanceRow[],
  rates: IGetExchangeRatesByDatesResult | null,
): BalanceReportBankBalanceProto | null {
  if (rows.length === 0) {
    return null;
  }
  const accounts = new Map<string, BalanceReportAccountBalanceProto>();
  const byCurrency = new Map<string, number>();
  const unconvertedCurrencies = new Set<string>();
  let usd = 0;
  let asOfDate = rows[0].event_date;
  for (const { account_id, currency, balance, event_date } of rows) {
    const account = accounts.get(account_id) ?? {
      accountId: account_id,
      usd: 0,
      byCurrency: new Map<string, number>(),
      asOfDate: event_date,
    };
    accounts.set(account_id, account);
    if (event_date > account.asOfDate) {
      account.asOfDate = event_date;
    }
    if (event_date > asOfDate) {
      asOfDate = event_date;
    }
    const amount = formatAmount(balance);
    if (amount === 0) {
      continue;
    }
    // An account has one row a currency.
    account.byCurrency.set(currency!, amount);
    byCurrency.set(currency!, (byCurrency.get(currency!) ?? 0) + amount);
    const rate = usdRate(formatCurrency(currency), rates);
    if (rate == null) {
      unconvertedCurrencies.add(currency!);
    } else {
      account.usd += amount * rate;
      usd += amount * rate;
    }
  }
  return {
    accounts: [...accounts.values()].sort((a, b) => a.accountId.localeCompare(b.accountId)),
    usd,
    byCurrency,
    asOfDate,
    unconvertedCurrencies: [...unconvertedCurrencies],
  };
}
