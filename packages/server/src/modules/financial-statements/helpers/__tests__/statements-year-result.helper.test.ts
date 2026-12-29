import { describe, expect, it } from 'vitest';
import {
  buildProfitAndLossEntries,
  buildTaxAdjustmentEntries,
} from '../../../reports/helpers/shaam6111-computation.helper.js';
import { differsFromFinal } from '../final-model.helper.js';
import { buildStatements } from '../statements-builder.helper.js';
import type { Figure, ModelRow, StatementsModel } from '../statements-model.helper.js';
import { ENTRIES, input, settings, sumsOf, YEAR, type Entry } from './statements-fixture.js';

/*
 * The year's result prints its own amount rounded to the nearest shekel, and the retained earnings
 * carry what is needed for the printed figures to add up (`docs/financial-statements/spec.md`,
 * "Rounding"). Invented amounts throughout.
 */

const extra = (year: number, debit: string, credit: string, amount: number): Entry => ({
  year,
  debit,
  credit,
  amount,
});

const MOVEMENT = 'retainedEarningsMovement';

const rowsOf = (model: StatementsModel): ModelRow[] => [
  ...model.balanceSheet.rows,
  ...model.profitAndLoss.rows,
  ...model.retainedEarnings!.rows,
];

const figureOfRow = (model: StatementsModel, key: string): Figure => {
  const figure = rowsOf(model).find(row => row.key === key)?.current;
  if (!figure) {
    throw new Error(`Row ${key} is not printed`);
  }
  return figure;
};

const shownOf = (model: StatementsModel, key: string): number =>
  rowsOf(model).find(row => row.key === key)?.current?.shown ?? 0;

const checkOf = (model: StatementsModel, key: string) =>
  model.checks.find(check => check.key === key)!;

const nearest = (exact: number): number => Math.sign(exact) * Math.round(Math.abs(exact)) + 0;

/** Every printed total against its printed rows, worked out here from the settings. */
function expectToAddUp(model: StatementsModel, where = ''): void {
  const { statements } = settings();
  for (const row of [...statements.balanceSheet, ...statements.profitAndLoss]) {
    if (row.kind === 'subtotal' || row.kind === 'total') {
      const parts = row.terms.reduce((sum, term) => sum + term.sign * shownOf(model, term.key), 0);
      expect(parts, `${where} ${row.key}`).toBe(shownOf(model, row.key));
    }
  }
  expect(shownOf(model, 'totalAssets'), where).toBe(shownOf(model, 'totalLiabilitiesAndEquity'));
  // the dividend prints in brackets, so it is negative
  expect(
    shownOf(model, `${MOVEMENT}.opening`) +
      shownOf(model, `${MOVEMENT}.profit`) +
      shownOf(model, `${MOVEMENT}.dividend`),
    where,
  ).toBe(shownOf(model, `${MOVEMENT}.closing`));
  expect(shownOf(model, `${MOVEMENT}.closing`), where).toBe(shownOf(model, 'retained'));
  expect(checkOf(model, 'shown-sums').status, where).toBe('PASS');
}

function expectExactResult(model: StatementsModel, where = ''): void {
  for (const key of ['netProfit', `${MOVEMENT}.profit`]) {
    const { exact, shown } = figureOfRow(model, key);
    expect(shown, `${where} ${key}`).toBe(nearest(exact));
  }
}

/** The statements of a year, each year before it finalized, from `from` on. */
function chainOf(entries: readonly Entry[], from: number, to: number): StatementsModel[] {
  const models: StatementsModel[] = [];
  for (let year = from; year <= to; year++) {
    models.push(
      buildStatements(input({ year, sums: sumsOf(entries, year), priorFinal: models.at(-1) })),
    );
  }
  return models;
}

