import { describe, expect, it } from 'vitest';
import type { StatementsSettings } from '../settings.helper.js';
import { buildStatements } from '../statements-builder.helper.js';
import type { Figure, ModelRow, StatementsModel } from '../statements-model.helper.js';
import {
  roundTogether,
  type RoundedAmount,
  type RoundedSum,
} from '../statements-rounding.helper.js';
import {
  account,
  BALANCE_SHEET_NODES,
  ENTRIES,
  input,
  PROFIT_AND_LOSS_NODES,
  settings,
  sumsOf,
  YEAR,
  type Entry,
} from './statements-fixture.js';

/*
 * Rounding to whole shekels so that the printed figures add up
 * (`docs/financial-statements/spec.md`, "Rounding"): first the method on its own, on a handful of
 * invented amounts, then whole documents of the invented company of `statements-fixture.ts`.
 */

/** Amounts in shekels, as a test reads them. */
const rounded = (
  amounts: Record<string, number>,
  sums: Record<string, (string | [string, -1])[]>,
  fixed: Record<string, number> = {},
): Record<string, number> => {
  const list: RoundedAmount[] = Object.entries(amounts).map(([id, shekels]) => ({
    id,
    amount: shekels * 100,
    ...(id in fixed ? { fixed: fixed[id] } : {}),
  }));
  const relations: RoundedSum[] = Object.entries(sums).map(([id, terms]) => ({
    id,
    terms: terms.map(term =>
      typeof term === 'string' ? { id: term, sign: 1 } : { id: term[0], sign: term[1] },
    ),
  }));
  return Object.fromEntries(roundTogether(list, relations));
};

