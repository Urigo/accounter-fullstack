import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { FiatExchangeRates } from '../../../exchange-rates/providers/fiat-exchange.provider.js';
import {
  balancePeriodKey,
  balancePeriodsBetween,
  balanceReportShares,
  explainBankBalanceChange,
  ownAccountKinds,
  sumBankBalances,
  summarizeBalanceReport,
  type AccountBalanceRow,
  type BalanceReportRow,
  type BankMovementRow,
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
  // no GBP rate stored
  const rates: FiatExchangeRates = {
    exchange_date: '2026-01-30',
    rates: new Map([
      ['USD', 3.7],
      ['EUR', 4.07],
    ]),
  };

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

describe('balanceReportShares', () => {
  const rows = [
    { amount: '100', amount_usd: '100', business_id: 'client', charge_id: 'c1' },
    { amount: '-370', amount_usd: '-90', business_id: 'landlord', charge_id: 'c2' },
    { amount: '-20', amount_usd: '-20', business_id: 'cafe', charge_id: 'c3' },
    { amount: '-15', amount_usd: '-15', business_id: 'landlord', charge_id: 'c4' },
    // No exchange rate: it counts as a transaction, with no dollars.
    { amount: '-5', amount_usd: null, business_id: null, charge_id: 'c-none' },
  ];
  const listed = (shares: ReturnType<typeof balanceReportShares>) =>
    shares.map(({ id, usd, transactionsCount }) => [id, usd, transactionsCount]);

  it('sums a side by counterparty, the largest first', () => {
    expect(listed(balanceReportShares(rows, 'EXPENSE', { by: 'COUNTERPARTY' }))).toEqual([
      ['landlord', -105, 2],
      ['cafe', -20, 1],
      [null, 0, 1],
    ]);
    expect(listed(balanceReportShares(rows, 'INCOME', { by: 'COUNTERPARTY' }))).toEqual([
      ['client', 100, 1],
    ]);
  });

  it('splits a charge evenly between its tags, so the shares add up to the side', () => {
    const tags: Record<string, string[]> = { c2: ['office', 'fixed'], c3: ['fixed'] };
    const shares = balanceReportShares(rows, 'EXPENSE', {
      by: 'TAG',
      tagIdsOf: chargeId => tags[chargeId] ?? [],
    });
    expect(listed(shares)).toEqual([
      ['fixed', -65, 2],
      ['office', -45, 1],
      [null, -15, 2],
    ]);
    expect(shares.reduce((sum, { usd }) => sum + usd, 0)).toBe(-125);
  });
});

describe('why the bank balance changed', () => {
  const kinds = ownAccountKinds({
    financialAccounts: {
      internalWalletsIds: ['bank', 'card', 'wallet', 'fund', 'bond', 'deposit'],
      bankAccountIds: ['bank'],
      creditCardIds: ['card'],
      krakenBusinessId: 'wallet',
    },
    bankDeposits: { bankDepositBusinessId: 'deposit' },
  } as unknown as Parameters<typeof ownAccountKinds>[0]);
  const moved = (
    amount: string,
    own_account_business_id: string | null = null,
    currency: Currency = Currency.Usd,
  ): BankMovementRow => ({
    event_date: '2026-01-10',
    currency,
    own_account_business_id,
    amount,
  });
  const explain = (
    change: Partial<Parameters<typeof explainBankBalanceChange>[0]>,
  ): ReturnType<typeof explainBankBalanceChange> =>
    explainBankBalanceChange({
      opening: 0,
      closing: 0,
      transactions: [],
      movements: [],
      kinds,
      ratesOf: () => null,
      ...change,
    });

  it('tells the securities and the deposits from the other own accounts', () => {
    expect([...kinds]).toEqual([
      ['fund', 'SECURITIES'],
      ['bond', 'SECURITIES'],
      ['deposit', 'DEPOSITS'],
    ]);
  });

  it('names what the net leaves out', () => {
    const change = explain({
      opening: 1000,
      closing: 600,
      transactions: [{ amount_usd: '-50', is_bank_account: true }],
      movements: [moved('-50'), moved('-500', 'fund'), moved('100', 'bond'), moved('50', 'deposit')],
    });
    expect(change).toEqual({
      opening: 1000,
      net: -50,
      moves: [
        {
          kind: 'SECURITIES',
          usd: -400,
          counterparties: [
            { businessId: 'fund', usd: -500 },
            { businessId: 'bond', usd: 100 },
          ],
        },
        { kind: 'DEPOSITS', usd: 50, counterparties: [{ businessId: 'deposit', usd: 50 }] },
      ],
      otherAccounts: 0,
      timing: 0,
      other: 0,
      closing: 600,
    });
  });

  it('sets what the bank paid the card against what the card spent', () => {
    const change = explain({
      opening: 100,
      closing: 70,
      transactions: [{ amount_usd: '-25', is_bank_account: false }],
      movements: [moved('-30', 'card')],
    });
    expect([change.net, change.otherAccounts, change.other]).toEqual([-25, -5, 0]);
  });

  it('keeps apart what the bank booked on another day', () => {
    // Paid for on the last day of the period, and in the account only after it.
    const change = explain({
      opening: 100,
      closing: 100,
      transactions: [{ amount_usd: '480', is_bank_account: true }],
    });
    expect([change.net, change.timing, change.other]).toEqual([480, -480, 0]);
  });

  it('leaves the rest to exchange rates, and always adds up', () => {
    const change = explain({ opening: 100, closing: 90, movements: [moved('-7', null, Currency.Ils)] });
    // With no rate for it, the movement cannot be named.
    expect([change.timing, change.other]).toEqual([0, -10]);
  });
});
