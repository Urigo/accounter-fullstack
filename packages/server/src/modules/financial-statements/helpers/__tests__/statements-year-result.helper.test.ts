import { describe, expect, it } from 'vitest';
import {
  buildProfitAndLossEntries,
  buildTaxAdjustmentEntries,
} from '../../../reports/helpers/shaam6111-computation.helper.js';
import { buildDocument } from '../../../tax-adjustment-document/helpers/document-builder.helper.js';
import {
  documentInput,
  NO_AMOUNTS,
} from '../../../tax-adjustment-document/helpers/__tests__/document-fixture.js';
import { differsFromFinal, differsFromFinalByRounding } from '../final-model.helper.js';
import { buildStatements } from '../statements-builder.helper.js';
import type { Figure, ModelRow, StatementsModel } from '../statements-model.helper.js';
import {
  account,
  ACCOUNTS,
  BALANCE_SHEET_NODES,
  ENTRIES,
  heading,
  input,
  itemOf,
  PROFIT_AND_LOSS_NODES,
  settings,
  sumsOf,
  YEAR,
  type Entry,
} from './statements-fixture.js';

/*
 * The year's result and the profit before tax print their own amounts rounded to the nearest
 * shekel. The income tax row takes the difference between the two, and the retained earnings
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

/** A half goes up, also below zero. */
const nearest = (exact: number): number => Math.round(exact) + 0;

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
  for (const key of ['beforeTax', 'netProfit', `${MOVEMENT}.profit`]) {
    const { exact, shown } = figureOfRow(model, key);
    expect(shown, `${where} ${key}`).toBe(nearest(exact));
  }
  expect(shownOf(model, 'beforeTax'), where).toBe(
    profitOfTaxDocument(figureOfRow(model, 'beforeTax').exact),
  );
}