describe('roundTogether', () => {
  it('rounds a figure that nothing adds up on its own, half away from zero', () => {
    expect(rounded({ a: 100.5, b: -100.5, c: 100.49, d: 0.004 }, {})).toEqual({
      a: 101,
      b: -101,
      c: 100,
      d: 0,
    });
  });

  it('makes two sections add up to their total: 100.40 and 200.40 under 300.80', () => {
    // each on its own: 100 + 200 = 300, under a total that prints 301
    expect(
      rounded(
        { total: 300.8, liabilities: 100.4, equity: 200.4 },
        { total: ['liabilities', 'equity'] },
      ),
    ).toEqual({
      total: 301,
      liabilities: 100,
      // as far from the next shekel as the other row, and the larger of the two
      equity: 201,
    });
  });

  it('gives several leftover shekels to the rows nearest to the next shekel', () => {
    expect(
      rounded(
        { total: 152, a: 10.45, b: 20.4, c: 30.48, d: 40.3, e: 50.37 },
        { total: ['a', 'b', 'c', 'd', 'e'] },
      ),
    ).toEqual({ total: 152, a: 11, b: 20, c: 31, d: 40, e: 50 });
  });

  it('takes a shekel off the rows nearest to the shekel below, when they add up to too much', () => {
    expect(
      rounded(
        { total: 151.8, a: 10.6, b: 20.55, c: 30.65, d: 90 },
        { total: ['a', 'b', 'c', 'd'] },
      ),
    ).toEqual({ total: 152, a: 11, b: 20, c: 31, d: 90 });
  });

  it('breaks a tie by the larger amount, and then by the row that comes first', () => {
    expect(
      rounded({ total: 31.5, a: 10.5, b: 10.5, c: 10.5 }, { total: ['a', 'b', 'c'] }),
    ).toEqual({ total: 32, a: 10, b: 11, c: 11 });
    expect(
      rounded({ total: 60.5, a: 10.5, b: 20.5, c: 29.5 }, { total: ['a', 'b', 'c'] }),
    ).toEqual({ total: 61, a: 11, b: 21, c: 29 });
  });

  it('never gives a shekel to a row of nothing, or to a whole amount', () => {
    expect(
      rounded(
        { total: 200.8, nothing: 0, dust: 0.004, whole: 100, a: 50.4, b: 50.4 },
        { total: ['nothing', 'dust', 'whole', 'a', 'b'] },
      ),
    ).toEqual({ total: 201, nothing: 0, dust: 0, whole: 100, a: 51, b: 50 });
  });

  it('adds up negative amounts, and terms that are deducted', () => {
    expect(rounded({ total: -300.8, a: -100.4, b: -200.4 }, { total: ['a', 'b'] })).toEqual({
      total: -301,
      a: -100,
      b: -201,
    });
    // 100 - 41 = 59 under a gross profit that prints 60: the revenue is nearer to 101 than the
    // cost is to 40
    expect(
      rounded(
        { gross: 59.7, revenue: 100.4, cost: 40.7 },
        { gross: ['revenue', ['cost', -1]] },
      ),
    ).toEqual({ gross: 60, revenue: 101, cost: 41 });
    // and a deducted row gives way by going down
    expect(
      rounded(
        { gross: 59.5, revenue: 100.1, cost: 40.6 },
        { gross: ['revenue', ['cost', -1]] },
      ),
    ).toEqual({ gross: 60, revenue: 100, cost: 40 });
  });

  it('prints a section of one row as its total', () => {
    expect(rounded({ total: 5.5, only: 5.5 }, { total: ['only'] })).toEqual({ total: 6, only: 6 });
    // also when the total was given the other whole number by the sum above it
    expect(
      rounded(
        { top: 11, total: 5.5, only: 5.5, other: 5.5 },
        { top: ['total', 'other'], total: ['only'] },
      ),
    ).toEqual({ top: 11, total: 5, only: 5, other: 6 });
  });

  it('goes down every level: each row adds up to the figure of the row above it', () => {
    const figures = rounded(
      {
        total: 601.2,
        current: 300.8,
        nonCurrent: 300.4,
        cash: 100.4,
        customers: 200.4,
        equipment: 150.2,
        vehicles: 150.2,
      },
      {
        total: ['current', 'nonCurrent'],
        current: ['cash', 'customers'],
        nonCurrent: ['equipment', 'vehicles'],
      },
    );
    expect(figures).toEqual({
      total: 601,
      current: 301,
      nonCurrent: 300,
      cash: 100,
      customers: 201,
      equipment: 150,
      vehicles: 150,
    });
  });

  it('prints one figure for an amount that is in two places', () => {
    // Total assets and total liabilities and equity are the same amount, and each adds up its
    // own rows; liabilities are also the total of their note.
    const list: RoundedAmount[] = Object.entries({
      assets: 300.8,
      liabilitiesAndEquity: 300.8,
      cash: 150.4,
      customers: 150.4,
      liabilities: 100.4,
      equity: 200.4,
      salaries: 60.2,
      institutions: 40.2,
    }).map(([id, shekels]) => ({ id, amount: shekels * 100 }));
    const plus = (id: string) => ({ id, sign: 1 as const });
    const figures = Object.fromEntries(
      roundTogether(list, [
        { id: 'assets', terms: [plus('cash'), plus('customers')] },
        { id: 'assets', terms: [plus('liabilitiesAndEquity')] },
        { id: 'liabilitiesAndEquity', terms: [plus('liabilities'), plus('equity')] },
        { id: 'liabilities', terms: [plus('salaries'), plus('institutions')] },
      ]),
    );
    expect(figures).toEqual({
      assets: 301,
      liabilitiesAndEquity: 301,
      cash: 151,
      customers: 150,
      liabilities: 100,
      equity: 201,
      salaries: 60,
      institutions: 40,
    });
  });

  it('meets a figure that is fixed further down: the total is chosen with it in view', () => {
    const sums = { equity: ['capital', 'closing'], closing: ['opening', 'profit'] };
    // retained earnings that open at 100.40, a result of 50.45 and a closing balance of 150.85
    const amounts = { equity: 160.85, capital: 10, closing: 150.85, opening: 100.4, profit: 50.45 };
    expect(rounded(amounts, sums)).toEqual({
      equity: 161,
      capital: 10,
      closing: 151,
      opening: 100,
      profit: 51,
    });
    // the prior year printed the opening balance as 101: the result gives way
    expect(rounded(amounts, sums, { opening: 101 })).toEqual({
      equity: 161,
      capital: 10,
      closing: 151,
      opening: 101,
      profit: 50,
    });
    // An opening balance of 100.60 that the prior year printed as 100, and a result of exactly
    // 50: the closing balance of 150.60 can only print 150, and so the equity above it prints
    // 160, not the 161 it rounds to on its own.
    expect(
      rounded(
        { equity: 160.6, capital: 10, closing: 150.6, opening: 100.6, profit: 50 },
        sums,
        { opening: 100 },
      ),
    ).toEqual({ equity: 160, capital: 10, closing: 150, opening: 100, profit: 50 });
  });

  it('leaves a sum that fixed figures cannot reach as it rounds on its own', () => {
    expect(rounded({ total: 300, a: 100, b: 200 }, { total: ['a', 'b'] }, { a: 150 })).toEqual({
      total: 300,
      a: 150,
      b: 200,
    });
  });

  it('leaves the rows of a sum that cannot be reached at their own rounding', () => {
    // the middle row is fixed at 5,000: no rounding of the others adds up to 303, so neither is
    // moved a shekel towards it
    expect(
      rounded(
        { total: 302.97, a: 100.99, b: 100.99, c: 100.99 },
        { total: ['a', 'b', 'c'] },
        { b: 5000 },
      ),
    ).toEqual({ total: 303, a: 101, b: 5000, c: 101 });
  });

  it('prints an amount that is whole shekels to the agora as it is', () => {
    // 100.004 is 100.00: it does not take the shekel, 100.40 does
    expect(rounded({ total: 301.004, a: 100.004, b: 200.6, c: 0.4 }, { total: ['a', 'b', 'c'] }))
      .toEqual({ total: 301, a: 100, b: 201, c: 0 });
    expect(rounded({ total: 200.804, a: 100.004, b: 100.4, c: 0.4 }, { total: ['a', 'b', 'c'] }))
      .toEqual({ total: 201, a: 100, b: 101, c: 0 });
  });

  describe('rows that are counted in sums that cross', () => {
    const holds = (
      figures: Record<string, number>,
      sums: Record<string, (string | [string, -1])[]>,
    ): boolean =>
      Object.entries(sums).every(
        ([id, terms]) =>
          terms.reduce(
            (total, term) =>
              total + (typeof term === 'string' ? figures[term] : -figures[term[0]]),
            0,
          ) === figures[id],
      );

    it('finds the figures that meet every sum, where going down one sum at a time does not', () => {
      const amounts = {
        r0: -264.26,
        r1: 386.18,
        r2: 368.73,
        r3: 517.4,
        r4: 158.78,
        s0: 25.74,
        s1: -36.86,
        s2: -412.93,
      };
      const sums: Record<string, (string | [string, -1])[]> = {
        s0: ['r0', ['r1', -1], 'r3', 'r4'],
        s1: ['r0', 'r1', ['r4', -1]],
        s2: ['r0', 'r2', ['r3', -1]],
      };
      const figures = rounded(amounts, sums);
      expect(holds(figures, sums)).toBe(true);
      for (const [id, amount] of Object.entries(amounts)) {
        expect(Math.abs(figures[id] - amount), id).toBeLessThan(1);
      }
    });

    it('meets every sum whenever some whole figures do, on invented rows of every kind', () => {
      let seed = 7;
      const next = (): number => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
        return seed / 2_147_483_648;
      };
      const SIDES: [number, number] = [0, 1];
      let crossing = 0;
      for (let run = 0; run < 400; run++) {
        const rows = Array.from({ length: 3 + Math.floor(next() * 4) }, (_, index) => {
          const cents = Math.round((next() - 0.3) * 100_000);
          return [`r${index}`, (next() < 0.2 ? Math.round(cents / 50) * 50 : cents) / 100] as const;
        });
        const amounts: Record<string, number> = Object.fromEntries(rows);
        const sums: Record<string, (string | [string, -1])[]> = {};
        for (let sum = 0; sum < 3; sum++) {
          const terms = rows
            .filter(() => next() < 0.55)
            .map(([id]): string | [string, -1] => (next() < 0.15 ? [id, -1] : id));
          if (terms.length === 0) {
            continue;
          }
          amounts[`s${sum}`] =
            Math.round(
              terms.reduce(
                (total, term) =>
                  total + (typeof term === 'string' ? amounts[term] : -amounts[term[0]]) * 100,
                0,
              ),
            ) / 100;
          sums[`s${sum}`] = terms;
        }
        // every way to print each row as one of the two whole numbers around its amount
        const ways = rows.reduce<Record<string, number>[]>(
          (soFar, [id, amount]) =>
            soFar.flatMap(way =>
              (Number.isInteger(amount) ? [amount] : SIDES.map(up => Math.floor(amount) + up)).map(
                figure => ({ ...way, [id]: figure }),
              ),
            ),
          [{}],
        );
        const possible = ways.some(way =>
          Object.entries(sums).every(([id, terms]) => {
            const total = terms.reduce(
              (acc, term) => acc + (typeof term === 'string' ? way[term] : -way[term[0]]),
              0,
            );
            return Number.isInteger(amounts[id])
              ? total === amounts[id]
              : Math.abs(total - amounts[id]) < 1;
          }),
        );
        if (possible) {
          crossing++;
          expect(holds(rounded(amounts, sums), sums), `run ${run}`).toBe(true);
        }
      }
      expect(crossing).toBeGreaterThan(300);
    });

    it('leaves sums that no whole figures meet, each figure within a shekel of its amount', () => {
      // three rows of 0.50 that add up to 1 two by two: no three whole numbers do that
      const amounts = { a: 0.5, b: 0.5, c: 0.5, ab: 1, bc: 1, ac: 1 };
      const figures = rounded(amounts, { ab: ['a', 'b'], bc: ['b', 'c'], ac: ['a', 'c'] });
      for (const [id, amount] of Object.entries(amounts)) {
        expect(Math.abs(figures[id] - amount), id).toBeLessThan(1);
      }
    });
  });

  it('leaves alone a sum whose exact amounts do not add up', () => {
    expect(rounded({ total: 500.4, a: 100.4, b: 200.4 }, { total: ['a', 'b'] })).toEqual({
      total: 500,
      a: 100,
      b: 200,
    });
  });

  it('keeps every figure within a shekel of its amount', () => {
    const amounts = { total: 0, a: 0.5, b: 0.5, c: -0.5, d: -0.5 };
    const figures = rounded(amounts, { total: ['a', 'b', 'c', 'd'] });
    expect(figures.a + figures.b + figures.c + figures.d).toBe(0);
    for (const [id, amount] of Object.entries(amounts)) {
      expect(Math.abs(figures[id] - amount)).toBeLessThan(1);
    }
  });
});

