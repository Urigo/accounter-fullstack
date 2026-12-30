import { describe, expect, it } from 'vitest';
import { validateStatementsSettings, type StatementsSettings } from '../settings.helper.js';
import { starterStatementsSettings } from '../starter-settings.helper.js';
import { buildStatements } from '../statements-builder.helper.js';
import type { StatementsModel } from '../statements-model.helper.js';
import {
  account,
  ACCOUNTS,
  BALANCE_SHEET_NODES,
  ENTRIES,
  heading,
  input,
  PROFIT_AND_LOSS_NODES,
  settings,
  sumsOf,
  YEAR,
  type Entry,
} from './statements-fixture.js';

/*
 * Deferred taxes beside the income tax, and the subtotal of the two, which prints only when both
 * do (`docs/financial-statements/spec.md`, "Presentation"). Invented amounts throughout.
 */

const entry = (year: number, debit: string, credit: string, amount: number): Entry => ({
  year,
  debit,
  credit,
  amount,
});

/** A deferred tax expense of the year; a negative amount is income. */
const deferred = (amount: number, year = YEAR): Entry =>
  amount < 0
    ? entry(year, 'deferredAsset', 'deferredTax', -amount)
    : entry(year, 'deferredTax', 'deferredAsset', amount);

/** The settings of the fixture with the tax rows of the standard layout. */
const withTaxes = (): StatementsSettings => {
  const changed = settings();
  const standard = starterStatementsSettings().statements.profitAndLoss;
  const rows = changed.statements.profitAndLoss;
  const at = rows.findIndex(row => row.key === 'incomeTax');
  const added = standard.filter(row => ['deferredTaxes', 'totalTaxes'].includes(row.key));
  rows.splice(at + 1, 0, ...added);
  for (const row of rows) {
    if (row.kind === 'item' && row.key === 'deferredTaxes') {
      row.nodeIds = ['pl-deferred'];
    }
    if (row.kind === 'total' && row.key === 'netProfit') {
      row.terms = [
        { key: 'beforeTax', sign: 1 },
        { key: 'totalTaxes', sign: -1 },
      ];
    }
  }
  expect(validateStatementsSettings(changed).errors).toEqual([]);
  return changed;
};

const build = (
  entries: readonly Entry[],
  options: { year?: number; settings?: StatementsSettings; priorFinal?: StatementsModel } = {},
): StatementsModel => {
  const { year = YEAR, priorFinal } = options;
  return buildStatements(
    input({
      year,
      settings: options.settings ?? withTaxes(),
      templates: {
        balanceSheet: {
          name: 'Balance sheet',
          nodes: [
            ...BALANCE_SHEET_NODES,
            account('deferredAsset', 'bs-customers'),
            account('deferredTax', 'bs-results'),
          ],
        },
        profitAndLoss: {
          name: 'Profit and loss',
          nodes: [
            ...PROFIT_AND_LOSS_NODES,
            heading('pl-deferred', 'pl-net'),
            account('deferredTax', 'pl-deferred'),
          ],
        },
      },
      accounts: new Map([
        ...ACCOUNTS,
        ['deferredAsset', { name: 'Account deferred asset', sortCode: 130 }],
        ['deferredTax', { name: 'Account deferred tax', sortCode: 990 }],
      ]),
      sums: sumsOf(entries, year),
      ...(priorFinal ? { priorFinal } : {}),
    }),
  );
};

const TAX_ROWS = ['beforeTax', 'incomeTax', 'deferredTaxes', 'totalTaxes', 'netProfit'];

/** The rows from the profit before tax down, as they print. */
const taxRows = (model: StatementsModel) =>
  model.profitAndLoss.rows
    .filter(row => TAX_ROWS.includes(row.key))
    .map(row => [row.key, row.current?.text, row.prior?.text]);

const checkOf = (model: StatementsModel, key: string) =>
  model.checks.find(check => check.key === key)!;

