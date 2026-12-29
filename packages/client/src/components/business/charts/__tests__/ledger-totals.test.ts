import { describe, expect, it } from 'vitest';
import {
  breakDownByCategory,
  chargedLines,
  compareYears,
  mainForeignCurrency,
  OTHER_CATEGORIES,
  type ChargedLine,
  type LedgerLine,
} from '../ledger-totals.js';

// Invented amounts
const HOSTING = { id: 'hosting', name: 'Hosting', sortCode: { key: 920 } };
const INCOME = { id: 'income', name: 'Income', sortCode: { key: 800 } };
const BANK = { id: 'bank', name: 'Bank', sortCode: { key: 110 } };

const ledgerLine = (
  invoiceDate: string,
  raw: number,
  counterAccount: LedgerLine['counterAccount'] = HOSTING,
  foreign?: [number, string],
): LedgerLine => ({
  invoiceDate,
  amount: { raw },
  foreignAmount: foreign ? { raw: foreign[0], currency: foreign[1] } : null,
  counterAccount,
});
const charge = (date: string, amount: number, category = 'hosting'): ChargedLine => ({
  date,
  amount,
  category: { id: category, name: category },
});

describe('chargedLines', () => {
  it('leaves out payments and lines with no account or sort code', () => {
    const { chargedBy, lines } = chargedLines([
      ledgerLine('2031-01-05', 100),
      ledgerLine('2031-01-20', -100, BANK),
      ledgerLine('2031-01-21', 7, null),
      ledgerLine('2031-01-22', 7, { id: 'x', name: 'x', sortCode: null }),
    ]);

    expect(chargedBy).toBe('THEM');
    expect(lines).toEqual([
      { date: '2031-01-05', amount: 100, category: { id: 'hosting', name: 'Hosting' } },
    ]);
  });

  it("turns a client's charges positive, and its credit invoices negative", () => {
    const { chargedBy, lines } = chargedLines([
      ledgerLine('2031-01-05', -300, INCOME),
      ledgerLine('2031-02-05', 50, INCOME),
    ]);

    expect(chargedBy).toBe('US');
    expect(lines.map(line => line.amount)).toEqual([300, -50]);
  });

  it('counts one foreign currency by its own amounts', () => {
    const { lines } = chargedLines(
      [
        ledgerLine('2031-01-05', 370, HOSTING, [100, 'USD']),
        ledgerLine('2031-01-06', 1, HOSTING, [0, 'ILS']),
      ],
      'USD',
    );

    expect(lines.map(line => line.amount)).toEqual([100]);
  });
});

describe('mainForeignCurrency', () => {
  it('is the currency that covers all but a sliver', () => {
    const lines = [
      ledgerLine('2031-01-05', 370, HOSTING, [100, 'USD']),
      ledgerLine('2031-01-06', 1, HOSTING, [0, 'ILS']),
      ledgerLine('2031-01-07', -9000, BANK, [0, 'ILS']),
    ];
    expect(mainForeignCurrency(lines, 'ILS')).toBe('USD');
  });

  it('is null for a mix and for the local currency', () => {
    const dollars = ledgerLine('2031-01-05', 370, HOSTING, [100, 'USD']);
    expect(mainForeignCurrency([dollars, ledgerLine('2031-01-06', 300)], 'ILS')).toBeNull();
    expect(mainForeignCurrency([ledgerLine('2031-01-06', 300)], 'ILS')).toBeNull();
    expect(mainForeignCurrency([], 'ILS')).toBeNull();
  });
});

describe('compareYears', () => {
  it('adds each year up and compares both up to the same day', () => {
    const comparison = compareYears(
      [
        charge('2030-01-05', 10),
        charge('2030-03-10', 20),
        charge('2030-03-11', 40),
        charge('2031-02-01', 5),
        charge('2031-03-10', 6),
        charge('2031-03-11', 1000),
      ],
      '2031-03-10',
    )!;

    expect(comparison.years).toEqual([2031, 2030]);
    expect(comparison.isPartial).toBe(true);
    expect(comparison.latest).toEqual({ year: 2031, total: 11 });
    expect(comparison.previous).toEqual({ year: 2030, total: 30 });
    expect(comparison.months.map(({ totals }) => totals[2031]).slice(0, 4)).toEqual([
      0, 5, 11, null,
    ]);
    expect(comparison.months.at(-1)!.totals[2030]).toBe(70);
  });

  it('shows the current year at zero for a business charged last year', () => {
    const comparison = compareYears([charge('2030-06-05', 10)], '2031-03-10')!;

    expect(comparison.latest).toEqual({ year: 2031, total: 0 });
    expect(comparison.previous).toEqual({ year: 2030, total: 0 });
  });

  it('compares whole years for a business that stopped, four at most', () => {
    const comparison = compareYears(
      [2020, 2021, 2022, 2023, 2024, 2025].map(year => charge(`${year}-12-31`, year)),
      '2031-03-10',
    )!;

    expect(comparison.years).toEqual([2025, 2024, 2023, 2022]);
    expect(comparison.isPartial).toBe(false);
    expect(comparison.previous).toEqual({ year: 2024, total: 2024 });
  });

  it('is null with nothing to compare', () => {
    expect(compareYears([], '2031-03-10')).toBeNull();
    expect(compareYears([charge('2031-04-01', 1)], '2031-03-10')).toBeNull();
  });
});

describe('breakDownByCategory', () => {
  it('keeps empty years and rounds away what floats leave', () => {
    const { categories, years } = breakDownByCategory([
      charge('2029-01-01', 0.1),
      charge('2029-01-02', 0.2),
      charge('2031-01-01', 5, 'travel'),
    ]);

    expect(categories.map(({ id }) => id)).toEqual(['travel', 'hosting']);
    expect(years).toEqual([
      { year: 2029, total: 0.3, amounts: { hosting: 0.3, travel: 0 } },
      { year: 2030, total: 0, amounts: { hosting: 0, travel: 0 } },
      { year: 2031, total: 5, amounts: { hosting: 0, travel: 5 } },
    ]);
  });

  it('adds up what is past the largest five, but not a single sixth', () => {
    const lines = (count: number) =>
      Array.from({ length: count }, (_, i) => charge('2031-01-01', 100 - i, `c${i}`));

    expect(breakDownByCategory(lines(6)).categories.map(({ id }) => id)).toEqual([
      'c0',
      'c1',
      'c2',
      'c3',
      'c4',
      'c5',
    ]);
    const { categories, years } = breakDownByCategory(lines(7));
    expect(categories.at(-1)).toEqual({ id: OTHER_CATEGORIES, name: null });
    expect(categories).toHaveLength(6);
    expect(years[0].amounts[OTHER_CATEGORIES]).toBe(95 + 94);
  });

  it('is empty without lines', () => {
    expect(breakDownByCategory([])).toEqual({ categories: [], years: [] });
  });
});