const extra = (year: number, debit: string, credit: string, amount: number): Entry => ({
  year,
  debit,
  credit,
  amount,
});

const rowsOf = (model: StatementsModel): ModelRow[] => [
  ...model.balanceSheet.rows,
  ...model.profitAndLoss.rows,
  ...(model.retainedEarnings?.rows ?? []),
  ...model.notes.flatMap(note =>
    note.blocks.flatMap(block => (block.type === 'breakdown' ? [...block.rows, block.total] : [])),
  ),
];

const rowOf = (model: StatementsModel, key: string): ModelRow => {
  const row = rowsOf(model).find(candidate => candidate.key === key);
  if (!row) {
    throw new Error(`Row ${key} is not printed`);
  }
  return row;
};

const checkOf = (model: StatementsModel, key: string) =>
  model.checks.find(check => check.key === key)!;

const texts = (model: StatementsModel, key: string): (string | null)[] => {
  const row = rowOf(model, key);
  return [row.current?.text ?? null, row.prior?.text ?? null];
};

type Column = 'current' | 'prior';

/**
 * Every place where the printed figures of a document do not add up, worked out here from the
 * rows as they print and the sums of the settings: nothing of the code under test is used.
 */
function mismatches(model: StatementsModel, from: StatementsSettings): string[] {
  const found: string[] = [];
  const columns: Column[] = model.hasComparatives ? ['current', 'prior'] : ['current'];
  for (const column of columns) {
    const shownIn = (rows: readonly ModelRow[], key: string): number =>
      rows.find(row => row.key === key)?.[column]?.shown ?? 0;
    for (const statement of ['balanceSheet', 'profitAndLoss'] as const) {
      const shown = (key: string): number => shownIn(model[statement].rows, key);
      for (const row of from.statements[statement]) {
        if (row.kind !== 'subtotal' && row.kind !== 'total') {
          continue;
        }
        const parts = row.terms.reduce((total, term) => total + term.sign * shown(term.key), 0);
        if (parts !== shown(row.key)) {
          found.push(`${column} ${row.key}: ${parts} and ${shown(row.key)}`);
        }
      }
    }
    for (const note of model.notes) {
      for (const block of note.blocks) {
        if (block.type !== 'breakdown' || block.rows.length === 0) {
          continue;
        }
        const parts = block.rows.reduce((total, row) => total + (row[column]?.shown ?? 0), 0);
        const total = block.total[column]?.shown ?? 0;
        // the total of a note is the item of the statement
        const item = [...model.balanceSheet.rows, ...model.profitAndLoss.rows].find(
          row => row.key === block.total.key,
        );
        if (parts !== total || (item?.[column]?.shown ?? 0) !== total) {
          found.push(`${column} note ${note.key}: ${parts}, ${total}, ${item?.[column]?.shown}`);
        }
      }
    }
    const movement = model.retainedEarnings?.rows ?? [];
    if (movement.length > 0) {
      const shown = (name: string): number =>
        shownIn(movement, `retainedEarningsMovement.${name}`);
      const dividend = model.retainedEarnings!.dividendInBrackets
        ? shown('dividend')
        : -shown('dividend');
      if (shown('opening') + shown('profit') + dividend !== shown('closing')) {
        found.push(`${column} movement`);
      }
      if (shown('closing') !== shownIn(model.balanceSheet.rows, 'retained')) {
        found.push(`${column} closing balance and the balance sheet`);
      }
      if (shown('profit') !== shownIn(model.profitAndLoss.rows, 'netProfit')) {
        found.push(`${column} result and the profit and loss`);
      }
    }
    const assets = shownIn(model.balanceSheet.rows, 'totalAssets');
    if (assets !== shownIn(model.balanceSheet.rows, 'totalLiabilitiesAndEquity')) {
      found.push(`${column} the two totals`);
    }
  }
  return found;
}