describe('the taxes of the profit and loss', () => {
  it('have a setting that only a subtotal takes, because a total always prints', () => {
    const changed = withTaxes();
    const total = changed.statements.profitAndLoss.find(row => row.key === 'netProfit')!;
    Object.assign(total, { onlyWithSeveralRows: true });
    expect(validateStatementsSettings(changed).errors).not.toEqual([]);
  });

  it('print one line when there are no deferred taxes, as without the added rows', () => {
    const model = build(ENTRIES);
    const without = build(ENTRIES, { settings: settings() });
    expect(taxRows(model).map(([key]) => key)).toEqual(['beforeTax', 'incomeTax', 'netProfit']);
    expect(model.profitAndLoss).toEqual(without.profitAndLoss);
    expect(model.balanceSheet).toEqual(without.balanceSheet);
    expect(checkOf(model, 'shown-sums').status).toBe('PASS');
  });

  it('print both lines and their subtotal, and the result counts both', () => {
    // 1,600.40 before tax, less an income tax of 250.00 and deferred taxes of 40.00
    const model = build([...ENTRIES, deferred(40)]);
    const current = taxRows(model).map(([key, text]) => [key, text]);
    expect(current).toEqual([
      ['beforeTax', '1,600'],
      ['incomeTax', '250'],
      ['deferredTaxes', '40'],
      ['totalTaxes', '290'],
      ['netProfit', '1,310'],
    ]);
    expect(checkOf(model, 'shown-sums').status).toBe('PASS');
    expect(checkOf(model, 'profit-equals-ledger').status).toBe('PASS');
    // both lines point at the one tax note
    const notes = model.profitAndLoss.rows.filter(row =>
      ['incomeTax', 'deferredTaxes'].includes(row.key),
    );
    expect(new Set(notes.map(row => row.noteNumber)).size).toBe(1);
    expect(notes[0]!.noteNumber).not.toBeNull();
  });

  it('print deferred tax income in brackets', () => {
    const model = build([...ENTRIES, deferred(-40)]);
    expect(taxRows(model).map(([key, text]) => [key, text])).toEqual([
      ['beforeTax', '1,600'],
      ['incomeTax', '250'],
      ['deferredTaxes', '(40)'],
      ['totalTaxes', '210'],
      ['netProfit', '1,390'],
    ]);
  });

  it('print all three when only the prior year had deferred taxes', () => {
    const model = build([...ENTRIES, deferred(40, YEAR - 1)]);
    const rows = new Map(taxRows(model).map(([key, ...texts]) => [key, texts]));
    expect(rows.get('deferredTaxes')).toEqual(['-', '40']);
    expect(rows.get('totalTaxes')?.[0]).toBe('250');
  });

  it('leave the profit before tax its own rounding, and the subtotal takes the difference', () => {
    // 1,600.60 before tax and 1,310.20 after: 1,601 less 1,310 is 291, and the taxes are 290.40
    const model = build([
      ...ENTRIES,
      entry(YEAR, 'bank', 'revenue', 0.2),
      deferred(40.4),
    ]);
    expect(taxRows(model).map(([key, text]) => [key, text])).toEqual([
      ['beforeTax', '1,601'],
      ['incomeTax', '250'],
      ['deferredTaxes', '41'],
      ['totalTaxes', '291'],
      ['netProfit', '1,310'],
    ]);
    expect(checkOf(model, 'shown-sums').status).toBe('PASS');
  });
});

