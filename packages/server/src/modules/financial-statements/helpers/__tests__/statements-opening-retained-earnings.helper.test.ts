import { describe, expect, it } from 'vitest';
import { buildStatements } from '../statements-builder.helper.js';
import type { StatementsModel } from '../statements-model.helper.js';
import { ENTRIES, input, settings, sumsOf, YEAR, type Entry } from './statements-fixture.js';

/*
 * The retained earnings at 1 January against the retained earnings at 31 December of the year
 * before (`docs/financial-statements/spec.md`, "Checks"), on the invented company of
 * `statements-fixture.ts`: its retained earnings close 2024 at 1,100.10.
 */

const KEY = 'opening-retained-earnings';

const extra = (year: number, debit: string, credit: string, amount: number): Entry => ({
  year,
  debit,
  credit,
  amount,
});

const checkOf = (model: StatementsModel, key = KEY) =>
  model.checks.find(check => check.key === key)!;

/** The statements of 2024 as they were finalized. */
const finalOf2024 = (): StatementsModel =>
  buildStatements(input({ year: YEAR - 1, sums: sumsOf(ENTRIES, YEAR - 1) }));

const closingRowOf = (model: StatementsModel) =>
  model.retainedEarnings!.rows.find(row => row.key === 'retainedEarningsMovement.closing')!;

describe('the opening retained earnings against a finalized prior year', () => {
  it('passes when the year opens at the closing balance that was printed', () => {
    expect(checkOf(buildStatements(input({ priorFinal: finalOf2024() })))).toEqual({
      key: KEY,
      status: 'PASS',
      message:
        'The retained earnings open 2025 at 1,100.10, the closing balance the finalized statements of 2024 printed.',
      details: [],
    });
  });

  it('fails with both amounts, the difference and the source when the books moved since', () => {
    // 100 more of revenue in 2024, after 2024 was finalized
    const model = buildStatements(
      input({
        priorFinal: finalOf2024(),
        sums: sumsOf([...ENTRIES, extra(2024, 'customer', 'revenue', 100)]),
      }),
    );
    expect(checkOf(model)).toEqual({
      key: KEY,
      status: 'FAIL',
      message:
        'The retained earnings open 2025 at 1,200.10 and closed 2024 at 1,100.10, a difference of 100.00; the closing balance is the one the finalized statements of 2024 printed.',
      details: [
        'The opening balance of the retained earnings prints 1,200 for 2025 and the closing balance printed 1,100 for 2024, a difference of 100; the closing balance is the one the finalized statements of 2024 printed.',
      ],
    });
  });

  it('fails when the amounts are equal and the printed figures are not', () => {
    // the same 1,100.10, which those statements printed as 1,101
    const final = finalOf2024();
    closingRowOf(final).current = { exact: 1100.1, shown: 1101, text: '1,101' };
    const check = checkOf(buildStatements(input({ priorFinal: final })));
    expect(check).toEqual({
      key: KEY,
      status: 'FAIL',
      message:
        'The opening balance of the retained earnings prints 1,100 for 2025 and the closing balance printed 1,101 for 2024, a difference of 1; the closing balance is the one the finalized statements of 2024 printed.',
      details: [],
    });
  });

  it('is checked also when the settings turn the comparatives off', () => {
    const off = settings();
    off.comparatives = 'none';
    const model = buildStatements(
      input({
        settings: off,
        priorFinal: finalOf2024(),
        sums: sumsOf([...ENTRIES, extra(2024, 'customer', 'revenue', 100)]),
      }),
    );
    expect(checkOf(model).status).toBe('FAIL');
  });

  it('takes the retained earnings of the balance sheet when no movement was printed', () => {
    const final = finalOf2024();
    final.retainedEarnings = null;
    expect(checkOf(buildStatements(input({ priorFinal: final }))).status).toBe('PASS');
    // and says so when the finalized statements print no retained earnings at all
    final.balanceSheet.rows = final.balanceSheet.rows.filter(row => row.key !== 'retained');
    expect(checkOf(buildStatements(input({ priorFinal: final })))).toEqual({
      key: KEY,
      status: 'INFO',
      message:
        'The finalized statements of 2024 print no retained earnings, so the opening balance of 2025 is not compared with them.',
      details: [],
    });
  });
});

describe('the opening retained earnings against a prior year computed from the books', () => {
  it('passes when the year opens at the closing balance of the prior year', () => {
    expect(checkOf(buildStatements(input()))).toEqual({
      key: KEY,
      status: 'PASS',
      message:
        'The retained earnings open 2025 at 1,100.10, the closing balance of 2024 as computed from the books; 2024 is not finalized.',
      details: [],
    });
  });

  it('fails with both amounts, the difference and the source when they differ', () => {
    // A dividend of 40 in 2024 that the movement does not know: the retained earnings of the
    // balance sheet, where 2025 opens, are 40 under the closing balance of the movement of 2024.
    const changed = settings();
    changed.retainedEarnings!.dividendNodeIds = [];
    const model = buildStatements(
      input({
        settings: changed,
        sums: sumsOf([...ENTRIES, extra(2024, 'dividend', 'bank', 40)]),
      }),
    );
    expect(checkOf(model)).toEqual({
      key: KEY,
      status: 'FAIL',
      message:
        'The retained earnings open 2025 at 1,060.10 and closed 2024 at 1,100.10, a difference of 40.00; the closing balance is computed from the books of 2024, which is not finalized.',
      details: [
        'The opening balance of the retained earnings prints 1,060 for 2025 and the closing balance prints 1,100 for 2024, a difference of 40; the closing balance is computed from the books of 2024, which is not finalized.',
      ],
    });
  });

  it('compares the figures as they print: an override of the closing balance is named', () => {
    const changed = settings();
    changed.priorOverrides = { 'retainedEarningsMovement.closing': { amount: 1150 } };
    expect(checkOf(buildStatements(input({ settings: changed })))).toEqual({
      key: KEY,
      status: 'FAIL',
      message:
        'The opening balance of the retained earnings prints 1,100 for 2025 and the closing balance prints 1,150 for 2024, a difference of 50; the closing balance is computed from the books of 2024, which is not finalized.',
      details: [],
    });
  });
});

describe('the opening retained earnings with no prior year', () => {
  it('passes with a note in the first year of the books', () => {
    const model = buildStatements(
      input({ sums: sumsOf([extra(2025, 'bank', 'capital', 1000), extra(2025, 'bank', 'revenue', 50)]) }),
    );
    expect(checkOf(model)).toEqual({
      key: KEY,
      status: 'PASS',
      message: 'There is no prior year to open from: the books have no figures up to the end of 2024.',
      details: [],
    });
  });

  it('is not checked without a retained earnings movement, and says so', () => {
    const changed = settings();
    changed.retainedEarnings = null;
    expect(checkOf(buildStatements(input({ settings: changed })))).toEqual({
      key: KEY,
      status: 'INFO',
      message:
        'The settings have no retained earnings movement, so its opening balance is not checked against the prior year.',
      details: [],
    });
  });
});