/** The figures that may carry a shekel: the closing balance, where it is counted, and opens. */
const CARRYING = new Set([
  'retained',
  'equity',
  'retainedEarningsMovement.closing',
  'retainedEarningsMovement.opening',
]);

/**
 * The figures that are a shekel or more away from their exact amount: two or more for those that
 * carry the difference, and any that is not its own rounding for the profits.
 */
const PROFITS = new Set(['beforeTax', 'netProfit', 'retainedEarningsMovement.profit']);
const farFigures = (model: StatementsModel): string[] =>
  rowsOf(model).flatMap(row =>
    [row.current, row.prior]
      .filter((figure): figure is Figure => figure !== null)
      .filter(({ shown, exact }) =>
        PROFITS.has(row.key)
          ? // `exact` is to the agora: the amount itself may lie on either side of a half
            Math.abs(shown - exact) > 0.5
          : Math.abs(shown - exact) >= (CARRYING.has(row.key) ? 2 : 1),
      )
      .map(figure => `${row.key}: ${figure.exact} prints ${figure.shown}`),
  );

describe('the printed document adds up', () => {
  it('on the books of the fixture, in both years', () => {
    const model = buildStatements(input());
    expect(mismatches(model, settings())).toEqual([]);
    expect(farFigures(model)).toEqual([]);
    expect(checkOf(model, 'shown-sums')).toEqual({
      key: 'shown-sums',
      status: 'PASS',
      message: 'Every printed total equals the sum of its printed rows.',
      details: [],
    });
  });

  it('where each figure on its own would be a shekel short: 100.40 and 200.40 under 300.80', () => {
    const model = buildStatements(
      input({
        sums: sumsOf([
          extra(2025, 'bank', 'supplierA', 100.4),
          extra(2025, 'bank', 'capital', 200.4),
        ]),
      }),
    );
    expect(texts(model, 'totalAssets')).toEqual(['301', null]);
    expect(texts(model, 'totalLiabilitiesAndEquity')).toEqual(['301', null]);
    expect(texts(model, 'liabilities')).toEqual(['100', null]);
    expect(texts(model, 'equity')).toEqual(['201', null]);
    expect(texts(model, 'capital')).toEqual(['201', null]);
    // the exact amount is as it was
    expect(rowOf(model, 'capital').current?.exact).toBe(200.4);
    expect(mismatches(model, settings())).toEqual([]);
    expect(checkOf(model, 'shown-sums').status).toBe('PASS');
  });

  it('with several leftover shekels in one section', () => {
    const model = buildStatements(
      input({
        sums: sumsOf([
          extra(2025, 'bank', 'capital', 100.45),
          extra(2025, 'customer', 'capital', 200.45),
          extra(2025, 'supplierA', 'capital', 300.45),
        ]),
      }),
    );
    // 100.45, 200.45 and advances to suppliers of 300.45 are 601.35 of current assets
    expect(texts(model, 'currentAssets')).toEqual(['601', null]);
    expect(texts(model, 'cash')).toEqual(['100', null]);
    expect(texts(model, 'customers')).toEqual(['200', null]);
    expect(texts(model, 'debtors')).toEqual(['301', null]);
    expect(texts(model, 'debtors.advances')).toEqual(['301', null]);
    expect(mismatches(model, settings())).toEqual([]);
  });

  it('with a loss, and retained earnings below zero', () => {
    const model = buildStatements(
      input({
        sums: sumsOf([
          extra(2025, 'bank', 'capital', 100.4),
          extra(2025, 'expense', 'supplierA', 250.7),
          extra(2025, 'expense', 'payroll', 30.6),
          extra(2025, 'bank', 'revenue', 20.6),
        ]),
      }),
    );
    expect(rowOf(model, 'netProfit').current?.exact).toBe(-260.7);
    expect(rowOf(model, 'retained').current?.exact).toBe(-260.7);
    expect(mismatches(model, settings())).toEqual([]);
    expect(farFigures(model)).toEqual([]);
    expect(checkOf(model, 'shown-sums').status).toBe('PASS');
  });

  it('prints an item and the total of its note as one figure, and the note rows add up to it', () => {
    const model = buildStatements(
      input({
        sums: sumsOf([
          extra(2025, 'expense', 'payroll', 100.4),
          extra(2025, 'tax', 'vat', 200.4),
          extra(2025, 'bank', 'revenue', 300.8),
        ]),
      }),
    );
    // creditors of 300.80 in the balance sheet, and in the note that breaks them down
    expect(texts(model, 'creditors')).toEqual(['301', null]);
    const breakdown = model.notes
      .flatMap(note => note.blocks)
      .find(block => block.type === 'breakdown' && block.total.key === 'creditors');
    expect(breakdown).toMatchObject({
      rows: [{ current: { text: '100' } }, { current: { text: '201' } }],
      total: { current: { text: '301' } },
    });
    expect(mismatches(model, settings())).toEqual([]);
  });

  it('prints the retained earnings and the result as one figure wherever they are', () => {
    const model = buildStatements(input());
    expect(texts(model, 'retainedEarningsMovement.closing')).toEqual(texts(model, 'retained'));
    expect(texts(model, 'retainedEarningsMovement.profit')).toEqual(texts(model, 'netProfit'));
    // and the year opens at the figure the prior year closes with
    expect(rowOf(model, 'retainedEarningsMovement.opening').current?.text).toBe(
      rowOf(model, 'retained').prior?.text,
    );
  });

  it('on invented books of every kind, in the year and in a prior year computed from the books', () => {
    // a small generator with a fixed seed: the same books on every run
    let seed = 20_250_101;
    const next = (): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const amount = (): number => Math.round(next() * 500_000) / 100;
    for (let run = 0; run < 150; run++) {
      const entries: Entry[] = [];
      for (const year of [YEAR - 2, YEAR - 1, YEAR]) {
        entries.push(
          extra(year, 'bank', 'capital', amount()),
          extra(year, 'customer', 'revenue', amount()),
          extra(year, 'bank', 'revenue', amount()),
          extra(year, 'expense', 'supplierA', amount()),
          extra(year, 'expense', 'supplierB', amount()),
          extra(year, 'expense', 'payroll', amount()),
          extra(year, 'tax', 'vat', amount()),
          extra(year, 'dividend', 'bank', run % 3 === 0 ? 0 : amount() / 10),
        );
      }
      const model = buildStatements(input({ sums: sumsOf(entries) }));
      expect(mismatches(model, settings()), `run ${run}`).toEqual([]);
      expect(farFigures(model), `run ${run}`).toEqual([]);
      expect(checkOf(model, 'shown-sums').status, `run ${run}`).toBe('PASS');
      expect(checkOf(model, 'balance-sheet-equal').status, `run ${run}`).toBe('PASS');
    }
  });
});