describe('a layout with no subtotal that prints only over several rows', () => {
  // The figures are written out: they are what was printed before the setting existed.
  it('prints as it did when the result is made of two subtotals', () => {
    const changed = settings();
    changed.statements.profitAndLoss = [
      ...changed.statements.profitAndLoss.filter(row => row.kind === 'item'),
      {
        kind: 'subtotal',
        key: 'income',
        label: 'income',
        side: 'credit',
        terms: [{ key: 'revenues', sign: 1 }],
      },
      {
        kind: 'subtotal',
        key: 'costs',
        label: 'costs',
        side: 'debit',
        terms: [
          { key: 'expenses', sign: 1 },
          { key: 'incomeTax', sign: 1 },
        ],
      },
      {
        kind: 'total',
        key: 'netProfit',
        label: 'net',
        side: 'credit',
        terms: [
          { key: 'income', sign: 1 },
          { key: 'costs', sign: -1 },
        ],
      },
    ];
    const model = build(
      [entry(YEAR, 'bank', 'revenue', 1000.4), entry(YEAR, 'expense', 'bank', 300.6)],
      { settings: changed },
    );
    expect(
      model.profitAndLoss.rows.map(({ key, current }) => [key, current?.text]),
    ).toEqual([
      ['revenues', '1,001'],
      ['expenses', '301'],
      ['income', '1,001'],
      ['costs', '301'],
      ['netProfit', '700'],
    ]);
  });

  it('prints as it did when a profit before tax and one tax line make the result', () => {
    const entries = [
      entry(YEAR, 'bank', 'revenue', 1000.6),
      entry(YEAR, 'tax', 'bank', 230.4),
    ];
    for (const layout of [settings(), withTaxes()]) {
      expect(taxRows(build(entries, { settings: layout })).map(([key, text]) => [key, text])).toEqual(
        [
          ['beforeTax', '1,001'],
          ['incomeTax', '231'],
          ['netProfit', '770'],
        ],
      );
    }
  });
});

describe('the prior-year figure of a subtotal the finalized statements did not print', () => {
  const finalOf2024 = (): StatementsModel =>
    build(ENTRIES, { year: YEAR - 1, settings: settings() });

  it('is the sum of what they printed for its rows, and passes the prior-year check', () => {
    const model = build([...ENTRIES, deferred(40)], { priorFinal: finalOf2024() });
    const rows = new Map(taxRows(model).map(([key, ...texts]) => [key, texts]));
    expect(rows.get('deferredTaxes')).toEqual(['40', '-']);
    expect(rows.get('totalTaxes')?.[1]).toBe(rows.get('incomeTax')?.[1]);
    expect(checkOf(model, 'prior-year')).toMatchObject({ status: 'PASS', details: [] });
  });

  it('stays what they printed when the books of the prior year change', () => {
    const model = build(
      [...ENTRIES, deferred(40), entry(YEAR - 1, 'tax', 'bank', 30)],
      { priorFinal: finalOf2024() },
    );
    const rows = new Map(taxRows(model).map(([key, ...texts]) => [key, texts]));
    expect(rows.get('totalTaxes')?.[1]).toBe(rows.get('incomeTax')?.[1]);
    const { status, details } = checkOf(model, 'prior-year');
    expect(status).toBe('INFO');
    // the income tax is named, and its subtotal is not named beside it
    expect(details.join('\n')).toContain('"מיסים על הכנסה"');
    expect(details.join('\n')).not.toContain('סה"כ מיסים');
  });

  it('is not reported missing when an override leaves the year one tax line', () => {
    const final = build([...ENTRIES, deferred(40, YEAR - 1)], { year: YEAR - 1 });
    expect(taxRows(final).map(([key]) => key)).toContain('totalTaxes');
    const model = build(ENTRIES, {
      settings: { ...withTaxes(), priorOverrides: { deferredTaxes: { amount: 0 } } },
      priorFinal: final,
    });
    expect(taxRows(model).map(([key]) => key)).toEqual(['beforeTax', 'incomeTax', 'netProfit']);
    const { status, details } = checkOf(model, 'prior-year');
    expect(status).toBe('FAIL');
    expect(details.join('\n')).toContain('"deferredTaxes"');
    expect(details.join('\n')).not.toContain('"totalTaxes"');
  });

  it('follows an override of one of its rows, also when the subtotal does not print', () => {
    const overridden = (base: StatementsSettings): StatementsSettings => ({
      ...base,
      priorOverrides: { incomeTax: { amount: 210 }, netProfit: { amount: 790 } },
    });
    // the layout with the subtotal gives the checks of the layout without it
    const details = (base: StatementsSettings) =>
      checkOf(build(ENTRIES, { settings: overridden(base) }), 'prior-year').details;
    expect(details(withTaxes())).toEqual(details(settings()));
    const model = build([...ENTRIES, deferred(40)], { settings: overridden(withTaxes()) });
    expect(new Map(taxRows(model).map(([key, , prior]) => [key, prior])).get('totalTaxes')).toBe(
      '210',
    );
  });
});