describe("the year's result prints its exact amount, rounded", () => {
  it.each([
    {
      // 201 + 1,001 is 1,202, and 1,201.49 on its own is 1,201
      difference: 1,
      before: 200.5,
      result: 1000.99,
      prints: { opening: 201, result: 1001, closing: 1202 },
    },
    {
      // 100 + 50 is 150, and 150.80 on its own is 151
      difference: -1,
      before: 100.4,
      result: 50.4,
      prints: { opening: 100, result: 50, closing: 150 },
    },
    {
      difference: 0,
      before: 100.2,
      result: 50.2,
      prints: { opening: 100, result: 50, closing: 150 },
    },
  ])('with a rounding difference of $difference', ({ difference, before, result, prints }) => {
    const [, model] = chainOf(
      [extra(2024, 'bank', 'revenue', before), extra(2025, 'bank', 'revenue', result)],
      2024,
      2025,
    );
    const closing = figureOfRow(model!, 'retained');
    expect(closing.shown - nearest(closing.exact)).toBe(difference);
    expect(shownOf(model!, `${MOVEMENT}.opening`)).toBe(prints.opening);
    expect(shownOf(model!, 'netProfit')).toBe(prints.result);
    expect(closing.shown).toBe(prints.closing);
    expectExactResult(model!);
    expectToAddUp(model!);
    expect(checkOf(model!, 'opening-retained-earnings').status).toBe('PASS');
  });

  it('for a loss, and in a prior column computed from the books', () => {
    const model = buildStatements(
      input({
        sums: sumsOf([
          extra(2024, 'bank', 'revenue', 200.5),
          extra(2025, 'expense', 'supplierA', 150.7),
        ]),
      }),
    );
    expect(figureOfRow(model, 'netProfit')).toEqual({ exact: -150.7, shown: -151, text: '(151)' });
    expect(model.profitAndLoss.rows.find(row => row.key === 'netProfit')?.prior?.shown).toBe(201);
    expectExactResult(model);
    expectToAddUp(model);
  });
});

describe('the shekel the retained earnings carry into the next year', () => {
  // 100.50 of result in 2024, then 50.50: 101 + 51 is 152, a shekel over the 151.00 of the books
  const carried = [
    extra(2024, 'bank', 'revenue', 100.5),
    extra(2025, 'bank', 'revenue', 50.5),
    extra(2026, 'bank', 'revenue', 10.2),
  ];

  it('may be a whole one, and the next year opens at the figure that printed', () => {
    const [, second, third] = chainOf(
      [...carried, extra(2025, 'bank', 'supplierA', 10.5)],
      2024,
      2026,
    );
    expect(figureOfRow(second!, 'retained')).toEqual({ exact: 151, shown: 152, text: '152' });
    // the total is 161.50, and the supplier of 10.50 makes room for it
    expect(shownOf(second!, 'totalAssets')).toBe(162);
    expect(shownOf(third!, `${MOVEMENT}.opening`)).toBe(152);
    for (const model of [second!, third!]) {
      expectExactResult(model);
      expectToAddUp(model);
      expect(checkOf(model, 'opening-retained-earnings').status).toBe('PASS');
    }
  });

  it('is dropped by the opening balance when nothing else can print it, for information', () => {
    // nothing but the bank, at 151.00
    const [, second] = chainOf(carried, 2024, 2025);
    expect(figureOfRow(second!, 'cash')).toEqual({ exact: 151, shown: 151, text: '151' });
    expect(shownOf(second!, `${MOVEMENT}.opening`)).toBe(100);
    expectExactResult(second!);
    expectToAddUp(second!);
    expect(checkOf(second!, 'opening-retained-earnings')).toEqual({
      key: 'opening-retained-earnings',
      status: 'INFO',
      message:
        'The retained earnings open 2025 at 100.50, the amount they closed 2024 with, and only the rounding differs: the opening balance prints 100 and the closing balance of 2024 101, because the printed figures of 2025 could not add up otherwise.',
      details: [],
    });
  });

  it('does not grow from year to year, and fails no check, on invented books', () => {
    let seed = 7;
    const next = (): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const amount = (): number => Math.round(next() * 500_000) / 100;
    for (let run = 0; run < 25; run++) {
      const entries: Entry[] = [];
      for (let year = 2014; year <= YEAR; year++) {
        entries.push(
          extra(year, 'bank', 'revenue', amount()),
          extra(year, 'customer', 'revenue', amount()),
          extra(year, 'expense', 'supplierA', amount()),
          extra(year, 'expense', 'payroll', amount()),
          extra(year, 'tax', 'vat', amount()),
          extra(year, 'dividend', 'bank', run % 2 === 0 ? 0 : amount() / 10),
        );
      }
      for (const model of chainOf(entries, 2014, YEAR)) {
        const where = `run ${run}, ${model.year}`;
        expectExactResult(model, where);
        expectToAddUp(model, where);
        for (const key of ['retained', `${MOVEMENT}.opening`]) {
          const { exact, shown } = figureOfRow(model, key);
          expect(Math.abs(shown - exact), `${where} ${key}`).toBeLessThan(2);
        }
        expect(['PASS', 'INFO'], where).toContain(
          checkOf(model, 'opening-retained-earnings').status,
        );
        expect(checkOf(model, 'balance-sheet-equal').status, where).toBe('PASS');
      }
    }
  });
});