describe('a chain of years', () => {
  // invented: a result of 200.50 in 2024, 1,000.99 in 2025 and 300.30 in 2026, no dividend
  const entries = [
    extra(2024, 'bank', 'revenue', 200.5),
    extra(2025, 'bank', 'revenue', 1000.99),
    extra(2026, 'bank', 'revenue', 300.3),
  ];
  const statementsOf = (year: number, priorFinal?: StatementsModel): StatementsModel =>
    buildStatements(input({ year, sums: sumsOf(entries, year), priorFinal }));

  it('opens every year at the figure the year before closed with, and adds up in each', () => {
    const first = statementsOf(2024);
    const second = statementsOf(2025, first);
    const third = statementsOf(2026, second);
    for (const model of [first, second, third]) {
      expect(mismatches(model, settings()), `${model.year}`).toEqual([]);
      expect(farFigures(model), `${model.year}`).toEqual([]);
      expect(checkOf(model, 'shown-sums').status, `${model.year}`).toBe('PASS');
    }
    expect(texts(first, 'retained')).toEqual(['201', null]);
    expect(texts(second, 'retainedEarningsMovement.opening')[0]).toBe('201');
    expect(texts(second, 'retained')).toEqual(['1,202', '201']);
    expect(texts(third, 'retainedEarningsMovement.opening')).toEqual(['1,202', '201']);
    // 1,501.79
    expect(texts(third, 'retained')).toEqual(['1,502', '1,202']);
    expect(texts(third, 'netProfit')).toEqual(['300', '1,001']);
  });

  it('closes at what the opening balance and the result add up to', () => {
    // 200.50 opens as 201 and the result of 1,000.99 prints 1,001, so 1,201.49 closes as 1,202
    const model = statementsOf(2025, statementsOf(2024));
    expect(rowOf(model, 'netProfit').current).toEqual({ exact: 1000.99, shown: 1001, text: '1,001' });
    expect(texts(model, 'retainedEarningsMovement.profit')[0]).toBe('1,001');
    expect(rowOf(model, 'retained').current).toEqual({ exact: 1201.49, shown: 1202, text: '1,202' });
  });
});

