import { describe, expect, it } from 'vitest';
import { buildStatements, type StatementsInput } from '../statements-builder.helper.js';
import type { StatementsModel } from '../statements-model.helper.js';
import {
  account,
  ACCOUNTS,
  BALANCE_SHEET_NODES,
  ENTRIES,
  input,
  settings,
  sumsOf,
  type Entry,
} from './statements-fixture.js';

/*
 * A manual closing entry at the year end, on the invented company of `statements-fixture.ts`. The
 * statements expect books with no closing entries: the result of a year is what its profit and
 * loss accounts moved by. A bookkeeper who closes the year by hand moves each of those accounts to
 * zero against a retained earnings account, so the year's profit and loss accounts add up to
 * nothing: the statements print a result of zero, and `profit-equals-ledger` compares zero with
 * zero. These tests say which check stops such a year from being finalized as it is.
 */

const entry = (debit: string, credit: string, amount: number): Entry => ({
  year: 2025,
  debit,
  credit,
  amount,
});

/** 2025 closed by hand: revenue 3,000.60, expenses 1,400.20 and tax 250.00 moved to `surplus`. */
const CLOSED: Entry[] = [
  ...ENTRIES,
  entry('revenue', 'surplus', 3000.6),
  entry('surplus', 'expense', 1400.2),
  entry('surplus', 'tax', 250),
];

const closedBooks = (overrides: Partial<StatementsInput> = {}): StatementsInput =>
  input({
    templates: {
      balanceSheet: {
        name: 'Balance sheet',
        // the retained earnings account sits with the results it takes over
        nodes: [...BALANCE_SHEET_NODES, account('surplus', 'bs-retained')],
      },
      profitAndLoss: input().templates.profitAndLoss,
    },
    accounts: new Map([...ACCOUNTS, ['surplus', { name: 'Account surplus', sortCode: 620 }]]),
    sums: sumsOf(CLOSED),
    ...overrides,
  });

const checkOf = (model: StatementsModel, key: string) =>
  model.checks.find(check => check.key === key)!;

describe('a year that was closed by hand', () => {
  const model = buildStatements(closedBooks());

  it('prints a result of zero, and the ledger agrees: profit-equals-ledger passes', () => {
    expect(model.profitAndLoss.rows.find(row => row.key === 'netProfit')?.current?.exact).toBe(0);
    expect(checkOf(model, 'profit-equals-ledger').status).toBe('PASS');
    // the balance sheet is whole: the entry stays within retained earnings
    expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
    expect(model.balanceSheet.rows.find(row => row.key === 'retained')?.current?.exact).toBe(
      1950.5,
    );
  });

  it('fails retained-earnings: the movement no longer leads to the balance sheet', () => {
    // 1,100.10 at the opening, no result, 500.00 distributed: 600.10, and the books have 1,950.50
    expect(checkOf(model, 'retained-earnings')).toEqual({
      key: 'retained-earnings',
      status: 'FAIL',
      message:
        'The retained earnings movement does not end at the retained earnings of the balance sheet: they differ by 1,350.40 in 2025.',
      details: [
        'In 2025 the opening balance is 1,100.10, the result 0.00 and the dividend 500.00, which gives 600.10; the balance sheet has 1,950.50.',
      ],
    });
  });

  it('is not caught when the settings have no retained earnings movement', () => {
    // Known gap: with no movement nothing ties the year's result to the balance sheet.
    const withoutMovement = settings();
    withoutMovement.retainedEarnings = null;
    const unchecked = buildStatements(closedBooks({ settings: withoutMovement }));
    expect(checkOf(unchecked, 'retained-earnings').status).toBe('INFO');
    expect(checkOf(unchecked, 'profit-equals-ledger').status).toBe('PASS');
  });
});