describe('a year that was finalized when the result took the difference', () => {
  /** 2025 as that version printed it: the result at 1,351 for 1,350.40, closing at 1,951. */
  const finalizedBefore = (): StatementsModel => {
    const final = structuredClone(buildStatements(input()));
    const then: Record<string, number> = {
      revenues: 3001,
      beforeTax: 1601,
      netProfit: 1351,
      [`${MOVEMENT}.profit`]: 1351,
      [`${MOVEMENT}.closing`]: 1951,
      retained: 1951,
      equity: 2951,
      suppliers: 850,
      liabilities: 1900,
    };
    for (const row of rowsOf(final)) {
      const shown = then[row.key];
      if (shown !== undefined) {
        row.current = { ...row.current!, shown, text: shown.toLocaleString('en-US') };
      }
    }
    return final;
  };

  it('is not reported as changed', () => {
    const live = buildStatements(input());
    expect(shownOf(live, 'netProfit')).toBe(1350);
    expect(differsFromFinal(live, finalizedBefore())).toBe(false);
  });

  it('prints as it was in the next year, which opens at its closing balance', () => {
    const final = finalizedBefore();
    const model = buildStatements(
      input({
        year: 2026,
        sums: sumsOf([...ENTRIES, extra(2026, 'bank', 'revenue', 70.3)], 2026),
        priorFinal: final,
      }),
    );
    const prior = (key: string) => rowsOf(model).find(row => row.key === key)?.prior?.shown;
    expect(prior('netProfit')).toBe(1351);
    expect(prior('retained')).toBe(1951);
    expect(shownOf(model, `${MOVEMENT}.opening`)).toBe(1951);
    expect(checkOf(model, 'opening-retained-earnings').status).toBe('PASS');
    expectExactResult(model);
    expectToAddUp(model);
  });
});

describe('the printed profit beside line 100 of form 6111', () => {
  /** Line 100, the profit before tax, from the same movements of the year. */
  const line100 = (year: Readonly<Record<string, number>>): number => {
    const codes = new Map([
      ['revenue', 1010],
      ['expense', 3620],
    ]);
    const entries = buildProfitAndLossEntries(
      new Map(Object.entries(year).filter(([id]) => codes.has(id))),
      codes,
    );
    const nothing = {
      researchAndDevelopmentAddBack: 0,
      researchAndDevelopmentForTax: 0,
      fines: 0,
      untaxableGifts: 0,
      businessTripsExcessExpenses: 0,
      salaryExcessExpenses: 0,
      reserves: 0,
      nontaxableLinkage: 0,
      taxableIncome: 0,
      hasPreferredTaxRate: false,
    };
    return buildTaxAdjustmentEntries({
      ...nothing,
      profitBeforeTax: (year['revenue'] ?? 0) + (year['expense'] ?? 0),
      profitAndLossTotal: entries.find(entry => entry.code === 6666)?.amount,
    }).find(entry => entry.code === 100)!.amount;
  };

  // Line 100 is the profit before tax, so it is compared with that row and not with the result.
  it('agrees where the lines of the form round to the profit they add up to', () => {
    // 1,000.30 less 400.20 is 600.10; the form takes 1,000 less 400
    const sums = sumsOf([
      extra(2025, 'bank', 'revenue', 1000.3),
      extra(2025, 'expense', 'supplierA', 400.2),
      extra(2025, 'tax', 'vat', 138),
    ]);
    const model = buildStatements(input({ sums }));
    expect(shownOf(model, 'beforeTax')).toBe(600);
    expect(line100(sums.year)).toBe(600);
    expect(shownOf(model, 'netProfit')).toBe(462);
  });

  it('can still differ: the form adds up lines it rounded one by one', () => {
    // 3,000.60 less 1,400.20 is 1,600.40; the form takes 3,001 less 1,400
    const sums = sumsOf(ENTRIES);
    const model = buildStatements(input({ sums }));
    expect(figureOfRow(model, 'beforeTax')).toEqual({ exact: 1600.4, shown: 1600, text: '1,600' });
    expect(line100(sums.year)).toBe(1601);
  });
});