describe('amounts with fractions of an agora', () => {
  it('add up as whole agorot do', () => {
    let seed = 99;
    const next = (): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    for (let run = 0; run < 60; run++) {
      const amount = (): number => Math.round(next() * 500_000) / 100;
      const entries: Entry[] = [];
      for (const year of [YEAR - 1, YEAR]) {
        entries.push(
          extra(year, 'bank', 'capital', amount()),
          extra(year, 'customer', 'revenue', amount()),
          extra(year, 'expense', 'supplierA', amount()),
          extra(year, 'expense', 'payroll', amount()),
          extra(year, 'tax', 'vat', amount()),
        );
      }
      const whole = sumsOf(entries);
      // a currency conversion leaves thousandths of a shekel: moved between two accounts, so that
      // the books still balance
      const withFractions = (period: Readonly<Record<string, number>>) => {
        const part = Math.round(next() * 9) / 1000;
        return {
          ...period,
          bank: (period.bank ?? 0) - part,
          revenue: (period.revenue ?? 0) + part,
        };
      };
      const sums = {
        ...whole,
        priorYear: withFractions(whole.priorYear),
        year: withFractions(whole.year),
      };
      const model = buildStatements(input({ sums }));
      expect(mismatches(model, settings()), `run ${run}`).toEqual([]);
      expect(farFigures(model), `run ${run}`).toEqual([]);
      expect(checkOf(model, 'shown-sums').status, `run ${run}`).toBe('PASS');
    }
  });
});