/** The profit the tax adjustment document of the year opens with. */
function profitOfTaxDocument(profitBeforeTax: number): number {
  const document = buildDocument(
    documentInput({
      amounts: { ...NO_AMOUNTS, profitBeforeTax, taxableIncome: profitBeforeTax },
    }),
  );
  return document.table.rows.find(row => row.key === 'profit')?.figure?.shown ?? 0;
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

describe('the income tax between the two profits', () => {
  /** A year with this profit before tax and this income tax. */
  const taxed = (profit: number, tax: number): StatementsModel =>
    buildStatements(
      input({
        sums: sumsOf([extra(2025, 'bank', 'revenue', profit), extra(2025, 'tax', 'vat', tax)]),
      }),
    );

  it.each([
    // 1,000.50 and 800.20: 1,001 less 800
    { difference: 1, profit: 1000.5, tax: 200.3, prints: [1001, 201, 800] },
    // 1,000.40 and 799.60: 1,000 less 800
    { difference: -1, profit: 1000.4, tax: 200.8, prints: [1000, 200, 800] },
    { difference: 0, profit: 1000.2, tax: 200.1, prints: [1000, 200, 800] },
  ])('takes a difference of $difference', ({ difference, profit, tax, prints }) => {
    const model = taxed(profit, tax);
    expect(['beforeTax', 'incomeTax', 'netProfit'].map(key => shownOf(model, key))).toEqual(prints);
    expect(shownOf(model, 'incomeTax') - nearest(tax)).toBe(difference);
    expectExactResult(model);
    expectToAddUp(model);
  });

  it.each([
    [100.5, -100],
    [100.49, -100],
    [100.51, -101],
    [0.5, 0],
  ])('rounds a loss of %d as the tax adjustment document does', (loss, shown) => {
    const model = buildStatements(
      input({ sums: sumsOf([extra(2025, 'expense', 'supplierA', loss)]) }),
    );
    expect(shownOf(model, 'beforeTax')).toBe(shown);
    expect(profitOfTaxDocument(-loss)).toBe(shown);
    expect(shownOf(model, 'netProfit')).toBe(shown);
    expectToAddUp(model);
  });

  it('stays nothing in the next year when it printed nothing', () => {
    // -10.90 and -11.49 both print (11), so income tax of 0.59 is left out of 2024
    const [first, second] = chainOf(
      [
        extra(2024, 'expense', 'supplierA', 10.9),
        extra(2024, 'tax', 'vat', 0.59),
        extra(2025, 'bank', 'revenue', 1000),
        extra(2025, 'tax', 'vat', 230),
      ],
      2024,
      2025,
    );
    expect(first!.profitAndLoss.rows.map(row => row.key)).not.toContain('incomeTax');
    expect(second!.profitAndLoss.rows.find(row => row.key === 'incomeTax')?.prior?.shown).toBe(0);
    expect(checkOf(second!, 'shown-sums').status).toBe('PASS');
    expect(checkOf(second!, 'prior-year').status).not.toBe('FAIL');
  });

  it('prints one figure in the tax note, whose lines add up to it', () => {
    const changed = settings();
    const incomeTax = itemOf(changed, 'profitAndLoss', 'incomeTax');
    incomeTax.nodeIds = [];
    incomeTax.noteRows = [
      { key: 'incomeTax.current', label: 'מיסים שוטפים', nodeIds: ['pl-tax'] },
      { key: 'incomeTax.previous', label: 'מיסים בגין שנים קודמות', nodeIds: ['pl-tax-previous'] },
    ];
    changed.notes
      .find(note => note.key === 'incomeTax')!
      .blocks.push({ type: 'breakdown', itemKey: 'incomeTax' });
    const model = buildStatements(
      input({
        settings: changed,
        templates: {
          balanceSheet: {
            name: 'Balance sheet',
            nodes: [...BALANCE_SHEET_NODES, account('taxPrevious', 'bs-results')],
          },
          profitAndLoss: {
            name: 'Profit and loss',
            nodes: [
              ...PROFIT_AND_LOSS_NODES,
              heading('pl-tax-previous', 'pl-net'),
              account('taxPrevious', 'pl-tax-previous'),
            ],
          },
        },
        accounts: new Map([
          ...ACCOUNTS,
          ['taxPrevious', { name: 'Account taxPrevious', sortCode: 999 }],
        ]),
        sums: sumsOf([
          extra(2025, 'bank', 'revenue', 1000.5),
          extra(2025, 'tax', 'vat', 120.1),
          extra(2025, 'taxPrevious', 'vat', 80.2),
        ]),
      }),
    );
    const breakdown = model.notes
      .find(note => note.key === 'incomeTax')!
      .blocks.find(block => block.type === 'breakdown');
    // 200.30 in all, which on its own would print 200
    expect(shownOf(model, 'incomeTax')).toBe(201);
    expect(breakdown).toMatchObject({
      rows: [{ current: { text: '120' } }, { current: { text: '81' } }],
      total: { current: { text: '201' } },
    });
    expectExactResult(model);
    expectToAddUp(model);
  });
});

describe('the subtotals above the profit before tax', () => {
  const subtotal = (key: string, side: 'credit' | 'debit', terms: [string, 1 | -1][]) => ({
    kind: 'subtotal' as const,
    key,
    label: key,
    side,
    terms: terms.map(([term, sign]) => ({ key: term, sign })),
  });
  /** The profit and loss with these subtotals above the profit before tax, which adds up `terms`. */
  const withSubtotals = (
    subtotals: ReturnType<typeof subtotal>[],
    terms: [string, 1 | -1][],
    revenue: number,
    expense: number,
  ): StatementsModel => {
    const changed = settings();
    const rows = changed.statements.profitAndLoss;
    const at = rows.findIndex(row => row.key === 'beforeTax');
    rows.splice(at, 1, ...subtotals, subtotal('beforeTax', 'credit', terms));
    return buildStatements(
      input({
        settings: changed,
        sums: sumsOf([
          extra(2025, 'bank', 'revenue', revenue),
          extra(2025, 'expense', 'supplierA', expense),
        ]),
      }),
    );
  };

  it('print their own rounding, and the detail line below them takes the difference', () => {
    // 1,000.60 less 400.20 is 600.40: 1,001 less 401
    const model = withSubtotals(
      [subtotal('income', 'credit', [['revenues', 1]])],
      [
        ['income', 1],
        ['expenses', -1],
      ],
      1000.6,
      400.2,
    );
    expect(['income', 'expenses', 'beforeTax'].map(key => shownOf(model, key))).toEqual([
      1001, 401, 600,
    ]);
    expect(checkOf(model, 'shown-sums').status).toBe('PASS');
  });

  it('give way only where a profit adds up subtotals and no detail line', () => {
    // 1,001 less 400 is not the 600 of 600.40, and the profit before tax holds
    const model = withSubtotals(
      [
        subtotal('income', 'credit', [['revenues', 1]]),
        subtotal('costs', 'debit', [['expenses', 1]]),
      ],
      [
        ['income', 1],
        ['costs', -1],
      ],
      1000.6,
      400.2,
    );
    expect(['income', 'costs', 'beforeTax'].map(key => shownOf(model, key))).toEqual([
      1000, 400, 600,
    ]);
    expect(checkOf(model, 'shown-sums').status).toBe('PASS');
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

  it('opens the next year at nothing when the balance was carried to nothing', () => {
    // two losses of 0.50 print 0, so the 1.00 they come to prints 0 and its row is left out
    const entries = [
      extra(2023, 'bank', 'supplierA', 100.3),
      extra(2023, 'expense', 'supplierA', 0.5),
      extra(2024, 'expense', 'supplierA', 0.5),
      extra(2025, 'bank', 'revenue', 40.2),
    ];
    const [, second, third] = chainOf(entries, 2023, 2025);
    expect(figureOfRow(second!, `${MOVEMENT}.closing`)).toMatchObject({ exact: -1, shown: 0 });
    expect(second!.balanceSheet.rows.map(row => row.key)).not.toContain('retained');
    const withoutPrior = buildStatements(
      input({
        settings: { ...settings(), comparatives: 'none' },
        sums: sumsOf(entries),
        priorFinal: second,
      }),
    );
    for (const model of [third!, withoutPrior]) {
      expect(shownOf(model, `${MOVEMENT}.opening`)).toBe(0);
      expectExactResult(model);
      expectToAddUp(model);
      for (const key of ['opening-retained-earnings', 'prior-year']) {
        expect(checkOf(model, key).status, key).not.toBe('FAIL');
      }
    }
    expect(third!.balanceSheet.rows.find(row => row.key === 'retained')?.prior?.shown).toBe(0);
  });

  it('leaves a dividend that printed nothing at nothing in the next year', () => {
    // 10.40 less 0.59 is 9.81, which prints 10 beside a result of 10
    const [first, second] = chainOf(
      [
        extra(2024, 'bank', 'revenue', 10.4),
        extra(2024, 'dividend', 'bank', 0.59),
        extra(2025, 'bank', 'revenue', 50),
        extra(2025, 'dividend', 'bank', 20),
      ],
      2024,
      2025,
    );
    const dividendOf = (model: StatementsModel) =>
      model.retainedEarnings!.rows.find(row => row.key === `${MOVEMENT}.dividend`);
    expect(dividendOf(first!)).toBeUndefined();
    expect(dividendOf(second!)?.prior?.shown).toBe(0);
    expect(checkOf(second!, 'prior-year').status).not.toBe('FAIL');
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

  it('is said to differ by rounding, and only while nothing else changed', () => {
    const live = buildStatements(input());
    expect(differsFromFinalByRounding(live, finalizedBefore())).toBe(true);
    expect(differsFromFinalByRounding(live, structuredClone(live))).toBe(false);

    // a real change beside the rounding is a change, and is not put down to rounding
    const reworded = finalizedBefore();
    reworded.balanceSheet.rows.find(row => row.key === 'retained')!.label = 'Another caption';
    expect(differsFromFinal(live, reworded)).toBe(true);
    expect(differsFromFinalByRounding(live, reworded)).toBe(false);
    const moved = finalizedBefore();
    moved.profitAndLoss.rows.find(row => row.key === 'netProfit')!.current!.exact = 1351.4;
    expect(differsFromFinal(live, moved)).toBe(true);
    expect(differsFromFinalByRounding(live, moved)).toBe(false);
  });

  it('is not said to differ by rounding when an amount moved without moving its shekel', () => {
    // a booking of 0.65 after the copy was finalized: the rows it is in print as they did
    const live = buildStatements(
      input({ sums: sumsOf([...ENTRIES, extra(2025, 'supplierA', 'bank', 0.65)]) }),
    );
    const final = finalizedBefore();
    for (const key of ['cash', 'debtors']) {
      expect(figureOfRow(live, key).exact, key).not.toBe(figureOfRow(final, key).exact);
      expect(shownOf(live, key), key).toBe(shownOf(final, key));
    }
    expect(shownOf(live, 'netProfit')).not.toBe(shownOf(final, 'netProfit'));
    expect(differsFromFinalByRounding(live, final)).toBe(false);
  });

  it('is not said to differ by rounding when only the way zero is written changed', () => {
    const live = buildStatements(input());
    const final = structuredClone(live);
    let zeros = 0;
    for (const row of rowsOf(final)) {
      for (const figure of [row.current, row.prior]) {
        if (figure?.text === '-') {
          figure.text = '0';
          zeros++;
        }
      }
    }
    expect(zeros).toBeGreaterThan(0);
    expect(differsFromFinalByRounding(live, final)).toBe(false);
  });

  describe('with amounts of about a shekel', () => {
    /** A year with a loss of 0.51, and income tax of 0.59 that prints 1 or is left out. */
    const live = buildStatements(
      input({
        sums: sumsOf([
          extra(2025, 'bank', 'revenue', 0.08),
          extra(2025, 'tax', 'vat', 0.59),
          extra(2025, 'bank', 'supplierA', 100.3),
        ]),
      }),
    );
    const print = (row: ModelRow, shown: number): void => {
      row.current = { ...row.current!, shown, text: shown === 0 ? '-' : String(shown) };
    };

    it('does not take the caption of a loss that printed 0 for a change', () => {
      const final = structuredClone(live);
      const result = final.profitAndLoss.rows.find(row => row.key === 'netProfit')!;
      expect(result.current).toMatchObject({ exact: -0.51, shown: -1 });
      print(result, 0);
      result.label = 'The caption of a profit';
      expect(differsFromFinal(live, final)).toBe(false);
      // the same caption beside another amount is a change
      result.current!.exact = 0.4;
      expect(differsFromFinal(live, final)).toBe(true);
    });

    it('does not take a row that rounded to nothing for a change, either way', () => {
      const without = structuredClone(live);
      without.profitAndLoss.rows = without.profitAndLoss.rows.filter(
        row => row.key !== 'incomeTax',
      );
      expect(without.profitAndLoss.rows).toHaveLength(live.profitAndLoss.rows.length - 1);
      expect(differsFromFinal(live, without)).toBe(false);
      expect(differsFromFinal(without, live)).toBe(false);
      // the copy without the row does not hold its amount, so it is not said to be the same
      expect(differsFromFinalByRounding(live, without)).toBe(false);
      expect(differsFromFinalByRounding(without, live)).toBe(false);
    });

    it('still reports a row of a shekel or more that came or went', () => {
      const without = structuredClone(live);
      without.balanceSheet.rows = without.balanceSheet.rows.filter(row => row.key !== 'suppliers');
      expect(differsFromFinal(live, without)).toBe(true);
      expect(differsFromFinal(without, live)).toBe(true);
    });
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