describe('the prior year column', () => {
  const clone = <T>(value: T): T => structuredClone(value);
  /** The statements of 2024 as they were finalized. */
  const finalOf2024 = (): StatementsModel =>
    buildStatements(input({ year: YEAR - 1, sums: sumsOf(ENTRIES, YEAR - 1) }));
  const setFigure = (model: StatementsModel, key: string, shown: number): void => {
    for (const row of rowsOf(model).filter(candidate => candidate.key === key)) {
      row.current = { exact: row.current!.exact, shown, text: shown.toLocaleString('en-US') };
    }
  };

  it('computed from the books, is rounded as the year is and adds up', () => {
    const model = buildStatements(
      input({
        sums: sumsOf([
          extra(2024, 'bank', 'supplierA', 100.4),
          extra(2024, 'bank', 'capital', 200.4),
          extra(2025, 'bank', 'revenue', 50),
        ]),
      }),
    );
    expect(model.priorSource).toBe('books');
    expect(texts(model, 'totalLiabilitiesAndEquity')).toEqual(['351', '301']);
    expect(texts(model, 'liabilities')).toEqual(['100', '100']);
    expect(texts(model, 'capital')).toEqual(['201', '201']);
    expect(mismatches(model, settings())).toEqual([]);
  });

  it('finalized, prints every figure as the finalized statements printed it', () => {
    // The statements of 2024 as a version that rounded each figure on its own printed them:
    // current assets of 2,400.40 as 2,400, under rows of 150, 2,000 and 250.
    const final = finalOf2024();
    const printedThen = new Map(rowsOf(final).map(row => [row.key, row.current?.text ?? null]));
    const model = buildStatements(input({ priorFinal: final }));
    expect(model.priorSource).toBe('finalized');
    for (const row of rowsOf(model)) {
      if (printedThen.has(row.key) && row.prior) {
        expect([row.key, row.prior.text]).toEqual([row.key, printedThen.get(row.key)]);
      }
    }
  });

  it('finalized with figures that do not add up, prints them as they are and says so', () => {
    const final = finalOf2024();
    const customers = rowOf(final, 'customers').current!.shown;
    // as a version that rounded each figure on its own could have printed it
    setFigure(final, 'customers', customers + 1);
    const model = buildStatements(input({ priorFinal: clone(final) }));
    expect(rowOf(model, 'customers').prior?.shown).toBe(customers + 1);
    const check = checkOf(model, 'shown-sums');
    expect(check.status).toBe('INFO');
    expect(check.message).toBe(
      'Some prior-year figures do not add up to their printed total: they are printed as the finalized statements or the overrides have them, and are not rounded again.',
    );
    expect(check.details).toHaveLength(1);
    expect(check.details[0]).toContain('"סה"כ נכסים שוטפים" in 2024');
    // the year itself still adds up
    expect(
      mismatches(model, settings()).filter(line => line.startsWith('current')),
    ).toEqual([]);
  });

  it('opens the year at the figure the finalized statements closed with', () => {
    // 1,100.10 at the end of 2024, which those statements printed as 1,101
    const final = finalOf2024();
    setFigure(final, 'retained', 1101);
    setFigure(final, 'retainedEarningsMovement.closing', 1101);
    const model = buildStatements(input({ priorFinal: final }));
    expect(texts(model, 'retained')).toEqual(['1,951', '1,101']);
    expect(texts(model, 'retainedEarningsMovement.opening')).toEqual(['1,101', '300']);
    // 1,101 + 1,350 - 500 = 1,951
    expect(texts(model, 'retainedEarningsMovement.profit')).toEqual(['1,350', '800']);
    expect(texts(model, 'netProfit')).toEqual(['1,350', '800']);
    expect(
      mismatches(model, settings()).filter(line => line.startsWith('current')),
    ).toEqual([]);
  });

  it('does not open the year at a finalized figure the books cannot round to', () => {
    const final = finalOf2024();
    setFigure(final, 'retained', 1300);
    setFigure(final, 'retainedEarningsMovement.closing', 1300);
    const model = buildStatements(input({ priorFinal: final }));
    // the books open at 1,100.10
    expect(rowOf(model, 'retainedEarningsMovement.opening').current?.text).toBe('1,100');
    expect(rowOf(model, 'retained').prior?.text).toBe('1,300');
  });
});

describe('the rounding check', () => {
  it('fails, and names the rows, where the amounts themselves do not add up', () => {
    // an account of the creditors that sits under neither of the note rows
    const model = buildStatements(
      input({
        templates: {
          balanceSheet: {
            name: 'Balance sheet',
            nodes: [...BALANCE_SHEET_NODES, account('otherCreditor', 'bs-creditors')],
          },
          profitAndLoss: { name: 'Profit and loss', nodes: PROFIT_AND_LOSS_NODES },
        },
        sums: sumsOf([...ENTRIES, extra(2025, 'expense', 'otherCreditor', 77)]),
      }),
    );
    expect(checkOf(model, 'note-totals').status).toBe('FAIL');
    expect(checkOf(model, 'shown-sums')).toEqual({
      key: 'shown-sums',
      status: 'FAIL',
      message:
        'Some printed figures do not add up to their printed total, and rounding could not make them: the amounts themselves do not add up, or a figure that is fixed stands in the way.',
      details: [
        '"זכאים: זכאים" in 2025: the printed rows add up to 1,050 and the printed figure is 1,127, a difference of 77.',
      ],
    });
  });
});
